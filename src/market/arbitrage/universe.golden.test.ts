// The calendar-spread universe against the server's own Python (design 9.2): each recorded case's
// master, built into pairs by the phone, equals what scripts/golden/harness.py made of
// get_arbitrage_universe(['NFO', 'MCX']) over the same futures. The server lists them by symbol;
// the phone keeps the master's order, so the pairs and symbols are compared as sets.
import { createSymbolMaster } from '~/market/master/master'
import { createMemoryMasterDb } from '~/market/master/memoryDb'
import { expectLog, keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import { goldenCases, goldenDeps } from '../../../test/helpers/golden'
import { type ArbPair, buildUniverse, readUniverse } from './universe'

const CASES = goldenCases().filter((c) => c.expected.routesF?.get_arbitrage_universe)

type Body = {
  status: string
  message: string
  data: { pairs: ArbPair[]; symbols: { symbol: string; exchange: string }[]; counts: unknown }
}

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
const keyOf = (s: { symbol: string; exchange: string }) => `${s.exchange}:${s.symbol}`

beforeEach(() => keepExpectedLogs())
afterEach(() => jest.restoreAllMocks())

test('every case with a master has the arbitrage golden', () => {
  expect(CASES.map((c) => c.id)).toEqual(
    goldenCases()
      .filter((c) => c.input.master !== undefined)
      .map((c) => c.id),
  )
  expect(CASES.length).toBeGreaterThan(0)
})

test.each(CASES)(
  '$id: buildUniverse equals get_arbitrage_universe (pairs, symbols, counts; order ignored)',
  async ({ input, expected }) => {
    const want = expected.routesF?.get_arbitrage_universe
    if (!want) throw new Error(`${input.case}: no arbitrage golden`)
    expect(want.status).toBe(200)
    const body = want.body as Body
    const d = goldenDeps(input)
    const rows = {
      NFO: (await d.master.futures('NFO')) ?? [],
      MCX: (await d.master.futures('MCX')) ?? [],
    }
    const got = buildUniverse(rows)
    expect([...got.pairs].sort(byId)).toEqual([...body.data.pairs].sort(byId))
    expect(got.symbols.map(keyOf).sort()).toEqual(body.data.symbols.map(keyOf).sort())
    expect(got.counts).toEqual(body.data.counts)
    expect(got.message).toBe(body.message)
  },
)

test("an earlier master: yesterday's expired FUT drops out and the next three pair", async () => {
  // Tue 24 Nov 2026, 10:00 IST; the master was stored on Mon 23 Nov
  const now = Date.UTC(2026, 10, 24, 4, 30)
  const fut = (symbol: string, expiry: string) => ({
    symbol,
    name: 'NIFTY',
    exchange: 'NFO',
    expiry,
    strike: 0,
    lotsize: 65,
    tick: 0.1,
    itype: 'FUT',
    underlying: 'NIFTY',
  })
  const db = createMemoryMasterDb()
  await db.write('p1', 'NFO', '2026-11-23', async (add) => {
    await add([
      // expired at 15:30 IST yesterday, which the server still lists until its own reload
      fut('NIFTY23NOV26FUT', '23-NOV-26'),
      fut('NIFTY29DEC26FUT', '29-DEC-26'),
      fut('NIFTY26JAN27FUT', '26-JAN-27'),
      fut('NIFTY23FEB27FUT', '23-FEB-27'),
    ])
    return 4
  })
  const { master, gets } = masterOver(db, now)
  const read = await readUniverse(master)
  // the download was tried (it is not today's master), and failed: the earlier one answers
  expect(gets).toEqual(['NFO', 'MCX'])
  if (read.kind !== 'ready') throw new Error(`no universe: ${read.kind}`)
  expect(read.master).toBe('earlier')
  // nothing new came down for this open: the stored one answered
  expect(read.fetched).toBe('cached')
  expect(read.universe.pairs.map((p) => [p.id, p.near.expiry, p.far.expiry])).toEqual([
    ['NFO:NIFTY:near-next', '29-DEC-26', '26-JAN-27'],
    ['NFO:NIFTY:near-third', '29-DEC-26', '23-FEB-27'],
  ])
  expect(read.universe.counts).toEqual({ underlyings: 1, pairs: 2, symbols: 3 })
})

test('no master on either exchange: none; one exchange alone still lists its pairs', async () => {
  const now = Date.UTC(2026, 10, 24, 4, 30)
  const empty = masterOver(createMemoryMasterDb(), now)
  expect(await readUniverse(empty.master)).toEqual({ kind: 'none' })

  const db = createMemoryMasterDb()
  const gold = (symbol: string, expiry: string) => ({
    symbol,
    name: 'GOLD',
    exchange: 'MCX',
    expiry,
    strike: 0,
    lotsize: 1,
    tick: 1,
    itype: 'FUT',
    underlying: 'GOLD',
  })
  await db.write('p1', 'MCX', '2026-11-24', async (add) => {
    await add([gold('GOLD05FEB27FUT', '05-FEB-27'), gold('GOLD03DEC26FUT', '03-DEC-26')])
    return 2
  })
  const read = await readUniverse(masterOver(db, now).master)
  if (read.kind !== 'ready') throw new Error(`no universe: ${read.kind}`)
  expect(read.master).toBe('today')
  expect(read.fetched).toBe('cached')
  expect(read.universe.pairs.map((p) => p.id)).toEqual(['MCX:GOLD:near-next'])
  expect(read.universe.message).toBe('Found 1 calendar pairs across 2 futures in MCX')
})

test('the read says whether this open downloaded a master or found today’s stored (ux-bar ARB-L12)', async () => {
  const now = Date.UTC(2026, 10, 24, 4, 30)
  // MCX's list downloads for this open (a whole master: 50 options and GOLD's three futures);
  // NFO's cannot be had, so only MCX's pairs list
  const options = Array.from(
    { length: 50 },
    (_, i) =>
      `GOLD03DEC26${130000 + 100 * Math.floor(i / 2)}${i % 2 ? 'PE' : 'CE'},GOLD,MCX,03-DEC-26,${130000 + 100 * Math.floor(i / 2)}.0,1,${i % 2 ? 'PE' : 'CE'},1`,
  )
  const futures = ['03-DEC-26', '05-JAN-27', '05-FEB-27'].map(
    (e) => `GOLD${e.replaceAll('-', '')}FUT,GOLD,MCX,${e},0.0,1,FUT,1`,
  )
  const csv = `${['symbol,name,exchange,expiry,strike,lotsize,instrumenttype,tick_size', ...options, ...futures].join('\r\n')}\r\n`
  const { master, gets } = masterOver(createMemoryMasterDb(), now, { MCX: csv })
  const first = await readUniverse(master)
  expect(gets).toEqual(['NFO', 'MCX'])
  if (first.kind !== 'ready') throw new Error(`no universe: ${first.kind}`)
  expect(first.universe.pairs.map((p) => p.id)).toEqual([
    'MCX:GOLD:near-next',
    'MCX:GOLD:near-third',
  ])
  expect([first.master, first.fetched]).toEqual(['today', 'downloaded'])
  // the next open finds today's stored (and NFO's next try waits its 15 minutes)
  const again = await readUniverse(master)
  expect(gets).toEqual(['NFO', 'MCX'])
  if (again.kind !== 'ready') throw new Error(`no universe: ${again.kind}`)
  expect([again.master, again.fetched]).toEqual(['today', 'cached'])
})

/**
 * The app's symbol master over `db`; `gets` lists what it tried. A download answers `csv`'s text
 * for its exchange, and fails for every other.
 */
function masterOver(
  db: ReturnType<typeof createMemoryMasterDb>,
  now: number,
  csv: Readonly<Record<string, string>> = {},
) {
  const gets: string[] = []
  expectLog('warn', / WARN \[master\] \w+: the instruments CSV was not stored/)
  const master = createSymbolMaster({
    api: {
      get: async (_id, q, schema) => {
        gets.push(String(q.exchange))
        const text = csv[String(q.exchange)]
        if (text === undefined) throw new Error('offline')
        return schema.parse(text)
      },
    },
    db: Promise.resolve(db),
    pid: 'p1',
    now: () => now,
  })
  return { master, gets }
}

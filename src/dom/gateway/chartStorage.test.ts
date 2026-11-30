import { profileStorage } from '~/core/config/storage'
import type { DomStorageMsg } from '~/dom/bridge/protocol'
import { WIDGET_KEYS } from '../../../test/fixtures/chartKeys'
import { memoryKV } from '../../../test/helpers/memoryKV'
import {
  chartRecordStorable,
  chartStoreName,
  createChartStorageHandler,
  createGatedChartStorage,
  readChartRecords,
  resetChartStorage,
  writeChartRecords,
} from './chartStorage'
import { MAX_DOM_VALUE, removeDomRecords } from './domStorage'

const DRAW = 'oac-widget:chart:drawings:NSE:INFY'
type StorageOp = DomStorageMsg extends infer M
  ? M extends unknown
    ? Omit<M, 'v' | 'kind'>
    : never
  : never
const msg = (m: StorageOp) => ({ v: 1, kind: 'storage', ...m }) as DomStorageMsg

test("the widget's own keys (as the chart page's test sees it write them) land in their areas", () => {
  expect(chartStoreName(WIDGET_KEYS.drawings)).toBe('chartDrawings:NSE:INFY')
  expect(chartStoreName(WIDGET_KEYS.state)).toBe(`chartPrefs:${WIDGET_KEYS.state}`)
  expect(chartRecordStorable('drawings', WIDGET_KEYS.drawings)).toBe(true)
  expect(chartRecordStorable('prefs', WIDGET_KEYS.state)).toBe(true)
})

test('chartStoreName splits drawings by instrument from everything else', () => {
  expect(chartStoreName(DRAW)).toBe('chartDrawings:NSE:INFY')
  expect(chartStoreName('oac-widget:chart:state')).toBe('chartPrefs:oac-widget:chart:state')
})

test('drawings are kept per profile and instrument', async () => {
  const kv = memoryKV()
  const h1 = createChartStorageHandler(profileStorage(kv, 'p1'))
  const h2 = createChartStorageHandler(profileStorage(kv, 'p2'))
  expect(await h1(msg({ op: 'set', key: DRAW, value: '[1]' }))).toEqual({ status: 204, body: null })
  expect(kv.data.get('oa.p1.chartDrawings:NSE:INFY')).toBe(JSON.stringify({ k: DRAW, v: '[1]' }))
  expect(await h1(msg({ op: 'get', key: DRAW }))).toEqual({ status: 200, body: '[1]' })
  expect(await h1(msg({ op: 'get', key: 'oac-widget:chart:drawings:NSE:TCS' }))).toEqual({
    status: 200,
    body: null,
  })
  expect(await h2(msg({ op: 'get', key: DRAW }))).toEqual({ status: 200, body: null })
  expect(await h2(msg({ op: 'entries', prefix: 'oac-widget:' }))).toEqual({ status: 200, body: [] })
  await h1(msg({ op: 'remove', key: DRAW }))
  expect(kv.data.size).toBe(0)
})

test('entries returns full widget keys under the prefix', async () => {
  const h = createChartStorageHandler(profileStorage(memoryKV(), 'p1'))
  await h(msg({ op: 'set', key: DRAW, value: 'a' }))
  await h(msg({ op: 'set', key: 'oac-widget:chart:drawings:NSE:TCS', value: 'b' }))
  await h(msg({ op: 'set', key: 'oac-widget:chart:state', value: 'c' }))
  const r = await h(msg({ op: 'entries', prefix: 'oac-widget:chart:drawings:' }))
  expect(r.status).toBe(200)
  expect(r.body).toEqual([
    [DRAW, 'a'],
    ['oac-widget:chart:drawings:NSE:TCS', 'b'],
  ])
})

test('a key outside the widget prefix is refused with 403', async () => {
  const kv = memoryKV()
  const h = createChartStorageHandler(profileStorage(kv, 'p1'))
  expect((await h(msg({ op: 'set', key: 'other', value: 'x' }))).status).toBe(403)
  expect(kv.data.size).toBe(0)
})

test('a value over 1,000,000 characters is refused with 413 and nothing is stored', async () => {
  const kv = memoryKV()
  const h = createChartStorageHandler(profileStorage(kv, 'p1'))
  const r = await h(msg({ op: 'set', key: DRAW, value: 'x'.repeat(MAX_DOM_VALUE + 1) }))
  expect(r.status).toBe(413)
  expect(kv.data.size).toBe(0)
  expect((await h(msg({ op: 'set', key: DRAW, value: 'x'.repeat(MAX_DOM_VALUE) }))).status).toBe(
    204,
  )
})

test('writes to one name land in the order sent', async () => {
  const kv = memoryKV()
  const base = memoryKV()
  // The first write is slow: it must still land before the second.
  const slow = {
    ...base,
    async set(key: string, value: string) {
      if (value.includes('"v":"first"')) await new Promise((r) => setTimeout(r, 20))
      await kv.set(key, value)
    },
    get: kv.get,
    del: kv.del,
    keys: kv.keys,
  }
  const h = createChartStorageHandler(profileStorage(slow, 'p1'))
  await Promise.all([
    h(msg({ op: 'set', key: DRAW, value: 'first' })),
    h(msg({ op: 'set', key: DRAW, value: 'second' })),
  ])
  expect(await h(msg({ op: 'get', key: DRAW }))).toEqual({ status: 200, body: 'second' })
})

test('a record write that fails does not block the next one', async () => {
  let fail = true
  const kv = memoryKV()
  const flaky = {
    ...kv,
    async set(key: string, value: string) {
      if (fail) {
        fail = false
        throw new Error('disk')
      }
      await kv.set(key, value)
    },
  }
  const h = createChartStorageHandler(profileStorage(flaky, 'p1'))
  await expect(h(msg({ op: 'set', key: DRAW, value: 'a' }))).rejects.toThrow('disk')
  expect((await h(msg({ op: 'set', key: DRAW, value: 'b' }))).status).toBe(204)
})

test('readChartRecords and writeChartRecords round-trip; same key replaced, the rest kept', async () => {
  const s = profileStorage(memoryKV(), 'p1')
  const h = createChartStorageHandler(s)
  await h(msg({ op: 'set', key: DRAW, value: 'old' }))
  await h(msg({ op: 'set', key: 'oac-widget:chart:drawings:NSE:TCS', value: 'keep' }))
  const n = await writeChartRecords(s, {
    drawings: [{ k: DRAW, v: 'new' }],
    prefs: [
      { k: 'oac-widget:chart:state', v: 's' },
      { k: `${DRAW}x`, v: 'wrong section' },
    ],
  })
  expect(n).toBe(2)
  const r = await readChartRecords(s)
  expect(r.drawings).toEqual([
    { k: DRAW, v: 'new' },
    { k: 'oac-widget:chart:drawings:NSE:TCS', v: 'keep' },
  ])
  expect(r.prefs).toEqual([{ k: 'oac-widget:chart:state', v: 's' }])
})

test('a set that would take the stored records past the total budget is refused with 413', async () => {
  const kv = memoryKV()
  const h = createChartStorageHandler(profileStorage(kv, 'p1'))
  const big = 'x'.repeat(MAX_DOM_VALUE)
  expect((await h(msg({ op: 'set', key: DRAW, value: big }))).status).toBe(204)
  expect((await h(msg({ op: 'set', key: 'oac-widget:a', value: big }))).status).toBe(413)
  // Replacing a record counts only its new size; a small one still fits.
  expect((await h(msg({ op: 'set', key: DRAW, value: big }))).status).toBe(204)
  expect((await h(msg({ op: 'set', key: 'oac-widget:b', value: 'y' }))).status).toBe(204)
  // Bytes, not characters: 200,000 Hindi characters are 600,000 bytes.
  expect(
    (await h(msg({ op: 'set', key: 'oac-widget:c', value: 'न'.repeat(200_000) }))).status,
  ).toBe(413)
})

test('a section holds at most 2,000 records', async () => {
  const h = createChartStorageHandler(profileStorage(memoryKV(), 'p1'))
  for (let i = 0; i < 2000; i++) {
    await h(msg({ op: 'set', key: `oac-widget:chart:drawings:NSE:S${i}`, value: '1' }))
  }
  expect(
    (await h(msg({ op: 'set', key: 'oac-widget:chart:drawings:NSE:X', value: '1' }))).status,
  ).toBe(413)
  expect(
    (await h(msg({ op: 'set', key: 'oac-widget:chart:drawings:NSE:S5', value: '2' }))).status,
  ).toBe(204)
})

test('entries reads the records in one getMany when the store has it, else one by one', async () => {
  const seed = {
    'oa.p1.chartDrawings:NSE:INFY': JSON.stringify({ k: DRAW, v: 'a' }),
    'oa.p1.chartDrawings:NSE:TCS': JSON.stringify({
      k: 'oac-widget:chart:drawings:NSE:TCS',
      v: 'b',
    }),
  }
  const plain = memoryKV(seed)
  const gets = jest.spyOn(plain, 'get')
  const r1 = await createChartStorageHandler(profileStorage(plain, 'p1'))(
    msg({ op: 'entries', prefix: 'oac-widget:chart:drawings:' }),
  )
  expect(gets).toHaveBeenCalledTimes(2)

  const multi = memoryKV(seed)
  const getMany = jest.fn(async (keys: string[]) => keys.map((k) => multi.data.get(k) ?? null))
  const getOne = jest.spyOn(multi, 'get')
  const r2 = await createChartStorageHandler(profileStorage({ ...multi, getMany }, 'p1'))(
    msg({ op: 'entries', prefix: 'oac-widget:chart:drawings:' }),
  )
  expect(getMany).toHaveBeenCalledTimes(1)
  expect(getOne).not.toHaveBeenCalled()
  expect(r2).toEqual(r1)
  expect(r2.body).toEqual([
    [DRAW, 'a'],
    ['oac-widget:chart:drawings:NSE:TCS', 'b'],
  ])
})

describe('chart sync: the epoch gate (design 10.2)', () => {
  test('every message of a page posted under an older epoch is refused, and nothing is stored', async () => {
    const kv = memoryKV()
    let epoch = 3
    const gate = createGatedChartStorage(profileStorage(kv, 'p1'), () => epoch)
    const page = gate.handler(3)
    expect((await page(msg({ op: 'set', key: DRAW, value: 'mine' }))).status).toBe(204)
    epoch = 4
    // the write-behind of the page being replaced, flushed on pagehide
    expect(await page(msg({ op: 'set', key: DRAW, value: 'stale' }))).toEqual({
      status: 403,
      body: null,
    })
    expect(await page(msg({ op: 'remove', key: DRAW }))).toEqual({ status: 403, body: null })
    expect((await page(msg({ op: 'entries', prefix: 'oac-widget:' }))).status).toBe(403)
    expect((await page(msg({ op: 'get', key: DRAW }))).status).toBe(403)
    expect(JSON.parse(kv.data.get('oa.p1.chartDrawings:NSE:INFY') ?? '{}').v).toBe('mine')
    // the page posted under the new epoch is today's handler
    const next = gate.handler(4)
    expect(await next(msg({ op: 'get', key: DRAW }))).toEqual({ status: 200, body: 'mine' })
    // and so is the ungated one, whatever the epoch
    expect(await gate.ungated(msg({ op: 'get', key: DRAW }))).toEqual({ status: 200, body: 'mine' })
  })

  test('settled() waits for what was admitted before a bump, so a reset is not raced', async () => {
    const kv = memoryKV()
    let release = () => {}
    const slow = {
      ...kv,
      async set(key: string, value: string) {
        await new Promise<void>((r) => {
          release = r
        })
        await kv.set(key, value)
      },
    }
    let epoch = 1
    const gate = createGatedChartStorage(profileStorage(slow, 'p1'), () => epoch)
    const write = gate.handler(1)(msg({ op: 'set', key: DRAW, value: 'in flight' }))
    await new Promise((r) => setTimeout(r, 0))
    epoch = 2
    let settled = false
    const done = gate.settled().then(() => {
      settled = true
    })
    await new Promise((r) => setTimeout(r, 0))
    expect(settled).toBe(false)
    release()
    await write
    await done
    expect(settled).toBe(true)
    await expect(gate.settled()).resolves.toBeUndefined()
  })

  test('while a reset holds the gate, the new epoch waits for its end and the old one is refused', async () => {
    const kv = memoryKV()
    const s = profileStorage(kv, 'p1')
    let epoch = 1
    const gate = createGatedChartStorage(s, () => epoch)
    expect((await gate.handler(1)(msg({ op: 'set', key: DRAW, value: 'phone' }))).status).toBe(204)
    epoch = 2
    const release = gate.hold()
    const order: string[] = []
    const read = gate
      .handler(2)(msg({ op: 'get', key: DRAW }))
      .then((r) => {
        order.push('read')
        return r
      })
    const held = gate.held().then(() => order.push('held'))
    expect(await gate.handler(1)(msg({ op: 'get', key: DRAW }))).toEqual({
      status: 403,
      body: null,
    })
    // what the reset does under the hold is never seen half done
    await new Promise((r) => setTimeout(r, 0))
    expect(order).toEqual([])
    await s.del('chartDrawings:NSE:INFY')
    await new Promise((r) => setTimeout(r, 0))
    expect(order).toEqual([])
    await writeChartRecords(s, { drawings: [{ k: DRAW, v: 'web' }], prefs: [] })
    release()
    expect(await read).toEqual({ status: 200, body: 'web' })
    await held
    expect(order.sort()).toEqual(['held', 'read'])
    // released: today's handler again, and nothing to wait for
    expect(await gate.handler(2)(msg({ op: 'get', key: DRAW }))).toEqual({
      status: 200,
      body: 'web',
    })
    await expect(gate.held()).resolves.toBeUndefined()
  })

  test('a held message whose epoch moved on while it waited is refused', async () => {
    let epoch = 2
    const gate = createGatedChartStorage(profileStorage(memoryKV(), 'p1'), () => epoch)
    const release = gate.hold()
    const write = gate.handler(2)(msg({ op: 'set', key: DRAW, value: 'late' }))
    epoch = 3
    release()
    expect(await write).toEqual({ status: 403, body: null })
  })
})

describe('chart sync: the reset (design 10.1)', () => {
  const KEYMAP = 'oac-widget:chart:keymap'
  const RAIL = 'oac-widget:chart:rail'
  const TEMPLATES = 'oac-widget:chart:drawing-templates'
  const MARKER = 'oac-widget:oa-mobile:settings-epoch'

  test('drawings, state and timeframes go; keymap, rail, templates and the settings marker stay', async () => {
    const kv = memoryKV()
    const s = profileStorage(kv, 'p1')
    const h = createChartStorageHandler(s)
    for (const [key, value] of [
      [DRAW, 'phone drawing'],
      ['oac-widget:chart:drawings:NSE:TCS', 'another'],
      [WIDGET_KEYS.state, 'phone state'],
      [WIDGET_KEYS.timeframes, 'phone favourites'],
      [KEYMAP, 'k'],
      [RAIL, 'r'],
      [TEMPLATES, 't'],
      [MARKER, '3'],
    ] as const) {
      expect((await h(msg({ op: 'set', key, value }))).status).toBe(204)
    }
    const n = await resetChartStorage(s, {
      drawings: [{ k: 'oac-widget:chart:drawings:NSE_INDEX:NIFTY', v: 'web drawing' }],
      prefs: [
        { k: WIDGET_KEYS.state, v: 'web state' },
        { k: WIDGET_KEYS.timeframes, v: 'web favourites' },
      ],
    })
    expect(n).toBe(3)
    const r = await readChartRecords(s)
    expect(r.drawings).toEqual([
      { k: 'oac-widget:chart:drawings:NSE_INDEX:NIFTY', v: 'web drawing' },
    ])
    expect(Object.fromEntries(r.prefs.map((x) => [x.k, x.v]))).toEqual({
      [WIDGET_KEYS.state]: 'web state',
      [WIDGET_KEYS.timeframes]: 'web favourites',
      [KEYMAP]: 'k',
      [RAIL]: 'r',
      [TEMPLATES]: 't',
      [MARKER]: '3',
    })
  })

  test('a projection without state or favourites leaves the widget its defaults', async () => {
    const s = profileStorage(memoryKV(), 'p1')
    const h = createChartStorageHandler(s)
    await h(msg({ op: 'set', key: WIDGET_KEYS.state, value: 'phone state' }))
    await h(msg({ op: 'set', key: WIDGET_KEYS.timeframes, value: 'phone favourites' }))
    await resetChartStorage(s, { drawings: [], prefs: [] })
    expect(await readChartRecords(s)).toEqual({ drawings: [], prefs: [] })
  })

  test('removeDomRecords deletes one area only', async () => {
    const kv = memoryKV()
    const s = profileStorage(kv, 'p1')
    const h = createChartStorageHandler(s)
    await h(msg({ op: 'set', key: DRAW, value: 'a' }))
    await h(msg({ op: 'set', key: WIDGET_KEYS.state, value: 'b' }))
    await kv.set('oa.p2.chartDrawings:NSE:INFY', JSON.stringify({ k: DRAW, v: 'other profile' }))
    expect(await removeDomRecords(s, 'chartDrawings:')).toBe(1)
    expect([...kv.data.keys()].sort()).toEqual([
      'oa.p1.chartPrefs:oac-widget:chart:state',
      'oa.p2.chartDrawings:NSE:INFY',
    ])
  })
})

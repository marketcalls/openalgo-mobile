// The module cache (chart sync design 7.3): fetched by hash four at a time, verified on write and
// on every read, bounded, and pruned to what the manifest lists.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { MODULE_MAX_BYTES, MODULES_MAX_BYTES } from './contract'
import { createModuleCache, type ModuleListing } from './modules'
import { nodeSha256, testFiles } from './testFiles'

const DIR = 'chart-sync/p0123456789ab/modules'
const FIXTURE = path.join(__dirname, '../../../test/fixtures/chartSync/modules')
const VWAP = readFileSync(path.join(FIXTURE, 'vwap_bands.js'), 'utf8')
const RSI = readFileSync(path.join(FIXTURE, 'rsi_div.oscript'), 'utf8')
const VWAP_SHA = '1703d8b7439d03fa214d81899c1a95ddea591bbeee6d72d9c7c61400e6163473'
const RSI_SHA = '9d4bbd0bd662f403e86258a93bc1957879c9334de57192f88202948f62185f31'

const listing = (kind: ModuleListing['kind'], file: string, text: string, sha: string) => ({
  kind,
  file,
  sha256: sha,
  bytes: Buffer.byteLength(text),
})
const FIXTURE_LIST: ModuleListing[] = [
  listing('indicator', 'vwap_bands.js', VWAP, VWAP_SHA),
  listing('openscript', 'rsi_div.oscript', RSI, RSI_SHA),
]

function setup(served: Record<string, string> = { [VWAP_SHA]: VWAP, [RSI_SHA]: RSI }) {
  const files = testFiles()
  let inFlight = 0
  let most = 0
  const asked: string[] = []
  const gates: (() => void)[] = []
  let hold = false
  const fetchModule = jest.fn(async (sha: string) => {
    asked.push(sha)
    inFlight++
    most = Math.max(most, inFlight)
    if (hold) await new Promise<void>((r) => gates.push(r))
    inFlight--
    return served[sha] ?? null
  })
  const cache = createModuleCache({ files, dir: DIR, fetchModule })
  return {
    files,
    cache,
    fetchModule,
    asked,
    most: () => most,
    hold(on: boolean) {
      hold = on
    },
    release() {
      for (const g of gates.splice(0)) g()
    },
  }
}

test("the fixture's two modules are fetched once, verified, and kept under the cache root", async () => {
  const s = setup()
  expect(await s.cache.sync(FIXTURE_LIST, new Set())).toEqual([])
  expect(s.files.data.get(`cache/${DIR}/${VWAP_SHA}`)).toBe(VWAP)
  expect(s.files.data.get(`cache/${DIR}/${RSI_SHA}`)).toBe(RSI)
  expect(await nodeSha256(VWAP)).toBe(VWAP_SHA)
  // already cached and intact: not fetched again
  expect(await s.cache.sync(FIXTURE_LIST, new Set())).toEqual([])
  expect(s.fetchModule).toHaveBeenCalledTimes(2)
  expect(await s.cache.read(VWAP_SHA)).toBe(VWAP)
})

test('bytes that do not hash to the name asked for are discarded and reported not_verified', async () => {
  const s = setup({ [VWAP_SHA]: `${VWAP}// tampered`, [RSI_SHA]: RSI })
  expect(await s.cache.sync(FIXTURE_LIST, new Set())).toEqual([
    { file: 'vwap_bands.js', reason: 'not_verified' },
  ])
  expect(s.files.data.has(`cache/${DIR}/${VWAP_SHA}`)).toBe(false)
  expect(await s.cache.read(VWAP_SHA)).toBeNull()
  expect(await s.cache.read(RSI_SHA)).toBe(RSI)
})

test('a 404 or no answer skips that hash (not_verified) and not the others', async () => {
  const s = setup({ [RSI_SHA]: RSI })
  expect(await s.cache.sync(FIXTURE_LIST, new Set())).toEqual([
    { file: 'vwap_bands.js', reason: 'not_verified' },
  ])
  expect(await s.cache.read(RSI_SHA)).toBe(RSI)
  s.fetchModule.mockRejectedValueOnce(new Error('no reply'))
  const t = setup()
  t.fetchModule.mockRejectedValueOnce(new Error('no reply'))
  expect(await t.cache.sync(FIXTURE_LIST, new Set())).toHaveLength(1)
  expect(await t.cache.read(RSI_SHA)).toBe(RSI)
})

test('a cached file changed on disk is refused on read, deleted, and fetched again', async () => {
  const s = setup()
  await s.cache.sync(FIXTURE_LIST, new Set())
  s.files.data.set(`cache/${DIR}/${VWAP_SHA}`, `${VWAP}\nfetch('https://evil')`)
  expect(await s.cache.read(VWAP_SHA)).toBeNull()
  expect(s.files.data.has(`cache/${DIR}/${VWAP_SHA}`)).toBe(false)
  expect(await s.cache.sync(FIXTURE_LIST, new Set())).toEqual([])
  expect(s.fetchModule).toHaveBeenCalledTimes(3)
  expect(await s.cache.read(VWAP_SHA)).toBe(VWAP)
  // a name that is not a hash is never read
  expect(await s.cache.read('../state.json')).toBeNull()
})

test('hashes the manifest no longer lists are deleted, but for the ones kept for the applied setup', async () => {
  const s = setup()
  await s.cache.sync(FIXTURE_LIST, new Set())
  const old = 'c'.repeat(64)
  await s.files.write('cache', `${DIR}/${old}`, 'kept for the chart on screen')
  await s.files.write('cache', `${DIR}/${'d'.repeat(64)}`, 'stale')
  await s.files.write('cache', `${DIR}/notes.txt`, 'not a module')
  await s.cache.sync([FIXTURE_LIST[1] as ModuleListing], new Set([old]))
  expect((await s.files.list('cache', DIR)).sort()).toEqual([old, RSI_SHA].sort())
})

test('four downloads at a time', async () => {
  const texts = Array.from({ length: 10 }, (_, i) => `export default ${i}`)
  const shas = await Promise.all(texts.map(nodeSha256))
  const s = setup(Object.fromEntries(shas.map((h, i) => [h, texts[i] as string])))
  s.hold(true)
  const list = shas.map((h, i) => listing('indicator', `m${i}.js`, texts[i] as string, h))
  const done = s.cache.sync(list, new Set())
  for (let i = 0; i < 20; i++) {
    await Promise.resolve()
    s.release()
    await new Promise((r) => setImmediate(r))
  }
  expect(await done).toEqual([])
  expect(s.most()).toBe(4)
  expect(s.asked).toHaveLength(10)
})

test('at most 256 KiB a module and 4 MiB in all; past either, not fetched', async () => {
  const s = setup()
  const big = listing('indicator', 'big.js', 'x', 'e'.repeat(64))
  big.bytes = MODULE_MAX_BYTES + 1
  const fill = Array.from({ length: 16 }, (_, i) => ({
    kind: 'openscript' as const,
    file: `f${i}.oscript`,
    sha256: String(i).padStart(64, 'f'),
    bytes: MODULE_MAX_BYTES,
  }))
  const over = { ...listing('indicator', 'over.js', 'x', '1'.repeat(64)), bytes: 1 }
  const skipped = await s.cache.sync([big, ...fill, over], new Set())
  expect(skipped).toContainEqual({ file: 'big.js', reason: 'not_verified' })
  // 16 x 256 KiB is the whole 4 MiB: the one after it does not fit
  expect(16 * MODULE_MAX_BYTES).toBe(MODULES_MAX_BYTES)
  expect(skipped).toContainEqual({ file: 'over.js', reason: 'not_verified' })
  expect(s.asked).not.toContain('e'.repeat(64))
  expect(s.asked).not.toContain('1'.repeat(64))
  // a module that arrives larger than the limit is refused even if it hashes right
  const huge = 'y'.repeat(MODULE_MAX_BYTES + 1)
  const hugeSha = await nodeSha256(huge)
  const t = setup({ [hugeSha]: huge })
  expect(
    await t.cache.sync(
      [{ kind: 'indicator', file: 'h.js', sha256: hugeSha, bytes: 10 }],
      new Set(),
    ),
  ).toEqual([{ file: 'h.js', reason: 'not_verified' }])
  expect(await t.cache.read(hugeSha)).toBeNull()
})

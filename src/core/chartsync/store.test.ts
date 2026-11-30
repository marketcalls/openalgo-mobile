// The local copy (chart sync design 7.2, 7.4): the document file, its record, the origin it was
// fetched from, the copy from before sync, and what sign-out deletes.
import { profileStorage } from '~/core/config/storage'
import { memoryKV } from '../../../test/helpers/memoryKV'
import { type ChartSyncRecord, createChartSyncStore, freshRecord } from './store'
import { testFiles } from './testFiles'

const PID = 'p0123456789ab'
const ORIGIN = 'https://algo.example.com'
const DOC = { format: 'openalgo.chart-setup', version: 1, revision: 3 }

function setup() {
  const kv = memoryKV()
  const storage = profileStorage(kv, PID)
  const files = testFiles()
  const store = createChartSyncStore({ storage, files, pid: PID })
  return { kv, storage, files, store }
}

const copied = (r: ChartSyncRecord): ChartSyncRecord => ({
  ...r,
  etag: '"cs1-1"',
  storeId: '7f3a9c01b2d4e6f8',
  revision: 3,
  savedAt: '2026-11-28T11:12:40Z',
  fetchedAt: 1000,
})

test('a profile that never synced has the fresh record: epoch 0, no copy, nothing applied', async () => {
  const { store, kv } = setup()
  expect(await store.load(ORIGIN)).toEqual(freshRecord(ORIGIN))
  expect(freshRecord(ORIGIN)).toMatchObject({ epoch: 0, etag: null, applied: null, revision: null })
  // loading stores nothing
  expect(kv.data.size).toBe(0)
})

test('the document is a file per profile, written before its record', async () => {
  const { store, files, kv } = setup()
  const order: string[] = []
  const write = files.write
  files.write = async (root, path, text) => {
    order.push(`file ${root}/${path}`)
    return write(root, path, text)
  }
  const set = kv.set
  kv.set = async (k, v) => {
    order.push(`record ${k}`)
    return set(k, v)
  }
  const r = copied(await store.load(ORIGIN))
  await store.writeCopy(JSON.stringify(DOC), r)
  expect(order).toEqual([
    `file document/chart-sync/${PID}/state.json`,
    `record oa.${PID}.chartSync`,
  ])
  expect(await store.readCopy()).toEqual(DOC)
  expect(await store.load(ORIGIN)).toEqual(r)
})

test('a failed file write leaves the record as it was', async () => {
  const { store, files } = setup()
  const before = await store.load(ORIGIN)
  await store.save({ ...before, epoch: 4 })
  files.write = async () => {
    throw new Error('disk full')
  }
  await expect(store.writeCopy(JSON.stringify(DOC), copied(before))).rejects.toThrow('disk full')
  expect(await store.load(ORIGIN)).toMatchObject({ epoch: 4, etag: null })
})

test("a record of another origin (a server move) is discarded with the profile's files", async () => {
  const { store, files, kv } = setup()
  const r = copied(await store.load(ORIGIN))
  await store.writeCopy(JSON.stringify(DOC), { ...r, epoch: 7 })
  await files.write('cache', `chart-sync/${PID}/modules/${'a'.repeat(64)}`, 'x')
  const before = { drawings: [], prefs: [{ k: 'oac-widget:chart:state', v: '{}' }] }
  await store.writeBeforeSync(before)
  const moved = await store.load('https://other.example.com')
  expect(moved).toEqual(freshRecord('https://other.example.com'))
  // the chart's records (user content) stay through a move, and so does their copy from before
  // any sync: the next first apply must not take the old server's setup for it
  expect([...files.data.keys()]).toEqual([`document/chart-sync/${PID}/before-sync.json`])
  expect(kv.data.has(`oa.${PID}.chartSync`)).toBe(false)
  expect(await store.readCopy()).toBeNull()
  expect(await store.readBeforeSync()).toEqual(before)
})

test('a record an earlier build wrote with the gone API key offer field loads as it was, the field dropped', async () => {
  const { store, kv } = setup()
  const r = { ...copied(await store.load(ORIGIN)), epoch: 5 }
  kv.data.set(`oa.${PID}.chartSync`, JSON.stringify({ ...r, offerDismissedAt: 1234 }))
  const loaded = await store.load(ORIGIN)
  expect(loaded).toEqual(r)
  expect(loaded).not.toHaveProperty('offerDismissedAt')
  // the next save writes the record without it
  await store.save(loaded)
  expect(JSON.parse(kv.data.get(`oa.${PID}.chartSync`) ?? '{}')).not.toHaveProperty(
    'offerDismissedAt',
  )
})

test('an unreadable record or document counts as none', async () => {
  const { store, kv, files } = setup()
  kv.data.set(`oa.${PID}.chartSync`, '{"v":1,"epoch":"x"}')
  expect(await store.load(ORIGIN)).toEqual(freshRecord(ORIGIN))
  await files.write('document', `chart-sync/${PID}/state.json`, '{not json')
  expect(await store.readCopy()).toBeNull()
})

test('the copy from before sync is one file, read back as the backup takes it', async () => {
  const { store, files } = setup()
  expect(await store.readBeforeSync()).toBeNull()
  const copy = {
    drawings: [{ k: 'oac-widget:chart:drawings:NSE:INFY', v: '{"version":2,"drawings":[]}' }],
    prefs: [{ k: 'oac-widget:chart:state', v: '{"version":1}' }],
  }
  await store.writeBeforeSync(copy)
  expect(files.data.has(`document/chart-sync/${PID}/before-sync.json`)).toBe(true)
  expect(await store.readBeforeSync()).toEqual(copy)
  await files.write('document', `chart-sync/${PID}/before-sync.json`, '{"drawings":3}')
  expect(await store.readBeforeSync()).toBeNull()
})

test('the copy from before sync is never replaced: the first one is the only one', async () => {
  const { store, files } = setup()
  const mine = { drawings: [], prefs: [{ k: 'oac-widget:chart:state', v: '{"mine":true}' }] }
  await store.writeBeforeSync(mine)
  await store.writeBeforeSync({ drawings: [], prefs: [{ k: 'oac-widget:chart:state', v: 'web' }] })
  expect(await store.readBeforeSync()).toEqual(mine)
  // one this build cannot read is still not replaced
  await files.write('document', `chart-sync/${PID}/before-sync.json`, '{"drawings":3}')
  await store.writeBeforeSync(mine)
  expect(files.data.get(`document/chart-sync/${PID}/before-sync.json`)).toBe('{"drawings":3}')
})

test('forget deletes both folders and the record, and only this profile', async () => {
  const { store, files, kv } = setup()
  await store.writeCopy(JSON.stringify(DOC), copied(await store.load(ORIGIN)))
  await files.write('cache', `chart-sync/${PID}/modules/${'b'.repeat(64)}`, 'x')
  await files.write('cache', 'chart-sync/pother/modules/x', 'y')
  await files.write('document', 'chart-sync/pother/state.json', '{}')
  await store.writeBeforeSync({ drawings: [], prefs: [{ k: 'oac-widget:chart:state', v: '{}' }] })
  await store.forget()
  expect([...files.data.keys()].sort()).toEqual([
    'cache/chart-sync/pother/modules/x',
    'document/chart-sync/pother/state.json',
  ])
  expect(kv.data.has(`oa.${PID}.chartSync`)).toBe(false)
})

test('a sign-out that keeps the content keeps the copy from before sync, and nothing else', async () => {
  const { store, files, kv } = setup()
  await store.writeCopy(JSON.stringify(DOC), copied(await store.load(ORIGIN)))
  await files.write('cache', `chart-sync/${PID}/modules/${'b'.repeat(64)}`, 'x')
  const before = { drawings: [], prefs: [{ k: 'oac-widget:chart:state', v: '{}' }] }
  await store.writeBeforeSync(before)
  await store.forget({ keepBeforeSync: true })
  expect([...files.data.keys()]).toEqual([`document/chart-sync/${PID}/before-sync.json`])
  expect(kv.data.has(`oa.${PID}.chartSync`)).toBe(false)
  expect(await store.readBeforeSync()).toEqual(before)
})

test('the module folder is under the cache root, per profile', () => {
  const { store } = setup()
  expect(store.modulesDir).toBe(`chart-sync/${PID}/modules`)
})

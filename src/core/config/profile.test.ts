import { memoryKV } from '../../../test/helpers/memoryKV'
import { createProfileRepo, newProfileId, profileProduct, type ServerProfile } from './profile'

const base: ServerProfile = {
  id: 'p1',
  restOrigin: 'https://algo.example.com',
  wsUrl: 'wss://algo.example.com/ws',
  feedMode: 'live',
  httpWarningAcked: false,
  serverVersion: '2.0.3.5',
  broker: 'zerodha',
  createdAt: 1,
  lastFeedRetryAt: null,
}

test('newProfileId is p plus 12 hex characters', () => {
  expect(newProfileId('123e4567-e89b-42d3-a456-426614174000')).toMatch(/^p[0-9a-f]{12}$/)
  expect(newProfileId('123E4567-E89B-42D3-A456-426614174000')).toBe('p123e4567e89b')
})

test('load is null before anything is saved', async () => {
  expect(await createProfileRepo(memoryKV()).load()).toBeNull()
})

test('save then load round-trips through oa.profiles.v1', async () => {
  const kv = memoryKV()
  const repo = createProfileRepo(kv)
  await repo.save(base)
  expect(await repo.load()).toEqual(base)
  expect(JSON.parse(kv.data.get('oa.profiles.v1') ?? '')).toEqual({
    activeId: 'p1',
    profiles: [base],
  })
})

test('update patches the active profile and keeps its id', async () => {
  const repo = createProfileRepo(memoryKV())
  await repo.save(base)
  const next = await repo.update({ restOrigin: 'https://other.example.com' })
  expect(next).toMatchObject({ id: 'p1', restOrigin: 'https://other.example.com' })
  expect(await repo.load()).toEqual(next)
})

test('owner 2026-11-30: the server product is kept; a profile saved before it reads the version', async () => {
  const repo = createProfileRepo(memoryKV())
  const desktop: ServerProfile = { ...base, serverVersion: '1.0.11', serverProduct: 'desktop' }
  await repo.save(desktop)
  expect(await repo.load()).toEqual(desktop)
  expect(profileProduct(desktop)).toBe('desktop')
  // saved before products: none stored
  expect(profileProduct(base)).toBe('web')
  expect(profileProduct({ ...base, serverVersion: '1.0.10' })).toBe('desktop')
  expect(profileProduct({ ...base, serverVersion: null })).toBe('web')
  // one this build does not know is web, and the profile still loads
  const kv = memoryKV({
    'oa.profiles.v1': JSON.stringify({
      activeId: 'p1',
      profiles: [{ ...desktop, serverProduct: 'tv' }],
    }),
  })
  expect(await createProfileRepo(kv).load()).toEqual({ ...desktop, serverProduct: 'web' })
})

test('update with no active profile does nothing', async () => {
  const kv = memoryKV()
  expect(await createProfileRepo(kv).update({ broker: 'x' })).toBeNull()
  expect(kv.data.size).toBe(0)
})

test('unreadable stored data loads as no profile', async () => {
  expect(await createProfileRepo(memoryKV({ 'oa.profiles.v1': '{not json' })).load()).toBeNull()
  expect(
    await createProfileRepo(
      memoryKV({ 'oa.profiles.v1': '{"activeId":"p1","profiles":[{}]}' }),
    ).load(),
  ).toBeNull()
})

describe('the sign-in record (design 7.1)', () => {
  const auth = {
    deviceName: 'Pixel 8',
    deviceId: 'grant-1',
    scopes: ['read:market' as const, 'read:account' as const],
    endpoints: {
      origin: 'https://algo.example.com',
      authorization: 'https://algo.example.com/oauth/device/code',
      token: 'https://algo.example.com/oauth/device/token',
      revocation: 'https://algo.example.com/oauth/device/revoke',
      verification: 'https://algo.example.com/device',
      scopes: ['read:market' as const, 'read:account' as const],
      websocket: { url: 'wss://algo.example.com/ws', reachableFromNetwork: true },
    },
    signedInAt: 5,
  }

  test('a profile saved before its sign-in has none and still loads: not signed in', async () => {
    const repo = createProfileRepo(memoryKV())
    await repo.save(base)
    const loaded = await repo.load()
    expect(loaded?.auth).toBeUndefined()
    expect(loaded).toEqual(base)
  })

  test('a device profile round-trips; patching auth away leaves a profile not signed in', async () => {
    const kv = memoryKV()
    const repo = createProfileRepo(kv)
    await repo.save({ ...base, auth })
    expect((await repo.load())?.auth).toEqual(auth)
    await repo.update({ auth: undefined })
    expect((await repo.load())?.auth).toBeUndefined()
    expect(kv.data.get('oa.profiles.v1')).not.toContain('"auth"')
  })

  test("an earlier build's record with `method: 'device'` loads, the field dropped", async () => {
    const kv = memoryKV({
      'oa.profiles.v1': JSON.stringify({
        activeId: 'p1',
        profiles: [{ ...base, auth: { method: 'device', ...auth } }],
      }),
    })
    const loaded = await createProfileRepo(kv).load()
    expect(loaded?.auth).toEqual(auth)
    expect(loaded?.auth).not.toHaveProperty('method')
  })

  test('a record this app cannot read counts as absent and keeps the profile', async () => {
    const kv = memoryKV({
      'oa.profiles.v1': JSON.stringify({
        activeId: 'p1',
        profiles: [{ ...base, auth: { method: 'passkey' } }],
      }),
    })
    const loaded = await createProfileRepo(kv).load()
    expect(loaded?.restOrigin).toBe(base.restOrigin)
    expect(loaded?.auth).toBeUndefined()
  })
})

describe("discovery's chart_sync block on the sign-in record (chart sync design 4.1)", () => {
  const O = 'https://algo.example.com'
  const chartSync = {
    version: 1,
    state: `${O}/chart-sync/api/state`,
    modules: `${O}/chart-sync/api/modules/`,
    instrument: `${O}/chart-sync/api/instrument`,
  }
  const endpoints = {
    origin: O,
    authorization: `${O}/oauth/device/code`,
    token: `${O}/oauth/device/token`,
    revocation: `${O}/oauth/device/revoke`,
    verification: `${O}/device`,
    scopes: ['read:market' as const, 'read:account' as const, 'read:charts' as const],
    websocket: { url: null, reachableFromNetwork: true },
  }
  const auth = (e: unknown) => ({
    deviceName: 'Pixel 8',
    deviceId: 'grant-1',
    scopes: ['read:market' as const, 'read:account' as const, 'read:charts' as const],
    endpoints: e,
    signedInAt: 5,
  })

  test('survives a save and a load, and so does a refused one (null)', async () => {
    const repo = createProfileRepo(memoryKV())
    await repo.save({ ...base, auth: auth({ ...endpoints, chartSync }) } as ServerProfile)
    expect((await repo.load())?.auth?.endpoints.chartSync).toEqual(chartSync)
    await repo.save({ ...base, auth: auth({ ...endpoints, chartSync: null }) } as ServerProfile)
    expect((await repo.load())?.auth?.endpoints.chartSync).toBeNull()
    await repo.save({ ...base, auth: auth(endpoints) } as ServerProfile)
    expect((await repo.load())?.auth?.endpoints.chartSync).toBeUndefined()
  })

  test('a block this app cannot read is none, and the sign-in record stays', async () => {
    const kv = memoryKV({
      'oa.profiles.v1': JSON.stringify({
        activeId: 'p1',
        profiles: [{ ...base, auth: auth({ ...endpoints, chartSync: { version: 'two' } }) }],
      }),
    })
    const loaded = await createProfileRepo(kv).load()
    expect(loaded?.auth?.deviceId).toBe('grant-1')
    expect(loaded?.auth?.endpoints.chartSync).toBeNull()
  })
})

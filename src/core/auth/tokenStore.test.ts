import type { SecureKV } from '~/core/credentials/keyStore'
import { fakeAccessToken, fakeRefreshToken } from '../../../test/helpers/fakeDeviceAuth'
import { memoryKV } from '../../../test/helpers/memoryKV'
import { createTokenStore, type StoredTokens } from './tokenStore'

const PID = 'p0123456789ab'
const pair = (access: string | null = fakeAccessToken()): StoredTokens => ({
  refresh: fakeRefreshToken(),
  access,
  expiresInS: 900,
  receivedAt: 1_000,
})

/** A secure store that records the order of its writes and deletes. */
function setup(fail: Partial<Record<'get' | 'set' | 'del', boolean>> = {}) {
  const ops: string[] = []
  const secureData = new Map<string, string>()
  const secure: SecureKV = {
    async get(k) {
      if (fail.get) throw new Error('keystore')
      return secureData.get(k) ?? null
    },
    async set(k, v) {
      ops.push(`secure.set ${k}`)
      if (fail.set) throw new Error('keystore')
      secureData.set(k, v)
    },
    async del(k) {
      ops.push(`secure.del ${k}`)
      if (fail.del) throw new Error('keystore')
      secureData.delete(k)
    },
  }
  const kv = memoryKV()
  const kvSet = kv.set.bind(kv)
  const kvDel = kv.del.bind(kv)
  kv.set = async (k, v) => {
    ops.push(`kv.set ${k}`)
    await kvSet(k, v)
  }
  kv.del = async (k) => {
    ops.push(`kv.del ${k}`)
    await kvDel(k)
  }
  return { store: createTokenStore(secure, kv, PID), secureData, kv, ops }
}

test('one secure item, the marker written last; the shape of design 7.1', async () => {
  const h = setup()
  const t = pair()
  await h.store.save(t)
  expect(h.ops).toEqual([`secure.set oa.${PID}.device`, `kv.set oa.${PID}.hasDevice`])
  expect(JSON.parse(h.secureData.get(`oa.${PID}.device`) ?? '')).toEqual({
    v: 1,
    refresh: t.refresh,
    access: t.access,
    accessExpiresInS: 900,
    accessReceivedAt: 1_000,
  })
  expect(await h.store.load()).toEqual(t)
  expect(await h.store.hasDevice()).toBe(true)
  // the marker is never the secret
  expect(h.kv.data.get(`oa.${PID}.hasDevice`)).toBe('1')
})

test('write (a rotation) touches the secure item only', async () => {
  const h = setup()
  await h.store.write(pair())
  expect(h.ops).toEqual([`secure.set oa.${PID}.device`])
  expect(await h.store.hasDevice()).toBe(false)
})

test('clear deletes the marker first, then the tokens', async () => {
  const h = setup()
  await h.store.save(pair())
  h.ops.length = 0
  await h.store.clear()
  expect(h.ops).toEqual([`kv.del oa.${PID}.hasDevice`, `secure.del oa.${PID}.device`])
  expect(await h.store.load()).toBeNull()
})

test('forget deletes both whatever fails, and rejects with the first failure', async () => {
  const h = setup({ del: true })
  await h.store.save(pair())
  await expect(h.store.forget()).rejects.toThrow('keystore')
  expect(await h.store.hasDevice()).toBe(false)
})

test('a value over 2,048 bytes keeps only the refresh token; a 1,200-character access token fits', async () => {
  const h = setup()
  const big = pair('x'.repeat(1_200))
  await h.store.save(big)
  expect((h.secureData.get(`oa.${PID}.device`) ?? '').length).toBeLessThan(2_048)
  expect(await h.store.load()).toEqual(big)

  const huge = pair('y'.repeat(2_100))
  await h.store.save(huge)
  const raw = h.secureData.get(`oa.${PID}.device`) ?? ''
  expect(raw.length).toBeLessThan(2_048)
  expect(raw).not.toContain('yyyy')
  expect(await h.store.load()).toEqual({
    refresh: huge.refresh,
    access: null,
    expiresInS: 0,
    receivedAt: 0,
  })
})

test('an unreadable item is no item; a failed read rejects', async () => {
  const h = setup()
  h.secureData.set(`oa.${PID}.device`, '{"v":2}')
  expect(await h.store.load()).toBeNull()
  h.secureData.set(`oa.${PID}.device`, 'not json')
  expect(await h.store.load()).toBeNull()
  await expect(setup({ get: true }).store.load()).rejects.toThrow('keystore')
})

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { asyncStorageKV } from '~/core/config/bindings'
import { PREFS_DEFAULTS, usePrefs } from '~/core/config/prefs'
import { LIVE_RISK_COPY, liveRiskNotice, liveRiskOpen, registerLiveRiskHost } from './liveRisk'

let unregister: (() => void) | null = null
beforeEach(() => {
  usePrefs.setState({ ...PREFS_DEFAULTS })
})
afterEach(() => {
  unregister?.()
  unregister = null
  jest.restoreAllMocks()
})

/** A host is mounted (the app shell's LiveRiskNoticeHost), and `ask` opens the notice. */
function hosted() {
  unregister = registerLiveRiskHost()
}
const open = () => liveRiskOpen.getState().open

test('the notice, word for word (owner decision 2026-11-28)', () => {
  expect(LIVE_RISK_COPY).toEqual({
    title: 'Live order',
    body: 'This order goes to your broker and uses real money. Most individual traders in equity F&O lose money (SEBI studies). Only trade what you can afford to lose.',
    ack: 'I understand',
    cancel: 'Cancel',
  })
})

test('shown once: "I understand" is kept in prefs, and the next ask is seen without opening', async () => {
  hosted()
  const first = liveRiskNotice()
  expect(open()).not.toBeNull()
  open()?.answer(true)
  expect(await first).toBe('acked')
  expect(open()).toBeNull()
  expect(usePrefs.getState().liveRiskAck).toBe(true)
  expect(JSON.parse((await asyncStorageKV.get('oa.prefs.v1')) ?? '{}').state.liveRiskAck).toBe(true)

  expect(await liveRiskNotice()).toBe('seen')
  expect(open()).toBeNull()
})

test('Cancel answers cancelled and keeps nothing: the next live order asks again', async () => {
  hosted()
  const first = liveRiskNotice()
  open()?.answer(false)
  expect(await first).toBe('cancelled')
  expect(usePrefs.getState().liveRiskAck).toBe(false)
  const again = liveRiskNotice()
  expect(open()).not.toBeNull()
  open()?.answer(true)
  expect(await again).toBe('acked')
})

test('a double tap on its buttons answers once: the first tap wins', async () => {
  hosted()
  const asked = liveRiskNotice()
  const ask = open()
  ask?.answer(true)
  ask?.answer(false)
  ask?.answer(true)
  expect(await asked).toBe('acked')
  expect(usePrefs.getState().liveRiskAck).toBe(true)
})

test('one at a time: an ask while one is open is cancelled at once, and the open one stays', async () => {
  hosted()
  const first = liveRiskNotice()
  const ask = open()
  expect(await liveRiskNotice()).toBe('cancelled')
  expect(open()).toBe(ask)
  ask?.answer(true)
  expect(await first).toBe('acked')
})

test('with no host to show it, nothing is sent (cancelled), and the log says why', async () => {
  const error = jest.spyOn(console, 'error').mockImplementation(() => {})
  expect(await liveRiskNotice()).toBe('cancelled')
  expect(error).toHaveBeenCalledWith(expect.stringContaining('no screen can show the live notice'))
})

test('the last host going away cancels an open notice', async () => {
  hosted()
  const asked = liveRiskNotice()
  unregister?.()
  unregister = null
  expect(await asked).toBe('cancelled')
  expect(open()).toBeNull()
  expect(usePrefs.getState().liveRiskAck).toBe(false)
})

/** Every non-test source file under src/. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sources(path)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })
}

test('every order path through the shared shells (submitOrderAction) passes the notice', () => {
  const root = join(__dirname, '..', '..')
  const calls: string[] = []
  const missing: string[] = []
  for (const file of sources(root)) {
    const text = readFileSync(file, 'utf8')
    // each call (not the definition), to the line that closes it: `})` alone on its line
    for (const m of text.matchAll(/(?<!function )submitOrderAction(?:<[^>]*>)?\(\{/g)) {
      const at = m.index ?? 0
      const rest = text.slice(at)
      const call = rest.slice(0, rest.search(/\n\s*\}\)\n/))
      const where = `${file.slice(root.length + 1)}:${text.slice(0, at).split('\n').length}`
      calls.push(where)
      if (!/\briskNotice: liveRiskNotice\b/.test(call)) missing.push(where)
    }
  }
  // the ticket, a held tool order, a basket, one-tap, a GTT, the position and order writes, modify
  expect(calls.length).toBeGreaterThanOrEqual(8)
  expect(missing).toEqual([])
})

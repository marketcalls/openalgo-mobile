import { WebSocket } from 'ws'
import { startMockServerProcess } from '../helpers/mockServer'

describe('compat environment', () => {
  test('fetch exists', () => {
    expect(typeof fetch).toBe('function')
  })

  test('the ws WebSocket exists', () => {
    expect(typeof WebSocket).toBe('function')
  })

  test('the mock runs 2.0.3.7 unless told', async () => {
    const mock = await startMockServerProcess()
    try {
      const info = (await (await fetch(`${mock.origin}/auth/app-info`)).json()) as {
        version: string
      }
      expect(info.version).toBe('2.0.3.7')
    } finally {
      await mock.stop()
    }
  })

  // Device-only design 8.2: every suite's afterEach stops its mock, and the stop is the check.
  test("the mock's stop fails once any route was reached with an API key", async () => {
    const mock = await startMockServerProcess()
    const res = await fetch(`${mock.origin}/api/v1/funds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apikey: 'ab'.repeat(32) }),
    })
    expect(res.status).toBe(200)
    await expect(mock.stop()).rejects.toThrow(
      'an API key reached the mock (device sign-in only): funds',
    )
  })

  test("a keyless request passes the stop's check", async () => {
    const mock = await startMockServerProcess()
    await fetch(`${mock.origin}/api/v1/ping`, { method: 'POST' })
    expect((await mock.stats()).device.lastAuth).toEqual({ ping: 'none' })
    await expect(mock.stop()).resolves.toBeUndefined()
  })
})

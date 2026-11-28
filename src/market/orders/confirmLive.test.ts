import { asyncStorageKV as kv } from '~/core/config/bindings'
import { usePrefs } from '~/core/config/prefs'
import { confirmLiveOrder } from './confirmLive'

jest.mock('expo-local-authentication', () => ({
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
  authenticateAsync: jest.fn(),
  getEnrolledLevelAsync: jest.fn(),
}))

const auth: {
  SecurityLevel: Record<'NONE' | 'SECRET' | 'BIOMETRIC_WEAK' | 'BIOMETRIC_STRONG', number>
  authenticateAsync: jest.Mock
  getEnrolledLevelAsync: jest.Mock
} = jest.requireMock('expo-local-authentication')

afterEach(() => jest.clearAllMocks())

describe('confirmLiveOrder (owner 2026-11-28: "live action doesnt requires biometrics")', () => {
  test('goes ahead without a prompt or a device check', async () => {
    auth.getEnrolledLevelAsync.mockResolvedValue(auth.SecurityLevel.BIOMETRIC_STRONG)
    expect(await confirmLiveOrder()).toBe('ok')
    expect(auth.getEnrolledLevelAsync).not.toHaveBeenCalled()
    expect(auth.authenticateAsync).not.toHaveBeenCalled()
  })

  test('an install that had "Confirm live actions with biometrics" on stops prompting', async () => {
    await kv.set('oa.prefs.v1', JSON.stringify({ state: { confirmLiveWrites: true }, version: 0 }))
    await usePrefs.persist.rehydrate()
    auth.getEnrolledLevelAsync.mockResolvedValue(auth.SecurityLevel.BIOMETRIC_STRONG)
    auth.authenticateAsync.mockResolvedValue({ success: false, error: 'user_cancel' })
    expect(await confirmLiveOrder()).toBe('ok')
    expect(auth.authenticateAsync).not.toHaveBeenCalled()
  })
})

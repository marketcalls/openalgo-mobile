import { DEVICE_SIGN_IN_VERSION, MIN_SERVER_VERSION } from './constants'

test('owner 2026-11-29: the app needs OpenAlgo 2.0.3.7, the release with device sign-in', () => {
  expect(MIN_SERVER_VERSION).toBe('2.0.3.7')
  expect(DEVICE_SIGN_IN_VERSION).toBe(MIN_SERVER_VERSION)
})

import * as constants from './constants'

test('owner 2026-11-29: the app needs OpenAlgo 2.0.3.7, the release with device sign-in', () => {
  expect(constants.MIN_SERVER_VERSION).toBe('2.0.3.7')
  // one floor: the device sign-in release is the oldest server, so no second version is kept
  expect(Object.keys(constants)).not.toContain('DEVICE_SIGN_IN_VERSION')
})

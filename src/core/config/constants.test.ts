import fs from 'node:fs'
import path from 'node:path'
import * as constants from './constants'

const root = path.resolve(__dirname, '../../..')

test('owner 2026-11-29: the app needs OpenAlgo 2.0.3.7, the release with device sign-in', () => {
  expect(constants.MIN_SERVER_VERSION).toBe('2.0.3.7')
  // one floor: the device sign-in release is the oldest server, so no second version is kept
  expect(Object.keys(constants)).not.toContain('DEVICE_SIGN_IN_VERSION')
})

test('owner 2026-12-04: the privacy policy is at https://openalgo.in/privacy, as docs/play gives it', () => {
  expect(constants.PRIVACY_POLICY_URL).toBe('https://openalgo.in/privacy')
  // the Play Console's privacy policy field and the policy's own text name the same page
  for (const doc of [
    'docs/play/README.md',
    'docs/play/console-answers.md',
    'docs/play/privacy-policy.md',
  ]) {
    const text = fs.readFileSync(path.join(root, doc), 'utf8')
    expect([doc, text.includes(constants.PRIVACY_POLICY_URL)]).toEqual([doc, true])
  }
})

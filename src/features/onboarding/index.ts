// What other features may use of onboarding (ruling 9): Account's change-key and server
// settings screens rerun these steps with this copy, and Account's switch to device sign-in
// shows the same code panel.
export { DeviceCodePanel } from './components/DeviceCodePanel'
export { KeyField } from './components/KeyField'
export { UrlField } from './components/UrlField'
export {
  COPY,
  DEVICE_COPY,
  DISCLOSURE_LINES,
  deviceNote,
  keyErrorText,
  SWITCH_COPY,
  serverErrorLines,
  switchedToast,
  urlErrorText,
  usingUrl,
  wsHostDiffers,
  wsHostDiffersDevice,
} from './copy'
export {
  type FeedStepResult,
  feedStep,
  type KeyStepResult,
  keyStep,
  type ServerStepResult,
  serverStep,
} from './flow'

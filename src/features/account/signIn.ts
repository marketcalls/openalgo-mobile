// What Account says about the sign-in, for both methods (device sign-in design 12 and 13). Never
// a token, a code or the device id: only the device's name, permissions and sign-in date.
import { type AuthState, DEVICE_SCOPES, type DeviceScope, SCOPE_LABELS } from '~/core/auth/contract'
import { istDate } from '~/core/realtime/marketHours'

/** Dense rows grow with the OS font only this far (ux-bar G9). */
export const MAX_SCALE = 1.3

/** The name as the sentences quote it: 'Pixel 8'. */
export const quoted = (name: string) => `'${name}'`

/** The device's name, or a stand-in on the API key path (where no sentence uses it). */
export const deviceNameOf = (a: AuthState) => a.device?.name ?? 'this phone'

/** The approval page's labels in DEVICE_SCOPES order, whatever order the server sent. */
export const scopeLine = (scopes: readonly DeviceScope[]) =>
  DEVICE_SCOPES.filter((s) => scopes.includes(s))
    .map((s) => SCOPE_LABELS[s])
    .join(' · ')

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** '28 Nov 2026', the IST calendar day of `ms`. */
export function istDay(ms: number): string {
  const [y, m, d] = istDate(ms).split('-')
  return `${Number(d)} ${MONTHS[Number(m) - 1] ?? '?'} ${y}`
}

export const SIGN_IN_COPY = {
  heading: 'Sign-in',
  device: 'This device',
  apiKey: 'API key',
  permissions: (scopes: readonly DeviceScope[]) => `Permissions: ${scopeLine(scopes)}`,
  since: (ms: number) => `Signed in ${istDay(ms)}`,
  // the sentence a refused order shows (design 8.3's NotPermitted copy), so both read the same
  viewOnly:
    'This phone was signed in without Trading. To trade here, sign out of this device and sign in again with Trading ticked.',
  signOutDevice: 'Sign out of this device',
  useKey: 'Use an API key instead',
  changeKey: 'Change API key',
  useDevice: 'Sign in with this device instead',
  offerTitle: 'Sign in without the API key',
  offerBody:
    'This server can approve this phone with a code instead. The phone then stops holding your API key, and you can sign it out from the OpenAlgo web at any time.',
  offerGo: 'Sign in with this device',
  offerDismiss: 'Not now',
  checkFailed: "Couldn't check whether this server offers device sign-in.",
  checkAgain: 'Check again',
  analyzerDevice: 'On a signed-in device, switch LIVE and ANALYZE on the OpenAlgo web.',
} as const

/** The profile's storage name for "Not now" on the migration offer (design 13). */
export const OFFER_DISMISSED = 'deviceOfferDismissed'

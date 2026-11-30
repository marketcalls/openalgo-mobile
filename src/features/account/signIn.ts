// What Account says about this phone's sign-in (device sign-in design 12.1). Never a token, a
// code or the device id: only the device's name, permissions and sign-in date.
import { type AuthState, DEVICE_SCOPES, type DeviceScope, SCOPE_LABELS } from '~/core/auth/contract'
import { istDate } from '~/core/realtime/marketHours'

/** Dense rows grow with the OS font only this far (ux-bar G9). */
export const MAX_SCALE = 1.3

/** The name as the sentences quote it: 'Pixel 8'. */
export const quoted = (name: string) => `'${name}'`

/** The device's name, or a stand-in before the sign-in record has been read. */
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
  permissions: (scopes: readonly DeviceScope[]) => `Permissions: ${scopeLine(scopes)}`,
  since: (ms: number) => `Signed in ${istDay(ms)}`,
  // the sentence a refused order shows (design 8.3's NotPermitted copy), so both read the same
  viewOnly:
    'This phone was signed in without Trading. To trade here, sign out of this device and sign in again with Trading ticked.',
  signOutDevice: 'Sign out of this device',
  analyzerDevice: 'On a signed-in device, switch LIVE and ANALYZE on the OpenAlgo web.',
} as const

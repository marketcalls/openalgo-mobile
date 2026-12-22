import { render, screen, within } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import type { DeviceAuthorization, DeviceEndpoints, DeviceKit } from '~/core/auth/contract'
import { contrastRatio } from '~/ui/contrast'
import { buildTheme, useTheme, withAlpha } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import { DEVICE_COPY } from '../copy'
import { DeviceCodePanel, deviceCodePanelLook, retryInk, statusInk } from './DeviceCodePanel'

jest.mock('~/core/platform/haptics', () => ({ tapLight: jest.fn() }))

jest.mock('~/ui/theme', () => {
  const actual = jest.requireActual('~/ui/theme')
  return { ...actual, useTheme: jest.fn(() => actual.buildTheme('dark')) }
})

const mockedTheme = jest.mocked(useTheme)

/** `top` at `alpha` laid over `under`, both #rrggbb: what a faded layer shows. */
const blend = (top: string, alpha: number, under: string) => {
  const at = (hex: string, i: number) => Number.parseInt(hex.slice(i, i + 2), 16)
  const mix = (i: number) =>
    Math.round(at(top, i) * alpha + at(under, i) * (1 - alpha))
      .toString(16)
      .padStart(2, '0')
  return `#${mix(1)}${mix(3)}${mix(5)}`
}

describe('the device code panel stays readable', () => {
  test.each(['light', 'dark'] as const)(
    "Live %s: every bare line reaches 4.5:1 on the screen's surface",
    (scheme) => {
      const look = deviceCodePanelLook(scheme)
      // DeviceScreen draws the surface behind the panel; it is the palette's background
      expect(look.surface).toBe(tokens[scheme].background)
      for (const [role, ink] of [
        ['intro, address, expired, Cancel', look.text],
        ['permissions, captions, status', look.text2],
        ['expiry', look.text3],
        ['errors', look.loss],
        ['still trying', look.warning],
      ] as const) {
        expect([role, contrastRatio(ink, look.surface) >= 4.5]).toEqual([role, true])
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the caption, the code and the hint reach 4.5:1 on the code panel's canvas",
    (scheme) => {
      const look = deviceCodePanelLook(scheme)
      for (const ink of [look.text, look.text2, look.text3]) {
        expect([ink, contrastRatio(ink, look.canvas) >= 4.5]).toEqual([ink, true])
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: Try again's word reaches 4.5:1 on its plate, enabled or waiting",
    (scheme) => {
      const look = deviceCodePanelLook(scheme)
      for (const enabled of [true, false]) {
        const { plate, ink } = retryInk(look, enabled)
        expect([enabled, contrastRatio(ink, plate) >= 4.5]).toEqual([enabled, true])
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: a waiting Try again recedes through a quieter colour at full strength, not a fade',
    (scheme) => {
      const look = deviceCodePanelLook(scheme)
      expect(retryInk(look, false)).toEqual({
        plate: look.raised,
        edge: look.line,
        ink: look.text3,
      })
      expect(contrastRatio(look.text3, look.raised)).toBeLessThan(
        contrastRatio(look.onInk, look.ink),
      )
    },
  )

  test("the board's half-strength Button would fall under 4.5:1 in Live light, and the app's dimmed Button under it in Live dark", () => {
    const light = deviceCodePanelLook('light')
    // the whole button at half strength over the screen
    expect(
      contrastRatio(blend(light.onInk, 0.5, light.surface), blend(light.ink, 0.5, light.surface)),
    ).toBeLessThan(4.5)
    const dark = deviceCodePanelLook('dark')
    // src/ui/Button in dark: a quarter of the ink, the word in the muted text colour
    expect(
      contrastRatio(tokens.dark.mutedForeground, withAlpha(dark.ink, 0.25), dark.surface),
    ).toBeLessThan(4.5)
  })
})

// The device code panel's look, pinned to the component DeviceCodeBody (CaEC) on the Paper boards
// "Sign in / Live light" (a6LJ; body a6LM) and "Sign in / Live dark" (a6LE; body a6LH), with
// "Still trying" (a6OD; status a6OG.s) and "Getting a code" (a6O8; a6OB.e), and the components
// QrTile (CcAR), Skeleton (Ca10) and Button (CaS), in file "OpenAlgo Mobile v3"
// (01MAAQHKM6HBVERCW4HKKQRZE3). If the boards change, change this too.
describe('the v3 device code panel look', () => {
  test('Live dark', () => {
    expect(deviceCodePanelLook('dark')).toEqual({
      surface: '#0a0a0a',
      canvas: '#040404',
      raised: '#131313',
      line: '#1e1e1e',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      ink: '#f3f3f3',
      onInk: '#0a0a0a',
      loss: '#ff5e5e',
      warning: '#f9c635',
      qrGround: '#ffffff',
      qrEdge: '#e3e3e3',
    })
  })

  test('Live light', () => {
    expect(deviceCodePanelLook('light')).toEqual({
      surface: '#ffffff',
      canvas: '#f5f5f5',
      raised: '#f6f6f6',
      line: '#e3e3e3',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      ink: '#0f0f0f',
      onInk: '#fcfcfc',
      loss: '#cd1622',
      warning: '#976200',
      qrGround: '#ffffff',
      qrEdge: '#e3e3e3',
    })
  })

  test.each(['light', 'dark'] as const)(
    "Live %s: each colour is the v3 palette's role of the same name; the QR tile is Live light's in both",
    (scheme) => {
      const { qrGround, qrEdge, ...rest } = deviceCodePanelLook(scheme)
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(rest))
        expect([role, hex]).toEqual([role, roles[role]])
      expect(qrGround).toBe(tokens.roles.light.surface)
      expect(qrEdge).toBe(tokens.roles.light.line)
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: the status is text 2 while waiting and the warning colour while polls fail',
    (scheme) => {
      const look = deviceCodePanelLook(scheme)
      expect(statusInk(look, false)).toBe(look.text2)
      expect(statusInk(look, true)).toBe(look.warning)
    },
  )
})

// The panel drawn in each look: the board's sizes and colours where they land.
const ORIGIN = 'http://192.168.1.20:5000'
const ENDPOINTS: DeviceEndpoints = {
  origin: ORIGIN,
  authorization: `${ORIGIN}/api/v1/device/code`,
  token: `${ORIGIN}/api/v1/device/token`,
  revocation: `${ORIGIN}/api/v1/device/revoke`,
  verification: `${ORIGIN}/device`,
  scopes: ['read:market', 'read:account', 'write:orders'],
  websocket: { url: null, reachableFromNetwork: false },
}
const NOW = 1_800_000_000_000
const AUTHORIZATION: DeviceAuthorization = {
  deviceCode: `dc-${'w'.repeat(12)}`,
  userCode: 'BDKF-QRTW',
  verificationUri: `${ORIGIN}/device`,
  verificationUriComplete: `${ORIGIN}/device?user_code=BDKF-QRTW`,
  expiresInS: 600,
  intervalS: 5,
  receivedAt: NOW,
}

const kitWith = (start: DeviceKit['start']) =>
  ({
    start,
    poll: jest.fn(async () => ({ kind: 'pending' })),
    revoke: jest.fn(async () => {}),
    deviceName: () => 'Pixel 8',
    openApproval: jest.fn(async () => {}),
  }) as unknown as DeviceKit

const panel = (kit: DeviceKit) => (
  <DeviceCodePanel
    kit={kit}
    endpoints={ENDPOINTS}
    onApproved={jest.fn()}
    onCancel={jest.fn()}
    onGone={jest.fn()}
    now={() => NOW}
    // the poll's waits never end: the panel stays on its code
    setTimer={() => () => {}}
  />
)

describe.each(['light', 'dark'] as const)('the device code panel in the Live %s look', (scheme) => {
  const look = deviceCodePanelLook(scheme)

  beforeEach(() => mockedTheme.mockReturnValue(buildTheme(scheme)))

  test('the code panel, the QR tile, the address and the status take the board', async () => {
    await render(panel(kitWith(async () => ({ kind: 'ok', authorization: AUTHORIZATION }))))
    const code = await screen.findByTestId('device-code')
    expect(code).toHaveStyle({ color: look.text, fontSize: 30, lineHeight: 40, fontWeight: '600' })
    expect(screen.getByTestId('device-intro')).toHaveStyle({
      color: look.text,
      fontSize: 16,
      lineHeight: 24,
    })
    expect(screen.getByTestId('device-scopes')).toHaveStyle({
      color: look.text2,
      fontSize: 14,
      lineHeight: 20,
    })
    // the canvas panel inside its line holds the caps caption, the code and the hint
    const caption = screen.getByText(DEVICE_COPY.codeCaption)
    expect(caption).toHaveStyle({ color: look.text3, fontSize: 12, textTransform: 'uppercase' })
    expect(screen.getByTestId('device-code-panel')).toHaveStyle({
      backgroundColor: look.canvas,
      borderColor: look.line,
      borderWidth: 1,
    })
    expect(screen.getByText(DEVICE_COPY.codeHint)).toHaveStyle({ color: look.text2, fontSize: 12 })
    // the white tile in the light line, round 8, in both looks
    expect(screen.getByTestId('device-qr-tile')).toHaveStyle({
      backgroundColor: look.qrGround,
      borderRadius: 8,
    })
    expect(screen.getByTestId('device-qr-edge')).toHaveStyle({
      borderColor: look.qrEdge,
      borderWidth: 1,
      borderRadius: 8,
    })
    // the QR's own white square stays the 200 dp tile (screens.test pins its size)
    expect(screen.getByTestId('device-qr')).toHaveStyle({ width: 200, height: 200 })
    expect(screen.getByText(DEVICE_COPY.qrCaption)).toHaveStyle({
      color: look.text2,
      fontSize: 12,
      maxWidth: 260,
    })
    // the "Or open" line in text 2, its address in the text colour; the words are copy.ts's
    const link = screen.getByTestId('device-link')
    expect(link).toHaveStyle({ color: look.text2, fontSize: 12, lineHeight: 16 })
    expect(link).toHaveTextContent(
      'Or open 192.168.1.20:5000/device on any browser signed in to OpenAlgo, and type the code.',
    )
    expect(within(link).getByText('192.168.1.20:5000/device')).toHaveStyle({ color: look.text })
    // the status over its rule: text 2 while waiting, the expiry mono 12 in text 3
    const status = screen.getByTestId('device-status')
    expect(status).toHaveStyle({ color: look.text2, fontSize: 14, lineHeight: 20 })
    expect(screen.getByTestId('device-status-row')).toHaveStyle({
      borderTopColor: look.line,
      borderTopWidth: 1,
      paddingTop: 12,
    })
    expect(screen.getByTestId('device-expiry')).toHaveStyle({
      color: look.text3,
      fontSize: 12,
      lineHeight: 16,
    })
    expect(screen.getByText(DEVICE_COPY.cancel)).toHaveStyle({
      color: look.text,
      fontSize: 14,
      fontWeight: '600',
    })
  })

  test("a 429's wait: the error in the loss red, Try again quiet at full strength, never faded", async () => {
    await render(
      panel(
        kitWith(async () => ({
          kind: 'refused',
          error: 'temporarily_unavailable',
          message: null,
          retryAfterS: 60,
        })),
      ),
    )
    expect(await screen.findByTestId('device-error')).toHaveStyle({
      color: look.loss,
      fontSize: 14,
      lineHeight: 20,
    })
    const retry = screen.getByTestId('device-retry')
    expect(retry.props.accessibilityState).toMatchObject({ disabled: true })
    const flat = StyleSheet.flatten(retry.props.style)
    expect(flat).toMatchObject({ backgroundColor: look.raised, borderColor: look.line })
    expect(flat.opacity ?? 1).toBe(1)
    expect(flat.minHeight).toBeGreaterThanOrEqual(48)
    expect(within(retry).getByText(DEVICE_COPY.tryAgain)).toHaveStyle({ color: look.text3 })
  })
})

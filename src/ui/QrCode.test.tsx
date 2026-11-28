import { render, screen } from '@testing-library/react-native'
import { PixelRatio, StyleSheet } from 'react-native'
import { QR_DARK, QR_LIGHT, QR_QUIET_ZONE, QrCode } from './QrCode'
import { encodeQr } from './qr/encode'
import vectors from './qr/vectors.json'
import { buildTheme, useTheme } from './theme'

jest.mock('./theme', () => {
  const actual = jest.requireActual('./theme')
  return { ...actual, useTheme: jest.fn(() => actual.buildTheme('dark')) }
})

type Box = {
  width?: number
  height?: number
  left?: number
  top?: number
  position?: string
  backgroundColor?: string
}
const styleOf = (el: { props: { style?: unknown } }) =>
  StyleSheet.flatten(el.props.style as never) as Box
const LINK = 'http://192.168.1.20:5000/device?user_code=BDKF-QRTW'

type Host = { props: Record<string, unknown>; children: (Host | string)[] }

/** The host Views drawn directly inside `el` (RNTL 14's elements are host elements). */
const hostChildren = (el: Host): Host[] =>
  el.children.filter((c): c is Host => typeof c !== 'string')

/** Reads the drawn modules back from the row and run Views. */
function drawn(testID: string) {
  const root = screen.getByTestId(testID) as unknown as Host
  const box = styleOf(root)
  const rows = hostChildren(root)
  const first = styleOf(rows[0] ?? { props: {} })
  const module = first.height ?? 0
  const origin = first.top ?? 0
  const matrix = rows.map((row) => {
    const out = Array<boolean>(rows.length).fill(false)
    for (const run of hostChildren(row)) {
      const s = styleOf(run)
      const x0 = Math.round(((s.left ?? 0) - origin) / module)
      for (let i = 0; i < Math.round((s.width ?? 0) / module); i++) out[x0 + i] = true
    }
    return out
  })
  return { root, box, rows, module, origin, matrix }
}

describe.each(['dark', 'light'] as const)('%s theme', (scheme) => {
  beforeEach(() => jest.mocked(useTheme).mockReturnValue(buildTheme(scheme)))

  test('dark modules on white with a 4-module quiet zone, the same in either theme', async () => {
    await render(<QrCode testID="qr" value={LINK} size={200} />)
    const { box, rows, module, origin, matrix } = drawn('qr')
    expect(box.backgroundColor).toBe(QR_LIGHT)
    expect(QR_LIGHT).toBe('#ffffff')
    expect(QR_DARK).toBe('#000000')
    expect(rows).toHaveLength(33)
    // the 200 dp square; whole physical pixels per module, centred, at least 4 modules of margin
    expect([box.width, box.height]).toEqual([200, 200])
    expect(Number.isInteger(Math.round(module * PixelRatio.get() * 1e6) / 1e6)).toBe(true)
    expect(module * (33 + 2 * QR_QUIET_ZONE)).toBeLessThanOrEqual(200)
    expect(origin).toBeGreaterThanOrEqual(QR_QUIET_ZONE * module)
    expect(200 - (origin + 33 * module)).toBeGreaterThanOrEqual(QR_QUIET_ZONE * module)
    expect(Math.abs(200 - 2 * origin - 33 * module)).toBeLessThanOrEqual(1)
    rows.forEach((row, y) => {
      expect(styleOf(row).top).toBeCloseTo(origin + y * module)
      for (const run of hostChildren(row)) {
        const s = styleOf(run)
        expect(s.backgroundColor).toBe(QR_DARK)
        expect(s.position).toBe('absolute')
        expect(s.left).toBeGreaterThanOrEqual(origin - 1e-9)
        expect((s.left ?? 0) + (s.width ?? 0)).toBeLessThanOrEqual(origin + 33 * module + 1e-9)
      }
    })
    expect(matrix).toEqual(encodeQr(LINK)?.modules)
  })
})

test('each dark run is one View, so a version 4 code draws a few hundred', async () => {
  await render(<QrCode testID="qr" value={LINK} />)
  const runs = hostChildren(screen.getByTestId('qr') as unknown as Host).flatMap(hostChildren)
  expect(runs.length).toBeGreaterThan(100)
  expect(runs.length).toBeLessThan(400)
  for (const run of runs) expect(styleOf(run).position).toBe('absolute')
})

test('every known answer draws as its matrix', async () => {
  for (const v of vectors.vectors) {
    if (v.version > 10) continue
    const { unmount } = await render(<QrCode testID="qr" value={v.text} size={240} />)
    const auto = encodeQr(v.text)
    expect(drawn('qr').matrix).toEqual(auto?.modules)
    await unmount()
  }
})

test('a URL past version 10 draws nothing', async () => {
  const past = vectors.vectors.find((v) => v.version > 10)
  if (!past) throw new Error('no vector past version 10')
  await render(<QrCode testID="qr" value={past.text} />)
  expect(screen.queryByTestId('qr')).toBeNull()
  expect(screen.toJSON()).toBeNull()
})

test('it is one image to a screen reader, and says nothing of the link', async () => {
  await render(<QrCode testID="qr" value={LINK} accessibilityLabel="QR code" />)
  const root = screen.getByTestId('qr')
  expect(root.props.accessibilityRole).toBe('image')
  expect(root.props.accessibilityLabel).toBe('QR code')
  expect(
    Object.values(root.props).filter((v) => typeof v === 'string' && v.includes('BDKF')),
  ).toEqual([])
})

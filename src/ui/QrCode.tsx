// A QR code drawn with plain Views (design 5.3): one View per module row, each dark run in it one
// absolutely positioned View, so the app needs no SVG or canvas module. Dark modules on white
// with a 4-module quiet zone in both themes (a scanner needs the contrast and the margin). Past
// QR version 10 it draws nothing.
import { useMemo } from 'react'
import { PixelRatio, StyleSheet, View } from 'react-native'
import { encodeQr } from './qr/encode'

export const QR_QUIET_ZONE = 4
export const QR_DARK = '#000000'
export const QR_LIGHT = '#ffffff'

type Run = { x: number; length: number }

function runsOf(row: readonly boolean[]): Run[] {
  const out: Run[] = []
  let start = -1
  for (let x = 0; x <= row.length; x++) {
    const dark = row[x] === true
    if (dark && start < 0) start = x
    else if (!dark && start >= 0) {
      out.push({ x: start, length: x - start })
      start = -1
    }
  }
  return out
}

export function QrCode({
  value,
  size = 200,
  testID,
  accessibilityLabel,
}: {
  value: string
  /**
   * The white square's side in dp. The modules round down to whole pixels and sit in its middle,
   * so the quiet zone is at least 4 modules.
   */
  size?: number
  testID?: string
  accessibilityLabel?: string
}) {
  const matrix = useMemo(() => encodeQr(value), [value])
  if (!matrix) return null
  const cells = matrix.size + 2 * QR_QUIET_ZONE
  const ratio = PixelRatio.get()
  const module = Math.max(1, Math.floor((size / cells) * ratio)) / ratio
  const origin = Math.floor(((size - module * matrix.size) / 2) * ratio) / ratio
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      style={[styles.box, { width: size, height: size }]}
    >
      {matrix.modules.map((row, y) => (
        <View
          // biome-ignore lint/suspicious/noArrayIndexKey: a row is its position in the matrix
          key={y}
          style={[styles.row, { top: origin + y * module, height: module }]}
        >
          {runsOf(row).map((run) => (
            <View
              key={run.x}
              style={[styles.run, { left: origin + run.x * module, width: run.length * module }]}
            />
          ))}
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  box: { backgroundColor: QR_LIGHT },
  row: { position: 'absolute', left: 0, right: 0 },
  run: { position: 'absolute', top: 0, bottom: 0, backgroundColor: QR_DARK },
})

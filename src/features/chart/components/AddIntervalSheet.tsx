// Add a custom interval (0.5.0), as OpenAlgo web's "Add custom interval" dialog does
// (TimeframeMenu.tsx): a whole number and a unit, the interval it makes, and Add. The page decides
// whether its data can build it (customIntervals.ts) and says so; the dialog checks only the number,
// with the web's words. Seconds are offered only where the server serves seconds, which a seconds
// interval is built from.
import { type JSX, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { type CustomIntervalUnit, customIntervalCode } from '~/dom/bridge/protocol'
import { intervalName } from '~/market/chart/intervalSheet'
import { Field, Input, Segments } from '~/market/components/OrderFields'
import { BottomSheet } from '~/ui/BottomSheet'
import { Button } from '~/ui/Button'
import { Text } from '~/ui/Text'

/** Short, so six fit one row on a 360 dp phone; the preview spells the interval out. */
const UNIT_WORDS: Readonly<Record<CustomIntervalUnit, string>> = {
  seconds: 'Sec',
  minutes: 'Min',
  hours: 'Hour',
  days: 'Day',
  weeks: 'Week',
  months: 'Month',
}
/** The web's words for a number it cannot use (TimeframeMenu.tsx CustomIntervalDialog). */
export const COUNT_HINT = 'Enter a whole number between 1 and 100000.'

export function AddIntervalSheet(p: {
  /** The server serves seconds: a seconds interval can be built. */
  seconds: boolean
  onAdd(code: string): void
  onClose(): void
}): JSX.Element {
  const units = (Object.keys(UNIT_WORDS) as CustomIntervalUnit[]).filter(
    (u) => p.seconds || u !== 'seconds',
  )
  const [count, setCount] = useState('')
  const [unit, setUnit] = useState<CustomIntervalUnit>('minutes')
  const code = /^\d+$/.test(count) ? customIntervalCode(Number(count), unit) : null
  const hint = count !== '' && code === null ? COUNT_HINT : ''
  return (
    <View style={StyleSheet.absoluteFill}>
      <BottomSheet
        testID="interval-add-sheet"
        snapPoints={[0.7]}
        onClose={p.onClose}
        persistTaps
        header={
          <Text variant="title" style={styles.title}>
            Add custom interval
          </Text>
        }
      >
        <View style={styles.body}>
          <Field label="Number">
            <Input
              testID="interval-add-count"
              value={count}
              keyboardType="number-pad"
              autoFocus
              maxLength={6}
              placeholder="7"
              onChangeText={(s) => setCount(s.replace(/[^0-9]/g, ''))}
            />
          </Field>
          <Segments
            label="Unit"
            minHeight={44}
            items={units.map((u) => ({
              id: u,
              label: UNIT_WORDS[u],
              on: unit === u,
              onPress: () => setUnit(u),
            }))}
          />
          <Text
            testID="interval-add-preview"
            tone={hint ? 'loss' : 'muted'}
            variant="caption"
            style={styles.preview}
          >
            {hint || (code === null ? ' ' : intervalName(code))}
          </Text>
          <Button
            testID="interval-add-confirm"
            title={code === null ? 'Add' : `Add ${intervalName(code)}`}
            disabled={code === null}
            onPress={() => {
              if (code === null) return
              p.onAdd(code)
              p.onClose()
            }}
          />
        </View>
      </BottomSheet>
    </View>
  )
}

const styles = StyleSheet.create({
  title: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8 },
  body: { paddingHorizontal: 16, paddingBottom: 24, gap: 12 },
  preview: { minHeight: 18 },
})

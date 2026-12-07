// A row's actions in a sheet (Kite's position, holding and order sheets): the row's name, what it
// holds, then its actions, each a full-width button in its side's colour. Mount it to show it.
// A pick closes the sheet first and then acts: iOS presents nothing (a ticket, a confirm) over a
// sheet still closing, so there the pick waits for its dismissal; an Android sheet is gone at once
// (as the chart's price sheet, PriceActionSheet).
import { type ReactNode, useContext, useRef, useState } from 'react'
import { Platform, Pressable, StyleSheet, View } from 'react-native'
import { SafeAreaInsetsContext } from 'react-native-safe-area-context'
import { Button, type ButtonVariant } from '~/ui/Button'
import { Icon, type IconName } from '~/ui/Icon'
import { Sheet } from '~/ui/Sheet'
import { Text } from '~/ui/Text'

const CLOSE: IconName = { ios: 'xmark', android: 'close' }

export type SheetAction = {
  testID: string
  label: string
  variant: ButtonVariant
  disabled?: boolean
  onPress: () => void
}

/** Label and value pairs, two to a line. */
export function SheetFigures({ figures }: { figures: readonly SheetFigure[] }) {
  return (
    <View style={styles.figures}>
      {figures.map((f) => (
        <View key={f.testID} style={styles.figure}>
          <Text variant="caption" tone="muted">
            {f.label}
          </Text>
          <Text variant="mono" tone={f.tone} testID={f.testID}>
            {f.value}
          </Text>
        </View>
      ))}
    </View>
  )
}

export type SheetFigure = {
  testID: string
  label: string
  value: string
  tone?: 'default' | 'muted' | 'profit' | 'loss'
}

export function ActionSheet(p: {
  testID: string
  title: string
  subtitle?: string
  /** What the row holds, above the actions. */
  children?: ReactNode
  /** A line over the actions: why some are disabled. */
  note?: ReactNode
  /** In rows of up to two; a row of one takes the width. */
  actions: readonly (readonly SheetAction[])[]
  onClose: () => void
}) {
  const [open, setOpen] = useState(true)
  // the gesture bar under an Android card; read without the throwing hook, as BottomSheet does
  const bottom = useContext(SafeAreaInsetsContext)?.bottom ?? 0
  const picked = useRef<(() => void) | null>(null)
  /** The sheet has gone: its owner forgets it, then the pick, if one was made, acts. */
  const gone = () => {
    const act = picked.current
    picked.current = null
    p.onClose()
    act?.()
  }
  const close = (act: (() => void) | null) => {
    picked.current = act
    if (Platform.OS === 'ios') setOpen(false)
    else gone()
  }
  return (
    <Sheet visible={open} onClose={gone}>
      <View testID={p.testID} style={[styles.body, { paddingBottom: 8 + bottom }]}>
        <View style={styles.head}>
          <View style={styles.title}>
            <Text variant="heading" numberOfLines={1}>
              {p.title}
            </Text>
            {p.subtitle ? (
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {p.subtitle}
              </Text>
            ) : null}
          </View>
          <Pressable
            testID={`${p.testID}-close`}
            accessibilityRole="button"
            accessibilityLabel="Close"
            onPress={() => close(null)}
            style={styles.close}
          >
            <Icon name={CLOSE} size={22} />
          </Pressable>
        </View>
        {p.children}
        {p.note}
        {p.actions.map((row) => (
          <View key={row.map((a) => a.testID).join('|')} style={styles.row}>
            {row.map((a) => (
              <View key={a.testID} style={styles.slot}>
                <Button
                  testID={a.testID}
                  title={a.label}
                  variant={a.variant}
                  disabled={a.disabled}
                  onPress={() => close(a.onPress)}
                />
              </View>
            ))}
          </View>
        ))}
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  body: { gap: 14 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, minWidth: 0, gap: 2 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  figures: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 10 },
  figure: { width: '50%', gap: 2 },
  row: { flexDirection: 'row', gap: 12 },
  slot: { flex: 1 },
})

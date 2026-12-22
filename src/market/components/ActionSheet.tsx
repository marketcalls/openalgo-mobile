// A row's actions in a sheet (Kite's position, holding and order sheets): the row's name, what it
// holds, then its actions, each a full-width button in its side's colour. Mount it to show it.
// A pick closes the sheet first and then acts: iOS presents nothing (a ticket, a confirm) over a
// sheet still closing, so there the pick waits for its dismissal; an Android sheet is gone at once
// (as the chart's price sheet, PriceActionSheet).
// The v3 look is the component "ActionSheetBody" (CaEK, Paper file "OpenAlgo Mobile v3"): the title
// in the mono face 18 over the subtitle, mono 12 in text 2, the close glyph 20 in text 2 at the
// head's right; the figures two to a line in a square box on the canvas ground inside a 1 dp line,
// each a caption label in text 3 over its mono 14 figure; then the note and the action rows, 8 dp
// apart, everything 16 apart. The colours come from the caller's look (`ActionSheetLook`).
import { type ReactNode, useContext, useRef, useState } from 'react'
import { Platform, Pressable, StyleSheet, View } from 'react-native'
import { SafeAreaInsetsContext } from 'react-native-safe-area-context'
import { Button, type ButtonVariant } from '~/ui/Button'
import { Icon, type IconName } from '~/ui/Icon'
import { Sheet } from '~/ui/Sheet'
import { Text } from '~/ui/Text'

const CLOSE: IconName = { ios: 'xmark', android: 'close' }

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The sheet's colours for one look, the ActionSheetBody component's roles. */
export type ActionSheetLook = {
  /** The figures' ground. */
  canvas: string
  /** The figures' edge. */
  line: string
  /** The title and a figure that is not a P&L (or a flat one). */
  text: string
  /** The subtitle and the close glyph. */
  text2: string
  /** The figures' labels. */
  text3: string
  /** A P&L above zero. */
  profit: string
  /** A P&L below zero. */
  loss: string
}

export type SheetAction = {
  testID: string
  label: string
  variant: ButtonVariant
  disabled?: boolean
  onPress: () => void
}

/** Label and value pairs, two to a line, in the board's box. */
export function SheetFigures({
  figures,
  look,
}: {
  figures: readonly SheetFigure[]
  look: ActionSheetLook
}) {
  return (
    <View
      testID="sheet-figures"
      style={[styles.figures, { backgroundColor: look.canvas, borderColor: look.line }]}
    >
      {figures.map((f) => (
        <View key={f.testID} style={styles.figure}>
          <Text variant="caption" style={[styles.label, { color: look.text3 }]}>
            {f.label}
          </Text>
          <Text
            variant="mono"
            testID={f.testID}
            style={[styles.value, { color: figureInk(f.tone, look) }]}
          >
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

/** A figure's colour: profit green, loss red, a muted one in text 3, else the text colour. */
const figureInk = (tone: SheetFigure['tone'], look: ActionSheetLook) =>
  tone === 'profit'
    ? look.profit
    : tone === 'loss'
      ? look.loss
      : tone === 'muted'
        ? look.text3
        : look.text

export function ActionSheet(p: {
  testID: string
  title: string
  subtitle?: string
  look: ActionSheetLook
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
            <Text
              testID={`${p.testID}-title`}
              numberOfLines={1}
              style={[styles.titleText, { color: p.look.text }]}
            >
              {p.title}
            </Text>
            {p.subtitle ? (
              <Text
                testID={`${p.testID}-subtitle`}
                numberOfLines={1}
                style={[styles.subtitle, { color: p.look.text2 }]}
              >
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
            <Icon name={CLOSE} size={20} color={p.look.text2} />
          </Pressable>
        </View>
        {p.children}
        {p.note}
        {p.actions.length ? (
          <View style={styles.actions}>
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
        ) : null}
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  // the board's body: 16 between the head, the figures, the note and the actions
  body: { gap: 16 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  title: { flex: 1, minWidth: 0, gap: 2 },
  titleText: { fontFamily: MONO_FONT, fontSize: 18, lineHeight: 28, fontWeight: '600' },
  subtitle: { fontFamily: MONO_FONT, fontSize: 12, lineHeight: 16 },
  // a 44 dp target, drawn into the corner as the board's: 12 into the side, 8 above the title
  close: {
    width: 44,
    height: 44,
    marginRight: -12,
    marginTop: -8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // a square box, 1 dp line, 12 at the sides and 4 above and below (each figure adds its own 8)
  figures: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderWidth: 1,
  },
  // two a line; 8 at the right keeps a long figure off its neighbour's label
  figure: { width: '50%', gap: 2, paddingVertical: 8, paddingRight: 8 },
  label: { fontSize: 12, lineHeight: 16 },
  value: {
    fontFamily: MONO_FONT,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  // the action rows 8 apart, and the buttons in a row 8 apart
  actions: { gap: 8 },
  row: { flexDirection: 'row', gap: 8 },
  slot: { flex: 1 },
})

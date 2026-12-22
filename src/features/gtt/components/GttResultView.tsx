// What came of the GTT write (design 7.10). Placed or modified shows its trigger id, marked when
// the sandbox answered; one the server took LIVE after an ANALYZE review leads with the danger
// notice; queued points to the web Action Center; an unknown outcome says what the GTT book shows.
// Nothing here sends the GTT again: the way on is the GTT list.
// The placed result is the v3 board's card (Paper file "OpenAlgo Mobile v3", board a6V8, the Result
// stage of GttTicket): a canvas ground with a hairline, a profit tick, the heading and the mono id.
import { Platform, StyleSheet, View } from 'react-native'
import { LiveSurpriseNotice } from '~/market/components/LiveSurpriseNotice'
import { QUEUED_COPY } from '~/market/components/SessionBanners'
import type { GttChange } from '~/market/gtt/reconcile'
import type { GttRow } from '~/market/gtt/schemas'
import { CHECKING, sandboxed } from '~/market/orders/outcome'
import type { Reconciled } from '~/market/orders/reconcile'
import { liveSurpriseText } from '~/market/orders/submit'
import { Button } from '~/ui/Button'
import { Icon, type IconName } from '~/ui/Icon'
import { Skeleton } from '~/ui/Skeleton'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'

const CIRCLE_CHECK: IconName = { ios: 'checkmark.circle.fill', android: 'check_circle' }
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

// The placed result's colours, literal copies of the v3 palette (v3-tokens.ts): the card's canvas
// ground, its hairline, the text and the profit tick.
const RESULT_DARK = {
  canvas: '#040404',
  line: '#1e1e1e',
  text: '#f3f3f3',
  profit: '#3ddf7d',
} as const
const RESULT_LIGHT = {
  canvas: '#f5f5f5',
  line: '#e3e3e3',
  text: '#0f0f0f',
  profit: '#007a34',
} as const

/**
 * The placed result's colours for a look. Pinned to the Paper board "GTT ticket / Live dark /
 * Placed" (a6V8), file "OpenAlgo Mobile v3"; the light values follow the Foundations tokens, as
 * that file has no light placed board.
 */
export function gttResultLook(scheme: Scheme) {
  return scheme === 'dark' ? RESULT_DARK : RESULT_LIGHT
}

/** `liveSurprise`: the review showed ANALYZE, but the server took it LIVE (`Outcome`). */
export type GttResult =
  | { kind: 'ok'; triggerId: string; analyze: boolean; liveSurprise?: true }
  | { kind: 'queued' }
  /** It may have gone: `line` once the GTT book says, null while it is read. */
  | { kind: 'maybe'; line: string | null }

const NOT_CHECKED = "Couldn't check the GTT book. Check it before trying again."

/**
 * What the GTT book showed after a placement whose outcome is unknown. `earlier` when the book
 * could not be read at the review: a match may then be an identical GTT from before, and is
 * never reported as this one.
 */
export function placementLine(r: Reconciled<GttRow | null> | null, earlier: boolean): string {
  if (!r?.checked) return NOT_CHECKED
  if (r.found === null) {
    return 'The GTT book does not show it. Check the GTT list before trying again.'
  }
  if (earlier) {
    return 'A matching GTT is in the GTT book, but it may be an earlier one. Check the GTT list before trying again.'
  }
  return `The GTT book shows it: ${r.found.status || '--'}.`
}

/** What the GTT book showed after a modify whose outcome is unknown. */
export function changeLine(r: Reconciled<GttChange> | null): string {
  if (!r?.checked) return NOT_CHECKED
  switch (r.found) {
    case 'applied':
      return 'The GTT book shows the change.'
    case 'unchanged':
      return 'The GTT book still shows the old values. Check it before trying again.'
    case 'gone':
      return 'The GTT is no longer active.'
  }
}

/** The result in the one line a toast holds, once the sheet has gone while the GTT was out. */
export function gttResultLine(r: GttResult, modify: boolean): string {
  const done = modify ? 'GTT modified' : 'GTT placed'
  switch (r.kind) {
    case 'ok':
      return r.liveSurprise
        ? `LIVE ${done}: ${r.triggerId}. The server switched to LIVE after your review.`
        : sandboxed(`${done}: ${r.triggerId}`, r.analyze)
    case 'queued':
      return 'GTT queued in the web Action Center'
    case 'maybe':
      return r.line ?? CHECKING
  }
}

export function GttResultView(p: {
  result: GttResult
  modify: boolean
  onDone: () => void
  onViewList: () => void
  onOpenActionCenter: () => void
}) {
  const { result: r } = p
  const { scheme } = useTheme()
  const look = gttResultLook(scheme)
  const list = (
    <Button
      testID="gtt-view-list"
      title="View in GTT list"
      variant="secondary"
      onPress={p.onViewList}
    />
  )
  const action =
    r.kind === 'queued' ? (
      <Button
        testID="open-action-center"
        title="Open Action Center"
        variant="secondary"
        onPress={p.onOpenActionCenter}
      />
    ) : (
      list
    )
  return (
    <View style={styles.wrap}>
      {r.kind === 'ok' && r.liveSurprise ? (
        <LiveSurpriseNotice text={liveSurpriseText(p.modify ? 'gttModify' : 'gttPlace')} />
      ) : null}
      {r.kind === 'ok' ? (
        <View style={[styles.card, { backgroundColor: look.canvas, borderColor: look.line }]}>
          <View style={styles.headRow}>
            <Icon name={CIRCLE_CHECK} size={20} color={look.profit} />
            <Text
              variant="heading"
              testID="gtt-result"
              style={[styles.heading, { color: look.text }]}
            >
              {sandboxed(p.modify ? 'GTT modified' : 'GTT placed', r.analyze)}
            </Text>
          </View>
          <Text
            variant="mono"
            testID="gtt-result-id"
            style={[styles.mono, { color: look.text }]}
          >{`Trigger ID ${r.triggerId}`}</Text>
        </View>
      ) : r.kind === 'queued' ? (
        <Text variant="heading" style={[styles.heading, { color: look.text }]}>
          {QUEUED_COPY}
        </Text>
      ) : (
        <>
          <Text variant="heading" style={[styles.heading, { color: look.text }]}>
            {CHECKING}
          </Text>
          {r.line === null ? <Skeleton rows={1} /> : <Text>{r.line}</Text>}
        </>
      )}
      <View style={styles.actions}>
        {action}
        <Button testID="gtt-done" title="Done" onPress={p.onDone} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  // The board's Result stage: 16 px between the card and the buttons, 8 px between the buttons.
  wrap: { gap: 16 },
  // The board's card: a 6 px radius, a hairline, 16 px padding and 6 px between its lines.
  card: {
    padding: 16,
    gap: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderStyle: 'solid',
  },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  heading: { lineHeight: 28 },
  mono: { fontFamily: MONO_FONT, fontSize: 14, lineHeight: 20 },
  actions: { gap: 8 },
})

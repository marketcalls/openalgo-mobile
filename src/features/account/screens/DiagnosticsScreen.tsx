// Diagnostics (design 7.2): what the app sees, as one redacted report that can be copied. A plain
// line comes first, "All checks OK" or the problems named in plain words (UX re-score 2026-12-07),
// then Copy and Refresh; the server's feature list (its gate names are the app's own words) and
// the log lines, in IST, stay folded until asked for, each behind a 44 dp button.
// The v3 look: the boards "Diagnostics / Live dark" (a70F) and "Diagnostics / Live light" (a71F) in
// the Paper file "OpenAlgo Mobile v3" (page "PaO Account", drawn by the AccountPage component,
// CaEY, page "diagnostics"), read from the file with its Button (CaS):
// - The header is the account sub-screens' (ScreenHeader.tsx). The body is on the surface, 16 dp
//   in, its blocks 16 apart.
// - The summary is a raised plate, radius 6, 12 dp in at the sides and 10 at the top and bottom:
//   the circled check (18) in the profit colour, 8 dp from the line, 14 (600) on a 20 dp line in
//   the text colour.
// - Copy diagnostics is the primary Button (the ink fill, its word in on-ink) and Refresh the
//   secondary (the raised plate inside a 1 dp line, its word in the text colour), side by side,
//   8 apart, each word 14 (500) on a 20 dp line, radius 6.
// - Each section is a column, its lines 4 apart, under a head row 8 dp down: the heading 18 (600)
//   on a 28 dp line in the text colour, a fold at the right where there is one.
// - The report's figures are the page's mono lines: the first line of Server, Sign-in and Live
//   feed in the mono face, 13 on a 20 dp line in the text colour; the rest of them (the sign-in's
//   scopes and token, the feed's failures, Requests and Quote store) 12 on a 16 dp line in text 2.
// - The features' count and the note on the log's times are the page's caption: 12 on a 16 dp line
//   in text 3.
// - A fold (Show, Hide, Show 200) is 44 dp high, 14 dp in at the sides, inside a 1 dp line, radius
//   6, its word 14 (500) on a 20 dp line in the text colour.
// The boards draw the screen with all checks OK and both folds shut. The rest follows the closest
// specs:
// - Problems found: the summary takes InlineAlert's warning tone (Ca14): the warning's soft ground
//   inside a 1 dp edge of the warning at 40%, the triangle in the warning colour; the words stay in
//   the text colour (the warning colour on its soft ground would be 4.47:1 in Live light).
// - The features' rows, GTT's row and the log lines, once unfolded, are the page's mono caption
//   (12 on 16 in text 2), so the on and off marks line up; "No log lines" is the page's caption.
// Departures, each to keep what the screen already promised:
// - The folds keep a fill, the raised plate of the secondary Button (as Refresh on the same board),
//   where the board's fold has none: they stay buttons that look like buttons, a fill and an edge
//   (UX re-score 2026-12-07, a text-only Show).
// - Copy and Refresh are the app's Button (src/ui/Button), at least 48 dp where the board's are 44.
// - A fold is at least 44 dp high and wide rather than exactly 44 high, so words grown by the OS
//   font are not clipped; the summary's mark sits in an 18 by 20 lane at the top of the line, which
//   on one line is the board's centred mark and on more keeps it by the first.
// - The marks are the platform's glyphs (src/ui/Icon), where the board draws the v3 icon set's.
// - The board's MobileFooter (the 20 dp gesture inset under a pushed screen) is not drawn: the body
//   keeps its 16 dp at the bottom, as the other account sub-screens without a keyboard do.
// - Paper sets Mona Sans and Geist Mono, which the app does not bundle: the system face and the
//   platform mono stand in.
// If the boards differ, change this and DiagnosticsScreen.look.test.tsx.

import * as Clipboard from 'expo-clipboard'
import Constants from 'expo-constants'
import { useMemo, useState } from 'react'
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { type AuthControl, useAuthControl } from '~/core/auth/contract'
import { productOf } from '~/core/capabilities/gates'
import { namedVersion } from '~/core/config/product'
import { profileProduct } from '~/core/config/profile'
import { getLogLines } from '~/core/log/logger'
import { useServices } from '~/core/services/services'
import { useGttSupport } from '~/market/gtt/queries'
import type { GttSupport } from '~/market/gtt/support'
import { Button } from '~/ui/Button'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme, withAlpha } from '~/ui/theme'
import { ScreenHeader } from '../components/ScreenHeader'
import {
  buildDiagnostics,
  DIAGNOSTIC_LOG_LINES,
  type DiagnosticsInput,
  type SignInReport,
  serializeDiagnostics,
  summaryLine,
} from '../diagnostics'

const GTT_MARK: Record<GttSupport['state'], string> = { yes: 'on ', no: 'off', unknown: '?  ' }

const secs = (n: number | null) => (n === null ? '--' : `${Math.round(n)} s`)

/** The sign-in's lines: never a token, a code or the device id (device sign-in design 12.1). */
function signInLines(d: SignInReport): string[] {
  return [
    `This device, ${d.status}`,
    `scopes ${d.scopes.join(' ') || 'none'}`,
    `access token ${secs(d.accessValidForS)} left, last refresh ${secs(d.lastRefreshAgoS)} ago, ${d.refreshFailures} failed in a row`,
  ]
}

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
export const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** A fold's least height and width: the board's 44 dp fold, a 44 dp target. */
export const FOLD_MIN = 44

const CIRCLE_CHECK: IconName = { ios: 'checkmark.circle', android: 'check_circle' }
const WARNING: IconName = { ios: 'exclamationmark.triangle', android: 'warning' }

/** Diagnostics' colours for one look: literal copies of the board's and the specs' values. */
export type DiagnosticsLook = {
  /** The body's ground. */
  surface: string
  /** The summary's plate with all checks OK, Refresh's plate and the folds' plate. */
  raised: string
  /** Refresh's edge and the folds' edge. */
  line: string
  /** The summary's words, the headings, the mono lines, the folds' words and Refresh's word. */
  text: string
  /** The mono captions: the sign-in's scopes and token, the figures, the features and the log. */
  text2: string
  /** The captions: the features' count, the note on the log's times, "No log lines". */
  text3: string
  /** Copy diagnostics' fill. */
  ink: string
  /** Copy diagnostics' word. */
  onInk: string
  /** The circled check with all checks OK. */
  profit: string
  /** The problems' triangle and edge. */
  warning: string
  /** The problems' ground. */
  warningSoft: string
}

// From the boards a70F and a71F and the components Button (CaS) and InlineAlert (Ca14) of the Paper
// file "OpenAlgo Mobile v3", each look's roles of these names (the Foundations page's colour
// tokens, src/ui/v3-tokens.ts).
const DIAGNOSTICS_DARK: DiagnosticsLook = {
  surface: '#0a0a0a',
  raised: '#131313',
  line: '#1e1e1e',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
  ink: '#f3f3f3',
  onInk: '#0a0a0a',
  profit: '#3ddf7d',
  warning: '#f9c635',
  warningSoft: '#3a2c01',
}

const DIAGNOSTICS_LIGHT: DiagnosticsLook = {
  surface: '#ffffff',
  raised: '#f6f6f6',
  line: '#e3e3e3',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
  ink: '#0f0f0f',
  onInk: '#fcfcfc',
  profit: '#007a34',
  warning: '#976200',
  warningSoft: '#fbeec9',
}

/** Diagnostics' colours for one look (Live light or Live dark). */
export function diagnosticsLook(scheme: Scheme): DiagnosticsLook {
  return scheme === 'dark' ? DIAGNOSTICS_DARK : DIAGNOSTICS_LIGHT
}

/**
 * The summary's ground, edge, mark and words: the raised plate and the profit check with all
 * checks OK (the board), InlineAlert's warning tone with problems (its soft ground, its 40% edge).
 */
export function summaryInk(
  look: DiagnosticsLook,
  ok: boolean,
): { ground: string; edge: string | null; icon: string; text: string } {
  return ok
    ? { ground: look.raised, edge: null, icon: look.profit, text: look.text }
    : {
        ground: look.warningSoft,
        edge: withAlpha(look.warning, 0.4),
        icon: look.warning,
        text: look.text,
      }
}

export function DiagnosticsScreen() {
  const s = useServices()
  const auth = useAuthControl()
  const { scheme } = useTheme()
  const look = diagnosticsLook(scheme)
  const [copied, setCopied] = useState(false)
  const [logOpen, setLogOpen] = useState(false)
  const [capsOpen, setCapsOpen] = useState(false)
  // a snapshot, taken when the screen opens or "Refresh" is pressed; GTT support stays live, as
  // opening the screen may be what settles it (one read of the GTT book)
  const [taken, setTaken] = useState(() => snapshot(s, auth))
  const gtt = useGttSupport()
  const report = useMemo(() => buildDiagnostics({ ...taken, gtt }), [taken, gtt])

  const copy = async () => {
    await Clipboard.setStringAsync(serializeDiagnostics(report))
    setCopied(true)
  }

  // the page's mono line, mono caption and caption
  const monoLine = [styles.monoLine, { color: look.text }]
  const monoCap = [styles.monoCap, { color: look.text2 }]
  const caption = [styles.caption, { color: look.text3 }]

  return (
    <ScrollView
      testID="diagnostics-screen"
      style={{ backgroundColor: look.surface }}
      contentContainerStyle={styles.body}
    >
      <ScreenHeader title="Diagnostics" />
      <Summary problems={report.problems} look={look} />
      <View testID="diag-actions" style={styles.actions}>
        <View style={styles.fill}>
          <Button
            testID="diagnostics-copy"
            title={copied ? 'Copied' : 'Copy diagnostics'}
            onPress={() => void copy()}
          />
        </View>
        <View style={styles.fill}>
          <Button
            testID="diagnostics-refresh"
            title="Refresh"
            variant="secondary"
            onPress={() => {
              setCopied(false)
              setTaken(snapshot(s, auth))
            }}
          />
        </View>
      </View>
      <Section title="Server" testID="diag-server" look={look}>
        <Text testID="diag-app" style={monoLine}>{`App ${report.appVersion}`}</Text>
        <Text testID="diag-origin" style={monoLine}>
          {`${report.server.origin} (${report.server.version ? namedVersion(report.server.product ?? 'web', report.server.version) : 'version unknown'})`}
        </Text>
        <Text testID="diag-broker" style={monoLine}>
          {`Broker ${report.server.broker ?? 'unknown'}`}
        </Text>
      </Section>
      <Section title="Sign-in" testID="diag-signin" look={look}>
        {signInLines(report.signIn).map((line, i) => (
          <Text key={line} testID={`diag-signin-${i}`} style={i === 0 ? monoLine : monoCap}>
            {line}
          </Text>
        ))}
      </Section>
      <Section
        title="Server features"
        testID="diag-caps"
        look={look}
        fold={
          report.capabilities.length > 0 || report.gtt ? (
            <Fold
              testID="diag-caps-toggle"
              open={capsOpen}
              label={capsOpen ? 'Hide' : 'Show'}
              hint={`${capsOpen ? 'Hide' : 'Show'} the server's features`}
              onPress={() => setCapsOpen((o) => !o)}
              look={look}
            />
          ) : null
        }
      >
        <Text testID="diag-caps-summary" style={caption}>
          {capsLine(report)}
        </Text>
        {capsOpen
          ? report.capabilities.map((row) => (
              <Text key={row.feature} testID={`cap-${row.feature}`} style={monoCap}>
                {`${row.on ? 'on ' : 'off'}  ${row.feature}: ${row.reason}`}
              </Text>
            ))
          : null}
        {capsOpen && report.gtt ? (
          <Text testID="cap-gtt" style={monoCap}>
            {`${GTT_MARK[report.gtt.state]}  gtt: ${report.gtt.reason}`}
          </Text>
        ) : null}
      </Section>
      <Section title="Live feed" testID="diag-live-feed" look={look}>
        {/* the profile's feed setting, live or polling: never "mode", which reads as trading */}
        <Text testID="diag-feed" style={monoLine}>
          {`${report.feed.state}, feed: ${report.server.feedMode}`}
        </Text>
        <Text
          testID="diag-feed-failures"
          style={monoCap}
        >{`failures ${report.feed.failures}, last close ${report.feed.lastCloseCode ?? 'none'}`}</Text>
      </Section>
      <Section title="Requests" testID="diag-requests" look={look}>
        <Text
          testID="diag-requests-line"
          style={monoCap}
        >{`started ${report.scheduler.started}, deduped ${report.scheduler.deduped}, rate limited ${report.scheduler.rateLimited}, in flight ${report.scheduler.inFlight}${report.scheduler.paused ? ', paused' : ''}${report.scheduler.halted ? ', halted' : ''}`}</Text>
      </Section>
      <Section title="Quote store" testID="diag-store" look={look}>
        <Text
          testID="diag-store-line"
          style={monoCap}
        >{`${report.store.keys} keys, ${report.store.ticksIn} ticks, ${report.store.flushes} flushes`}</Text>
      </Section>
      <Section
        title={`Last ${DIAGNOSTIC_LOG_LINES} log lines`}
        testID="diag-log"
        look={look}
        fold={
          <Fold
            testID="diag-log-toggle"
            open={logOpen}
            label={logOpen ? 'Hide' : `Show ${report.logs.length}`}
            hint={`${logOpen ? 'Hide' : 'Show'} the log lines`}
            onPress={() => setLogOpen((o) => !o)}
            look={look}
          />
        }
      >
        <Text testID="diag-log-note" style={caption}>
          Times in IST. Copy diagnostics includes them.
        </Text>
        {logOpen && report.logs.length === 0 ? (
          <Text testID="diag-log-empty" style={caption}>
            No log lines
          </Text>
        ) : null}
        {logOpen
          ? report.logs.map((line, i) => (
              // lines repeat, and the list is fixed per snapshot
              // biome-ignore lint/suspicious/noArrayIndexKey: static list
              <Text key={i} testID="diag-log-line" style={monoCap}>
                {line}
              </Text>
            ))
          : null}
      </Section>
    </ScrollView>
  )
}

/** The report's first line: all well (the board's raised plate), or what is wrong, in the warning tone. */
function Summary({ problems, look }: { problems: readonly string[]; look: DiagnosticsLook }) {
  const ok = problems.length === 0
  const ink = summaryInk(look, ok)
  return (
    <View
      testID="diag-summary-plate"
      style={[
        styles.summary,
        { backgroundColor: ink.ground },
        ink.edge ? { borderWidth: 1, borderColor: ink.edge } : null,
      ]}
    >
      <View style={styles.summaryMark}>
        <Icon
          testID="diag-summary-icon"
          name={ok ? CIRCLE_CHECK : WARNING}
          size={18}
          color={ink.icon}
        />
      </View>
      <Text
        testID="diag-summary"
        accessibilityRole="summary"
        style={[styles.summaryText, { color: ink.text }]}
      >
        {summaryLine(problems)}
      </Text>
    </View>
  )
}

/** "9 of 10 on", with GTT's state when the server's GTT support is settled. */
function capsLine(r: ReturnType<typeof buildDiagnostics>): string {
  const rows = r.capabilities
  if (rows.length === 0) return 'Not checked yet'
  const on = rows.filter((x) => x.on).length
  const gtt = r.gtt?.state === 'yes' ? ', GTT on' : r.gtt?.state === 'no' ? ', GTT off' : ''
  return `${on} of ${rows.length} on${gtt}`
}

/** A 44 dp bordered button that folds or unfolds a section. */
function Fold(p: {
  testID: string
  open: boolean
  label: string
  hint: string
  onPress(): void
  look: DiagnosticsLook
}) {
  return (
    <Pressable
      testID={p.testID}
      accessibilityRole="button"
      accessibilityLabel={p.hint}
      accessibilityState={{ expanded: p.open }}
      onPress={p.onPress}
      style={[styles.fold, { backgroundColor: p.look.raised, borderColor: p.look.line }]}
    >
      <Text testID={`${p.testID}-label`} style={[styles.foldLabel, { color: p.look.text }]}>
        {p.label}
      </Text>
    </Pressable>
  )
}

function snapshot(s: ReturnType<typeof useServices>, auth: AuthControl): DiagnosticsInput {
  const p = s.profile.get()
  const caps = s.caps.get()
  return {
    appVersion: Constants.expoConfig?.version ?? 'unknown',
    server: {
      origin: p.restOrigin,
      version: p.serverVersion,
      product: caps ? productOf(caps) : profileProduct(p),
      broker: p.broker,
      feedMode: p.feedMode,
      wsUrl: p.wsUrl,
    },
    caps: s.caps.get(),
    feed: s.realtime.status(),
    scheduler: s.scheduler.stats(),
    store: s.store.stats(),
    signIn: auth.diagnostics(),
    logs: getLogLines(DIAGNOSTIC_LOG_LINES),
  }
}

/** A section: its head row (the heading, and a fold where there is one), then its lines. */
function Section({
  title,
  testID,
  look,
  fold,
  children,
}: {
  title: string
  testID: string
  look: DiagnosticsLook
  fold?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <View style={styles.section} testID={testID}>
      <View testID={`${testID}-head`} style={styles.head}>
        <Text testID={`${testID}-heading`} style={[styles.heading, { color: look.text }]}>
          {title}
        </Text>
        {fold}
      </View>
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  // the body on the surface, 16 dp in, its blocks 16 apart
  body: { padding: 16, gap: 16 },
  // the summary: radius 6, 12 dp in at the sides and 10 at the top and bottom, the mark 8 from it
  summary: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 6,
  },
  // the mark's lane: 18 wide, the line's 20 high
  summaryMark: { minWidth: 18, minHeight: 20, alignItems: 'center', justifyContent: 'center' },
  summaryText: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  // Copy and Refresh, side by side, 8 apart
  actions: { flexDirection: 'row', gap: 8 },
  fill: { flex: 1 },
  // a section: its lines 4 apart
  section: { gap: 4 },
  // the head row, 8 dp down: the heading, and the fold at the right
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 8,
  },
  heading: { flex: 1, fontSize: 18, lineHeight: 28, fontWeight: '600' },
  // the page's mono line: 13 on a 20 dp line
  monoLine: { fontFamily: MONO_FONT, fontSize: 13, lineHeight: 20 },
  // the page's mono caption: 12 on a 16 dp line
  monoCap: { fontFamily: MONO_FONT, fontSize: 12, lineHeight: 16 },
  // the page's caption: 12 on a 16 dp line
  caption: { fontSize: 12, lineHeight: 16 },
  // a fold: 44 dp, 14 dp in at the sides, inside a 1 dp edge, radius 6
  fold: {
    minHeight: FOLD_MIN,
    minWidth: FOLD_MIN,
    paddingHorizontal: 14,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  foldLabel: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
})

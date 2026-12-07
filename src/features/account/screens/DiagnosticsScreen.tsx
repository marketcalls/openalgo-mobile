// Diagnostics (design 7.2): what the app sees, as one redacted report that can be copied. A plain
// line comes first, "All checks OK" or the problems named in plain words (UX re-score 2026-12-07),
// then Copy and Refresh; the server's feature list (its gate names are the app's own words) and
// the log lines, in IST, stay folded until asked for, each behind a 44 dp button.

import * as Clipboard from 'expo-clipboard'
import Constants from 'expo-constants'
import { useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { type AuthControl, useAuthControl } from '~/core/auth/contract'
import { productOf } from '~/core/capabilities/gates'
import { namedVersion } from '~/core/config/product'
import { profileProduct } from '~/core/config/profile'
import { getLogLines } from '~/core/log/logger'
import { useServices } from '~/core/services/services'
import { useGttSupport } from '~/market/gtt/queries'
import type { GttSupport } from '~/market/gtt/support'
import { useToneColors } from '~/ui/Badge'
import { Button } from '~/ui/Button'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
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

export function DiagnosticsScreen() {
  const s = useServices()
  const auth = useAuthControl()
  const { c } = useTheme()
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

  return (
    <ScrollView contentContainerStyle={styles.body}>
      <ScreenHeader title="Diagnostics" />
      <Summary problems={report.problems} />
      <View style={styles.actions}>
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
      <Section title="Server">
        <Text variant="mono">{`App ${report.appVersion}`}</Text>
        <Text variant="mono">{`${report.server.origin} (${report.server.version ? namedVersion(report.server.product ?? 'web', report.server.version) : 'version unknown'})`}</Text>
        <Text variant="mono">{`Broker ${report.server.broker ?? 'unknown'}`}</Text>
      </Section>
      <Section title="Sign-in" testID="diag-signin">
        {signInLines(report.signIn).map((line, i) => (
          <Text key={line} variant={i === 0 ? 'mono' : 'caption'}>
            {line}
          </Text>
        ))}
      </Section>
      <View style={styles.section}>
        <View style={styles.foldHead}>
          <Text variant="heading" style={styles.fill}>
            Server features
          </Text>
          {report.capabilities.length > 0 || report.gtt ? (
            <Toggle
              testID="diag-caps-toggle"
              open={capsOpen}
              label={capsOpen ? 'Hide' : 'Show'}
              hint={`${capsOpen ? 'Hide' : 'Show'} the server's features`}
              onPress={() => setCapsOpen((o) => !o)}
            />
          ) : null}
        </View>
        <Text testID="diag-caps-summary" variant="caption" tone="muted">
          {capsLine(report)}
        </Text>
        {capsOpen
          ? report.capabilities.map((row) => (
              <Text key={row.feature} variant="caption" testID={`cap-${row.feature}`}>
                {`${row.on ? 'on ' : 'off'}  ${row.feature}: ${row.reason}`}
              </Text>
            ))
          : null}
        {capsOpen && report.gtt ? (
          <Text variant="caption" testID="cap-gtt">
            {`${GTT_MARK[report.gtt.state]}  gtt: ${report.gtt.reason}`}
          </Text>
        ) : null}
      </View>
      <Section title="Live feed">
        {/* the profile's feed setting, live or polling: never "mode", which reads as trading */}
        <Text variant="mono" testID="diag-feed">
          {`${report.feed.state}, feed: ${report.server.feedMode}`}
        </Text>
        <Text variant="caption">{`failures ${report.feed.failures}, last close ${report.feed.lastCloseCode ?? 'none'}`}</Text>
      </Section>
      <Section title="Requests">
        <Text variant="caption">{`started ${report.scheduler.started}, deduped ${report.scheduler.deduped}, rate limited ${report.scheduler.rateLimited}, in flight ${report.scheduler.inFlight}${report.scheduler.paused ? ', paused' : ''}${report.scheduler.halted ? ', halted' : ''}`}</Text>
      </Section>
      <Section title="Quote store">
        <Text variant="caption">{`${report.store.keys} keys, ${report.store.ticksIn} ticks, ${report.store.flushes} flushes`}</Text>
      </Section>
      <View style={styles.section}>
        <View style={styles.foldHead}>
          <Text variant="heading" style={styles.fill}>
            {`Last ${DIAGNOSTIC_LOG_LINES} log lines`}
          </Text>
          <Toggle
            testID="diag-log-toggle"
            open={logOpen}
            label={logOpen ? 'Hide' : `Show ${report.logs.length}`}
            hint={`${logOpen ? 'Hide' : 'Show'} the log lines`}
            onPress={() => setLogOpen((o) => !o)}
          />
        </View>
        <Text variant="caption" tone="muted">
          Times in IST. Copy diagnostics includes them.
        </Text>
        {logOpen && report.logs.length === 0 ? <Text tone="muted">No log lines</Text> : null}
        {logOpen
          ? report.logs.map((line, i) => (
              // lines repeat, and the list is fixed per snapshot
              // biome-ignore lint/suspicious/noArrayIndexKey: static list
              <Text key={i} variant="caption" style={{ color: c.mutedForeground }}>
                {line}
              </Text>
            ))
          : null}
      </View>
    </ScrollView>
  )
}

/** The report's first line: all well, or what is wrong, in the warning colours. */
function Summary({ problems }: { problems: readonly string[] }) {
  const { c } = useTheme()
  const ok = problems.length === 0
  const warning = useToneColors('warning')
  const [bg, fg] = ok ? [c.muted, c.foreground] : [warning.bg, warning.fg]
  return (
    <View style={[styles.summary, { backgroundColor: bg }]}>
      <Text
        testID="diag-summary"
        accessibilityRole="summary"
        style={[styles.summaryText, { color: fg }]}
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
function Toggle(p: {
  testID: string
  open: boolean
  label: string
  hint: string
  onPress(): void
}) {
  const { c } = useTheme()
  return (
    <Pressable
      testID={p.testID}
      accessibilityRole="button"
      accessibilityLabel={p.hint}
      accessibilityState={{ expanded: p.open }}
      onPress={p.onPress}
      style={[styles.toggle, { backgroundColor: c.secondary, borderColor: c.border }]}
    >
      <Text style={[styles.toggleLabel, { color: c.secondaryForeground }]}>{p.label}</Text>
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

function Section({
  title,
  testID,
  children,
}: {
  title: string
  testID?: string
  children: React.ReactNode
}) {
  return (
    <View style={styles.section} testID={testID}>
      <Text variant="heading">{title}</Text>
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16 },
  section: { gap: 4 },
  actions: { flexDirection: 'row', gap: 12 },
  fill: { flex: 1 },
  foldHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  summary: { borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10 },
  summaryText: { fontWeight: '600' },
  toggle: {
    minHeight: 44,
    minWidth: 72,
    paddingHorizontal: 16,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggleLabel: { fontWeight: '600' },
})

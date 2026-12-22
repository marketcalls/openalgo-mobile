// Back up and restore the watchlists, chart content and strategies (design 7.7). A restore
// shows what the file holds first and changes nothing until Replace is confirmed or Merge is tapped.
// Chart sync (its design 7.4, 12.5): the chart records the phone had before its first apply are
// offered as a file of their own, in the backup's format (so Restore reads it back), and on a
// profile whose chart follows OpenAlgo web the screen says a restored drawing lasts until the next
// open. The backup itself is unchanged.
// The v3 look: the boards "Back up and restore / Live dark" (a70L), "Back up and restore / Live
// light" (a71L) and "Back up and restore / Live dark / File picked" (a71X) in the Paper file
// "OpenAlgo Mobile v3" (page "PaO Account", drawn by the AccountPage component, CaEY, page "backup",
// found on the File picked board), read from the file with its MobileScreen (CaE2), MobileHeader
// (CaE1) and Button (CaS):
// - The header is MobileHeader at size "screen" with back, as the account sub-screens' (the
//   account feature's ScreenHeader.tsx, which a feature may not import): the canvas ground, Back's
//   chevron and the 18 (600) title in the text colour.
// - The body is on the surface, 16 dp in, its blocks 16 apart.
// - The lead-in is the page's paragraph: 16 on a 24 dp line in the text colour.
// - Create a backup is the primary Button, stretched: the on-ink word 14 (500) on 20 on the ink,
//   radius 6. Restore from a file is the secondary Button: the raised plate inside a 1 dp line, its
//   word in the text colour.
// - A picked file's block sits under a 1 dp rule in the line colour, 16 dp below it, its parts 12
//   apart: the summary 18 (600) on a 28 dp line in the text colour; each note the page's caption,
//   12 on a 16 dp line in text 3; Replace my watchlists the danger Button (the loss fill, its word in
//   the on-fill colour); Add to my watchlists the secondary Button.
// The boards draw the screen at rest and with a file of lists picked. The rest follows the closest
// component specs:
// - The sync note and the note after a backup (what was left out) are the page's caption, as the
//   board sets a picked file's note.
// - "Chart setup from before OpenAlgo web sync" is the secondary Button, as Restore from a file.
// - The restore of a file without lists (chart items, strategies) is the primary Button, as it was.
// - A failure, and the restore that left lists out, are an InlineAlert in the loss tone (Ca14), as
//   Sign out shows its failed backup: the loss's soft ground inside a 1 dp edge of the loss at 40%,
//   radius 6, 12 dp in, the circled mark in the loss colour in a 16 by 20 lane, 8 dp from the
//   words, 14 on 20 in the text colour.
// Departures, each to keep what the screen already promised:
// - The buttons are the app's Button (src/ui/Button), at least 48 dp where the board's are 44;
//   while one works it shows the app's spinner alone, where the spec draws it beside the word.
// - The header's 1 dp rule in the line colour is not drawn: a native header takes no border, and
//   the stack's own shadow is not the board's rule. Its height (the board's 56) and Back (a 44 dp
//   target or more) are the platform's; iOS centres the title, Android sets it at the start, as
//   the board does.
// - The alert's circled mark is the platform's glyph (src/ui/Icon), where InlineAlert draws the v3
//   icon set's.
// - The board's MobileFooter (the gesture inset under a pushed screen) is not drawn: the body keeps
//   its 16 dp at the bottom, as the account sub-screens do.
// - Paper sets Mona Sans, which the app does not bundle: the system face stands in.
// If the boards differ, change this and BackupScreen.look.test.tsx.
import Constants from 'expo-constants'
import { Stack } from 'expo-router'
import { useEffect, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { type ChartRecordsCopy, useChartSync, useChartSyncState } from '~/core/chartsync/contract'
import { log } from '~/core/log/logger'
import { notifySuccess, notifyWarning } from '~/core/platform/haptics'
import { defaultDeps } from '~/core/services/deps'
import { useServices } from '~/core/services/services'
import { writeChartRecords } from '~/dom/gateway/chartStorage'
import type { PortfolioEntry } from '~/market/strategies/schemas'
import { useTrading, useWatchlists } from '~/market/trading'
import { WATCHLIST_LIMITS, type Watchlists } from '~/market/watchlists/model'
import { Button } from '~/ui/Button'
import { confirm } from '~/ui/confirm'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { toast } from '~/ui/Toast'
import { type Scheme, useTheme, withAlpha } from '~/ui/theme'
import {
  applyRestore,
  backupFileName,
  type ChartRecords,
  droppedNotice,
  fitBackup,
  parseBackup,
} from '../format'
import { backupNow } from '../index'
import { pickBackup, shareBackup } from '../io'

export const BACKUP_COPY = {
  intro:
    'A backup holds your watchlists, chart drawings and strategies. It never contains your sign-in or server address.',
  tooLarge: 'This file is too large to be an OpenAlgo backup.',
  notBackup: "This isn't an OpenAlgo Mobile backup file.",
  createFailed: 'Could not create the backup. Try again.',
  readFailed: 'Could not read that file. Try again.',
  restoreFailed: 'Could not restore the backup. Try again.',
  nothing: 'This backup has nothing to restore.',
  restored: 'Backup restored',
  restoredChart: (n: number) => `Restored ${n} chart ${n === 1 ? 'item' : 'items'}.`,
  restoredBoth: (lists: number, items: number) =>
    `Restored ${lists} ${lists === 1 ? 'list' : 'lists'} and ${items} chart ${items === 1 ? 'item' : 'items'}.`,
  restoredStrategies: (n: number) => `Restored ${n} ${n === 1 ? 'strategy' : 'strategies'}.`,
  strategyCount: (n: number) => `${n} ${n === 1 ? 'strategy' : 'strategies'}`,
  strategiesAdded: 'Strategies are added to yours; the ones you already have are kept.',
  chartOnly: (n: number) => `${n} chart ${n === 1 ? 'item' : 'items'}`,
  skipped: (keys: string[]) => `Skipped data this version can't read: ${keys.join(', ')}.`,
  trimmed: (n: number) => `${n} entries were over the limits and were left out.`,
  unlisted: (n: number) =>
    `${n} ${n === 1 ? 'entry names an exchange' : 'entries name an exchange'} OpenAlgo doesn't accept, left out.`,
  leftOut: (n: number) =>
    `Backup restored. ${n} ${n === 1 ? 'list was' : 'lists were'} left out: a phone holds at most ${WATCHLIST_LIMITS.lists} lists.`,
  summary: (lists: number, symbols: number) =>
    `${lists} ${lists === 1 ? 'list' : 'lists'}, ${symbols} ${symbols === 1 ? 'symbol' : 'symbols'}`,
  replaceTitle: (k: number) => `Replace your ${k} ${k === 1 ? 'watchlist' : 'watchlists'}?`,
  replaceBody: 'The lists on this phone are removed and the lists from the file take their place.',
  beforeSync: 'Chart setup from before OpenAlgo web sync',
  syncNote: "Chart drawings restored here are replaced by OpenAlgo web's at the next open.",
} as const

/** The screen's title, as the header shows it. */
export const BACKUP_TITLE = 'Back up and restore'

/** The pushed-screen title (MobileHeader, size "screen"): 18, semibold. */
export const HEADER_TITLE = { fontSize: 18, fontWeight: '600' } as const

const FAILED: IconName = { ios: 'exclamationmark.circle', android: 'error' }

/** Back up and restore's colours for one look: literal copies of the board's values. */
export type BackupLook = {
  /** The header's ground. */
  canvas: string
  /** The body's ground. */
  surface: string
  /** The secondary buttons' plate (src/ui/Button's secondary). */
  raised: string
  /** The rule over a picked file's block, and the secondary buttons' edge. */
  line: string
  /** The header's title and Back, the lead-in, the summary, the secondary words, the alert's words. */
  text: string
  /** The notes: a picked file's, the sync note, and what a backup left out. */
  text3: string
  /** Create a backup's fill (the primary Button). */
  ink: string
  /** Create a backup's word. */
  onInk: string
  /** Replace my watchlists' fill (the danger Button), and the alert's mark and edge. */
  loss: string
  /** Replace my watchlists' word. */
  onFill: string
  /** The alert's ground. */
  lossSoft: string
}

// From the boards a70L, a71L and a71X and the components MobileHeader (CaE1), Button (CaS) and
// InlineAlert (Ca14) of the Paper file "OpenAlgo Mobile v3", each look's roles of these names (the
// Foundations page's colour tokens, src/ui/v3-tokens.ts).
const BACKUP_DARK: BackupLook = {
  canvas: '#040404',
  surface: '#0a0a0a',
  raised: '#131313',
  line: '#1e1e1e',
  text: '#f3f3f3',
  text3: '#828282',
  ink: '#f3f3f3',
  onInk: '#0a0a0a',
  loss: '#ff5e5e',
  onFill: '#0a0a0a',
  lossSoft: '#491414',
}

const BACKUP_LIGHT: BackupLook = {
  canvas: '#f5f5f5',
  surface: '#ffffff',
  raised: '#f6f6f6',
  line: '#e3e3e3',
  text: '#0f0f0f',
  text3: '#6e6e6e',
  ink: '#0f0f0f',
  onInk: '#fcfcfc',
  loss: '#cd1622',
  onFill: '#ffffff',
  lossSoft: '#ffe7e5',
}

/** Back up and restore's colours for one look (Live light or Live dark). */
export function backupLook(scheme: Scheme): BackupLook {
  return scheme === 'dark' ? BACKUP_DARK : BACKUP_LIGHT
}

/** The failure alert's ground, edge, mark and words: InlineAlert in the loss tone. */
export function failureInk(look: BackupLook): {
  ground: string
  edge: string
  icon: string
  text: string
} {
  return {
    ground: look.lossSoft,
    edge: withAlpha(look.loss, 0.4),
    icon: look.loss,
    text: look.text,
  }
}

/** The kit's InlineAlert in the loss tone: the soft ground inside its 40% edge, the mark, the words. */
function FailureAlert({ testID, text, look }: { testID: string; text: string; look: BackupLook }) {
  const ink = failureInk(look)
  return (
    <View
      testID={testID}
      style={[styles.alert, { backgroundColor: ink.ground, borderColor: ink.edge }]}
    >
      <View style={styles.alertIcon}>
        <Icon testID={`${testID}-icon`} name={FAILED} size={16} color={ink.icon} />
      </View>
      <Text testID={`${testID}-text`} style={[styles.alertText, { color: ink.text }]}>
        {text}
      </Text>
    </View>
  )
}

/** No lists: a file of chart records alone restores those (parseBackup leaves an empty list out). */
const NO_LISTS: Watchlists = { version: 2, lists: [] }

/** The before-sync copy as a backup file, named apart from the backups themselves. */
async function shareBeforeSync(copy: ChartRecordsCopy, now: number) {
  const { text, dropped } = fitBackup({
    watchlists: NO_LISTS,
    chart: copy,
    now,
    appVersion: Constants.expoConfig?.version ?? 'unknown',
  })
  await shareBackup(
    text,
    backupFileName(now).replace('openalgo-backup-', 'openalgo-chart-before-sync-'),
  )
  return dropped
}

type Pending = {
  watchlists: Watchlists | null
  chart: ChartRecords
  strategies: PortfolioEntry[]
  notes: string[]
}

export function BackupScreen() {
  const { scheme } = useTheme()
  const look = backupLook(scheme)
  const trading = useTrading()
  const store = trading.watchlists
  const { storage } = useServices()
  const current = useWatchlists((w) => w.lists.length)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [dropped, setDropped] = useState<string | null>(null)
  const sync = useChartSync()
  const syncStatus = useChartSyncState()?.status.kind
  const [beforeSync, setBeforeSync] = useState<ChartRecordsCopy | null>(null)

  useEffect(() => {
    store
      .getState()
      .load()
      .catch((e) => log.warn('backup', 'could not load the watchlists', e))
  }, [store])

  useEffect(() => {
    if (!sync) return
    let live = true
    sync
      .beforeSync()
      .then((copy) => {
        if (live) setBeforeSync(copy)
      })
      .catch((e) => log.warn('backup', 'could not read the chart setup from before sync', e))
    return () => {
      live = false
    }
  }, [sync])

  const fail = (text: string, e?: unknown) => {
    if (e !== undefined) log.warn('backup', text, e)
    notifyWarning()
    setError(text)
  }

  const create = async () => {
    setBusy(true)
    setError(null)
    setDropped(null)
    try {
      const r = await backupNow(store, storage, defaultDeps.now(), trading.strategies)
      setDropped(droppedNotice(r.dropped))
    } catch (e) {
      fail(BACKUP_COPY.createFailed, e)
    } finally {
      setBusy(false)
    }
  }

  const shareCopy = async (copy: ChartRecordsCopy) => {
    setBusy(true)
    setError(null)
    setDropped(null)
    try {
      setDropped(droppedNotice(await shareBeforeSync(copy, defaultDeps.now())))
    } catch (e) {
      fail(BACKUP_COPY.createFailed, e)
    } finally {
      setBusy(false)
    }
  }

  const choose = async () => {
    setBusy(true)
    setError(null)
    setPending(null)
    try {
      const text = await pickBackup()
      if (text === null) return
      const r = parseBackup(text, defaultDeps.uuid)
      if (!r.ok)
        return fail(r.reason === 'too_large' ? BACKUP_COPY.tooLarge : BACKUP_COPY.notBackup)
      const notes: string[] = []
      if (r.skipped.length > 0) notes.push(BACKUP_COPY.skipped(r.skipped))
      if (r.trimmed > 0) notes.push(BACKUP_COPY.trimmed(r.trimmed))
      if (r.unlisted > 0) notes.push(BACKUP_COPY.unlisted(r.unlisted))
      const strategies = r.file.content.strategyPortfolio ?? []
      if (strategies.length > 0) notes.push(BACKUP_COPY.strategiesAdded)
      setPending({
        strategies,
        watchlists: r.file.content.watchlists ?? null,
        chart: {
          drawings: r.file.content.chartDrawings ?? [],
          prefs: r.file.content.chartPrefs ?? [],
        },
        notes,
      })
    } catch (e) {
      fail(BACKUP_COPY.readFailed, e)
    } finally {
      setBusy(false)
    }
  }

  /** Restores the file's lists (when it has any) and chart records: same key replaced, the rest kept. */
  const restore = async (
    incoming: Watchlists | null,
    chart: ChartRecords,
    strategies: PortfolioEntry[],
    mode: 'replace' | 'merge',
  ) => {
    setBusy(true)
    setError(null)
    try {
      // Chart records first: a same-key replace is idempotent, so a retry after a failure here
      // cannot duplicate lists (a merge of the lists is not idempotent).
      const items = await writeChartRecords(storage, chart)
      const added = strategies.length > 0 ? await trading.strategies.merge(strategies) : null
      let leftOut = 0
      if (incoming) {
        await store.getState().apply((w) => {
          const r = applyRestore(w, incoming, mode, defaultDeps.uuid)
          leftOut = r.leftOut
          return { next: r.value, result: 'ok' as const }
        })
      }
      // Strategy Portfolio's note shows again after a restore (ux-bar F12-05); it is no content,
      // so a failure here fails nothing
      await trading.strategies
        .showNote()
        .catch((e: unknown) => log.warn('backup', 'could not show the strategy note again', e))
      setPending(null)
      const chartNote =
        items === 0
          ? null
          : incoming && leftOut === 0
            ? BACKUP_COPY.restoredBoth(incoming.lists.length, items)
            : BACKUP_COPY.restoredChart(items)
      const strategyNote = added === null ? null : BACKUP_COPY.restoredStrategies(added)
      if (leftOut > 0) {
        const text = [BACKUP_COPY.leftOut(leftOut), chartNote, strategyNote]
          .filter(Boolean)
          .join(' ')
        notifyWarning()
        setError(text)
        toast(text)
      } else {
        notifySuccess()
        toast([chartNote, strategyNote].filter(Boolean).join(' ') || BACKUP_COPY.restored)
      }
    } catch (e) {
      fail(BACKUP_COPY.restoreFailed, e)
    } finally {
      setBusy(false)
    }
  }

  const replace = async (
    incoming: Watchlists,
    chart: ChartRecords,
    strategies: PortfolioEntry[],
  ) => {
    const ok = await confirm(
      BACKUP_COPY.replaceTitle(current),
      BACKUP_COPY.replaceBody,
      'Replace',
      {
        destructive: true,
      },
    )
    if (ok) await restore(incoming, chart, strategies, 'replace')
  }

  const found = pending?.watchlists ?? null
  const chartItems = pending ? pending.chart.drawings.length + pending.chart.prefs.length : 0
  const strategyItems = pending?.strategies.length ?? 0
  const caption = [styles.caption, { color: look.text3 }]
  return (
    <ScrollView
      style={{ backgroundColor: look.surface }}
      contentContainerStyle={styles.body}
      testID="backup-screen"
    >
      <Stack.Screen
        options={{
          headerShown: true,
          title: BACKUP_TITLE,
          headerStyle: { backgroundColor: look.canvas },
          headerTintColor: look.text,
          headerTitleStyle: { ...HEADER_TITLE, color: look.text },
          headerShadowVisible: false,
        }}
      />
      <Text testID="backup-intro" style={[styles.paragraph, { color: look.text }]}>
        {BACKUP_COPY.intro}
      </Text>
      <Button
        testID="backup-create"
        title="Create a backup"
        loading={busy}
        onPress={() => void create()}
      />
      <Button
        testID="backup-restore"
        title="Restore from a file"
        variant="secondary"
        loading={busy}
        onPress={() => void choose()}
      />
      {syncStatus === 'synced' || syncStatus === 'changed' ? (
        <Text testID="backup-sync-note" style={caption}>
          {BACKUP_COPY.syncNote}
        </Text>
      ) : null}
      {beforeSync ? (
        <Button
          testID="backup-before-sync"
          title={BACKUP_COPY.beforeSync}
          variant="secondary"
          loading={busy}
          onPress={() => void shareCopy(beforeSync)}
        />
      ) : null}
      {error ? <FailureAlert testID="backup-error" text={error} look={look} /> : null}
      {dropped ? (
        <Text testID="backup-dropped" style={caption}>
          {dropped}
        </Text>
      ) : null}
      {pending ? (
        <View style={[styles.found, { borderTopColor: look.line }]} testID="backup-found">
          <Text testID="backup-summary" style={[styles.summary, { color: look.text }]}>
            {[
              found
                ? BACKUP_COPY.summary(
                    found.lists.length,
                    found.lists.reduce((n, l) => n + l.items.length, 0),
                  )
                : null,
              chartItems > 0 ? BACKUP_COPY.chartOnly(chartItems) : null,
              strategyItems > 0 ? BACKUP_COPY.strategyCount(strategyItems) : null,
            ]
              .filter(Boolean)
              .join(', ') || BACKUP_COPY.nothing}
          </Text>
          {pending.notes.map((n) => (
            <Text key={n} testID="backup-note" style={caption}>
              {n}
            </Text>
          ))}
          {found ? (
            <>
              <Button
                testID="restore-replace"
                title="Replace my watchlists"
                variant="destructive"
                loading={busy}
                onPress={() => void replace(found, pending.chart, pending.strategies)}
              />
              <Button
                testID="restore-merge"
                title="Add to my watchlists"
                variant="secondary"
                loading={busy}
                onPress={() => void restore(found, pending.chart, pending.strategies, 'merge')}
              />
            </>
          ) : chartItems > 0 || strategyItems > 0 ? (
            <Button
              testID={chartItems > 0 ? 'restore-chart' : 'restore-strategies'}
              title={
                strategyItems === 0
                  ? 'Restore chart items'
                  : chartItems === 0
                    ? 'Restore strategies'
                    : 'Restore chart items and strategies'
              }
              loading={busy}
              onPress={() => void restore(null, pending.chart, pending.strategies, 'merge')}
            />
          ) : null}
        </View>
      ) : null}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  // the body on the surface, 16 dp in, its blocks 16 apart
  body: { padding: 16, gap: 16 },
  // the page's paragraph: 16 on a 24 dp line
  paragraph: { fontSize: 16, lineHeight: 24 },
  // the page's caption: 12 on a 16 dp line
  caption: { fontSize: 12, lineHeight: 16 },
  // a picked file's block: under a 1 dp rule, 16 dp below it, its parts 12 apart
  found: { gap: 12, paddingTop: 16, borderTopWidth: 1 },
  // the summary: 18 on a 28 dp line, 600
  summary: { fontSize: 18, lineHeight: 28, fontWeight: '600' },
  // InlineAlert: 12 dp in, radius 6, a 1 dp edge, the mark in a 16 by 20 lane 8 from the words
  alert: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderRadius: 6,
    borderWidth: 1,
  },
  alertIcon: { minWidth: 16, minHeight: 20, alignItems: 'center', justifyContent: 'center' },
  alertText: { flex: 1, fontSize: 14, lineHeight: 20 },
})

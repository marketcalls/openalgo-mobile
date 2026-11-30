// Back up and restore the watchlists, chart content and strategies (design 7.7). A restore
// shows what the file holds first and changes nothing until Replace is confirmed or Merge is tapped.
// Chart sync (its design 7.4, 12.5): the chart records the phone had before its first apply are
// offered as a file of their own, in the backup's format (so Restore reads it back), and on a
// profile whose chart follows OpenAlgo web the screen says a restored drawing lasts until the next
// open. The backup itself is unchanged.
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
import { Text } from '~/ui/Text'
import { toast } from '~/ui/Toast'
import { useTheme } from '~/ui/theme'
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
  const { c } = useTheme()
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
  return (
    <ScrollView contentContainerStyle={styles.body} testID="backup-screen">
      <Stack.Screen
        options={{
          headerShown: true,
          title: 'Back up and restore',
          headerStyle: { backgroundColor: c.background },
          headerTintColor: c.foreground,
          headerShadowVisible: false,
        }}
      />
      <Text>{BACKUP_COPY.intro}</Text>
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
        <Text testID="backup-sync-note" variant="caption" tone="muted">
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
      {error ? (
        <Text testID="backup-error" style={{ color: c.destructive }}>
          {error}
        </Text>
      ) : null}
      {dropped ? (
        <Text testID="backup-dropped" variant="caption" tone="muted">
          {dropped}
        </Text>
      ) : null}
      {pending ? (
        <View style={styles.group} testID="backup-found">
          <Text variant="heading" testID="backup-summary">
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
            <Text key={n} variant="caption" tone="muted" testID="backup-note">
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
  body: { padding: 16, gap: 16 },
  group: { gap: 12 },
})

// The funds figures (design 7.6): the available margin as the headline, with when it was read,
// then the used margin, collateral and the day's M2M, each in rupees. Refetched every
// `POLL_RATES.funds` while the segment is in front and nothing is blocked; a blocked screen shows
// what it last read, dimmed, under "Last updated".
import { useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
import type { Funds } from '~/core/http/schemas'
import { qk } from '~/core/query/keys'
import { istClock } from '~/core/realtime/marketHours'
import { POLL_RATES } from '~/core/realtime/polling'
import { useScreenActive } from '~/core/realtime/useScreenActive'
import { useServices } from '~/core/services/services'
import { useFunds } from '~/market/books/queries'
import { StaleNote } from '~/market/components/StaleNote'
import { useBrokerBlocked } from '~/market/session'
import { EmptyState } from '~/ui/EmptyState'
import { ErrorState } from '~/ui/ErrorState'
import { fmtRupee, fmtSignedRupee, signOf } from '~/ui/format'
import { Skeleton } from '~/ui/Skeleton'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'

type Field = keyof Funds

/** Under the headline; an M2M is a gain or a loss, so it carries its sign and colour. */
const ROWS: readonly { id: string; label: string; field: Field; signed?: boolean }[] = [
  { id: 'margin-used', label: 'Used margin', field: 'utiliseddebits' },
  { id: 'collateral', label: 'Collateral', field: 'collateral' },
  { id: 'm2m-unrealised', label: 'Unrealised M2M', field: 'm2munrealized', signed: true },
  { id: 'm2m-realised', label: 'Realised M2M', field: 'm2mrealized', signed: true },
]

const pad = (n: number) => String(n).padStart(2, '0')

/** `HH:MM:SS` in IST, whatever the device time zone. */
const istTime = (ms: number) => {
  const { hh, mm, ss } = istClock(ms)
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}`
}

const toneOf = (n: number | undefined) =>
  signOf(n) > 0 ? 'profit' : signOf(n) < 0 ? 'loss' : 'default'

export function FundsView() {
  const { c } = useTheme()
  const s = useServices()
  const blocked = useBrokerBlocked()
  const active = useScreenActive()
  const q = useFunds({ enabled: true })
  const pid = s.profile.get().id
  const on = active && !blocked

  useEffect(() => {
    if (!on) return
    return s.polling.register(
      {
        kind: 'custom',
        intervalMs: () => POLL_RATES.funds,
        run: async () => {
          await s.queryClient.invalidateQueries({ queryKey: qk.funds(pid) })
        },
      },
      true,
    )
  }, [on, s, pid])

  if (q.data === undefined) {
    if (blocked) return <EmptyState title="The funds can't be read right now." />
    if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />
    return <Skeleton />
  }
  const stale = blocked || q.isRefetchError
  return (
    <View testID="funds-view" style={styles.fill}>
      {stale ? <StaleNote at={q.dataUpdatedAt} /> : null}
      <View style={{ opacity: stale ? 0.5 : 1 }}>
        <View style={[styles.headline, { borderBottomColor: c.border }]}>
          <Text variant="caption" tone="muted">
            Available margin
          </Text>
          <Text variant="title" testID="funds-available" style={styles.big}>
            {fmtRupee(q.data.availablecash)}
          </Text>
          {stale ? null : (
            <Text variant="caption" tone="muted" testID="funds-updated">
              {`Updated ${istTime(q.dataUpdatedAt)}`}
            </Text>
          )}
        </View>
        {ROWS.map((r) => {
          const v = q.data[r.field]
          return (
            <View key={r.id} style={[styles.row, { borderBottomColor: c.border }]}>
              <Text tone="muted" style={styles.label}>
                {r.label}
              </Text>
              <Text variant="mono" tone={r.signed ? toneOf(v) : 'default'} testID={`funds-${r.id}`}>
                {r.signed ? fmtSignedRupee(v) : fmtRupee(v)}
              </Text>
            </View>
          )
        })}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  headline: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 14,
    gap: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  big: { fontSize: 30, fontVariant: ['tabular-nums'] },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    minHeight: 52,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  label: { flex: 1 },
})

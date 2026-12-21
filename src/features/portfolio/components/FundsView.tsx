// The funds figures (design 7.6): the available margin as the headline, with when it was read,
// then the used margin, collateral and the day's M2M, each in rupees. Refetched every
// `POLL_RATES.funds` while the segment is in front and nothing is blocked; a blocked screen shows
// what it last read, dimmed, under "Last updated".
// The v3 look is the component "FundsView" (CaEJ) on the boards "Portfolio / Live dark / Funds" and
// "Portfolio / Live light / Funds" (Paper file "OpenAlgo Mobile v3", page "Pa9 Portfolio"): the
// headline on the canvas, 20 dp above and below and 16 at the sides, ruled off in the line colour,
// its caption 12 uppercase and tracked in text 3, the available margin 30 in the mono face, and the
// time it was read 12 in text 3; then each row at least 52 dp on the surface, 16 at the sides, the
// label 14 in text 2 and the figure 14 in the mono face (an M2M in profit green or loss red, a flat
// one in the text colour), ruled off in the grid colour but for the last.
// Departures: the board fades a stale body to 50%, which takes every text under 4.5:1 (Live
// light's caption comes to about 2:1 on the canvas); here a stale body recedes through the quieter
// text colours instead (staleInks), each at full strength, so every text keeps 4.5:1. The board's
// caption is set at 90% width, which React Native cannot draw, and its stale note is the app's
// shared StaleNote (text 3, 6 dp above and below, where the board's is text 2, 12 dp above).
import { useEffect } from 'react'
import { Platform, StyleSheet, View } from 'react-native'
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
import { type Scheme, useTheme } from '~/ui/theme'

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

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The funds view's colours for one look: literal copies of the board's values. */
export type FundsLook = {
  /** The headline's ground. */
  canvas: string
  /** The rows' ground. */
  surface: string
  /** The rule under the headline. */
  line: string
  /** The rule under each row but the last. */
  grid: string
  /** The available margin, an unsigned figure, and a flat M2M. */
  text: string
  /** The rows' labels. */
  text2: string
  /** The headline's caption and the time the funds were read. */
  text3: string
  /** An M2M above zero. */
  profit: string
  /** An M2M below zero. */
  loss: string
}

// Read from the Paper file "OpenAlgo Mobile v3": board "Portfolio / Live light / Funds" (a6S5;
// FundsView a6S8, headline a6S8.g, rows a6S8.a) and "Portfolio / Live dark / Funds" (a6QT;
// FundsView a6QY, headline a6QY.g, rows a6QY.a), with the FundsView component's tones (CaEJ).
const FUNDS_LIGHT: FundsLook = {
  canvas: '#f5f5f5',
  surface: '#ffffff',
  line: '#e3e3e3',
  grid: '#f0f0f0',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
  profit: '#007a34',
  loss: '#cd1622',
}

const FUNDS_DARK: FundsLook = {
  canvas: '#040404',
  surface: '#0a0a0a',
  line: '#1e1e1e',
  grid: '#141414',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
  profit: '#3ddf7d',
  loss: '#ff5e5e',
}

/** The funds view's colours for one look (Live light or Live dark). */
export function fundsLook(scheme: Scheme): FundsLook {
  return scheme === 'dark' ? FUNDS_DARK : FUNDS_LIGHT
}

/** Which colour each of the view's texts takes. */
export type FundsInks = {
  /** "Available margin" over the headline figure, and the time the funds were read. */
  caption: string
  /** The available margin. */
  available: string
  /** A row's label. */
  label: string
  /** An unsigned figure, or an M2M that is neither above nor below zero (or unknown). */
  figure: string
}

/** Fresh funds' inks: the board's. */
export const freshInks = (look: FundsLook): FundsInks => ({
  caption: look.text3,
  available: look.text,
  label: look.text2,
  figure: look.text,
})

/**
 * Stale funds' inks (blocked, or the last refetch failed): each text one step quieter than fresh
 * funds', at full strength, where the board fades the whole body to 50% (see the departure above).
 * An M2M keeps its profit green or loss red.
 */
export const staleInks = (look: FundsLook): FundsInks => ({
  caption: look.text3,
  available: look.text2,
  label: look.text3,
  figure: look.text2,
})

/** A figure's colour: an M2M in profit green above zero and loss red below, else the figure ink. */
export const fundsFigureInk = (
  n: number | undefined,
  signed: boolean,
  look: FundsLook,
  ink: FundsInks,
) => {
  if (!signed) return ink.figure
  const tone = toneOf(n)
  return tone === 'profit' ? look.profit : tone === 'loss' ? look.loss : ink.figure
}

export function FundsView() {
  const { scheme } = useTheme()
  const look = fundsLook(scheme)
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
  const ink = stale ? staleInks(look) : freshInks(look)
  return (
    <View testID="funds-view" style={[styles.fill, { backgroundColor: look.surface }]}>
      {stale ? <StaleNote at={q.dataUpdatedAt} /> : null}
      <View testID="funds-body">
        <View
          testID="funds-headline"
          style={[styles.headline, { backgroundColor: look.canvas, borderBottomColor: look.line }]}
        >
          <Text variant="caption" style={[styles.caption, { color: ink.caption }]}>
            Available margin
          </Text>
          <Text
            variant="title"
            testID="funds-available"
            style={[styles.big, { color: ink.available }]}
          >
            {fmtRupee(q.data.availablecash)}
          </Text>
          {stale ? null : (
            <Text
              variant="caption"
              testID="funds-updated"
              style={[styles.updated, { color: ink.caption }]}
            >
              {`Updated ${istTime(q.dataUpdatedAt)}`}
            </Text>
          )}
        </View>
        {ROWS.map((r, i) => {
          const v = q.data[r.field]
          const last = i === ROWS.length - 1
          return (
            <View
              key={r.id}
              testID={`funds-row-${r.id}`}
              style={[styles.row, last ? null : [styles.ruled, { borderBottomColor: look.grid }]]}
            >
              <Text style={[styles.label, { color: ink.label }]}>{r.label}</Text>
              <Text
                variant="mono"
                testID={`funds-${r.id}`}
                style={[styles.figure, { color: fundsFigureInk(v, !!r.signed, look, ink) }]}
              >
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
  // the board's headline: 20 above and below, 16 at the sides, 4 between the lines, a 1 dp rule
  headline: {
    paddingHorizontal: 16,
    paddingVertical: 20,
    gap: 4,
    borderBottomWidth: 1,
  },
  // "Available margin": 12, medium, uppercase, tracked 0.06 em
  caption: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.72,
    textTransform: 'uppercase',
  },
  // the available margin: 30 in the mono face, medium, tracked -0.02 em
  big: {
    fontFamily: MONO_FONT,
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '500',
    letterSpacing: -0.6,
    fontVariant: ['tabular-nums'],
  },
  updated: { fontSize: 12, lineHeight: 16 },
  // the board's row: at least 52 dp, 16 at the sides
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    minHeight: 52,
  },
  // a 1 dp rule in the grid colour under every row but the last
  ruled: { borderBottomWidth: 1 },
  // the label in the sans face (the app's own)
  label: { flex: 1, fontSize: 14, lineHeight: 20 },
  figure: {
    fontFamily: MONO_FONT,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
})

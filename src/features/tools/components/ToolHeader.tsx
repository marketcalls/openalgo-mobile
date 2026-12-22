// A tool screen's header (design 7.8, Kite's quiet chrome): one 52 dp row with back, the tool's
// name and the server's mode, then one fixed-height line under it, so the page below never
// resizes. The line says how fresh the page's figures are, or what it is doing, and ends with the
// connection badges that are true (the mode is in the row above: one badge, not two). A tool with
// a choice of its own (Vol Surface's Map | 3D) has it in the row, before the mode.
// The v3 look is the header of the component "ToolFrame" (CaEW) on the boards "Hosted tool / Live
// dark" and "Hosted tool / Live light" (with "… / Loading" and "… / Didn't load"; Paper file
// "OpenAlgo Mobile v3", page "PaA Tools"), with its "ModePlate" (CaU): the header on the canvas
// ground (the status bar's too) over a 1 dp rule in the line colour. The row is 52 high, 4 dp
// between its parts and 8 at its end: Back a 44 dp square with the chevron (22) in the text colour,
// the title 18 (600) on a 28 dp line in the text colour, then the mode as a 20 dp plate (LIVE on
// the ink fill, ANALYZE in the accent on the accent soft plate inside a dashed accent edge; LIVE is
// red here, see below). The line under it is 24 high, 16 at the sides, its words 12 mono on a
// 16 dp line in text 2 (a failure in the warning colour), and a load's progress a 2 dp bar in the
// accent along its foot. Departures, each to keep what the header already promised:
// - LIVE is red, the app's danger tone (src/ui/Badge: the loss fill, its word on-fill), as
//   StatusBadges, the chart, the option chain and the review's ModeBadge (this header's mode at
//   v0.5.1) draw it, where the board puts it on the ink fill: on the screens that place held orders
//   and baskets, LIVE reads as it does everywhere else (review 2026-12-21). Its word reads 5.62:1
//   in Live light and 6.61:1 in Live dark.
// - The board's refresh button at the row's end (refresh-cw, 18, in text 2) is not drawn: the way
//   to load again is the page's own button, which the line names ("Tap Refresh to retry."), and a
//   header button would send the hosted page something it is not sent today.
// - The connection badges that are true stay at the line's end (the board's state has none).
// - Vol Surface's Map | 3D is not on the board: it is the v3 "Segmented" (Ca1I) on the canvas
//   ground at size 36 (the surface track, the picked segment raised inside a line edge, its word in
//   the text colour, the other in text 2; words, so the sans face). The Paper's Segmented and
//   src/ui/Segmented take no presses, so the header draws it; its 32 dp segments take 6 dp of slop
//   above and below for a 44 dp target, and are 44 wide at the least.
// - The plate is at least 20 dp high rather than exactly, so a word grown by the OS font (to 1.3)
//   is not clipped.
// - Paper sets Mona Sans and Geist Mono, which the app does not bundle: the system face and the
//   platform mono stand in.
// - The simulation note under the header, and the page's loading cover and Reload message, are the
//   screen's (ToolScreen, ToolSkeleton), not the header's.
import { type ReactNode, useEffect, useState } from 'react'
import { Platform, Pressable, StyleSheet, View } from 'react-native'
import { useStore } from 'zustand'
import type { StoreApi } from 'zustand/vanilla'
import { istClock } from '~/core/realtime/marketHours'
import { useConnection } from '~/core/services/connection'
import type { SurfaceMode } from '~/dom/bridge/protocol'
import { MODE_LABEL } from '~/market/orders/confirmWrite'
import { Icon, type IconName } from '~/ui/Icon'
import { StatusBadges } from '~/ui/StatusBadges'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import type { ToolStatus } from '../hooks/useToolGateway'
import { cappedLine } from '../model'

// the board's chevron on both platforms
const BACK: IconName = { ios: 'chevron.left', android: 'chevron_left' }
/** A pass or download out longer than this says it is working, with the time it has taken. */
export const WORKING_AFTER_MS = 600
/** The board's row: 52 dp. */
export const ROW_HEIGHT = 52
/** The line's height: a 12 sp line at the largest font scale it allows (the board's 24). */
export const LINE_HEIGHT = 24
const MAX_SCALE = 1.3

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The tool header's colours for one look: literal copies of the board's values. */
export type ToolHeaderLook = {
  /** The header's ground, from the status bar to the rule under the line. */
  canvas: string
  /** The Map | 3D track. */
  surface: string
  /** The picked Map | 3D segment. */
  raised: string
  /** The rule under the header, and the picked segment's edge. */
  line: string
  /** Back's chevron, the title, and the picked segment's word. */
  text: string
  /** The line's words, and the other segment's word. */
  text2: string
  /** A load's progress bar; ANALYZE's word and dashed edge. */
  accent: string
  /** ANALYZE's plate. */
  accentSoft: string
  /** The LIVE plate and its edge (see above). */
  loss: string
  /** LIVE's word. */
  onFill: string
  /** The line when the last update failed, or contracts are without live prices. */
  warning: string
}

// Read from the Paper file "OpenAlgo Mobile v3": board "Hosted tool / Live light" (a6Z3; ToolFrame
// a6Z6) and "Hosted tool / Live dark" (a6YX; ToolFrame a6Z0), with the ToolFrame component's tones
// (CaEW), the ModePlate's (CaU) and the Segmented's on the canvas ground (Ca1I).
const TOOL_HEADER_LIGHT: ToolHeaderLook = {
  canvas: '#f5f5f5',
  surface: '#ffffff',
  raised: '#f6f6f6',
  line: '#e3e3e3',
  text: '#0f0f0f',
  text2: '#525252',
  accent: '#c003a0',
  accentSoft: '#ffe6f7',
  loss: '#cd1622',
  onFill: '#ffffff',
  warning: '#976200',
}

const TOOL_HEADER_DARK: ToolHeaderLook = {
  canvas: '#040404',
  surface: '#0a0a0a',
  raised: '#131313',
  line: '#1e1e1e',
  text: '#f3f3f3',
  text2: '#ababab',
  accent: '#f94ad3',
  accentSoft: '#401035',
  loss: '#ff5e5e',
  onFill: '#0a0a0a',
  warning: '#f9c635',
}

/** The tool header's colours for one look (Live light or Live dark). */
export function toolHeaderLook(scheme: Scheme): ToolHeaderLook {
  return scheme === 'dark' ? TOOL_HEADER_DARK : TOOL_HEADER_LIGHT
}

/** The line's colour: text 2, or the warning colour for a warning. */
export function lineInk(tone: Subtitle['tone'], look: ToolHeaderLook): string {
  return tone === 'warning' ? look.warning : look.text2
}

/**
 * The mode plate's colours: LIVE red (the loss fill, its word on-fill: the Badge's danger tone, as
 * StatusBadges draws LIVE), ANALYZE on the accent soft plate.
 */
export function toolModePlate(
  mode: 'live' | 'analyze',
  look: ToolHeaderLook,
): { plate: string; edge: string; edgeStyle: 'solid' | 'dashed'; ink: string } {
  return mode === 'live'
    ? { plate: look.loss, edge: look.loss, edgeStyle: 'solid', ink: look.onFill }
    : { plate: look.accentSoft, edge: look.accent, edgeStyle: 'dashed', ink: look.accent }
}

/** A Map | 3D segment's colours: picked, raised inside the line in the text colour; else bare, text 2. */
export function surfaceSegment(
  on: boolean,
  look: ToolHeaderLook,
): { plate: string; edge: string; ink: string } {
  return on
    ? { plate: look.raised, edge: look.line, ink: look.text }
    : { plate: 'transparent', edge: 'transparent', ink: look.text2 }
}

const two = (n: number) => String(n).padStart(2, '0')
/** `14:32:05` in IST. */
export function istTime(ms: number): string {
  const { hh, mm, ss } = istClock(ms)
  return `${two(hh)}:${two(mm)}:${two(ss)}`
}

export type Subtitle = {
  text: string
  tone: 'muted' | 'warning'
  progress?: number
}

/**
 * What the line says, the first that applies: a load's progress; the last update failed (with the page's own way to retry, `retry`); the socket's caps leave contracts
 * without live prices; a long pass or download is working; the figures are updating; when they
 * were last updated.
 */
export function toolSubtitle(st: ToolStatus, deviceNow: number, retry = 'Refresh'): Subtitle {
  if (st.progress) {
    const { label, done, total } = st.progress
    return {
      text: `${label}: ${done} of ${total}`,
      tone: 'muted',
      progress: total > 0 ? done / total : 0,
    }
  }
  if (st.last && !st.last.ok) {
    // the server's sentence, then the way on, each closed by its own full stop
    const said = st.last.message.replace(/[.!?]+$/, '')
    const why = said === '' ? '' : ` · ${said}`
    return {
      text: `Couldn't update · ${istTime(st.last.at)}${why}. Tap ${retry} to retry.`,
      tone: 'warning',
    }
  }
  if (st.capped > 0) return { text: cappedLine(st.capped), tone: 'warning' }
  if (st.longSince !== null && deviceNow - st.longSince > WORKING_AFTER_MS) {
    const sec = Math.floor((deviceNow - st.longSince) / 1000)
    return { text: `Working… ${Math.floor(sec / 60)}:${two(sec % 60)}`, tone: 'muted' }
  }
  if (st.updating > 0) return { text: 'Updating…', tone: 'muted' }
  if (st.last?.ok) return { text: `Updated ${istTime(st.last.at)}`, tone: 'muted' }
  return { text: '', tone: 'muted' }
}

/** The line re-reads the time each second while a long pass is out (its m:ss). */
function useTicking(on: boolean): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!on) return
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [on])
  return now
}

export function ToolHeader(p: {
  title: string
  topInset: number
  status: StoreApi<ToolStatus>
  onBack: () => void
  /** A tap on the title scrolls the page to its top. */
  onTitle: () => void
  /** The page's button that loads its figures again, which a failure names (RETRY_WORD). */
  retry?: string
  /** The tool's own control in the row, before the mode. */
  accessory?: ReactNode
}) {
  const { scheme } = useTheme()
  const look = toolHeaderLook(scheme)
  const conn = useConnection()
  const st = useStore(p.status)
  const now = useTicking(st.longSince !== null)
  const line = toolSubtitle(st, now, p.retry)
  return (
    <View
      testID="tool-header"
      style={[
        styles.wrap,
        { paddingTop: p.topInset, backgroundColor: look.canvas, borderBottomColor: look.line },
      ]}
    >
      <View testID="tool-header-row" style={styles.row}>
        <Pressable
          testID="tool-back"
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={p.onBack}
          style={styles.back}
        >
          <Icon name={BACK} size={22} color={look.text} />
        </Pressable>
        <Pressable
          testID="tool-title"
          accessibilityRole="header"
          accessibilityHint="Scrolls to the top"
          onPress={p.onTitle}
          style={styles.title}
        >
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={MAX_SCALE}
            style={[styles.titleText, { color: look.text }]}
          >
            {p.title}
          </Text>
        </Pressable>
        {p.accessory}
        {conn.analyzer === 'unknown' ? null : (
          <ModePlate mode={conn.analyzer} look={look} testID="tool-mode" />
        )}
      </View>
      <View testID="tool-subtitle" style={styles.line}>
        <Text
          testID="tool-subtitle-text"
          numberOfLines={1}
          maxFontSizeMultiplier={MAX_SCALE}
          style={[styles.lineText, { color: lineInk(line.tone, look) }]}
        >
          {line.text}
        </Text>
        <StatusBadges
          transport={conn.transport}
          feed={conn.feed}
          brokerSession={conn.brokerSession}
          analyzer={conn.analyzer}
          mode={false}
        />
        {line.progress !== undefined ? (
          <View
            testID="tool-progress"
            style={[
              styles.bar,
              { backgroundColor: look.accent, width: `${Math.round(line.progress * 100)}%` },
            ]}
          />
        ) : null}
      </View>
    </View>
  )
}

/**
 * The mode as the board's plate, with its id on the label (so a flow reads the id and the text
 * from one node, as ModeBadge does) and the header's font bound.
 */
function ModePlate(p: { mode: 'live' | 'analyze'; look: ToolHeaderLook; testID: string }) {
  const m = toolModePlate(p.mode, p.look)
  return (
    <View
      testID={`${p.testID}-plate`}
      style={[
        styles.plate,
        { backgroundColor: m.plate, borderColor: m.edge, borderStyle: m.edgeStyle },
      ]}
    >
      <Text
        testID={p.testID}
        maxFontSizeMultiplier={MAX_SCALE}
        style={[styles.modeLabel, { color: m.ink }]}
      >
        {MODE_LABEL[p.mode]}
      </Text>
    </View>
  )
}

/** A Map | 3D segment's slop: 32 dp high, it answers to a 44 dp target. */
export const SURFACE_SLOP = { top: 6, bottom: 6 } as const

/** Vol Surface's Map | 3D (ux-bar F12-07): the strike × expiry map, or the 3D surface. */
export function SurfaceSwitch(p: { mode: SurfaceMode; onChange: (m: SurfaceMode) => void }) {
  const { scheme } = useTheme()
  const look = toolHeaderLook(scheme)
  return (
    <View testID="tool-vs" style={[styles.switch, { backgroundColor: look.surface }]}>
      {SURFACE_CHOICES.map(({ mode, label, testID }) => {
        const on = mode === p.mode
        const k = surfaceSegment(on, look)
        return (
          <Pressable
            key={mode}
            testID={testID}
            accessibilityRole="button"
            accessibilityLabel={label === '3D' ? '3D surface' : 'Map'}
            accessibilityState={{ selected: on }}
            hitSlop={SURFACE_SLOP}
            onPress={() => p.onChange(mode)}
            style={[styles.segment, { backgroundColor: k.plate, borderColor: k.edge }]}
          >
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={MAX_SCALE}
              style={[styles.segmentText, { color: k.ink }]}
            >
              {label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

const SURFACE_CHOICES: readonly { mode: SurfaceMode; label: string; testID: string }[] = [
  { mode: 'map', label: 'Map', testID: 'tool-vs-map' },
  { mode: '3d', label: '3D', testID: 'tool-vs-3d' },
]

const styles = StyleSheet.create({
  // the board's header: the canvas over a 1 dp rule (colours from the look)
  wrap: { borderBottomWidth: 1 },
  row: {
    height: ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingRight: 8,
  },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, minWidth: 0, minHeight: 44, justifyContent: 'center' },
  titleText: { fontSize: 18, lineHeight: 28, fontWeight: '600' },
  line: {
    height: LINE_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    overflow: 'hidden',
  },
  lineText: {
    flex: 1,
    minWidth: 0,
    fontFamily: MONO_FONT,
    fontSize: 12,
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  },
  // the board's ModePlate (size 20): 20 high (it grows with the OS font), 6 at the sides, radius 4,
  // a 1 dp edge
  plate: {
    minHeight: 20,
    paddingHorizontal: 6,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // 0.06 em of 12
  modeLabel: {
    fontFamily: MONO_FONT,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.72,
  },
  // the Segmented at size 36 (Ca1I): 36 high (it grows with the OS font), 2 dp inside, radius 6
  switch: {
    flexDirection: 'row',
    alignItems: 'stretch',
    minHeight: 36,
    padding: 2,
    borderRadius: 6,
  },
  // its segment: 11 at the sides, radius 4, a 1 dp edge; 44 wide at the least (a 44 dp target)
  segment: {
    minWidth: 44,
    minHeight: 32,
    paddingHorizontal: 11,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // size 36 and up: 14 on a 20 dp line (500); words, so the sans face
  segmentText: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  bar: { position: 'absolute', left: 0, bottom: 0, height: 2 },
})

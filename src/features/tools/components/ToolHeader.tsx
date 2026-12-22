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
//   ground at size 44 (the surface track, 2 dp inside, radius 6; words, so the sans face), its
//   picked segment in the app's shared selected look (src/ui/Segmented's segmentedLook): the
//   accent soft inside the accent edge, its word the accent at 600, the other bare on the track in
//   text 2 at 500. The Segmented's lift, a raised segment inside the line, read 1.08:1 (its edge
//   1.28:1) on the surface track in Live light, so Map and 3D barely differed; the accent edge
//   reads 5.58:1 on the track in Live light and 6.55:1 in Live dark, the picked word 4.76:1 and
//   5.17:1 on its accent soft (review 2026-12-22). The Paper's Segmented and src/ui/Segmented take
//   no presses, so the header draws it. The switch is 44 high, not 36: a slop counts only inside
//   the segment's parent, so on the 36 dp switch each segment answered to 36. Each 40 dp segment
//   takes the 2 dp of slop the switch's inset holds above and below, for a 44 dp target, and is
//   44 wide at the least.
// - The title shrinks to stay whole beside Map | 3D and the mode (toolTitleSize), to 14 dp drawn
//   at the least, past which it is cut at its end: at 360 dp and the OS font's 1.3, 'Vol Surface'
//   beside Map | 3D and ANALYZE was cut (review 2026-12-22). React Native 0.88's layout never
//   reads minimumFontScale, so the size is reckoned here, from the window and the measured widths
//   of the titles and the words beside them. The mode's word and the Map | 3D words grow with the
//   OS font to 1.15 rather than 1.3, so the title keeps its room; ANALYZE and LIVE never shrink.
// - The plate is at least 20 dp high rather than exactly, so a word grown by the OS font (to 1.15)
//   is not clipped.
// - Paper sets Mona Sans and Geist Mono, which the app does not bundle: the system face and the
//   platform mono stand in.
// - The simulation note under the header, and the page's loading cover and Reload message, are the
//   screen's (ToolScreen, ToolSkeleton), not the header's.
import { useEffect, useState } from 'react'
import { Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native'
import { useStore } from 'zustand'
import type { StoreApi } from 'zustand/vanilla'
import { istClock } from '~/core/realtime/marketHours'
import { useConnection } from '~/core/services/connection'
import type { SurfaceMode } from '~/dom/bridge/protocol'
import { MODE_LABEL } from '~/market/orders/confirmWrite'
import { drawnScale, monoWidth } from '~/ui/fitText'
import { Icon, type IconName } from '~/ui/Icon'
import { segmentInk } from '~/ui/Segmented'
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
/** How far the OS font grows the title and the line. */
const MAX_SCALE = 1.3
/**
 * How far it grows the mode's word and the Map | 3D words, which share the row with the title: less
 * than the title, so the title keeps its room at 1.3.
 */
const TAG_MAX_SCALE = 1.15

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

// The row across, as the styles below draw it: Back's 44 dp square, 4 dp between the parts, 8 at
// the row's end; the title 18 sp; the mode's word 12 sp mono 0.06 em apart, its plate 6 dp in at
// the sides; Map | 3D 44 high, 2 dp inside, each segment 11 dp in at the sides and 44 wide at the
// least, its word 14 sp; each edge 1 dp.
const BACK_SIZE = 44
const ROW_GAP = 4
const ROW_END = 8
const TITLE_SIZE = 18
/** The least the title is drawn at, in dp: past it, the title is cut at its end. */
const TITLE_LEAST_DP = 14
const MODE_SIZE = 12
const MODE_SPACING = 0.72
const PLATE_INSET = 6
const SWITCH_HEIGHT = 44
const SWITCH_INSET = 2
const SEGMENT_INSET = 11
const SEGMENT_MIN = 44
const SEGMENT_SIZE = 14
const EDGE = 1

/**
 * Each tool page's title, and each Map | 3D word, in ems of its size, rounded up: the widest of the
 * system font, SF, at 600 to 800 and 14 to 23.4 pt (the title is 600, iOS's Bold Text draws it
 * heavier, and SF is wider the smaller it is drawn), Roboto Bold and Noto Sans Bold, measured
 * 2026-12-22 with CoreText (ToolHeader.fit.test.tsx holds the measures).
 */
const TITLE_EMS: Readonly<Record<string, number>> = {
  'Vol Surface': 5.84,
  'Portfolio Backtester': 10.29,
  'Portfolio Analyzer': 9.23,
  'Strategy Portfolio': 9.14,
  'Strategy Builder': 8.36,
  'Gamma Density': 8.01,
  'Sector Rotation': 7.96,
  'GEX Dashboard': 7.92,
  'SIP Backtester': 7.54,
  'Straddle Chart': 7.5,
  'Option Greeks': 7.26,
  'Strike Profile': 6.68,
  'OI Tracker': 5.25,
  'OI Range': 4.58,
  'Max Pain': 4.55,
  'IV Smile': 4.16,
}
const SURFACE_EMS: Readonly<Record<string, number>> = { Map: 2.18, '3D': 1.43 }
/** A word not measured above: 0.7 em a glyph, past the measured titles' widest (0.61, GEX Dashboard). */
const GLYPH_EM = 0.7
/** What a width estimate keeps spare, as src/ui/fitText's does: 3% of the word, and 2 dp. */
const SPARE_RATIO = 0.03
const SPARE_DP = 2

const emsOf = (table: Readonly<Record<string, number>>, word: string) =>
  table[word] ?? [...word].length * GLYPH_EM
/** The most a one-line sans word of `ems` drawn at `dp` takes, in dp, its spare included. */
const sansWidth = (ems: number, dp: number) => ems * (1 + SPARE_RATIO) * dp + SPARE_DP

/**
 * The width the row leaves the title on a `width` dp window at the OS font scale `fontScale`: the
 * window's, less Back, Map | 3D when the tool has it, the mode's plate when the mode is known, the
 * gaps between them and the row's end. Android spaces the mode's letters by the OS font, past the
 * word's own bound, so the spacing is taken at the OS font scale.
 */
export function toolTitleRoom(p: {
  width: number
  fontScale: number
  mode: 'live' | 'analyze' | 'unknown'
  surface: boolean
}): number {
  const tag = drawnScale(p.fontScale, TAG_MAX_SCALE)
  let room = p.width - ROW_END - BACK_SIZE - ROW_GAP
  if (p.surface) {
    room -= ROW_GAP + 2 * SWITCH_INSET
    for (const { label } of SURFACE_CHOICES) {
      const word = sansWidth(emsOf(SURFACE_EMS, label), SEGMENT_SIZE * tag)
      room -= Math.max(SEGMENT_MIN, word + 2 * (SEGMENT_INSET + EDGE))
    }
  }
  if (p.mode !== 'unknown') {
    const word = MODE_LABEL[p.mode]
    room -=
      ROW_GAP +
      monoWidth(word, MODE_SIZE * tag) +
      [...word].length * MODE_SPACING * p.fontScale +
      2 * (PLATE_INSET + EDGE)
  }
  return room
}

/**
 * The title's size, in sp as the style takes it, in `room` dp at the OS font scale `fontScale`:
 * the board's 18 when it fits, else as large as fits, never under 14 dp drawn.
 */
export function toolTitleSize(title: string, room: number, fontScale: number): number {
  const scale = drawnScale(fontScale, MAX_SCALE)
  const fits = (room - SPARE_DP) / (emsOf(TITLE_EMS, title) * (1 + SPARE_RATIO) * scale)
  return Math.max(Math.min(TITLE_SIZE, fits), TITLE_LEAST_DP / scale)
}

/** The tool header's colours for one look: literal copies of the board's values. */
export type ToolHeaderLook = {
  /** The header's ground, from the status bar to the rule under the line. */
  canvas: string
  /** The Map | 3D track. */
  surface: string
  /** The rule under the header. */
  line: string
  /** Back's chevron and the title. */
  text: string
  /** The line's words, and the Map | 3D word not picked (src/ui/Segmented's). */
  text2: string
  /** A load's progress bar; ANALYZE's word and dashed edge; the picked Map | 3D segment's edge
   *  and word (src/ui/Segmented's). */
  accent: string
  /** ANALYZE's plate; the picked Map | 3D segment (src/ui/Segmented's). */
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
  /** Vol Surface's Map | 3D, in the row before the mode: the page's mode and how to change it. */
  surface?: { mode: SurfaceMode; onChange: (m: SurfaceMode) => void }
}) {
  const { scheme } = useTheme()
  const look = toolHeaderLook(scheme)
  const conn = useConnection()
  const st = useStore(p.status)
  const now = useTicking(st.longSince !== null)
  const line = toolSubtitle(st, now, p.retry)
  // the title's room: the row's reckoned from the window, or the room it is laid out at when that
  // is less (a face wider than the measures), so the title never grows once drawn
  const win = useWindowDimensions()
  const [laid, setLaid] = useState<number | null>(null)
  const reckoned = toolTitleRoom({
    width: win.width,
    fontScale: win.fontScale,
    mode: conn.analyzer,
    surface: p.surface !== undefined,
  })
  const titleSize = toolTitleSize(
    p.title,
    laid === null ? reckoned : Math.min(laid, reckoned),
    win.fontScale,
  )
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
          onLayout={(e) => setLaid(e.nativeEvent.layout.width)}
          style={styles.title}
        >
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={MAX_SCALE}
            style={[styles.titleText, { color: look.text, fontSize: titleSize }]}
          >
            {p.title}
          </Text>
        </Pressable>
        {p.surface ? <SurfaceSwitch mode={p.surface.mode} onChange={p.surface.onChange} /> : null}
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
 * from one node, as ModeBadge does). Its word grows with the OS font to 1.15, and the plate never
 * shrinks: the title beside it gives way.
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
        maxFontSizeMultiplier={TAG_MAX_SCALE}
        style={[styles.modeLabel, { color: m.ink }]}
      >
        {MODE_LABEL[p.mode]}
      </Text>
    </View>
  )
}

/**
 * A Map | 3D segment's slop: 40 dp high in the 44 dp switch, it takes the switch's 2 dp inset
 * above and below, for a 44 dp target (a slop past the switch's edge would count for nothing).
 */
export const SURFACE_SLOP = { top: SWITCH_INSET, bottom: SWITCH_INSET } as const

/**
 * Vol Surface's Map | 3D (ux-bar F12-07): the strike × expiry map, or the 3D surface. The picked
 * segment takes the app's shared selected look (src/ui/Segmented's segmentInk), the other bare on
 * the surface track.
 */
function SurfaceSwitch(p: { mode: SurfaceMode; onChange: (m: SurfaceMode) => void }) {
  const { scheme } = useTheme()
  const look = toolHeaderLook(scheme)
  return (
    <View testID="tool-vs" style={[styles.switch, { backgroundColor: look.surface }]}>
      {SURFACE_CHOICES.map(({ mode, label, testID }) => {
        const on = mode === p.mode
        const k = segmentInk(scheme, on)
        return (
          <Pressable
            key={mode}
            testID={testID}
            accessibilityRole="button"
            accessibilityLabel={label === '3D' ? '3D surface' : 'Map'}
            accessibilityState={{ selected: on }}
            hitSlop={SURFACE_SLOP}
            onPress={() => p.onChange(mode)}
            style={[styles.segment, { backgroundColor: k.fill, borderColor: k.edge }]}
          >
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={TAG_MAX_SCALE}
              style={[styles.segmentText, { color: k.text, fontWeight: k.weight }]}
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
    gap: ROW_GAP,
    paddingRight: ROW_END,
  },
  back: { width: BACK_SIZE, height: 44, alignItems: 'center', justifyContent: 'center' },
  // the one part of the row that gives way; its size is toolTitleSize's (18 when it fits), its line
  // stays 28 high as it shrinks
  title: { flex: 1, minWidth: 0, minHeight: 44, justifyContent: 'center' },
  titleText: { fontSize: TITLE_SIZE, lineHeight: 28, fontWeight: '600' },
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
    paddingHorizontal: PLATE_INSET,
    borderRadius: 4,
    borderWidth: EDGE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // 0.06 em of 12
  modeLabel: {
    fontFamily: MONO_FONT,
    fontSize: MODE_SIZE,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: MODE_SPACING,
  },
  // the Segmented at size 44 (Ca1I): 44 high (it grows with the OS font), 2 dp inside, radius 6
  switch: {
    flexDirection: 'row',
    alignItems: 'stretch',
    minHeight: SWITCH_HEIGHT,
    padding: SWITCH_INSET,
    borderRadius: 6,
  },
  // its segment: 40 high (the switch less its inset), 11 at the sides, radius 4, a 1 dp edge; 44
  // wide at the least (a 44 dp target, with SURFACE_SLOP)
  segment: {
    minWidth: SEGMENT_MIN,
    minHeight: SWITCH_HEIGHT - 2 * SWITCH_INSET,
    paddingHorizontal: SEGMENT_INSET,
    borderRadius: 4,
    borderWidth: EDGE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // size 36 and up: 14 on a 20 dp line; words, so the sans face (the weight is segmentInk's)
  segmentText: { fontSize: SEGMENT_SIZE, lineHeight: 20 },
  bar: { position: 'absolute', left: 0, bottom: 0, height: 2 },
})

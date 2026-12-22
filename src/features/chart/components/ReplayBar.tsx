// Bar replay's transport (0.5.0), in the floating bar's place while replay runs: OpenAlgo web's
// replay bar (WorkspaceReplayBar.tsx) for a thumb. Picking: a hint, Cancel, Jump to a date and the
// first candle. Running: the replay clock and the candle count over a scrub track, then the date
// jump, the speed, a step back, play or pause, a step and the way out. BUY and SELL are not here,
// as the web hides its trade buttons while it replays: an order on a past chart is the mistake.
// The v3 look: no board draws the replay bar (the boards of the Paper file "OpenAlgo Mobile v3",
// page "PaL Chart", draw the chart, its interval sheet and its More sheet), so it follows the
// closest specs. The card is the floating bar it stands in for, the component "MobileChartBar"
// (CaE9) on the boards "Chart / Live dark" and "Chart / Live light": the overlay ground inside a
// 1 dp line, radius 8, with that bar's drop shadow. What it holds is the component
// "WorkspaceReplayBar" (Ca3P) in its pane variant, one chart's own transport (board "Components /
// Chart pane, confirm and replay"): 4 dp inside the card, 4 between rows, 8 between controls, words
// 12 from the edge; the prompt (500) in the text colour, its rest in text 2; Cancel the outline
// Button (a 1 dp edge line, radius 6, the text colour, 500); step back, step, the jump and the way
// out ghost Buttons, their icons in text 2; play or pause the primary Button (the on-ink icon on
// the ink fill, radius 6); the track 4 dp in the strong line colour, its fill the accent, the knob
// 14 dp on the surface inside a 1 dp edge line, kept inside the track's ends; the count 12 mono in
// text 2; the clock 12 mono (500) in the text colour (the workspace variant's); the speed a mono
// SelectTrigger (raised, a 1 dp edge line, radius 6, the value in the text colour, a chevron in
// text 3). The spinner is the component "ReplayPill"'s (Ca43), in text 2.
// Departures, each to keep what the bar already promised:
// - Every control keeps its target, where the spec's are 28 dp desktop buttons: the icons 44 by
//   44, play 52 by 52, the picking actions 44 high, the speed 36 high, the scrub row 28 high. The
//   icons keep 22 (play 26) where the spec's glyphs are 16.
// - The spec's buttons carry words (Prev, Play, Next, Exit); the bar keeps its icons, each with its
//   spoken name as before.
// - The spec lays its parts in one 28 dp row; the phone keeps its rows: the clock and count, the
//   scrub, the transport (the hint and the actions while picking).
// - The words take phone sizes where the spec's are its 28 dp desktop 12/16: the hint 13/20 (the
//   chart bar's words, MobileChartBar), the actions 14/20 (500; the Button at 44 dp), the speed 14/20
//   mono (the SelectTrigger at 36 dp). The clock and count keep the spec's 12/16 mono.
// - The shadow is the chart bar's 0 8 24, not the desktop replay bar's 0 16 40, so the strip keeps
//   one shadow as replay starts and ends.
// - Jump to date and First candle have no spec part: they take the Button's secondary look (the
//   raised ground inside a 1 dp line, the text colour). The actions keep 6 dp at their sides (the
//   Button at 44 dp has 15), so all three keep their words on a 360 dp phone at font 1.3.
import { type JSX, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native'
import type { ChartReplayState, ReplayOp } from '~/dom/bridge/protocol'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'

const MAX_SCALE = 1.3
/** The least gap between seeks while the thumb drags: the chart follows without a queue. */
const SEEK_MS = 80
const IST = 19_800
/** The spec's knob: 14 dp across. */
const KNOB = 14

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

const ICONS: Readonly<
  Record<'jump' | 'back' | 'play' | 'pause' | 'step' | 'exit' | 'speed', IconName>
> = {
  jump: { ios: 'calendar', android: 'calendar_month' },
  back: { ios: 'backward.end.fill', android: 'skip_previous' },
  play: { ios: 'play.fill', android: 'play_arrow' },
  pause: { ios: 'pause.fill', android: 'pause' },
  step: { ios: 'forward.end.fill', android: 'skip_next' },
  exit: { ios: 'xmark', android: 'close' },
  // the SelectTrigger's chevron
  speed: { ios: 'chevron.down', android: 'expand_more' },
}

/** The replay bar's colours for one look: literal copies of the specs' values. */
export type ReplayBarLook = {
  /** The card's ground. */
  overlay: string
  /** The card's 1 dp edge; the secondary actions' 1 dp edge. */
  line: string
  /** The scrub track. */
  lineStrong: string
  /** Cancel's 1 dp edge, the speed's 1 dp edge, the knob's 1 dp edge. */
  edge: string
  /** The knob. */
  surface: string
  /** The secondary actions' and the speed's ground. */
  raised: string
  /** The clock, the prompt, the actions' words, the speed. */
  text: string
  /** The count, the rest of the hint, the ghost icons, the spinner. */
  text2: string
  /** The speed's chevron. */
  text3: string
  /** The scrub's fill. */
  accent: string
  /** Play's and pause's plate. */
  ink: string
  /** Play's and pause's icon. */
  onInk: string
  /** The card's drop shadow (the chart bar's 0 8 24, not a palette colour). */
  shadow: string
}

// Read from the Paper file "OpenAlgo Mobile v3": the floating bar of boards "Chart / Live light"
// (a6TR; bar a6TT.J) and "Chart / Live dark" (a6TJ; bar a6TQ.J), and the WorkspaceReplayBar's pane
// variant (Ca3P) on boards "Components / Chart pane, confirm and replay / Live light" (aKN; aL3.J
// to aL3.L) and "/ Live dark" (aKM; aKQ.J to aKQ.L), with its Button (CaS) and SelectTrigger (Ca1G).
const REPLAY_BAR_LIGHT: ReplayBarLook = {
  overlay: '#ffffff',
  line: '#e3e3e3',
  lineStrong: '#cacaca',
  edge: '#808080',
  surface: '#ffffff',
  raised: '#f6f6f6',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
  accent: '#c003a0',
  ink: '#0f0f0f',
  onInk: '#fcfcfc',
  shadow: '0px 8px 24px #0f0f0f1f',
}

const REPLAY_BAR_DARK: ReplayBarLook = {
  overlay: '#171717',
  line: '#1e1e1e',
  lineStrong: '#3d3d3d',
  edge: '#636363',
  surface: '#0a0a0a',
  raised: '#131313',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
  accent: '#f94ad3',
  ink: '#f3f3f3',
  onInk: '#0a0a0a',
  shadow: '0px 8px 24px #00000080',
}

/** The replay bar's colours for one look (Live light or Live dark). */
export function replayBarLook(scheme: Scheme): ReplayBarLook {
  return scheme === 'dark' ? REPLAY_BAR_DARK : REPLAY_BAR_LIGHT
}

/**
 * A picking action's plate, edge and word. Cancel is the spec's outline Button (no plate, the edge
 * line, the text colour); Jump to date and First candle the secondary Button (the raised plate, the
 * line, the text colour).
 */
export function replayActionLook(
  look: ReplayBarLook,
  kind: 'outline' | 'secondary',
): { plate: string; border: string; ink: string } {
  return kind === 'outline'
    ? { plate: 'transparent', border: look.edge, ink: look.text }
    : { plate: look.raised, border: look.line, ink: look.text }
}

/** `0.25` as "¼x", `0.5` as "½x", the rest as "10x". */
export function speedLabel(speed: number): string {
  if (speed === 0.25) return '¼x'
  if (speed === 0.5) return '½x'
  return `${speed}x`
}

const DATE = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  year: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
})
/** A UTC second in India's time (the axis's UTC+5:30): "07 Dec 26, 10:15". */
export function replayTime(time: number | null): string {
  return time === null ? '' : DATE.format((time + IST) * 1000)
}

export function ReplayBar(p: {
  state: ChartReplayState
  onOp(op: ReplayOp): void
  onSeek(index: number): void
  onSpeed(): void
  onJump(): void
}): JSX.Element {
  const { scheme } = useTheme()
  const look = replayBarLook(scheme)
  const s = p.state
  const card = [
    styles.card,
    { backgroundColor: look.overlay, borderColor: look.line, boxShadow: look.shadow },
  ]
  if (s.phase === 'picking' || s.phase === 'loading') {
    return (
      <View testID="replay-bar" style={card}>
        <View style={styles.hint}>
          {s.phase === 'loading' ? <ActivityIndicator color={look.text2} /> : null}
          {s.phase === 'loading' ? (
            <Text
              maxFontSizeMultiplier={MAX_SCALE}
              style={[styles.hintText, styles.prompt, { color: look.text }]}
            >
              Preparing the replay…
            </Text>
          ) : (
            <Text
              maxFontSizeMultiplier={MAX_SCALE}
              style={[styles.hintText, { color: look.text2 }]}
            >
              <Text
                maxFontSizeMultiplier={MAX_SCALE}
                style={[styles.hintText, styles.prompt, { color: look.text }]}
              >
                Tap a candle
              </Text>
              {' to start the replay there.'}
            </Text>
          )}
        </View>
        <View style={styles.actions}>
          <Action
            testID="replay-cancel"
            label="Cancel"
            look={replayActionLook(look, 'outline')}
            onPress={() => p.onOp('exit')}
          />
          {s.phase === 'picking' ? (
            <>
              <Action
                testID="replay-jump-start"
                label="Jump to date"
                look={replayActionLook(look, 'secondary')}
                onPress={p.onJump}
              />
              <Action
                testID="replay-first"
                label="First candle"
                look={replayActionLook(look, 'secondary')}
                onPress={() => p.onOp('first')}
              />
            </>
          ) : null}
        </View>
      </View>
    )
  }
  return (
    <View testID="replay-bar" style={card}>
      <View style={styles.clock}>
        <Text
          testID="replay-time"
          maxFontSizeMultiplier={MAX_SCALE}
          style={[styles.time, { color: look.text }]}
        >
          {replayTime(s.time)}
        </Text>
        <Text
          testID="replay-count"
          maxFontSizeMultiplier={MAX_SCALE}
          style={[styles.count, { color: look.text2 }]}
        >
          {`${Math.max(0, s.index + 1)} / ${s.total}`}
        </Text>
      </View>
      <Scrub index={s.index} total={s.total} look={look} onSeek={p.onSeek} />
      <View style={styles.transport}>
        <IconButton
          testID="replay-jump"
          label="Jump to a date and time"
          icon={ICONS.jump}
          color={look.text2}
          onPress={p.onJump}
        />
        <Pressable
          testID="replay-speed"
          accessibilityRole="button"
          accessibilityLabel={`Speed ${speedLabel(s.speed)}`}
          onPress={p.onSpeed}
          style={[styles.speed, { backgroundColor: look.raised, borderColor: look.edge }]}
        >
          <Text
            maxFontSizeMultiplier={MAX_SCALE}
            numberOfLines={1}
            style={[styles.speedText, { color: look.text }]}
          >
            {speedLabel(s.speed)}
          </Text>
          <Icon name={ICONS.speed} size={16} color={look.text3} />
        </Pressable>
        <IconButton
          testID="replay-back"
          label="Step back"
          icon={ICONS.back}
          color={look.text2}
          onPress={() => p.onOp('back')}
        />
        <Pressable
          testID="replay-play"
          accessibilityRole="button"
          accessibilityLabel={s.playing ? 'Pause' : 'Play'}
          onPress={() => p.onOp(s.playing ? 'pause' : 'play')}
          style={[styles.play, { backgroundColor: look.ink }]}
        >
          <Icon name={s.playing ? ICONS.pause : ICONS.play} size={26} color={look.onInk} />
        </Pressable>
        <IconButton
          testID="replay-step"
          label="Step forward"
          icon={ICONS.step}
          color={look.text2}
          onPress={() => p.onOp('step')}
        />
        <IconButton
          testID="replay-exit"
          label="Leave replay"
          icon={ICONS.exit}
          color={look.text2}
          onPress={() => p.onOp('exit')}
        />
      </View>
    </View>
  )
}

function Action(p: {
  testID: string
  label: string
  look: { plate: string; border: string; ink: string }
  onPress(): void
}): JSX.Element {
  return (
    <Pressable
      testID={p.testID}
      accessibilityRole="button"
      accessibilityLabel={p.label}
      onPress={p.onPress}
      style={[styles.action, { backgroundColor: p.look.plate, borderColor: p.look.border }]}
    >
      <Text
        maxFontSizeMultiplier={MAX_SCALE}
        numberOfLines={1}
        style={[styles.actionText, { color: p.look.ink }]}
      >
        {p.label}
      </Text>
    </Pressable>
  )
}

function IconButton(p: {
  testID: string
  label: string
  icon: IconName
  color: string
  onPress(): void
}): JSX.Element {
  return (
    <Pressable
      testID={p.testID}
      accessibilityRole="button"
      accessibilityLabel={p.label}
      onPress={p.onPress}
      style={styles.icon}
    >
      <Icon name={p.icon} size={22} color={p.color} />
    </Pressable>
  )
}

/**
 * The scrub track: the knob where the replay is; a drag moves the chart with it, a seek at most
 * every SEEK_MS, and the last one where the thumb lifts. A seek lands on a whole candle (the
 * engine's own rule), so the knob never stops inside one.
 */
function Scrub(p: {
  index: number
  total: number
  look: ReplayBarLook
  onSeek(index: number): void
}): JSX.Element {
  const [width, setWidth] = useState(0)
  const [drag, setDrag] = useState<number | null>(null)
  const last = useRef(0)
  const live = useRef(p)
  live.current = p
  const widthRef = useRef(0)
  widthRef.current = width
  const responder = useMemo(() => {
    const at = (x: number) => {
      const max = Math.max(0, live.current.total - 1)
      const w = widthRef.current
      return w <= 0 ? 0 : Math.round(Math.min(1, Math.max(0, x / w)) * max)
    }
    const move = (x: number, final: boolean) => {
      const index = at(x)
      setDrag(final ? null : index)
      const now = Date.now()
      if (final || now - last.current >= SEEK_MS) {
        last.current = now
        live.current.onSeek(index)
      }
    }
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => move(e.nativeEvent.locationX, false),
      onPanResponderMove: (e) => move(e.nativeEvent.locationX, false),
      onPanResponderRelease: (e) => move(e.nativeEvent.locationX, true),
      onPanResponderTerminate: () => setDrag(null),
    })
  }, [])
  const max = Math.max(1, p.total - 1)
  const shown = drag ?? Math.max(0, p.index)
  const at = Math.min(max, shown) / max
  return (
    <View
      testID="replay-scrub"
      accessibilityRole="adjustable"
      accessibilityLabel="Replay position"
      accessibilityValue={{ min: 0, max: Math.max(0, p.total - 1), now: Math.max(0, p.index) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) =>
        p.onSeek(
          Math.max(
            0,
            Math.min(p.total - 1, p.index + (e.nativeEvent.actionName === 'increment' ? 1 : -1)),
          ),
        )
      }
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={styles.scrub}
      {...responder.panHandlers}
    >
      <View style={[styles.track, { backgroundColor: p.look.lineStrong }]} />
      <View style={[styles.fill, { backgroundColor: p.look.accent, width: at * width }]} />
      {/* the spec's knob stays inside the track: its left edge travels the track less its width */}
      <View
        style={[
          styles.knob,
          {
            backgroundColor: p.look.surface,
            borderColor: p.look.edge,
            left: at * Math.max(0, width - KNOB),
          },
        ]}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  // the chart bar's card (MobileChartBar): a 1 dp line, radius 8; the replay bar's 4 inside and 4
  // between rows (WorkspaceReplayBar)
  card: {
    borderRadius: 8,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  // the spec's 28 dp row, its prompt 12 from the card's edge
  hint: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, minHeight: 28 },
  hintText: { flexShrink: 1, fontSize: 13, lineHeight: 20, fontWeight: '400' },
  prompt: { fontWeight: '500' },
  // the spec's 8 between controls
  actions: { flexDirection: 'row', gap: 8 },
  // the Button: radius 6 inside a 1 dp edge, its 44 dp size
  action: {
    flex: 1,
    minHeight: 44,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  actionText: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  // the clock and the count 12 from the card's edge, as the spec's words
  clock: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 8 },
  time: {
    fontFamily: MONO_FONT,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  count: {
    fontFamily: MONO_FONT,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '400',
    fontVariant: ['tabular-nums'],
  },
  // the spec's scrub: 8 at its sides
  scrub: { height: 28, justifyContent: 'center', marginHorizontal: 8 },
  track: { position: 'absolute', left: 0, right: 0, height: 4, borderRadius: 2 },
  fill: { position: 'absolute', left: 0, height: 4, borderRadius: 2 },
  knob: {
    position: 'absolute',
    width: KNOB,
    height: KNOB,
    borderRadius: KNOB / 2,
    borderWidth: 1,
  },
  transport: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  // the SelectTrigger at 36 dp: 11 before the value, 9 after the chevron, 8 between, radius 6
  speed: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minWidth: 68,
    height: 36,
    borderRadius: 6,
    borderWidth: 1,
    paddingLeft: 11,
    paddingRight: 9,
  },
  speedText: {
    fontFamily: MONO_FONT,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '400',
    fontVariant: ['tabular-nums'],
  },
  // the primary Button's plate: radius 6
  play: { width: 52, height: 52, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
})

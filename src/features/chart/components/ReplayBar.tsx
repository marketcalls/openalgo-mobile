// Bar replay's transport (0.5.0), in the floating bar's place while replay runs: OpenAlgo web's
// replay bar (WorkspaceReplayBar.tsx) for a thumb. Picking: a hint, Cancel, Jump to a date and the
// first candle. Running: the replay clock and the candle count over a scrub track, then the date
// jump, the speed, a step back, play or pause, a step and the way out. BUY and SELL are not here,
// as the web hides its trade buttons while it replays: an order on a past chart is the mistake.
import { type JSX, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, PanResponder, Pressable, StyleSheet, View } from 'react-native'
import type { ChartReplayState, ReplayOp } from '~/dom/bridge/protocol'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'

const MAX_SCALE = 1.3
/** The least gap between seeks while the thumb drags: the chart follows without a queue. */
const SEEK_MS = 80
const IST = 19_800

const ICONS: Readonly<Record<'jump' | 'back' | 'play' | 'pause' | 'step' | 'exit', IconName>> = {
  jump: { ios: 'calendar', android: 'calendar_month' },
  back: { ios: 'backward.end.fill', android: 'skip_previous' },
  play: { ios: 'play.fill', android: 'play_arrow' },
  pause: { ios: 'pause.fill', android: 'pause' },
  step: { ios: 'forward.end.fill', android: 'skip_next' },
  exit: { ios: 'xmark', android: 'close' },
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
  const { c } = useTheme()
  const s = p.state
  if (s.phase === 'picking' || s.phase === 'loading') {
    return (
      <View
        testID="replay-bar"
        style={[styles.card, { backgroundColor: c.card, borderColor: c.border }]}
      >
        <View style={styles.hint}>
          {s.phase === 'loading' ? <ActivityIndicator color={c.mutedForeground} /> : null}
          <Text maxFontSizeMultiplier={MAX_SCALE} tone="muted" style={styles.hintText}>
            {s.phase === 'loading'
              ? 'Preparing the replay…'
              : 'Tap a candle to start the replay there.'}
          </Text>
        </View>
        <View style={styles.actions}>
          <Action testID="replay-cancel" label="Cancel" onPress={() => p.onOp('exit')} />
          {s.phase === 'picking' ? (
            <>
              <Action testID="replay-jump-start" label="Jump to date" onPress={p.onJump} />
              <Action testID="replay-first" label="First candle" onPress={() => p.onOp('first')} />
            </>
          ) : null}
        </View>
      </View>
    )
  }
  return (
    <View
      testID="replay-bar"
      style={[styles.card, { backgroundColor: c.card, borderColor: c.border }]}
    >
      <View style={styles.clock}>
        <Text testID="replay-time" maxFontSizeMultiplier={MAX_SCALE} style={styles.time}>
          {replayTime(s.time)}
        </Text>
        <Text
          testID="replay-count"
          maxFontSizeMultiplier={MAX_SCALE}
          tone="muted"
          style={styles.count}
        >
          {`${Math.max(0, s.index + 1)} / ${s.total}`}
        </Text>
      </View>
      <Scrub index={s.index} total={s.total} onSeek={p.onSeek} />
      <View style={styles.transport}>
        <IconButton
          testID="replay-jump"
          label="Jump to a date and time"
          icon={ICONS.jump}
          onPress={p.onJump}
        />
        <Pressable
          testID="replay-speed"
          accessibilityRole="button"
          accessibilityLabel={`Speed ${speedLabel(s.speed)}`}
          onPress={p.onSpeed}
          style={[styles.speed, { backgroundColor: c.muted }]}
        >
          <Text maxFontSizeMultiplier={MAX_SCALE} style={styles.speedText}>
            {speedLabel(s.speed)}
          </Text>
        </Pressable>
        <IconButton
          testID="replay-back"
          label="Step back"
          icon={ICONS.back}
          onPress={() => p.onOp('back')}
        />
        <Pressable
          testID="replay-play"
          accessibilityRole="button"
          accessibilityLabel={s.playing ? 'Pause' : 'Play'}
          onPress={() => p.onOp(s.playing ? 'pause' : 'play')}
          style={[styles.play, { backgroundColor: c.primary }]}
        >
          <Icon name={s.playing ? ICONS.pause : ICONS.play} size={26} color={c.primaryForeground} />
        </Pressable>
        <IconButton
          testID="replay-step"
          label="Step forward"
          icon={ICONS.step}
          onPress={() => p.onOp('step')}
        />
        <IconButton
          testID="replay-exit"
          label="Leave replay"
          icon={ICONS.exit}
          onPress={() => p.onOp('exit')}
        />
      </View>
    </View>
  )
}

function Action(p: { testID: string; label: string; onPress(): void }): JSX.Element {
  const { c } = useTheme()
  return (
    <Pressable
      testID={p.testID}
      accessibilityRole="button"
      accessibilityLabel={p.label}
      onPress={p.onPress}
      style={[styles.action, { backgroundColor: c.muted }]}
    >
      <Text maxFontSizeMultiplier={MAX_SCALE} numberOfLines={1} style={styles.actionText}>
        {p.label}
      </Text>
    </Pressable>
  )
}

function IconButton(p: {
  testID: string
  label: string
  icon: IconName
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
      <Icon name={p.icon} size={22} />
    </Pressable>
  )
}

/**
 * The scrub track: the knob where the replay is; a drag moves the chart with it, a seek at most
 * every SEEK_MS, and the last one where the thumb lifts. A seek lands on a whole candle (the
 * engine's own rule), so the knob never stops inside one.
 */
function Scrub(p: { index: number; total: number; onSeek(index: number): void }): JSX.Element {
  const { c } = useTheme()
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
  const left = (Math.min(max, shown) / max) * width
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
      <View style={[styles.track, { backgroundColor: c.muted }]} />
      <View style={[styles.fill, { backgroundColor: c.primary, width: left }]} />
      <View style={[styles.knob, { backgroundColor: c.primary, left: left - 8 }]} />
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 6,
  },
  hint: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4, minHeight: 28 },
  hintText: { flexShrink: 1 },
  actions: { flexDirection: 'row', gap: 8 },
  action: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  actionText: { fontSize: 14, fontWeight: '600' },
  clock: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4 },
  time: { fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
  count: { fontSize: 13, fontVariant: ['tabular-nums'] },
  scrub: { height: 28, justifyContent: 'center', marginHorizontal: 8 },
  track: { position: 'absolute', left: 0, right: 0, height: 4, borderRadius: 2 },
  fill: { position: 'absolute', left: 0, height: 4, borderRadius: 2 },
  knob: { position: 'absolute', width: 16, height: 16, borderRadius: 8 },
  transport: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  speed: {
    minWidth: 52,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  speedText: { fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  play: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
})

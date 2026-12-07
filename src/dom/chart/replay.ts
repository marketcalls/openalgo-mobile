// Bar replay (0.5.0): play a past session back on the chart, candle by candle, as OpenAlgo web's
// /trading does (terminal.ts prepareReplayMember, at openalgo 8ea3b6256) on the same engine,
// openalgo-charts' ReplayController, with the phone's touch and native's transport.
//
// What the web does, done the same here:
// - The chart's own data stops while replay owns it: the data owner is paused (no poll, no repair,
//   no refresh lands on the chart) and so are the live candles; both come back on exit, the data
//   owner with one refresh, so the chart is current again at once.
// - Candles form as a live one does where a finer interval exists one rung down (REPLAY_SUB: 5m over
//   1m, 1h over 15m, D over 1h), loaded once from history; elsewhere a candle lands whole.
// - Each candle shows once its close time has passed on the replay clock (replayTiming.ts), and
//   indicators redraw from the bars shown, so nothing from after the replay clock is on screen.
//
// The phone's parts: a start picked with a tap on a candle (that candle is the last one shown),
// the first loaded candle, or a date and time from native's sheet; play, pause, a step either way, a
// seek to any candle, and speeds up to 30x; a large faint REPLAY over the plot while it runs; the
// state to native, at most ten times a second while playing, at once on every other change.
import { type Bar, type BarsRequest, type DataFeed, ReplayController } from 'openalgo-charts'
import type { Widget } from 'openalgo-charts/widget'
import { type ChartCommand, type ChartReplayState, REPLAY_SPEEDS } from '~/dom/bridge/protocol'
import { DAY_SECONDS, lookbackDays } from './lookback'
import { replayTiming } from './replayTiming'

/** The finer interval a candle forms over: one rung down, as the web (terminal.ts REPLAY_SUB). */
export const REPLAY_SUB: Readonly<Record<string, string>> = {
  '3m': '1m',
  '5m': '1m',
  '10m': '5m',
  '15m': '5m',
  '30m': '15m',
  '1h': '15m',
  '60m': '15m',
  '2h': '30m',
  '4h': '1h',
  D: '1h',
  '1d': '1h',
  W: 'D',
  '1w': 'D',
}

/** The state's least gap while playing, so a 30x replay does not flood the bridge. */
const REPORT_MS = 100
const TAP_MS = 350
const TAP_SLOP_PX = 8

export type ReplayPhase = ChartReplayState['phase']
/** What native's transport shows (protocol.ts ChartReplayState). Times are UTC seconds. */
export type PhoneReplayState = ChartReplayState

export type PhoneReplay = {
  /** Picking: the next tap on a candle starts there. */
  arm(): void
  /** Leaves picking, or replay, and gives the chart its data back. */
  exit(): void
  /** Starts at the first loaded candle (from picking), or seeks there. */
  first(): void
  /** Starts (from picking) or seeks to the candles shown at `time`. */
  jump(time: number): void
  play(): void
  pause(): void
  step(): void
  back(): void
  seek(index: number): void
  setSpeed(speed: number): void
  state(): PhoneReplayState
  dispose(): void
}

const OFF = (speed: number, bars: readonly Bar[]): PhoneReplayState => ({
  phase: 'off',
  index: -1,
  total: bars.length,
  playing: false,
  speed,
  time: null,
  from: bars[0]?.time ?? null,
  to: bars.at(-1)?.time ?? null,
})

export function attachReplay(
  w: Widget,
  o: {
    /** History for the finer candles (the page's resampler, else its cache). */
    feed: DataFeed
    /** The live candles on or off (liveCandles.ts setLive). */
    setLive(on: boolean): void
    report(state: PhoneReplayState): void
    /** A drawing tool owns the plot's taps meanwhile. */
    blocked(): boolean
    now?: () => number
  },
): PhoneReplay {
  const chart = w.chart
  const plot = w.root.querySelector<HTMLElement>('.oac-chart') ?? w.root
  const now = o.now ?? (() => Date.now())
  let phase: ReplayPhase = 'off'
  let speed = 1
  let controller: ReplayController | null = null
  let loading: AbortController | null = null
  let lastReport = 0
  let pendingReport: ReturnType<typeof setTimeout> | null = null
  let disposed = false

  // The mode marker (terminal.ts's watermark): a chart replaying August looks exactly like a
  // chart showing today, so it says so while replay runs.
  const mark = document.createElement('div')
  Object.assign(mark.style, {
    position: 'absolute',
    inset: '0',
    display: 'none',
    alignItems: 'center',
    justifyContent: 'center',
    pointerEvents: 'none',
    zIndex: '4',
    font: '700 56px/1 system-ui, -apple-system, Roboto, sans-serif',
    letterSpacing: '0.18em',
    opacity: '0.07',
  } satisfies Partial<CSSStyleDeclaration>)
  mark.textContent = 'REPLAY'
  mark.setAttribute('aria-hidden', 'true')
  if (getComputedStyle(plot).position === 'static') plot.style.position = 'relative'
  plot.append(mark)

  const bars = (): readonly Bar[] => chart.primarySeries()?.getData() ?? []

  function current(): PhoneReplayState {
    if (phase === 'off' || controller === null) {
      const all = bars()
      return { ...OFF(speed, all), phase, from: all[0]?.time ?? null, to: all.at(-1)?.time ?? null }
    }
    // the engine's own state: the last frame's says playing after replay:end stopped it
    const s = controller.state()
    return {
      phase,
      index: s.index,
      total: s.total,
      playing: s.playing,
      speed,
      time: s.bar?.time ?? null,
      from: full[0]?.time ?? null,
      to: full.at(-1)?.time ?? null,
    }
  }
  /** The bars replay started from: the whole series, which the controller never changes. */
  let full: readonly Bar[] = []

  function send(now_ = false) {
    if (disposed) return
    if (pendingReport !== null) {
      clearTimeout(pendingReport)
      pendingReport = null
    }
    const t = now()
    if (now_ || t - lastReport >= REPORT_MS) {
      lastReport = t
      o.report(current())
      return
    }
    pendingReport = setTimeout(() => send(true), REPORT_MS - (t - lastReport))
  }

  function setPhase(next: ReplayPhase) {
    phase = next
    mark.style.display = next === 'active' ? 'flex' : 'none'
    mark.style.color = getComputedStyle(plot).color || 'currentColor'
    send(true)
  }

  /** Gives the chart its data back: the data owner and the live candles on, and one refresh. */
  function release() {
    loading?.abort()
    loading = null
    if (controller !== null) {
      try {
        controller.stop()
      } catch {
        // a chart destroyed meanwhile has nothing to restore
      }
      controller = null
    }
    w.dataController?.setPaused(false)
    void w.dataController?.refresh().catch(() => {})
    o.setLive(true)
  }

  async function start(at: { time: number } | { first: true }) {
    if (phase !== 'picking' || disposed) return
    const all = bars()
    const first = all[0]
    if (first === undefined) return
    setPhase('loading')
    // the chart's own data stops while replay owns it (terminal.ts: data?.setPaused(true))
    w.dataController?.setPaused(true)
    o.setLive(false)
    full = all
    const interval = w.interval()
    const timezone = chart.timezone()
    // a transformed series (Heikin-Ashi, Renko) forms from its own rules, so it lands whole
    const series = chart.primarySeries()
    const transformed = series !== null && chart.seriesTransform(series) !== null
    const finer = transformed ? undefined : REPLAY_SUB[interval]
    const abort = new AbortController()
    loading = abort
    let sub: Bar[] | null = null
    if (finer !== undefined) {
      const to = Math.floor(now() / 1000)
      const request: BarsRequest = {
        symbol: w.symbol(),
        exchange: w.exchange(),
        interval: finer,
        from: to - lookbackDays(interval) * DAY_SECONDS,
        to,
        signal: abort.signal,
      }
      sub = await o.feed.getBars(request).catch(() => null)
    }
    // an exit while loading ended it (setPhase moved `phase` meanwhile)
    if (abort.signal.aborted || disposed || (phase as ReplayPhase) !== 'loading') return
    loading = null
    try {
      const timing = replayTiming(interval, timezone, sub?.length ? finer : undefined)
      const startTime = 'time' in at ? at.time : timing.barEndTime(first, 0)
      controller = new ReplayController(chart, {
        timing,
        ...(sub?.length ? { subBars: sub } : {}),
        startTime,
        speed,
        // while playing, at most ten reports a second; a pause, a step or a seek at once
        onFrame: (s) => send(!s.playing),
      })
      setPhase('active')
    } catch {
      // history the engine cannot replay (no close times, too few candles): back as it was
      release()
      setPhase('off')
    }
  }

  // A tap on a candle while picking starts there, that candle the last one shown.
  let down: { id: number; x: number; y: number; at: number } | null = null
  const onDown = (e: PointerEvent) => {
    down =
      phase === 'picking' && e.isPrimary
        ? { id: e.pointerId, x: e.clientX, y: e.clientY, at: now() }
        : null
  }
  const onUp = (e: PointerEvent) => {
    const d = down
    down = null
    if (d === null || d.id !== e.pointerId || phase !== 'picking' || o.blocked()) return
    if (now() - d.at > TAP_MS || Math.hypot(e.clientX - d.x, e.clientY - d.y) > TAP_SLOP_PX) return
    const rect = chart.plotRect(chart.primaryPaneIndex())
    if (rect === null) return
    const box = plot.getBoundingClientRect()
    const x = e.clientX - box.left - rect.left
    if (x < 0 || x > rect.width) return
    const all = bars()
    const index = Math.round(chart.timeScale.xToIndex(x))
    const time = chart.dataLayer.indexToTime(index)
    const at = time === undefined ? -1 : all.findIndex((b) => b.time === time)
    const bar = all[at]
    if (bar === undefined) return
    // the pointerup goes on to the page's other listeners: the long press's must see it end
    void start({ time: replayTiming(w.interval(), chart.timezone()).barEndTime(bar, at) })
  }
  plot.addEventListener('pointerdown', onDown, true)
  plot.addEventListener('pointerup', onUp, true)

  // A new instrument, interval or chart type is a new series: replay ends first.
  const offs = [
    w.on('symbol', () => exit()),
    w.on('interval', () => exit()),
    chart.on('replay:end', () => send(true)),
  ]

  function exit() {
    if (phase === 'off') return
    release()
    setPhase('off')
  }

  return {
    arm() {
      if (phase !== 'off' || bars().length < 2) return
      setPhase('picking')
    },
    exit,
    first() {
      if (phase === 'picking') void start({ first: true })
      else controller?.seek(0)
    },
    jump(time) {
      if (!Number.isFinite(time)) return
      if (phase === 'picking') void start({ time })
      else if (controller !== null) controller.seekTime(time)
    },
    play() {
      controller?.play({ speed })
    },
    pause() {
      controller?.pause()
      send(true)
    },
    step() {
      controller?.pause()
      controller?.step()
    },
    back() {
      controller?.pause()
      controller?.stepBack()
    },
    seek(index) {
      if (controller === null || !Number.isFinite(index)) return
      controller.seek(index)
    },
    setSpeed(next) {
      if (!(REPLAY_SPEEDS as readonly number[]).includes(next)) return
      speed = next
      // a playing replay takes the new speed at once; a paused one on its next play
      if (controller?.state().playing) controller.play({ speed })
      send(true)
    },
    state: current,
    dispose() {
      disposed = true
      if (pendingReport !== null) clearTimeout(pendingReport)
      for (const off of offs) off()
      plot.removeEventListener('pointerdown', onDown, true)
      plot.removeEventListener('pointerup', onUp, true)
      if (phase !== 'off') release()
      mark.remove()
    },
  }
}

/** Native's replay commands on the page's replay. */
export function runReplay(
  replay: PhoneReplay,
  c: Extract<ChartCommand, { cmd: 'replay' | 'replaySpeed' | 'replaySeek' | 'replayTime' }>,
): void {
  switch (c.cmd) {
    case 'replay':
      if (c.op === 'arm') replay.arm()
      else if (c.op === 'exit') replay.exit()
      else if (c.op === 'first') replay.first()
      else if (c.op === 'play') replay.play()
      else if (c.op === 'pause') replay.pause()
      else if (c.op === 'step') replay.step()
      else replay.back()
      return
    case 'replaySpeed':
      replay.setSpeed(c.speed)
      return
    case 'replaySeek':
      replay.seek(c.index)
      return
    case 'replayTime':
      replay.jump(c.time)
  }
}

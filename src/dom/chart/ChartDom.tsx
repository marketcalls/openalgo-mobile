'use dom'
// The chart page (design 7.9): the openalgo-charts widget in an Expo DOM component. Native sends
// everything as pushes (CHART_TOPICS) through the outbox; the page answers with events, and its
// history, search, socket and storage cross the same typed bridge. The page holds no key, no
// server address and no socket, and it places nothing.
//
// Its candles are built from ticks and repaired from history as OpenAlgo web's /trading does
// (liveCandles.ts): the widget's data owner over a history-only feed, one socket for the ticks
// (liveSocket.ts), and native's chart.visible for the web's visibilitychange.
//
// A 'use dom' file exports only its default component (types aside), so the page's lifecycle
// lives here unexported; the pieces it puts together are in the modules beside it.
import { PRELUDE } from '~/dom/web/preludeChart'
import './eagerChunks'
import './tiers'

import { useDOMImperativeHandle } from 'expo/dom'
import { registeredIndicators } from 'openalgo-charts'
import {
  type AsyncStorageLike,
  createWidget,
  type TimeframePreferences,
  type Widget,
  type WidgetBusEvents,
} from 'openalgo-charts/widget'
import { type CSSProperties, type JSX, useEffect, useRef, useState } from 'react'
import {
  type CalendarSpecJson,
  CHART_TOPICS,
  type ChartDomProps,
  type ChartInit,
  type ChartReady,
  type ChartSetupInit,
  type DomEntryProps,
  type DomEvent,
  isChartCommand,
  type JSONValue,
} from '~/dom/bridge/protocol'
import { createDomClient, type DomClient } from '~/dom/web/client'
import { probeCsp } from '~/dom/web/csp'
import { guardLinks } from '~/dom/web/links'
import { createBridgedSocketFactory } from '~/dom/web/socket'
import { createBridgedStorage, safeLocalStorage } from '~/dom/web/storage'
import { type SessionCalendars, sessionCalendarOf } from './calendars'
import {
  chartTypeList,
  createStateReporter,
  openFolded,
  runCommand,
  savedFavourites,
} from './commands'
import {
  addCustom,
  customList,
  phoneTimeframePreferences,
  removeCustom,
  TIMEFRAMES_KEY,
} from './customIntervals'
import { type CustomJs, loadCustomModules, type WorkerDeps } from './customModules'
import { createChartFeeds } from './feeds'
import { widgetIntervals } from './intervals'
import { attachLiveCandles, type LiveCandles } from './liveCandles'
import { createLiveSocket, type LiveSocket } from './liveSocket'
import { DOM_BUNDLE } from './marker'
import { createFacts, registerScripts } from './openscript'
import { phoneViewStorage } from './phoneView'
import { attachReplay, type PhoneReplay, runReplay } from './replay'
import { checkJournal, type SetupRun, STATE_KEY, startSetup } from './setup'
import { chartTheme, keepAppPalette } from './theme'
import { attachTouchAids, type TouchAids } from './touchAids'
import { attachTrading, holdTradePushes } from './trading/glue'
import { savedInterval, widgetOptions } from './widgetOptions'

type Scheme = ChartDomProps['scheme']

// The widget injects its own styles; the page adds one rule, NO_ALERTS.
const ROOT_STYLE: CSSProperties = {
  position: 'fixed',
  inset: 0,
  overflow: 'hidden',
  touchAction: 'none',
  userSelect: 'none',
}

/** The bridge's cap on an event message (MAX_MESSAGE in dom/bridge/schemas.ts, native only). */
const MAX_MESSAGE = 500
/**
 * The widget's own alerts are left out (design 7.9): they fire only while this page is open and in
 * front, as a toast on the chart, so the trader would miss one with the app closed. Its Alerts
 * button (the topbar's) and row (the phone's More sheet) are hidden, should either come back: both
 * are off since 0.3.0 (design 4). The price menu that offers one more is the long press's, which is
 * native's.
 */
const NO_ALERTS = '.oac-topbar__alerts,[data-mobile-action=alerts]{display:none!important}'
/** At most one page error a second reaches native: a throw on every frame would flood it. */
const ERROR_EVERY_MS = 1_000
/** The longest `ready` waits for the save of the fold the page opens with: the widget writes it
 *  250 ms after (its SAVE_DEBOUNCE_MS), after any write of its state still out. */
const FOLD_SAVE_WAIT_MS = 2_000
/** Chromium's harmless "ResizeObserver loop completed with undelivered notifications". */
const RESIZE_LOOP = /ResizeObserver loop/
const ignore = () => {}

const messageOf = (x: unknown): string =>
  (x instanceof Error ? x.message : String(x)).slice(0, MAX_MESSAGE)

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x)

/** A chart sync setup as the page reads it (design 11.4); anything else is no setup. */
function isSetup(x: unknown): x is ChartSetupInit {
  return (
    isObj(x) &&
    Number.isInteger(x.epoch) &&
    (x.settings === null || isObj(x.settings)) &&
    isObj(x.customIds) &&
    isObj(x.modules) &&
    Array.isArray(x.modules.indicators) &&
    Array.isArray(x.modules.openscript) &&
    typeof x.customJs === 'boolean'
  )
}

/** The fields of chart.init the page reads before it builds anything. */
function isChartInit(x: unknown): x is ChartInit {
  return (
    isObj(x) &&
    isObj(x.inst) &&
    typeof x.inst.symbol === 'string' &&
    typeof x.inst.exchange === 'string' &&
    Array.isArray(x.intervals) &&
    x.intervals.every((c) => typeof c === 'string') &&
    isObj(x.calendars)
  )
}

/** Two frames: the first paints the candles, the second runs after that paint. */
const twoFrames = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  )

/**
 * The WebView saves no file: @expo/dom-webview has no download handler, and the link guard
 * cancels blob: and data: links. Without object URLs and a screenshot canvas, the widget's own
 * checks report "This runtime cannot save files" for every capture and export, instead of a
 * success the user never gets.
 */
function withoutDownloads(widget: Widget): void {
  objectUrls()
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: undefined })
  const chart = widget.chart as { takeScreenshot(): HTMLCanvasElement | null }
  chart.takeScreenshot = () => null
}

/** The page's own object URLs, taken before withoutDownloads takes them from the widget: the
 *  custom indicator workers' blob: URLs only (chart sync design 11.4). */
let privateUrls: WorkerDeps | null = null
function objectUrls(): WorkerDeps {
  privateUrls ??= {
    createObjectURL: URL.createObjectURL?.bind(URL),
    revokeObjectURL: URL.revokeObjectURL?.bind(URL),
    Worker: typeof Worker === 'function' ? Worker : undefined,
  }
  return privateUrls
}

type Page = { setScheme(scheme: Scheme): void; dispose(): void }

/**
 * The storage the widget writes through, calling `sent` each time it hands native a write of its
 * state. By then the write's message is posted: the bridged storage posts as it is called.
 */
function tellingStateWrites(storage: AsyncStorageLike, sent: () => void): AsyncStorageLike {
  return {
    ...storage,
    setItem(key, value) {
      const out = storage.setItem(key, value)
      if (key === STATE_KEY) sent()
      return out
    },
  }
}

/** The page once mounted: the widget is built on chart.init, then follows native's pushes. */
function openPage(
  client: DomClient,
  root: HTMLElement,
  scheme: () => Scheme,
  send: (e: DomEvent) => void,
): Page {
  let started = false
  let disposed = false
  let widget: Widget | null = null
  let socket: LiveSocket | null = null
  let candles: LiveCandles | null = null
  /** Native's chart.visible: the chart in front with the app in the foreground. */
  let visible = true
  let stopPalette: (() => void) | null = null
  let trading: { dispose(): void } | null = null
  // the latest button and tap-to-inspect (touchAids.ts)
  let aids: TouchAids | null = null
  // bar replay (replay.ts)
  let replay: PhoneReplay | null = null
  let lastReplayPhase: string = 'off'
  // The floating bar's side (design 4): the intervals the widget offers, the web's interval
  // favourites for ready, and the state it reports from ready on.
  let offered: readonly string[] = []
  // custom intervals (customIntervals.ts): the resampler, the interval record and the feed's test
  let resampler: {
    provider: Parameters<Widget['chart']['setBarsProvider']>[0]
    destroy(): void
  } | null = null
  let preferences: TimeframePreferences | null = null
  let canBuild: (code: string) => boolean = () => false
  const customNow = () => (preferences === null ? [] : customList(preferences, canBuild))
  let favourites: string[] | null = null
  let reporter: { report(): void; dispose(): void } | null = null
  let stopCommands: (() => void) | null = null
  // Chart sync (design 11.4): the web's setup, and the trader's custom indicators' workers.
  let run: SetupRun | null = null
  let custom: CustomJs | null = null
  let finished: Promise<void> = Promise.resolve()
  // The fold the page opens with, settled once its save has gone to native (design 8.1).
  let opened: Promise<void> = Promise.resolve()
  let stateWritten: (() => void) | null = null
  // The trade pushes that come while the widget is being built, for the trading glue.
  const held = holdTradePushes(client)
  let calendars: SessionCalendars | null = null
  // A calendars push that comes before the widget exists, for the widget to open with.
  let pendingCalendars: Record<string, CalendarSpecJson> | null = null
  // The first load failed: the one error that ends the page (a window error does not).
  const fail = (e: unknown) =>
    send({ v: 1, kind: 'event', name: 'error', message: messageOf(e), load: true })

  // Ready once the first load settles, an empty history included, and its candles are painted;
  // a failed first load is an error with the feed's message instead.
  function settle(w: Widget, e: WidgetBusEvents['data']) {
    // The widget's failure events carry an `error` key, even when it has no message.
    if ('error' in e) return fail(e.error ?? 'The chart could not load this instrument.')
    twoFrames()
      // with a setup: its restore, and the first calculation of each custom study, so the
      // report says what this phone left out; and the opening fold, saved
      .then(() => Promise.all([finished, custom?.settled(), opened]))
      .then(() => (disposed ? null : probeCsp(window)))
      .then((csp) => {
        if (csp === null || disposed) return
        const info: ChartReady = {
          bars: e.bars,
          indicators: registeredIndicators().length,
          mobile: w.root.dataset.mobile === 'true',
          csp,
          chartTypes: chartTypeList(),
          favourites,
          custom: customNow(),
        }
        if (run !== null) {
          const { dropped, customJs } = run.report()
          const seen = new Set(dropped.map((d) => d.id))
          for (const d of custom?.failures() ?? []) if (!seen.has(d.id)) dropped.push(d)
          info.dropped = dropped.slice(0, 256)
          info.customJs = customJs
        }
        send({ v: 1, kind: 'event', name: 'ready', info })
        listen(w)
      }, fail)
  }

  /** From ready on: the bar's state goes to native, and native's commands come to the widget. */
  function listen(w: Widget) {
    const r = createStateReporter(w, (state) =>
      send({ v: 1, kind: 'event', name: 'chartState', state }),
    )
    reporter = r
    r.report()
    stopCommands = client.onPush(CHART_TOPICS.command, (p) => {
      // a command the page cannot read, or one for a page closing, changes nothing
      if (!isChartCommand(p) || disposed || w.isDestroyed) return
      if (p.cmd === 'addInterval' || p.cmd === 'removeInterval') {
        if (preferences === null) return
        const done =
          p.cmd === 'addInterval'
            ? addCustom(preferences, p.code, { offered, canBuild })
            : removeCustom(preferences, p.code, w.interval())
              ? p.code
              : null
        send({
          v: 1,
          kind: 'event',
          name: 'intervals',
          custom: customNow(),
          ...(done === null ? { refused: p.code } : {}),
        })
        // an interval added is shown at once, as the web's dialog does
        if (p.cmd === 'addInterval' && done !== null) {
          w.setInterval(done)
          r.report()
        }
        return
      }
      if (
        p.cmd === 'replay' ||
        p.cmd === 'replaySpeed' ||
        p.cmd === 'replaySeek' ||
        p.cmd === 'replayTime'
      ) {
        if (replay !== null) runReplay(replay, p)
        return
      }
      if (runCommand(w, p, [...offered, ...customNow()])) r.report()
    })
  }

  /** Settles at the next write of the widget's state handed to native, or after `ms`. */
  function nextStateWrite(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(done, ms)
      function done() {
        clearTimeout(timer)
        stateWritten = null
        resolve()
      }
      stateWritten = done
    })
  }

  /**
   * Draw (design 8.1): the page opens with the drawing rail folded, once its stored layout and a
   * setup's restore have landed, so neither brings it back out. Its save goes to native before
   * ready, the setup's with it: native counts no write that comes before ready as the trader's
   * change (chart sync's "Changes made here" hint, ruling V-R10). With a setup the restore is made
   * even over a folded rail, as the one save the page can wait for.
   */
  function openWithRailFolded(w: Widget, setup: boolean): Promise<void> {
    if (disposed || w.isDestroyed) return Promise.resolve()
    const folded = openFolded(w, setup)
    // the save comes SAVE_DEBOUNCE_MS after the restore: armed now, it is the next one
    return folded?.applied ? nextStateWrite(FOLD_SAVE_WAIT_MS) : Promise.resolve()
  }

  /** The trader's code (design 11.4 step 2): OpenScript studies, then custom JS modules. */
  async function registerCode(setup: ChartSetupInit) {
    const [scripts, js] = await Promise.all([
      registerScripts(client, setup.modules.openscript, createFacts(client)),
      loadCustomModules(client, setup, objectUrls()),
    ])
    custom = js
    if (disposed) js.dispose()
    return { customJs: js.probe, modules: js.modules, scripts }
  }

  async function build(init: ChartInit) {
    // a setup the page cannot read is none: the chart builds as without chart sync
    const setup = isSetup(init.setup) ? init.setup : null
    const journal = safeLocalStorage()
    // chart sync step 1, before the storage is built: another epoch drops the journal (10.3)
    if (setup !== null) checkJournal(journal, setup.epoch)
    const bridged = createBridgedStorage(client, journal)
    run =
      setup === null
        ? null
        : await startSetup({ setup, bridged, register: () => registerCode(setup) })
    // the phone's own view on every open (phoneView.ts): the saved state is read without its view
    const storage = phoneViewStorage(run?.storage ?? bridged)
    const [saved, stars, timeframesText] = await Promise.all([
      run === null ? savedInterval(storage) : run.interval,
      savedFavourites(storage),
      Promise.resolve(storage.getItem?.(TIMEFRAMES_KEY) ?? null).catch(() => null),
    ])
    favourites = stars
    if (disposed) return
    // the calendars first: the timeframe feed reads them to build custom intervals (timeframes.ts)
    const sessions = sessionCalendarOf(init.calendars)
    calendars = sessions
    if (pendingCalendars) sessions.replace(pendingCalendars)
    const native = widgetIntervals(init.intervals)
    const feeds = createChartFeeds(client, {
      nativeIntervals: native,
      calendar: (request) => sessions.calendarOf(request),
      revision: () => sessions.revision(),
    })
    resampler = feeds.timeframes
    // OpenAlgo web's interval favourites and custom intervals (customIntervals.ts)
    const prefs = phoneTimeframePreferences(
      storage,
      typeof timeframesText === 'string' ? timeframesText : null,
      native,
    )
    preferences = prefs
    // the widget's own test (its canSelectInterval): the feed resolves a plan for the interval
    canBuild = (code) => {
      const resolve = feeds.feed.resolve
      if (resolve === undefined) return false
      try {
        resolve({
          symbol: widget?.symbol() ?? init.inst.symbol,
          exchange: widget?.exchange() ?? init.inst.exchange,
          interval: code,
        })
        return true
      } catch {
        return false
      }
    }
    const options = widgetOptions(init, {
      scheme: scheme(),
      feed: feeds.feed,
      storage: tellingStateWrites(storage, () => stateWritten?.()),
      saved,
      calendars: sessions,
      timeframePreferences: prefs,
      custom: customList(prefs, canBuild),
    })
    offered = options.intervals ?? []
    const live = createLiveSocket(createBridgedSocketFactory(client))
    socket = live
    const w = createWidget(root, options)
    widget = w
    // a study that asks for another interval's bars gets them from the resampler, as on the web
    // (terminal.ts:2903)
    if (resampler !== null) w.chart.setBarsProvider(resampler.provider)
    withoutDownloads(w)
    // The widget's own Theme control would put the library's teal and off-red on the candles.
    stopPalette = keepAppPalette(w)
    if (w.dataController) {
      candles = attachLiveCandles(w.dataController, {
        socket: live,
        calendar: options.sessionCalendar.calendarOf,
      })
      // a chart.visible that came while the widget was being built
      if (!visible) candles.setVisible(false)
    }
    trading = attachTrading(w, client, live, held.seed)
    aids = attachTouchAids(w, {
      scheme: scheme(),
      top: options.legendOffset?.top ?? 0,
      // while replay waits for its start, a tap picks the start, not a candle to read
      blocked: () => {
        const phase = replay?.state().phase
        return w.draw.activeTool() !== null || phase === 'picking' || phase === 'loading'
      },
    })
    replay = attachReplay(w, {
      // finer candles from the resampler, as every other history request
      feed: feeds.timeframes?.feed ?? feeds.cached,
      setLive: (on) => candles?.setLive(on),
      report: (state) => {
        // a candle picked before replay, or in it, does not stay over a chart that changed under it
        if (state.phase !== lastReplayPhase) aids?.clear()
        lastReplayPhase = state.phase
        send({ v: 1, kind: 'event', name: 'replay', state })
      },
      blocked: () => w.draw.activeTool() !== null,
    })
    held.stop()
    finished = run?.finish(w).catch(() => {}) ?? finished
    const synced = run !== null
    opened = w.ready
      .then(() => finished)
      .then(() => openWithRailFolded(w, synced))
      // a fold the widget refused leaves the rail as stored: the page still opens
      .catch(ignore)
    let settled = false
    const off = w.on('data', (e) => {
      if (settled) return
      settled = true
      off()
      settle(w, e)
    })
  }

  function setCalendars(next: Record<string, CalendarSpecJson>) {
    if (calendars === null) {
      pendingCalendars = next
      return
    }
    calendars.replace(next)
    const w = widget
    if (w && !w.isDestroyed) {
      w.chart.setSessionCalendar(calendars({ symbol: w.symbol(), exchange: w.exchange() }))
    }
  }

  // Back in front after a load failed while the screen was hidden (a request held until then
  // times out in the library): load again rather than stay on the error.
  function recover() {
    const w = widget
    if (!w || w.isDestroyed) return
    const status = w.dataController?.getState().status
    if (status === 'error') w.reload().catch(ignore)
    else if (status === 'stale') w.dataController?.refresh().catch(ignore)
  }

  const offs = [
    client.onPush(CHART_TOPICS.init, (p) => {
      // Thrown here, out of deliver, where the page's error handler reports it.
      if (!isChartInit(p)) throw new Error('openalgo-mobile: chart.init is not a ChartInit')
      if (started) return
      started = true
      build(p).catch(fail)
    }),
    client.onPush(CHART_TOPICS.calendars, (p) => {
      if (isObj(p)) setCalendars(p as Record<string, CalendarSpecJson>)
    }),
    client.onPush(CHART_TOPICS.redraw, recover),
    // OpenAlgo web's visibilitychange (terminal.ts:1581-1585) with native's word over it: a
    // WebView's document can stay visible behind another screen, and shows again before native
    // does. The candles keep the data owner hidden while native says so (liveCandles.ts), and
    // show it, with one refresh, when native and the document both show.
    client.onPush(CHART_TOPICS.visible, (p) => {
      if (typeof p !== 'boolean' || p === visible) return
      visible = p
      candles?.setVisible(p)
    }),
  ]

  return {
    setScheme(next) {
      if (widget && !widget.isDestroyed) widget.setTheme(chartTheme(next))
      aids?.setScheme(next)
    },
    dispose() {
      disposed = true
      for (const off of offs) off()
      stopCommands?.()
      reporter?.dispose()
      held.stop()
      stopPalette?.()
      candles?.dispose()
      trading?.dispose()
      aids?.dispose()
      replay?.dispose()
      resampler?.destroy()
      widget?.destroy()
      socket?.close()
      custom?.dispose()
    },
  }
}

export default function ChartDom({
  scheme,
  bridge,
  ref,
}: ChartDomProps & DomEntryProps): JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null)
  const pageRef = useRef<Page | null>(null)
  const schemeRef = useRef(scheme)
  schemeRef.current = scheme
  const bridgeRef = useRef(bridge)
  bridgeRef.current = bridge
  const [client] = useState(() => createDomClient((m: JSONValue) => bridgeRef.current(m)))

  useDOMImperativeHandle(ref ?? null, () => ({ deliver: client.deliver }), [client])

  // Declared after the handle, so its registration reaches native before 'loaded' does and the
  // outbox's first delivery finds the handle (preflight conflict 12).
  useEffect(() => {
    const root = rootRef.current
    if (root === null) return
    document.title = DOM_BUNDLE
    // the prelude ran (a named import that tree shaking keeps; see prelude.ts)
    document.documentElement.dataset.oaPrelude = PRELUDE
    const send = (e: DomEvent) => void client.call(e).catch(ignore)
    // First, before the widget adds a listener of its own.
    const stopLinks = guardLinks(document, (url) =>
      send({ v: 1, kind: 'event', name: 'link', url }),
    )
    let reported = Number.NEGATIVE_INFINITY
    const report = (x: unknown) => {
      const now = Date.now()
      if (now - reported < ERROR_EVERY_MS) return
      reported = now
      send({ v: 1, kind: 'event', name: 'error', message: messageOf(x) })
    }
    // The ResizeObserver warning is an error event with no error; the widget's own observer,
    // which resizes the chart inside its callback, can raise it.
    const onError = (e: ErrorEvent) => {
      if (e.error == null && RESIZE_LOOP.test(e.message)) return
      report(e.error ?? e.message)
    }
    const onRejection = (e: PromiseRejectionEvent) => report(e.reason)
    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onRejection)

    const page = openPage(client, root, () => schemeRef.current, send)
    pageRef.current = page
    send({ v: 1, kind: 'event', name: 'loaded' })
    return () => {
      pageRef.current = null
      page.dispose()
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onRejection)
      stopLinks()
    }
  }, [client])

  useEffect(() => {
    pageRef.current?.setScheme(scheme)
  }, [scheme])

  return (
    <>
      <style>{NO_ALERTS}</style>
      <div ref={rootRef} style={ROOT_STYLE} />
    </>
  )
}

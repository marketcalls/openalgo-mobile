// What the chart page may ask of native (design 7.7, 7.9): its history and search over the
// chart's two-route allowlist, its WebSocket emulated over the app's own feed, and its storage on
// the phone. Its intents and events go to the screen.
// - A hidden chart sends nothing: its requests wait for the next focus (one shared wait per
//   hidden period, not a listener per request), and its polled quotes stop (design 7.5).
// - Under polling the emulation relays polled quotes, framed only while the instrument's
//   exchange is in session by the server's calendar (RF 5); the defaults stand in until that is
//   read, and an exchange it does not list is not filtered.
// - `reset` lets go of everything a page holds: the WebView died, or the screen reloads it or
//   goes. A page that loads again on the same host restarts its socket ids at 1, so its holds go
//   then too.
// - Chart sync (its design 10.2, 12.2, 12.3), with a provider only: the page's storage is the
//   sync's handler for the epoch the page was posted under, so a page an apply replaced stores
//   nothing; a page posted a setup also gets the native routes for its modules, scripts and facts
//   (a module request marks it); and the setup's own keys written back are told to the screen
//   (its "changes made here" hint), but only those that came once the page was ready: whether
//   a write is the trader's is decided as it comes, so one the page sent while it built itself
//   is not, however long it takes to land (ruling V-R10). Without a provider all of this is
//   today's code.
// - Order frames reach the page only for the instrument of its current history request (task
//   M7b): the page draws its own instrument's orders and never sees the rest of the day's.
// - The page's socket gets every tick as its own frame, and FEED_OPEN each time the app's feed
//   is live again (wsEmulation's everyTick and feedOpen): its candles are built and repaired as
//   OpenAlgo web's /trading builds and repairs them.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useChartSync } from '~/core/chartsync/contract'
import { useServices } from '~/core/services/services'
import type { DomHandlers } from '~/dom/bridge/DomHost'
import type { Outbox } from '~/dom/bridge/outbox'
import type {
  ChartSetupInit,
  DomEvent,
  DomIntentMsg,
  DomReply,
  DomStorageMsg,
  Inst,
} from '~/dom/bridge/protocol'
import { createChartRoutes } from '~/dom/gateway/chartRoutes'
import { createChartStorageHandler } from '~/dom/gateway/chartStorage'
import { createRequestRouter } from '~/dom/gateway/requests'
import { createWsEmulation } from '~/dom/gateway/wsEmulation'
import { calendarExchange, DEFAULT_CALENDARS, inSession } from '~/market/chart/calendar'
import { useSessionCalendars } from '~/market/chart/queries'

/**
 * The current page's chart sync part, as the screen keeps it (one object per page, never replaced
 * for that page): the epoch it was posted under, the setup it was posted (null: none, or not yet)
 * and its "custom code" mark, which only native sets.
 */
export type ChartPageSync = {
  epoch: number
  setup: ChartSetupInit | null
  customCode: boolean
}

/** The widget's own keys of the web's setup: its state and an instrument's drawings. */
const SETUP_KEY = /^oac-widget:chart:(?:state$|drawings:)/

type Options = {
  /** The current page's outbox; a new page (a new host) comes with a new one. */
  outbox: Outbox
  /** The current page's chart sync part; it changes with the outbox. */
  page: ChartPageSync
  /** The app is polling for prices. */
  polling: boolean
  /** The screen is in front and the app in the foreground. */
  active: boolean
  onIntent: (m: DomIntentMsg) => void
  onEvent: (e: DomEvent) => void
  /** The page is ready now: asked as each storage message comes (chart sync only). */
  pageReady?: () => boolean
  /** A write of the page's state or drawings that came once the page was ready went through
   *  (chart sync only). */
  onSetupWrite?: () => void
}

/** Resolves the requests that wait for the screen to be shown again. */
type Waiting = { promise: Promise<void>; resolve: () => void }

function waiting(): Waiting {
  let resolve = () => {}
  const promise = new Promise<void>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

export function useChartGateway(o: Options): { handlers: DomHandlers; reset(): void } {
  const s = useServices()
  const sync = useChartSync()
  const latest = useRef(o)
  latest.current = o
  const calendars = useSessionCalendars()
  const sessions = useRef(DEFAULT_CALENDARS)
  sessions.current = calendars?.calendars ?? DEFAULT_CALENDARS

  // The emulation and the hidden-period wait read the screen's state when they run.
  const shown = useRef<{ active: boolean; waiting: Waiting | null }>({
    active: o.active,
    waiting: null,
  })
  useEffect(() => {
    const g = shown.current
    g.active = o.active
    if (!o.active || g.waiting === null) return
    g.waiting.resolve()
    g.waiting = null
  }, [o.active])

  /** The instrument of the page's current history request: the order frames' filter. */
  const onScreen = useRef<Inst | null>(null)

  const [emulation] = useState(() =>
    createWsEmulation({
      realtime: s.realtime,
      store: s.store,
      polling: s.polling,
      orderEvents: s.orderEvents,
      // the same feed status the polling consumers and the app's badges follow
      feedMode: () =>
        latest.current.polling || s.realtime.status().state === 'polling' ? 'polling' : 'live',
      whenPolling: 'relay',
      active: () => shown.current.active,
      post: (m) => latest.current.outbox.post(m),
      isOpen: (exchange, now) => {
        const spec = sessions.current[calendarExchange(exchange)]
        return spec ? inSession(spec, now) : null
      },
      orderFilter: () => onScreen.current,
      // The page builds its candles and repairs them as OpenAlgo web's /trading does: from every
      // tick at its own time, and again at once when the app's feed is live again.
      everyTick: true,
      feedOpen: true,
    }),
  )

  const reset = useCallback(() => {
    emulation.closeAll()
    latest.current.outbox.clear()
    onScreen.current = null
  }, [emulation])
  // the screen goes: nothing it held stays
  useEffect(() => reset, [reset])

  // The page's storage keeps one write queue per stored name, in the handler: one per profile
  // (chart sync's handler wraps that same one, gated by the page's epoch).
  const pageEpoch = o.page.epoch
  const storage = useMemo(() => {
    if (!sync) return createChartStorageHandler(s.storage)
    const gated = sync.storageHandler(pageEpoch)
    return async (m: DomStorageMsg): Promise<DomReply> => {
      // decided as it comes, before the store's own wait: messages come in the page's order
      const made =
        (m.op === 'set' || m.op === 'remove') &&
        SETUP_KEY.test(m.key) &&
        latest.current.pageReady?.() === true
      const r = await gated(m)
      if (made && r.status < 300) latest.current.onSetupWrite?.()
      return r
    }
  }, [sync, pageEpoch, s.storage])

  const whenActive = useCallback((): Promise<void> => {
    const g = shown.current
    if (g.active) return Promise.resolve()
    g.waiting ??= waiting()
    return g.waiting.promise
  }, [])

  // One set per page: its requests are counted against the per-page cap on their own. Once a new
  // page has the outbox, the old page's late events and socket messages are dropped: its 'loaded'
  // would let go of what the new page holds and queue it a second init, and its socket ids are
  // the new page's too.
  const handlers = useMemo<DomHandlers>(() => {
    let loaded = false
    const page = latest.current.page
    const outbox = o.outbox
    const current = () => latest.current.outbox === outbox
    const routes = createChartRoutes(s.api, {
      sync,
      hasSetup: () => page.setup !== null,
      markCustomCode: () => {
        page.customCode = true
      },
      onHistory: (inst) => {
        onScreen.current = inst
      },
    })
    return {
      request: createRequestRouter(routes, { whenActive }),
      socket: (m) => {
        if (current()) emulation.handle(m)
      },
      storage,
      intent: (m) => latest.current.onIntent(m),
      event: (e) => {
        if (!current()) return
        if (e.name === 'loaded') {
          // the page loaded again on this host: what the last load held goes first
          if (loaded) reset()
          loaded = true
        }
        latest.current.onEvent(e)
      },
    }
  }, [o.outbox, s.api, sync, whenActive, emulation, storage, reset])

  return { handlers, reset }
}

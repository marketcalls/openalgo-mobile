// A tool (design 7.8): the web's own page in a DOM view, fed through the key-free bridge, under a
// native header. The page gets tool.init once it has loaded: its tool and the broker store it is
// seeded with (the server's broker and what it trades on this server version).
// - A page-shaped cover on the theme's background shows until the page is ready, and for an
//   option tool until its first figures (or 3 s); it fades out, at once under reduced motion.
// - A page that is not ready in 20 s (while in front), fails its first load, or whose WebView the
//   OS killed shows a message and Reload, which lets go of what it held and starts a new page.
//   A page's own render error stays in the page, which offers its own way on.
// - Back (the button, Android's, the iOS swipe on the tool's main view) goes to the page first:
//   it closes a picker or a dialog, or leaves a report for its builder. The screen goes only when
//   the page says it did nothing, or does not answer in 150 ms. A pass still running asks first.
// - A held order from the page opens its review sheet (HeldOrderSheet), a held basket its own
//   (HeldBasketSheet), over the page.
// - Plan F: the page gets its query string (`search`, checked first) with init; the header follows
//   the page its entry shows (toolRoute); a link to a path the entry does not host (an `open`
//   intent) opens that screen: Option Chain and Arbitrage, or another tool, in this one's place;
//   between Strategy Builder and its portfolio, over it, or back to the one below (ux-bar F12-04);
//   the portfolio, shown again, reads its list anew (tool.refresh).
//   Vol Surface's Map | 3D sits in the header, remembered on the device (F12-07); Strategy
//   Portfolio says where its list lives (tool-note), until the trader puts the note away with its
//   × (kept on the profile; a restore shows it again, F12-05); tool-net counts the page's ticks
//   and polls.
// - A tool whose figures are a historical simulation, a backtest or a projected payoff
//   (TOOL_BUILD `simulation`) carries SIM_NOTICE under the header (controller follow-up 3).
// The v3 look is the component "ToolFrame" (CaEW) on the boards "Hosted tool / Live dark" (a6YX)
// and "Hosted tool / Live light" (a6Z3), with "… / Loading" (a6ZF) and "… / Didn't load" (a6Z9)
// (Paper file "OpenAlgo Mobile v3", page "PaA Tools"), inside a "MobileScreen" (CaE2) with no
// header and no tab bar. The screen paints only grounds, its notes and its blank; the header is
// ToolHeader's, the loading cover ToolSkeleton's, the held order and basket their sheets', and the
// page is the hosted web page, which this look does not touch (nor the WebView's own ground,
// TOOL_WEBVIEW, already the surface). What the screen draws:
// - The screen on the surface ground (the MobileScreen's and the ToolFrame's), the gesture inset
//   under it on the same ground (the board's footer draws nothing on a pushed screen).
// - The simulation notice is the ToolFrame's note: 12 on a 16 dp line in text 3, 16 dp in from the
//   sides and 8 above and below, over a 1 dp rule in the line colour.
// - A page that did not load, or was closed, is the ToolFrame's blank: centred, 16 dp apart, 32 in
//   from the sides and 80 up from the bottom; the alert icon (circle-alert) 32 in text 3, the
//   message 16 on a 24 dp line (500) in the text colour, centred, then Reload the primary Button.
// Departures and what the boards do not say:
// - Strategy Portfolio's note is on no board: it takes the ToolFrame's note (the simulation notice's
//   place and look, the same rule under it), and its × the header's icon button (a 44 dp square,
//   the glyph 18 in text 2). The row ends 4 dp from the edge, so the glyph lines up with the 16 dp
//   gutter; the words keep the note's 8 dp above and below and the row is never under 44.
// - Reload is src/ui's Button, at its own 48 dp height (the board's Button is size 44).
// - Paper sets Mona Sans, which the app does not bundle: the system face stands in.
// - The probes Maestro waits on (tool-ready, tool-csp, tool-net, tool-layout) are 1 dp views no
//   one reads, as before: they are not drawn on the boards and keep their near-zero opacity.

import {
  type Href,
  useFocusEffect,
  useIsFocused,
  useNavigation,
  usePreventRemove,
  useRouter,
} from 'expo-router'
import { type JSX, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Animated,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useStore } from 'zustand'
import type { StoreApi } from 'zustand/vanilla'
import { productOf } from '~/core/capabilities/gates'
import { usePrefs } from '~/core/config/prefs'
import { log } from '~/core/log/logger'
import { useScreenActive } from '~/core/realtime/useScreenActive'
import { useServices } from '~/core/services/services'
import { DomHost, LINK_OPEN_EVERY_MS } from '~/dom/bridge/DomHost'
import { createOutbox, type Outbox } from '~/dom/bridge/outbox'
import {
  type DomEvent,
  type JSONValue,
  type SurfaceMode,
  TOOL_TOPICS,
  type ToolDomProps,
  type ToolInit,
  type ToolPageId,
} from '~/dom/bridge/protocol'
import { TOOL_PUSH_TOPICS } from '~/dom/bridge/schemas'
import { brokerCaps } from '~/market/brokers/seed'
import { BrokerBanner } from '~/market/components/SessionBanners'
import { toolHref } from '~/market/links'
import { currentBroker } from '~/market/session'
import { useViewOnly } from '~/market/tradeAccess'
import { useTrading } from '~/market/trading'
import { Button } from '~/ui/Button'
import { confirm } from '~/ui/confirm'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { useKeyboardPad } from '~/ui/useKeyboardPad'
import { useReduceMotion } from '~/ui/useReduceMotion'
import { tokens } from '~/ui/v3-tokens'
import { HeldBasketSheet } from '../components/HeldBasketSheet'
import { HeldOrderSheet } from '../components/HeldOrderSheet'
import { SurfaceSwitch, ToolHeader } from '../components/ToolHeader'
import { ToolSkeleton } from '../components/ToolSkeleton'
import { TOOL_ENTRY } from '../entries'
import { type NetCount, useToolGateway } from '../hooks/useToolGateway'
import {
  FIGURES_ON_TAP,
  isToolSearch,
  mainPath,
  PORTFOLIO_NOTE,
  PRIMARY_ROUTE,
  pageForPath,
  RETRY_WORD,
  SIM_NOTICE,
  SKELETON,
  STOP_BACKTEST,
  STOP_BACKTEST_BODY,
  STRATEGY_PAIR,
  TOOL_BUILD,
  TOOL_GONE_COPY,
  TOOL_READY_TIMEOUT_MS,
  TOOL_TIMEOUT_COPY,
  toolOf,
  VOL_SURFACE_MAP_BELOW,
} from '../model'

/** How long back waits for the page to say whether it went back itself. */
export const BACK_WAIT_MS = 150
/** An option tool's cover waits this long after ready for the page's first figures. */
export const COVER_HOLD_MS = 3_000
const FADE_MS = 150
const CLOSE: IconName = { ios: 'xmark', android: 'close' }
/** The ToolFrame blank's icon (Lucide circle-alert on the board). */
const ALERT: IconName = { ios: 'exclamationmark.circle', android: 'error' }
/** The notes under the header grow with the OS font to 1.3, as the header's line does. */
const NOTE_MAX_SCALE = 1.3
/** At most one line per 10 s for the errors a ready page reports. */
const ERROR_LOG_EVERY_MS = 10_000

/** The tool screen's colours for one look: literal copies of the board's values. */
export type ToolScreenLook = {
  /** The screen's ground: behind the notes, the page and the blank, and in the gesture inset. */
  surface: string
  /** The rule under the simulation notice and under Strategy Portfolio's note. */
  line: string
  /** The blank's message. */
  text: string
  /** The portfolio note's × (the header's icon button tone). */
  text2: string
  /** The notes' words; the blank's alert icon. */
  text3: string
}

// Read from the Paper file "OpenAlgo Mobile v3": board "Hosted tool / Live light" (a6Z3; screen
// a6Z4, ToolFrame a6Z6) and "Hosted tool / Live dark" (a6YX; ToolFrame a6Z0), the blank on
// "Hosted tool / Live dark / Didn't load" (a6Z9; ToolFrame a6ZC, blank a6ZC.a to a6ZC.d), and the
// ToolFrame component's note and light tones (CaEW).
const TOOL_SCREEN_LIGHT: ToolScreenLook = {
  surface: '#ffffff',
  line: '#e3e3e3',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
}

const TOOL_SCREEN_DARK: ToolScreenLook = {
  surface: '#0a0a0a',
  line: '#1e1e1e',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
}

/** The tool screen's colours for one look (Live light or Live dark). */
export function toolScreenLook(scheme: Scheme): ToolScreenLook {
  return scheme === 'dark' ? TOOL_SCREEN_DARK : TOOL_SCREEN_LIGHT
}

/**
 * The simulation notice: the ToolFrame's note, one muted line under the header, in the column
 * (never over the page); it wraps. The testID comes from the screen, so its column names it.
 */
export function SimNotice({ look, testID }: { look: ToolScreenLook; testID: string }) {
  return (
    <Text
      testID={testID}
      maxFontSizeMultiplier={NOTE_MAX_SCALE}
      style={[styles.simText, { color: look.text3, borderBottomColor: look.line }]}
    >
      {SIM_NOTICE}
    </Text>
  )
}

/** Strategy Portfolio's note and its ×: the ToolFrame's note, with the header's icon button. */
export function PortfolioNote({
  look,
  onDismiss,
}: {
  look: ToolScreenLook
  onDismiss: () => void
}) {
  return (
    <View testID="tool-note" style={[styles.note, { borderBottomColor: look.line }]}>
      <Text
        testID="tool-note-text"
        maxFontSizeMultiplier={NOTE_MAX_SCALE}
        style={[styles.noteText, { color: look.text3 }]}
      >
        {PORTFOLIO_NOTE}
      </Text>
      <Pressable
        testID="tool-note-dismiss"
        accessibilityRole="button"
        accessibilityLabel="Dismiss note"
        onPress={onDismiss}
        style={styles.noteDismiss}
      >
        <Icon name={CLOSE} size={18} color={look.text2} testID="tool-note-dismiss-icon" />
      </Pressable>
    </View>
  )
}

/** A page that did not load, or was closed: the ToolFrame's blank, with Reload. */
export function ToolBlank(p: { title: string; look: ToolScreenLook; onReload: () => void }) {
  return (
    <View testID="tool-blank" style={styles.blank}>
      <Icon name={ALERT} size={32} color={p.look.text3} testID="tool-blank-icon" />
      <Text testID="tool-blank-title" style={[styles.blankTitle, { color: p.look.text }]}>
        {p.title}
      </Text>
      <Button testID="tool-reload" title="Reload" onPress={p.onReload} />
    </View>
  )
}

// The wrapper gives the WebView no size without a style, and a new object each render would
// render the page again (DomHost): one constant per scheme, on the theme's background so the page
// never flashes white. The page scrolls its own document.
const webview = (backgroundColor: string) => ({
  style: { flex: 1, backgroundColor },
  containerStyle: { flex: 1, backgroundColor },
  scrollEnabled: true,
})
export const TOOL_WEBVIEW = {
  dark: webview(tokens.dark.background),
  light: webview(tokens.light.background),
} as const

/** One page: a host's key, its outbox, and when it started (the open time is logged). */
type Page = { n: number; outbox: Outbox; at: number }
const newPage = (n: number): Page => ({ n, outbox: createOutbox(), at: Date.now() })

type Phase = { kind: 'loading' } | { kind: 'ready' } | { kind: 'failed'; copy: string }
const LOADING: Phase = { kind: 'loading' }

/** A removal that goes back one screen: what back on the page is asked about first. */
function isBack(action: { type: string; payload?: object }): boolean {
  if (action.type === 'GO_BACK') return true
  const count = (action.payload as { count?: number } | undefined)?.count ?? 1
  return action.type === 'POP' && count === 1
}

const twoFrames = (fn: () => void) =>
  requestAnimationFrame(() => {
    requestAnimationFrame(fn)
  })

type StackState = { index: number; routes: readonly { name: string; params?: object }[] }

/** Whether the screen under this one in its stack is `id`'s tool screen. */
function belowIs(state: StackState | undefined, id: string): boolean {
  const here = state?.routes[state.index]
  const below = state?.routes[state.index - 1]
  if (here === undefined || below === undefined || below.name !== here.name) return false
  return (below.params as { toolId?: unknown } | undefined)?.toolId === id
}

/** The tool-net probe: what the page was sent and passed through, re-rendered on its own. */
function NetProbe({ net }: { net: StoreApi<NetCount> }) {
  const { ticks, polls } = useStore(net)
  const text = `ticks ${ticks} polls ${polls}`
  return (
    <Text testID="tool-net" accessibilityLabel={text} style={styles.probe}>
      {text}
    </Text>
  )
}

/**
 * Strategy Portfolio's note, until the trader puts it away: null while the profile's choice is
 * read (the cover is up meanwhile), then whether it shows.
 */
function usePortfolioNote(page: ToolPageId): { on: boolean; dismiss: () => void } {
  const { strategies } = useTrading()
  const [on, setOn] = useState<boolean | null>(null)
  useEffect(() => {
    if (page !== 'strategybuilder-portfolio') return
    let live = true
    strategies.noteDismissed().then(
      (dismissed) => {
        if (live) setOn(!dismissed)
      },
      (e: unknown) => {
        log.warn('tool', 'could not read the portfolio note', e)
        if (live) setOn(true)
      },
    )
    return () => {
      live = false
    }
  }, [page, strategies])
  const dismiss = useCallback(() => {
    setOn(false)
    strategies
      .dismissNote()
      .catch((e: unknown) => log.warn('tool', 'could not keep the portfolio note put away', e))
  }, [strategies])
  return { on: on === true, dismiss }
}

/**
 * `search`: the page's own query string (`load=3`), which reaches it with init when it is one a
 * page may take (ToolInit.search); the route refuses a link with any other.
 */
export function ToolScreen({ page, search }: { page: ToolPageId; search?: string }): JSX.Element {
  const s = useServices()
  const router = useRouter()
  const navigation = useNavigation()
  const insets = useSafeAreaInsets()
  const { scheme } = useTheme()
  const look = toolScreenLook(scheme)
  const active = useScreenActive()
  const reduceMotion = useReduceMotion()
  // read when the page loads: a sign-in changes on a new code, which opens the tool again
  const viewOnly = useRef(false)
  viewOnly.current = useViewOnly()
  const keyboardPad = useKeyboardPad(insets.bottom)
  const { width } = useWindowDimensions()
  /** The page the header names: the one its entry shows (toolRoute), first the one it opened. */
  const [shown, setShown] = useState(page)
  const shownRef = useRef(shown)
  shownRef.current = shown
  const title = toolOf(shown)?.title ?? shown
  const note = usePortfolioNote(page)

  // Vol Surface's Map | 3D: the trader's last choice on this device, else by the width
  const chosenMode = usePrefs((p) => p.volSurfaceMode)
  const surfaceMode: SurfaceMode = chosenMode ?? (width < VOL_SURFACE_MAP_BELOW ? 'map' : '3d')
  const surfaceModeRef = useRef(surfaceMode)
  surfaceModeRef.current = surfaceMode
  /** The mode the page was last sent, null until its first load. */
  const pushedMode = useRef<SurfaceMode | null>(null)

  const [tab, setTab] = useState(() => newPage(0))
  const tabRef = useRef(tab)
  tabRef.current = tab
  const [phase, setPhase] = useState<Phase>(LOADING)
  const phaseRef = useRef(phase)
  phaseRef.current = phase
  const activeRef = useRef(active)
  activeRef.current = active
  /** The first load failed while the tool was hidden: a new page once it is back in front. */
  const reloadInFront = useRef(false)
  const lastErrorLog = useRef(Number.NEGATIVE_INFINITY)
  const [violations, setViolations] = useState(0)
  const [overflow, setOverflow] = useState<number | null>(null)
  /** The path the page shows: back swipes only on its main view (a report has its own back). */
  const [route, setRoute] = useState<string | null>(null)

  const post = useCallback((topic: string, payload: JSONValue) => {
    tabRef.current.outbox.post({ kind: 'push', topic, payload })
  }, [])

  const backWait = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** Asks the page about a back (set below, once the gateway is there). */
  const askBack = useRef(() => {})
  /** The stack's own back the page was asked about (a swipe): it goes on once the page says. */
  const pendingRepeat = useRef<(() => void) | null>(null)
  const [leaving, setLeaving] = useState(false)

  /** The page cannot be shown: its message instead, and what it held is let go of. */
  const fail = useRef<(copy: string) => void>(() => {})
  const onBackAnswer = useRef<(handled: boolean) => void>(() => {})
  const onEvent = (e: DomEvent) => {
    switch (e.name) {
      case 'loaded': {
        // a page that loads again on its host is a new page: init again, and ready again
        setPhase(LOADING)
        setRoute(null)
        setShown(page)
        setViolations(0)
        setOverflow(null)
        const broker = currentBroker(s)
        const init: ToolInit = {
          page,
          seed: {
            broker,
            capabilities: brokerCaps(
              broker,
              s.caps.get()?.version ?? null,
              productOf(s.caps.get()),
            ),
            viewOnly: viewOnly.current,
          },
          // checked here as well as by the route: only a query a page may take reaches it
          ...(search !== undefined && isToolSearch(search) ? { search } : {}),
        }
        post(TOOL_TOPICS.init, init)
        if (page === 'volsurface') {
          pushedMode.current = surfaceModeRef.current
          post(TOOL_PUSH_TOPICS.surfaceMode, surfaceModeRef.current)
        }
        return
      }
      case 'toolReady': {
        if (phaseRef.current.kind !== 'loading') return
        const ms = Date.now() - tabRef.current.at
        const { csp, webgl } = e.info
        log.info(
          'tool',
          `open ${page} ${ms} ms, csp ${csp ? 'on' : 'off'}, webgl ${webgl ? 'yes' : 'no'}`,
        )
        // A release page with no CSP in force has lost a layer of design 7.7 (images, CSS url()
        // and links could reach the network): it is not shown. Dev builds run the dev policy.
        if (!csp && !__DEV__) {
          log.warn('tool', `${page} runs without its CSP: not shown`)
          fail.current(TOOL_TIMEOUT_COPY)
          return
        }
        setPhase({ kind: 'ready' })
        return
      }
      case 'violation':
        setViolations((n) => n + 1)
        return
      case 'layout':
        log.info('tool', `${page} overflow ${e.overflow}px`)
        setOverflow((n) => Math.max(n ?? 0, e.overflow))
        return
      case 'route':
        setRoute(e.path)
        return
      case 'toolRoute':
        // the entry's other page: this header's only when the entry hosts it (the allowlist stays
        // the opened page's)
        if (TOOL_ENTRY[e.page] !== TOOL_ENTRY[page]) {
          log.warn('tool', `${page} sent toolRoute ${e.page}: not its entry`)
          return
        }
        setShown(e.page)
        return
      case 'back':
        onBackAnswer.current(e.handled)
        return
      case 'reload':
        reload()
        return
      case 'error':
      case 'pageError': {
        // A first load that failed (a refused tool.init among them) ends the page; any other
        // error is the page's own, which it goes on after: it is only logged.
        if (e.name === 'error' && e.load && phaseRef.current.kind === 'loading') {
          log.warn('tool', `${page} did not load: ${e.message}`)
          if (!activeRef.current) reloadInFront.current = true
          else fail.current(TOOL_TIMEOUT_COPY)
          return
        }
        const now = Date.now()
        if (now - lastErrorLog.current < ERROR_LOG_EVERY_MS) return
        lastErrorLog.current = now
        log.warn('tool', `${page} page error: ${e.message}`)
        return
      }
      default:
        return
    }
  }

  /** Opens the screen of a path the page linked to (set below, once leaving is defined). */
  const openPath = useRef<(path: string, search: string) => void>(() => {})
  /** When this screen last opened one: at most one per LINK_OPEN_EVERY_MS (a page's link cap). */
  const lastOpen = useRef(Number.NEGATIVE_INFINITY)
  const gateway = useToolGateway({
    page,
    outbox: tab.outbox,
    active,
    onEvent,
    onOpen: (path, q) => openPath.current(path, q),
  })
  const { reset, status, held } = gateway
  fail.current = (copy: string) => {
    reset()
    setPhase({ kind: 'failed', copy })
  }
  const onGone = useCallback(() => fail.current(TOOL_GONE_COPY), [])
  const reload = () => {
    reset()
    setViolations(0)
    setOverflow(null)
    setRoute(null)
    setTab((p) => newPage(p.n + 1))
    setPhase(LOADING)
  }

  useEffect(() => {
    if (!active || !reloadInFront.current) return
    reloadInFront.current = false
    reload()
  })

  // Strategy Portfolio's list is the phone's, which a builder over it writes (Save, Update), and
  // the page reads it only as it mounts: shown again once the screen over it goes, a ready page
  // mounts its root again (tool.refresh), so the list and its P&L are the trader's latest saves.
  const focused = useIsFocused()
  const coveredRef = useRef(false)
  useEffect(() => {
    if (page !== 'strategybuilder-portfolio') return
    if (!focused) {
      coveredRef.current = true
      return
    }
    if (!coveredRef.current) return
    coveredRef.current = false
    if (phaseRef.current.kind === 'ready') post(TOOL_PUSH_TOPICS.refresh, null)
  }, [focused, page, post])

  // The timeout counts while the tool is in front: a hidden page's requests wait for it.
  useEffect(() => {
    if (phase.kind !== 'loading' || !active) return
    const t = setTimeout(() => fail.current(TOOL_TIMEOUT_COPY), TOOL_READY_TIMEOUT_MS)
    return () => clearTimeout(t)
  }, [phase.kind, active])

  // --- Back -------------------------------------------------------------------------------
  const heldNow = useStore(held, (st) => st.current)
  // The page is asked about a back only while it can answer, and no held order is on show (its
  // sheet takes the back, and holds the screen while its order is on its way).
  const intercept = phase.kind === 'ready' && !leaving && heldNow === null
  const disablePrevention = usePreventRemove(intercept, ({ data, repeat }) => {
    if (!isBack(data.action)) {
      // somewhere else (a link that opens another screen in this one's place): straight there
      setLeaving(true)
      repeat()
      return
    }
    pendingRepeat.current = repeat
    askBack.current()
  })

  /** The stop-the-pass confirm is up: another back meanwhile asks nothing more. */
  const confirming = useRef(false)
  const leave = async () => {
    if (status.getState().longSince !== null) {
      if (confirming.current) return
      confirming.current = true
      const ok = await confirm(STOP_BACKTEST, STOP_BACKTEST_BODY, 'Leave', {
        cancel: 'Stay',
        destructive: true,
      }).finally(() => {
        confirming.current = false
      })
      if (!ok) {
        pendingRepeat.current = null
        return
      }
      reset()
    }
    setLeaving(true)
    const repeat = pendingRepeat.current
    pendingRepeat.current = null
    if (repeat) repeat()
    else {
      disablePrevention()
      router.back()
    }
  }

  openPath.current = (path, q) => {
    const dest = pageForPath(path)
    if (dest === null) {
      // the path passed OPEN_PATH, so it carries nothing but its route
      log.info('tool', `open-intent ${path}`)
      return
    }
    // a page that links on and on never stacks screens: the rest are dropped, as its links are
    const now = Date.now()
    if (now - lastOpen.current < LINK_OPEN_EVERY_MS) {
      log.info('tool', `open-intent ${path} too soon`)
      return
    }
    lastOpen.current = now
    if (dest === 'optionchain' || dest === 'arbitrage') {
      router.replace(toolHref(dest) as Href)
      return
    }
    const href = toolHref(dest, { q }) as Href
    if (
      STRATEGY_PAIR.has(dest) &&
      STRATEGY_PAIR.has(shownRef.current) &&
      dest !== shownRef.current
    ) {
      // the builder and its portfolio: over this one, or back to the live one below with its legs
      if (q === '' && belowIs(navigation.getState() as StackState | undefined, dest)) {
        pendingRepeat.current = null
        void leave()
      } else router.push(href)
      return
    }
    router.replace(href)
  }

  askBack.current = () => {
    if (backWait.current !== null) return
    if (phaseRef.current.kind !== 'ready') {
      void leave()
      return
    }
    post(TOOL_PUSH_TOPICS.back, null)
    backWait.current = setTimeout(() => {
      backWait.current = null
      void leave()
    }, BACK_WAIT_MS)
  }
  onBackAnswer.current = (handled) => {
    if (backWait.current === null) return
    clearTimeout(backWait.current)
    backWait.current = null
    if (handled) pendingRepeat.current = null
    else void leave()
  }
  useEffect(
    () => () => {
      if (backWait.current !== null) clearTimeout(backWait.current)
    },
    [],
  )

  // Android's back, while the tool is in front; a held order's sheet registers after it, and
  // so hears it first.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        askBack.current()
        return true
      })
      return () => sub.remove()
    }, []),
  )

  // The swipe back, on the main view only: on a report it would leave the tool, not the report.
  const onMain = route === null || route === mainPath(shown)
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: onMain })
  }, [navigation, onMain])

  // --- The cover --------------------------------------------------------------------------
  const [lift, setLift] = useState(false)
  const [coverGone, setCoverGone] = useState(false)
  const [fade] = useState(() => new Animated.Value(1))
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new page covers anew
  useEffect(() => {
    setLift(false)
    setCoverGone(false)
    fade.setValue(1)
  }, [tab.n, fade])
  // Vol Surface's choice changed (a tap, or the width with none made): the page redraws
  useEffect(() => {
    if (page !== 'volsurface' || pushedMode.current === null) return
    if (pushedMode.current === surfaceMode) return
    pushedMode.current = surfaceMode
    post(TOOL_PUSH_TOPICS.surfaceMode, surfaceMode)
  }, [page, surfaceMode, post])

  useEffect(() => {
    if (phase.kind !== 'ready' || lift) return
    // a page with no figures of its own, or whose figures come only on the trader's tap
    if (PRIMARY_ROUTE[page] === undefined || FIGURES_ON_TAP.has(page)) {
      setLift(true)
      return
    }
    // an option tool shows its figures, not an empty chart, behind the cover
    let live = true
    const up = () => {
      if (live) setLift(true)
    }
    const hold = setTimeout(up, COVER_HOLD_MS)
    const off = status.subscribe((st) => {
      if (st.last !== null) twoFrames(up)
    })
    if (status.getState().last !== null) twoFrames(up)
    return () => {
      live = false
      clearTimeout(hold)
      off()
    }
  }, [phase.kind, lift, page, status])
  useEffect(() => {
    if (!lift) return
    if (reduceMotion) {
      setCoverGone(true)
      return
    }
    Animated.timing(fade, { toValue: 0, duration: FADE_MS, useNativeDriver: true }).start()
    // gone once the fade is over, whatever the animation's own callback does
    const t = setTimeout(() => setCoverGone(true), FADE_MS)
    return () => clearTimeout(t)
  }, [lift, reduceMotion, fade])

  const props = useMemo<ToolDomProps>(
    () => ({ scheme, page, reduceMotion }),
    [scheme, page, reduceMotion],
  )

  return (
    <View
      testID="tool-screen"
      style={[styles.fill, { backgroundColor: look.surface, paddingBottom: insets.bottom }]}
    >
      <ToolHeader
        title={title}
        topInset={insets.top}
        status={status}
        retry={RETRY_WORD[page]}
        onBack={() => askBack.current()}
        onTitle={() => {
          if (phaseRef.current.kind === 'ready') post(TOOL_PUSH_TOPICS.top, null)
        }}
        accessory={
          page === 'volsurface' ? (
            <SurfaceSwitch
              mode={surfaceMode}
              onChange={(m) => usePrefs.getState().setPrefs({ volSurfaceMode: m })}
            />
          ) : null
        }
      />
      {TOOL_BUILD[shown]?.simulation ? <SimNotice testID="tool-sim-notice" look={look} /> : null}
      {shown === 'strategybuilder-portfolio' && note.on ? (
        <PortfolioNote look={look} onDismiss={note.dismiss} />
      ) : null}
      <BrokerBanner />
      <HeldOrderSheet held={held} />
      <KeyboardAvoidingView
        testID="tool-body"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[styles.fill, { paddingBottom: keyboardPad }]}
      >
        {phase.kind === 'failed' ? (
          <ToolBlank title={phase.copy} look={look} onReload={reload} />
        ) : (
          <>
            <DomHost
              key={tab.n}
              Dom={TOOL_ENTRY[page]}
              props={props}
              handlers={gateway.handlers}
              outbox={tab.outbox}
              webview={TOOL_WEBVIEW[scheme]}
              testID="tool-dom"
              onGone={onGone}
            />
            {coverGone ? null : (
              <Animated.View pointerEvents="none" style={[styles.cover, { opacity: fade }]}>
                <ToolSkeleton shape={SKELETON[page]} />
              </Animated.View>
            )}
            {phase.kind === 'ready' ? (
              // Maestro waits on these: a hidden, zero-size or off-screen view is never seen.
              <>
                <Text testID="tool-ready" accessibilityLabel={`page ${page}`} style={styles.probe}>
                  {`page ${page}`}
                </Text>
                <Text
                  testID="tool-csp"
                  accessibilityLabel={`violations ${violations}`}
                  style={styles.probe}
                >
                  {`violations ${violations}`}
                </Text>
                <NetProbe net={gateway.net} />
                {overflow !== null ? (
                  <Text
                    testID="tool-layout"
                    accessibilityLabel={`overflow ${overflow}`}
                    style={styles.probe}
                  >
                    {`overflow ${overflow}`}
                  </Text>
                ) : null}
              </>
            ) : null}
          </>
        )}
      </KeyboardAvoidingView>
      <HeldBasketSheet held={held} />
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  cover: StyleSheet.absoluteFill,
  // the ToolFrame's note: 12/16, 16 in from the sides, 8 above and below, a 1 dp rule under it
  simText: {
    fontSize: 12,
    lineHeight: 16,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  // the same note with the ×: the row ends 4 dp in, so the × glyph lines up with the 16 dp gutter
  note: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 16,
    paddingRight: 4,
    borderBottomWidth: 1,
  },
  noteText: { flex: 1, minWidth: 0, fontSize: 12, lineHeight: 16, paddingVertical: 8 },
  // the header's icon button: a 44 dp square
  noteDismiss: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  // the ToolFrame's blank: centred, 16 apart, 32 in from the sides, 80 up from the bottom
  blank: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    paddingHorizontal: 32,
    paddingBottom: 80,
  },
  blankTitle: { fontSize: 16, lineHeight: 24, fontWeight: '500', textAlign: 'center' },
  probe: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 1,
    height: 1,
    opacity: 0.01,
    overflow: 'hidden',
  },
})

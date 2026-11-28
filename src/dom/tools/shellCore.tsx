// The provider shell every tool page renders in (design 7.8; ux-bar T11), less the providers: the
// seeded stores and theme, the alert store's toaster, the routes and their fallbacks, shaped for a
// phone in a native screen. What the routes are mounted in is the shell's frame:
// - ToolShell (shell.tsx), the default: QueryClientProvider > MemoryRouter, as the web's App and
//   Providers give a page.
// - BareToolShell (here), ToolShell's bare option for an entry whose pages use no router or query
//   hook (the six option tools; plan F's like them): no MemoryRouter, no QueryClientProvider, the
//   path in the shell's own state. This module imports neither package, so an entry that mounts
//   BareToolShell bundles neither (design 17.6; ruling 12a).
// - RouterToolShell (routerShell.tsx), the router-only option for an entry whose pages use a router
//   hook and no query hook (Strategy Builder, Strategy Portfolio): MemoryRouter, no
//   QueryClientProvider, so the entry does not bundle the query client.
// Every frame gives the same shell:
// - The root page stays mounted (keep-alive): a results page opens over it, and back returns to the
//   builder with its inputs and scroll position.
// - Native's back and top pushes: back closes an open picker, dialog or tip first, then leaves a
//   results page; otherwise it is native's. Its refresh mounts the root page again.
// - A route that fails to render shows a fallback and reports it; the rest of the page goes on.
// - A link to another page of the entry shows that page and posts `toolRoute`; a link to a path the
//   entry does not host (another entry's tool, Option Chain) posts one `open` intent for native and
//   leaves the page where it was (the catch-all).
import {
  Component,
  type CSSProperties,
  type JSX,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Toaster } from 'sonner'
import type { DomEvent, ToolIntent, ToolPageId, ToolSeed } from '~/dom/bridge/protocol'
import { installCellTips, TIP_CELL } from './cellTip'
import { type Helpers, installHelpers } from './helpers'
import { OPEN_PATH, type PageSet, TOOL_PUSH_TOPICS, TOOL_ROUTES, TOOL_SEARCH } from './pages'
import { seedStores } from './seed'
import { useAlertStore } from './stores'

/** How the shell talks to native: the page's events and intents out, native's pushes in. */
export type ShellHost = {
  send(e: DomEvent): void
  intent(i: ToolIntent): void
  onPush(topic: string, fn: (payload: unknown) => void): () => void
}
export type ToolShellProps = {
  page: ToolPageId
  pages: PageSet
  seed: ToolSeed
  scheme: 'dark' | 'light'
  reduceMotion?: boolean
  /** ToolInit.search: the query string the page opens with (no `?`). */
  search?: string
  host?: ShellHost
}

/** Where the shell's routes are: the path and query they show, and how the shell moves between
 *  them. `search` has no `?`. */
export type ShellLocation = {
  pathname: string
  search: string
  navigate(to: string, options?: { replace?: boolean }): void
}
/** What the routes are mounted in: the providers around them, and the location they read. */
export type ShellFrame = (p: {
  path: string
  search: string
  children: (at: ShellLocation) => ReactNode
}) => ReactNode

const NO_HOST: ShellHost = { send: () => {}, intent: () => {}, onPush: () => () => {} }
const MAX_ROUTE = 64
const MAX_PAGE_ERROR = 200

export const FALLBACK_TITLE = "This report couldn't be shown."
export const FALLBACK_BODY = "The server's reply is missing parts this app reads."

/** The open layers back closes before anything else (Radix renders them under <body>). */
const OPEN_LAYER = ['select-content', 'popover-content', 'dialog-content', 'alert-dialog-content']
  .map((slot) => `[data-slot="${slot}"][data-state="open"]`)
  .join(',')

// The web wrapper's toaster colours (components/ui/sonner.tsx), on the page's own tokens.
const TOAST_STYLE = {
  '--normal-bg': 'var(--popover)',
  '--normal-text': 'var(--popover-foreground)',
  '--normal-border': 'var(--border)',
  '--border-radius': 'var(--radius)',
} as CSSProperties

const messageOf = (x: unknown): string => (x instanceof Error ? x.message : String(x))

/** Closes the topmost open layer, as Escape does; true when there was one. */
function closeOpenLayer(doc: Document): boolean {
  const tips = Array.from(doc.querySelectorAll('[data-oa-tip]'))
  if (tips.length > 0) {
    for (const tip of tips) tip.remove()
    for (const cell of Array.from(doc.querySelectorAll(`[${TIP_CELL}]`)))
      cell.removeAttribute(TIP_CELL)
    return true
  }
  if (doc.querySelector(OPEN_LAYER) === null) return false
  // Radix's dismissable layer listens on the document in the capture phase.
  const at = doc.activeElement ?? doc.body
  at.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: 'Escape',
      code: 'Escape',
      bubbles: true,
      cancelable: true,
    }),
  )
  return true
}

/**
 * `--oa-vh`: 1% of the WebView's height when the page opens. It changes only with the width (a
 * rotation), so the keyboard, which takes height alone, never resizes a chart (ux-bar T11-07).
 */
function useViewportUnit() {
  useLayoutEffect(() => {
    const html = document.documentElement
    let width = Number.NaN
    const measure = () => {
      if (window.innerWidth === width) return
      width = window.innerWidth
      html.style.setProperty('--oa-vh', `${window.innerHeight / 100}px`)
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])
}

type BoundaryProps = {
  extra: boolean
  onBack(): void
  onReload(): void
  onError(message: string): void
  children: ReactNode
}

/** One route's page, or its fallback once it has thrown while rendering. */
class RouteBoundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  componentDidCatch(error: unknown): void {
    this.props.onError(messageOf(error).slice(0, MAX_PAGE_ERROR))
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children
    const { extra, onBack, onReload } = this.props
    // In the page root's place, so it takes the page's gutter (phone.css).
    return (
      <div data-oa-fallback="" className="p-4">
        <div
          role="alert"
          className="flex flex-col items-start gap-3 rounded-xl border bg-card p-4 text-card-foreground"
        >
          <p className="text-base font-semibold">{FALLBACK_TITLE}</p>
          <p className="text-sm text-muted-foreground">{FALLBACK_BODY}</p>
          <button
            type="button"
            onClick={extra ? onBack : onReload}
            className="inline-flex min-h-11 items-center justify-center rounded-md border bg-background px-4 text-sm font-medium"
          >
            {extra ? 'Back to builder' : 'Reload tool'}
          </button>
        </div>
      </div>
    )
  }
}

/** Whether `page` of `pages` shows `pathname`, at its root or as one of its extra paths. */
function shows(pages: PageSet, page: ToolPageId, pathname: string): boolean {
  const route = TOOL_ROUTES[page]
  const known = pathname === route.path || route.extra?.includes(pathname) === true
  return known && pages[page]?.[pathname] !== undefined
}

/** The page of the entry, other than `page`, that shows `pathname`; null when there is none. */
function otherPage(pages: PageSet, page: ToolPageId, pathname: string): ToolPageId | null {
  for (const id of Object.keys(pages) as ToolPageId[]) {
    if (id !== page && shows(pages, id, pathname)) return id
  }
  return null
}

function ToolRoutes({
  page,
  pages,
  host,
  onPage,
  at: { pathname, search, navigate },
}: {
  page: ToolPageId
  pages: PageSet
  host: ShellHost
  onPage(page: ToolPageId): void
  at: ShellLocation
}) {
  const route = TOOL_ROUTES[page]
  const set = pages[page] ?? {}
  const Root = set[route.path]
  const known = pathname === route.path || shows(pages, page, pathname)
  const other = known ? null : otherPage(pages, page, pathname)
  // Where the page last was, with its query: a path the entry does not host renders as that, and
  // the page goes back there, so nothing it holds unmounts.
  const last = useRef({ pathname: route.path, search: '' })
  if (known) last.current = { pathname, search }
  const shownPath = known ? pathname : last.current.pathname
  const isRoot = shownPath === route.path
  const extra = !isRoot && route.extra?.includes(shownPath) ? shownPath : null
  const Extra = extra === null ? undefined : set[extra]

  const hostRef = useRef(host)
  hostRef.current = host
  const now = useRef({ isRoot, root: route.path })
  now.current = { isRoot, root: route.path }

  // A path another page of the entry has: that page. One the entry does not have: native's (a
  // link to another tool, or Option Chain), posted once when it is one native could open; the page
  // stays as it was, with its state, whatever native does (a link to the web's / or /login).
  useEffect(() => {
    if (known) return
    if (other !== null) {
      onPage(other)
      return
    }
    if (OPEN_PATH.test(pathname) && TOOL_SEARCH.test(search)) {
      hostRef.current.intent({ type: 'open', path: pathname, search })
    }
    const back = last.current
    navigate(back.search === '' ? back.pathname : `${back.pathname}?${back.search}`, {
      replace: true,
    })
  }, [known, other, pathname, search, navigate, onPage])

  // The path the page shows, once per change: a link the entry does not host never moved it.
  const shown = useRef<string | null>(null)
  useEffect(() => {
    if (!known || shown.current === pathname) return
    shown.current = pathname
    hostRef.current.send({ v: 1, kind: 'event', name: 'route', path: pathname.slice(0, MAX_ROUTE) })
  }, [pathname, known])

  // Each path's scroll position, kept as the page scrolls: when the root hides, the document
  // shrinks and the browser clamps the position, after the path has already changed here.
  const scrolls = useRef(new Map<string, number>())
  const at = useRef(pathname)
  useEffect(() => {
    const onScroll = () => scrolls.current.set(at.current, window.scrollY)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  useLayoutEffect(() => {
    if (!known || at.current === pathname) return
    at.current = pathname
    window.scrollTo(0, isRoot ? (scrolls.current.get(pathname) ?? 0) : 0)
  }, [pathname, isRoot, known])

  // Native's refresh: the root page mounts again, so it loads what it loads on mount (Strategy
  // Portfolio's list, after a builder over it saved), with no page reload and no change to it.
  const [rootKey, setRootKey] = useState(0)
  useEffect(() => {
    const offBack = host.onPush(TOOL_PUSH_TOPICS.back, () => {
      let handled = closeOpenLayer(document)
      if (!handled && !now.current.isRoot) {
        navigate(now.current.root)
        handled = true
      }
      hostRef.current.send({ v: 1, kind: 'event', name: 'back', handled })
    })
    const offTop = host.onPush(TOOL_PUSH_TOPICS.top, () => window.scrollTo(0, 0))
    const offRefresh = host.onPush(TOOL_PUSH_TOPICS.refresh, () => setRootKey((k) => k + 1))
    return () => {
      offBack()
      offTop()
      offRefresh()
    }
  }, [host, navigate])

  const boundary = {
    onBack: () => navigate(route.path),
    onReload: () => hostRef.current.send({ v: 1, kind: 'event', name: 'reload' }),
    onError: (message: string) =>
      hostRef.current.send({ v: 1, kind: 'event', name: 'pageError', message }),
  }

  return (
    <main id="oa-tool" className="w-full min-w-0" data-oa-main={isRoot ? '' : undefined}>
      <div data-oa-route="root" hidden={!isRoot}>
        {Root ? (
          <RouteBoundary key={rootKey} extra={false} {...boundary}>
            <Root />
          </RouteBoundary>
        ) : null}
      </div>
      {extra !== null && Extra ? (
        <div data-oa-route="extra">
          <RouteBoundary key={extra} extra {...boundary}>
            <Extra />
          </RouteBoundary>
        </div>
      ) : null}
    </main>
  )
}

/** The shell on a given frame: what ToolShell, RouterToolShell and BareToolShell share. */
export function ShellCore({
  page,
  pages,
  seed,
  scheme,
  reduceMotion = false,
  search = '',
  host = NO_HOST,
  frame: Frame,
}: ToolShellProps & { frame: ShellFrame }): JSX.Element {
  // The page shown: tool.init's, until a link goes to another page of the entry.
  const [current, setCurrent] = useState(page)
  // The app's scheme, live: the same seed again keeps the page and its picks (seed.ts).
  useEffect(() => seedStores(seed, scheme, current), [seed, scheme, current])
  useEffect(() => {
    document.documentElement.toggleAttribute('data-reduce-motion', reduceMotion)
  }, [reduceMotion])
  const helpers = useRef<Helpers | null>(null)
  useEffect(() => {
    const h = installHelpers(window)
    const stopTips = installCellTips(window)
    helpers.current = h
    return () => {
      helpers.current = null
      h.dispose()
      stopTips()
    }
  }, [])
  // A new route wakes the helpers, whose observer may have let go meanwhile (a backtest's report
  // lands long after its builder last changed), as entry.tsx starts the layout probe on it.
  const routed = useMemo<ShellHost>(
    () => ({
      ...host,
      send(e) {
        host.send(e)
        if (e.name === 'route') helpers.current?.wake()
      },
    }),
    [host],
  )
  const onPage = useCallback(
    (next: ToolPageId) => {
      setCurrent(next)
      routed.send({ v: 1, kind: 'event', name: 'toolRoute', page: next })
    },
    [routed],
  )
  useViewportUnit()

  const position = useAlertStore((s) => s.position)
  const visibleToasts = useAlertStore((s) => s.maxVisibleToasts)
  const duration = useAlertStore((s) => s.duration)

  return (
    <>
      <Frame path={TOOL_ROUTES[page].path} search={search}>
        {(at) => <ToolRoutes page={current} pages={pages} host={routed} onPage={onPage} at={at} />}
      </Frame>
      <Toaster
        theme={scheme}
        position={position}
        richColors
        visibleToasts={visibleToasts}
        duration={duration}
        closeButton
        style={TOAST_STYLE}
      />
    </>
  )
}

/** The bare frame: no providers; the location is the shell's own state, starting at the root
 *  with init's query. */
function BareFrame({ path, search, children }: Parameters<ShellFrame>[0]): ReactNode {
  const [at, setAt] = useState({ pathname: path, search })
  const navigate = useCallback((to: string) => {
    const [pathname = '', query = ''] = to.split('?', 2)
    setAt({ pathname, search: query })
  }, [])
  return children({ ...at, navigate })
}

/**
 * ToolShell's bare option: the same shell with no MemoryRouter and no QueryClientProvider, for an
 * entry whose pages use no router or query hook. A page that calls one throws (and shows the
 * route's fallback), so an entry with such a page mounts ToolShell.
 */
export function BareToolShell(p: ToolShellProps): JSX.Element {
  return <ShellCore {...p} frame={BareFrame} />
}

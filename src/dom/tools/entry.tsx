// What every tool entry does (design 7.7, 7.8), shared by the three 'use dom' files: the bridge
// client and its imperative handle, the network shims, link guard and download hand-off in place
// before any page code runs, CSP violations reported, then 'loaded'. On tool.init the stores are
// seeded and the entry's shell renders; two frames after that first commit the page is ready.
// The entry picks its shell (ToolShell, its router-only option RouterToolShell, or its bare option
// BareToolShell), so this module imports none: a bare entry's bundle never holds the router or the
// query client (ruling 12a), a router-only one never the query client.
import { useDOMImperativeHandle } from 'expo/dom'
import { type ComponentType, type JSX, useEffect, useMemo, useRef, useState } from 'react'
import {
  type DomEntryProps,
  type DomEvent,
  type JSONValue,
  TOOL_PAGE_IDS,
  TOOL_TOPICS,
  type ToolDomProps,
  type ToolInit,
  type ToolReady,
} from '~/dom/bridge/protocol'
import { createDomClient, type DomClient } from '~/dom/web/client'
import { probeCsp } from '~/dom/web/csp'
import { installDownloads } from '~/dom/web/downloads'
import { guardLinks } from '~/dom/web/links'
import { installNetworkShims } from '~/dom/web/network'
import type { PRELUDE } from '~/dom/web/prelude'
import { probeWebGl } from '~/dom/web/webgl'
import { createLayoutProbe, type LayoutProbe } from './layoutProbe'
import { TOOL_MARKER } from './marker'
import { type PageSet, TOOL_SEARCH } from './pages'
import { seedStores } from './seed'
import type { ShellHost, ToolShellProps } from './shellCore'

/** A page's life reports at most this many CSP violations. */
const MAX_VIOLATIONS = 20
/** The bridge's caps (dom/bridge/schemas.ts, native only). */
const MAX_DIRECTIVE = 64
/** The host csp.ts probes with: its refusal is the CSP working, not a violation. */
const PROBE_HOST = 'csp-probe.invalid'
const BAD_INIT = "openalgo-mobile: tool.init is not this page's ToolInit"
const ignore = () => {}

export type ToolEntryProps = ToolDomProps &
  DomEntryProps & {
    pages: PageSet
    /** `oa-entry:<path>`, the literal the preview manifest finds the entry's page by. */
    entry: string
    /** ToolShell; RouterToolShell when the entry's pages use a router hook and no query hook;
     *  BareToolShell when they use neither. */
    shell: ComponentType<ToolShellProps>
    /** The prelude's PRELUDE: the entry imports it by name, so tree shaking keeps the prelude. */
    prelude: typeof PRELUDE
    /** The entry's own pushes (Vol Surface's mode), listened to from load, before tool.init. */
    connect?: (onPush: DomClient['onPush']) => () => void
    /** What the entry adds to toolReady (Vol Surface: what it draws with). */
    readyInfo?: () => Pick<ToolReady, 'surface'>
  }

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x)

/** The fields of tool.init the page reads before it seeds anything. */
function isToolInit(x: unknown): x is ToolInit {
  if (!isObj(x) || !(TOOL_PAGE_IDS as readonly unknown[]).includes(x.page) || !isObj(x.seed)) {
    return false
  }
  const { broker, capabilities: c, viewOnly } = x.seed
  return (
    (x.search === undefined || (typeof x.search === 'string' && TOOL_SEARCH.test(x.search))) &&
    (broker === null || typeof broker === 'string') &&
    (viewOnly === undefined || typeof viewOnly === 'boolean') &&
    isObj(c) &&
    typeof c.broker_name === 'string' &&
    (c.broker_type === 'IN_stock' || c.broker_type === 'crypto') &&
    Array.isArray(c.supported_exchanges) &&
    c.supported_exchanges.every((e) => typeof e === 'string') &&
    typeof c.leverage_config === 'boolean'
  )
}

/** Two frames: the first paints the page, the second runs after that paint. */
const twoFrames = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  )

/** Each CSP violation the page sees as an event with its directive (never the blocked URL). */
function reportViolations(win: Window, send: (e: DomEvent) => void): () => void {
  let count = 0
  const onViolation = (e: Event) => {
    const v = e as Partial<SecurityPolicyViolationEvent>
    if (String(v.blockedURI ?? '').includes(PROBE_HOST) || count >= MAX_VIOLATIONS) return
    count += 1
    const directive = String(v.effectiveDirective ?? v.violatedDirective ?? '')
    send({ v: 1, kind: 'event', name: 'violation', directive: directive.slice(0, MAX_DIRECTIVE) })
  }
  win.addEventListener('securitypolicyviolation', onViolation)
  return () => win.removeEventListener('securitypolicyviolation', onViolation)
}

export function ToolEntry({
  scheme,
  page,
  reduceMotion,
  bridge,
  ref,
  pages,
  entry,
  shell: Shell,
  prelude,
  connect,
  readyInfo,
}: ToolEntryProps): JSX.Element | null {
  const bridgeRef = useRef(bridge)
  bridgeRef.current = bridge
  const schemeRef = useRef(scheme)
  schemeRef.current = scheme
  const expected = useRef({ page, pages })
  expected.current = { page, pages }
  const own = useRef({ connect, readyInfo })
  own.current = { connect, readyInfo }
  const [client] = useState(() => createDomClient((m: JSONValue) => bridgeRef.current(m)))
  const [init, setInit] = useState<ToolInit | null>(null)
  const initRef = useRef<ToolInit | null>(null)
  const probeRef = useRef<LayoutProbe | null>(null)

  useDOMImperativeHandle(ref ?? null, () => ({ deliver: client.deliver }), [client])

  const send = useMemo(() => (e: DomEvent) => void client.call(e).catch(ignore), [client])
  const host = useMemo<ShellHost>(
    () => ({
      send(e) {
        send(e)
        // a new route lays out anew: measure it
        if (e.name === 'route') probeRef.current?.start()
      },
      intent(intent) {
        void client.call({ v: 1, kind: 'intent', intent }).catch(ignore)
      },
      onPush: client.onPush,
    }),
    [client, send],
  )

  // Declared after the handle, so its registration reaches native before 'loaded' does (as on
  // the chart, preflight conflict 12 of plan D).
  useEffect(() => {
    document.title = TOOL_MARKER
    document.documentElement.dataset.oaEntry = entry
    document.documentElement.dataset.oaPrelude = prelude
    // First, before any page code adds a listener of its own (links.ts).
    const stopLinks = guardLinks(document, (url) =>
      send({ v: 1, kind: 'event', name: 'link', url }),
    )
    installNetworkShims(window, client)
    const stopDownloads = installDownloads(window, (intent) => {
      void client.call({ v: 1, kind: 'intent', intent }).catch(ignore)
    })
    const stopViolations = reportViolations(window, send)
    const probe = createLayoutProbe(window, (overflow) =>
      send({ v: 1, kind: 'event', name: 'layout', overflow }),
    )
    probeRef.current = probe
    const stopOwn = own.current.connect?.(client.onPush)
    const offInit = client.onPush(TOOL_TOPICS.init, (p) => {
      if (initRef.current !== null) return
      const want = expected.current
      if (!isToolInit(p) || p.page !== want.page || want.pages[p.page] === undefined) {
        send({ v: 1, kind: 'event', name: 'error', message: BAD_INIT, load: true })
        return
      }
      initRef.current = p
      // Seeded before the shell's first render: a page never reads an empty store.
      seedStores(p.seed, schemeRef.current, p.page)
      setInit(p)
    })
    send({ v: 1, kind: 'event', name: 'loaded' })
    return () => {
      offInit()
      stopOwn?.()
      probe.stop()
      probeRef.current = null
      stopViolations()
      stopDownloads()
      stopLinks()
    }
  }, [client, entry, prelude, send])

  useEffect(() => {
    if (init === null) return
    let live = true
    twoFrames()
      .then(() => (live ? probeCsp(window) : null))
      .then((csp) => {
        if (csp === null || !live) return
        const info: ToolReady = {
          page: init.page,
          csp,
          webgl: probeWebGl(document),
          ...own.current.readyInfo?.(),
        }
        send({ v: 1, kind: 'event', name: 'toolReady', info })
        probeRef.current?.start()
      }, ignore)
    return () => {
      live = false
    }
  }, [init, send])

  if (init === null) return null
  return (
    <Shell
      page={init.page}
      pages={pages}
      seed={init.seed}
      scheme={scheme}
      reduceMotion={reduceMotion}
      search={init.search}
      host={host}
    />
  )
}

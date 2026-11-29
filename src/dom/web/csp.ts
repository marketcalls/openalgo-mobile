// The Content Security Policy every DOM bundle runs under (design 7.7). The bridge carries fetch
// and the socket, so the page itself reaches no network: images, fonts and styles come from the
// bundle or data:/blob: URLs, and nothing connects anywhere. Installed as a <meta> by the prelude,
// before any other module loads; the page reports `probeCsp` in its ready event.

export const DOM_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
  "font-src 'self' data:; connect-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'; " +
  "form-action 'none'; base-uri 'none'"

/**
 * The chart page's policy (chart sync design 11.7): DOM_CSP with `blob:` scripts and workers, for
 * the custom indicator worker only (dom/chart/customModules.ts). A `blob:` URL exists only if page
 * code made it, and a `blob:` worker inherits this policy, so `connect-src 'none'` holds in there
 * too. No 'unsafe-eval', no `data:` script, no network origin. Every tool page keeps DOM_CSP.
 */
export const DOM_CSP_CHART =
  "default-src 'none'; script-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
  "font-src 'self' data:; connect-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; " +
  "worker-src blob:; form-action 'none'; base-uri 'none'"

/** Dev builds only (the prelude picks it under `__DEV__`, which a release build inlines as false):
 *  Metro serves the page and talks to it over the page's own origin, and both Metro's HMR client
 *  (metro-runtime HMRClient.js) and Expo's dev split-bundle loader (fetchThenEvalJs) run the code
 *  they fetch with eval. The release policy allows neither. */
const devForm = (policy: string) =>
  policy
    .replace("script-src 'self'", "script-src 'self' 'unsafe-eval'")
    .replace("connect-src 'none'", "connect-src 'self'")
export const DOM_CSP_DEV = devForm(DOM_CSP)
/** The chart page's dev form: what DOM_CSP_DEV adds, on the chart's policy. */
export const DOM_CSP_CHART_DEV = devForm(DOM_CSP_CHART)

/**
 * What a page's code could open a peer connection with, outside any policy (WebRTC is not under
 * `connect-src`). Both preludes remove them before any other module (chart sync design 11.7):
 * defence in depth, as no page runs code that wants one.
 */
export const WEBRTC_NAMES = [
  'RTCPeerConnection',
  'webkitRTCPeerConnection',
  'RTCDataChannel',
] as const

/** Each of WEBRTC_NAMES becomes an undefined, non-writable, non-configurable property of `win`. */
export function removeWebRtc(win: Window): void {
  for (const name of WEBRTC_NAMES) {
    try {
      Object.defineProperty(win, name, {
        value: undefined,
        writable: false,
        enumerable: false,
        configurable: false,
      })
    } catch {
      // one the WebView already made non-configurable stays as it is; the others still go
    }
  }
}

const HTTP_EQUIV = 'Content-Security-Policy'
const PROBE_URL = 'https://csp-probe.invalid/p.png'
const PROBE_MS = 1000

/** Puts the policy first in <head>: `release` (the tool pages' DOM_CSP unless the page names its
 *  own), or its dev form under `dev`. A second call finds the same element: a policy cannot be
 *  loosened once a page holds it, so there is nothing to update. */
export function installCsp(
  doc: Document,
  dev: boolean,
  release: string = DOM_CSP,
): HTMLMetaElement {
  const policy = dev ? devForm(release) : release
  const head = doc.head
  for (const m of Array.from(head.querySelectorAll<HTMLMetaElement>('meta[http-equiv]'))) {
    if (m.httpEquiv === HTTP_EQUIV && m.content === policy) return m
  }
  const meta = doc.createElement('meta')
  meta.httpEquiv = HTTP_EQUIV
  meta.content = policy
  head.insertBefore(meta, head.firstChild)
  return meta
}

/** Whether the page enforces a policy: an image from a host no policy of ours allows must be
 *  refused. True on the violation; false if none comes within `timeoutMs`. */
export function probeCsp(win: Window, timeoutMs: number = PROBE_MS): Promise<boolean> {
  return new Promise((resolve) => {
    const done = (enforced: boolean) => {
      win.removeEventListener('securitypolicyviolation', onViolation)
      clearTimeout(timer)
      resolve(enforced)
    }
    const onViolation = () => done(true)
    const timer = setTimeout(() => done(false), timeoutMs)
    win.addEventListener('securitypolicyviolation', onViolation)
    const probe = new (win as typeof window).Image()
    probe.src = PROBE_URL
  })
}

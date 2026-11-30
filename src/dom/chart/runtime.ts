// The chart runtime files (chart sync design 11.3): code the chart page loads with a <script> of its
// own origin only when its setup needs it, from public/chart-runtime/ (scripts/gen-chart-runtime.mjs
// writes both, and its test holds these names to the generator's). Expo copies public/ beside the
// DOM pages in www.bundle/; a Metro dev server serves it at its root.
export const RUNTIME_FILES = {
  /** `globalThis.OpenAlgoScriptRuntime`: openalgo-script 0.9.0's compiler and chart adapter. */
  openscript: 'chart-runtime/openscript-0.9.0.js',
  /** `globalThis.OpenAlgoChartWorker`: the custom indicator worker's source, a string. */
  worker: 'chart-runtime/indicator-worker-2.7.5.js',
} as const

/** The globals the two files set. */
export type ScriptRuntimeGlobal = 'OpenAlgoScriptRuntime'
export type WorkerRuntimeGlobal = 'OpenAlgoChartWorker'

/** The page's own bundle script, whose URL the files are found against (release: file://…/www.bundle/x.js). */
function bundleUrl(doc: Document): string | null {
  const current = doc.currentScript as HTMLScriptElement | null
  if (current?.src) return current.src
  for (const s of Array.from(doc.scripts)) if (s.src) return s.src
  return null
}
// Read while the bundle runs, when `currentScript` is the bundle itself.
const BUNDLE = typeof document === 'undefined' ? null : bundleUrl(document)

/** Where `file` is: beside the page's bundle, or at the dev server's root under `__DEV__`. */
export function runtimeUrl(
  file: string,
  dev: boolean = __DEV__,
  bundle: string | null = BUNDLE,
): string {
  if (dev || bundle === null) return `/${file}`
  return new URL(file, bundle).href
}

const loading = new Map<string, Promise<void>>()

/**
 * Loads `file` once per page with a <script>, and resolves when `global` is on the window; rejects
 * when the script fails to load or does not set it. `script-src 'self'` lets it in.
 */
export function loadRuntime(
  file: string,
  global: ScriptRuntimeGlobal | WorkerRuntimeGlobal,
): Promise<void> {
  const held = loading.get(file)
  if (held) return held
  const win = window as unknown as Record<string, unknown>
  const p = new Promise<void>((resolve, reject) => {
    if (win[global] !== undefined) return resolve()
    const s = document.createElement('script')
    s.async = true
    s.onload = () =>
      win[global] === undefined ? reject(new Error(`${file} set no ${global}`)) : resolve()
    s.onerror = () => reject(new Error(`${file} did not load`))
    s.src = runtimeUrl(file)
    document.head.append(s)
  })
  // a failed load may be tried again by a later page
  p.catch(() => loading.delete(file))
  loading.set(file, p)
  return p
}

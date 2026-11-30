// A page's localStorage where the WebView gives it none (design 7.7). Android's WebView runs
// without DOM storage unless its host turns it on, and @expo/dom-webview never does
// (DomWebView.kt createWebView): there window.localStorage is null. The web frontend's persisted
// stores (zustand persist, whose default storage is window.localStorage, read once as each store
// is made) then throw on their first setState, so a tool page died in seedStores before it
// rendered and native showed "The tool didn't load." (CI run 46091731232). The prelude installs
// this stand-in before any store module evaluates. It lives as long as the page; safeLocalStorage
// (./storage) never takes it for the chart's journal, which must outlive the page.

const PROBE_KEY = 'oa-dom:probe'
const MEMORY: unique symbol = Symbol.for('oa-dom:memory-storage')

/** True for the stand-in this module installs. */
export function isMemoryStorage(x: unknown): boolean {
  return typeof x === 'object' && x !== null && (x as { [MEMORY]?: unknown })[MEMORY] === true
}

/** A Storage kept in memory: the Web Storage methods, string keys and values. */
export function createMemoryStorage(): Storage {
  const data = new Map<string, string>()
  const store = {
    [MEMORY]: true,
    get length() {
      return data.size
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(String(k)) ?? null,
    setItem: (k: string, v: string) => void data.set(String(k), String(v)),
    removeItem: (k: string) => void data.delete(String(k)),
    clear: () => data.clear(),
  }
  return store as unknown as Storage
}

/** Whether `win`'s localStorage exists and takes a write. */
function usable(win: Window): boolean {
  try {
    const ls = win.localStorage
    if (ls == null || typeof ls.getItem !== 'function') return false
    ls.setItem(PROBE_KEY, '1')
    ls.removeItem(PROBE_KEY)
    return true
  } catch {
    return false
  }
}

/** Leaves a working localStorage alone; else puts the in-memory stand-in on `win`. */
export function ensureLocalStorage(win: Window): 'page' | 'memory' {
  if (usable(win)) return 'page'
  const store = createMemoryStorage()
  Object.defineProperty(win, 'localStorage', {
    configurable: true,
    enumerable: true,
    get: () => store,
  })
  return 'memory'
}

// Every 'use dom' entry imports this first, so `import.meta.env` is seeded, the CSP is in force and
// the page has a localStorage (an in-memory one on Android's WebView, ./memoryStorage) before any
// other module of the page evaluates.
//
// The entry imports PRELUDE by name and uses it, never as a bare `import '…/prelude'`. Expo 58.1's
// tree shaking (EXPO_UNSTABLE_TREE_SHAKING, on for `npm run export` and every CI build) drops a bare
// import whose module no package.json marks as having side effects, in any module whose first
// import names a binding (treeShakeSerializerPlugin.js keeps the first import's specifier count in
// the traversal's shared opts), and the React Compiler puts `import { c } from
// 'react/compiler-runtime'` first in every entry. The bare import shipped every page with no CSP
// and no env, and the frontend's api/client threw at load. A used binding is kept; the export
// check (scripts/check-dom-export.mjs) finds the policy, the env seed and this literal in each
// exported page, and loads each page in jsdom, a tool page with localStorage null and told
// tool.init, as on Android.
//
// The chart page imports ./preludeChart instead: the same steps with its own policy (chart sync
// design 11.7). Both remove the WebRTC names (csp.ts removeWebRtc) before any other module.
import { installCsp, removeWebRtc } from './csp'
import { seedImportMetaEnv } from './env'
import { ensureLocalStorage } from './memoryStorage'

seedImportMetaEnv()
installCsp(document, __DEV__)
removeWebRtc(window)
// Before any store module: the frontend's persisted stores read window.localStorage once, as each
// is made, and Android's WebView has none (./memoryStorage).
ensureLocalStorage(window)

/** The literal the entry writes to `<html data-oa-prelude>`, and the export check finds. */
export const PRELUDE = 'oa-prelude:csp+env'

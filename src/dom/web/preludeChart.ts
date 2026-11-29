// The chart page's prelude (chart sync design 11.7): what ./prelude does for every tool page (the
// import.meta.env seed, the policy first in <head>, a localStorage on Android), with the chart's
// own policy, DOM_CSP_CHART, which lets the page start its custom indicator workers from `blob:`
// URLs. dom/chart/ChartDom.tsx imports PRELUDE from here first, by a name it uses (./prelude says
// why a bare import is not enough), and the export check finds the policy and the literal in the
// chart page. The WebRTC names go before any other module, as in ./prelude.
import { DOM_CSP_CHART, installCsp, removeWebRtc } from './csp'
import { seedImportMetaEnv } from './env'
import { ensureLocalStorage } from './memoryStorage'

seedImportMetaEnv()
installCsp(document, __DEV__, DOM_CSP_CHART)
removeWebRtc(window)
ensureLocalStorage(window)

/** The literal the entry writes to `<html data-oa-prelude>`: ./prelude's, so the export check
 *  reads one literal for every page. */
export const PRELUDE = 'oa-prelude:csp+env'

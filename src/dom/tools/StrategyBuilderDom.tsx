'use dom'
// Strategy Builder (design 7.8): the web's page, unchanged, on the router-only shell (it reads
// ?load=<id> with useSearchParams, from ToolInit.search, and calls no query hook, so its bundle has
// no query client: routerShell.tsx). Its payoff draws with Plotly, made touch-safe before the shell
// (plotlyTouch; ux-bar F11-03); its strategy chart is the openalgo-charts widget, whose lazy chunks and built-in indicators are imported here up front, as a DOM page loads
// no async chunk (eagerChunks.ts). Two frontend modules it reaches are stubs (metro.config.js:
// custom JS indicators and OpenScript are not on the phone, design 7.9). Strategy Portfolio is
// another entry (ruling 7), so "Portfolio" is an `open` intent native follows.
//
// A 'use dom' file exports only its default component; the lifecycle is ToolEntry's.
import { PRELUDE } from '~/dom/web/prelude'
import './tool.css'
import './strategy.phone.css'
import './plotlyTouch'
import './eagerChunks'
import 'openalgo-charts/indicators'

import type { DomEntryProps, ToolDomProps } from '~/dom/bridge/protocol'
import { ToolEntry } from './entry'
import { type PageSet, pageOf } from './pages'
import { RouterToolShell } from './routerShell'

const ENTRY = 'oa-entry:src/dom/tools/StrategyBuilderDom.tsx'

const PAGES: PageSet = {
  strategybuilder: { '/strategybuilder': pageOf(require('@/pages/StrategyBuilder')) },
}

export default function StrategyBuilderDom(p: ToolDomProps & DomEntryProps) {
  return <ToolEntry {...p} pages={PAGES} entry={ENTRY} shell={RouterToolShell} prelude={PRELUDE} />
}

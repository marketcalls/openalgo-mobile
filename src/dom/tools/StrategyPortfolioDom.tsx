'use dom'
// Strategy Portfolio (design 7.8): the web's saved-strategy list, unchanged, on the router-only
// shell (its page navigates with react-router and calls no query hook: routerShell.tsx). Its list
// is the phone's own (dom/routes portfolio.ts). Strategy Builder is another entry (ruling 7), so "View" and "Back to builder" are `open` intents
// native follows (the shell's catch-all).
//
// A 'use dom' file exports only its default component; the lifecycle is ToolEntry's.
import { PRELUDE } from '~/dom/web/prelude'
import './tool.css'
import './strategy-portfolio.phone.css'

import type { DomEntryProps, ToolDomProps } from '~/dom/bridge/protocol'
import { ToolEntry } from './entry'
import { type PageSet, pageOf } from './pages'
import { RouterToolShell } from './routerShell'

const ENTRY = 'oa-entry:src/dom/tools/StrategyPortfolioDom.tsx'

const PAGES: PageSet = {
  'strategybuilder-portfolio': {
    '/strategybuilder/portfolio': pageOf(require('@/pages/StrategyPortfolio')),
  },
}

export default function StrategyPortfolioDom(p: ToolDomProps & DomEntryProps) {
  return <ToolEntry {...p} pages={PAGES} entry={ENTRY} shell={RouterToolShell} prelude={PRELUDE} />
}

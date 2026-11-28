'use dom'
// The series tools (design 7.8): Option Greeks (the web's IV Chart), Straddle Chart and Straddle
// PnL (the web's CustomStraddle). The web's own pages, unchanged, with their session routes
// answered on the phone (dom/routes). They draw with openalgo-charts only, whose vertical swipe
// series.phone.css gives to the page, so no Plotly is in this bundle (ux-bar F11-03); and none uses
// a router or query hook, so they mount on the bare shell (ruling 12).
//
// A 'use dom' file exports only its default component; the lifecycle is ToolEntry's.
import { PRELUDE } from '~/dom/web/prelude'
import './tool.css'
import './series.phone.css'

import type { DomEntryProps, ToolDomProps } from '~/dom/bridge/protocol'
import { ToolEntry } from './entry'
import { type PageSet, pageOf } from './pages'
import { BareToolShell } from './shellCore'

const ENTRY = 'oa-entry:src/dom/tools/SeriesToolsDom.tsx'

const PAGES: PageSet = {
  ivchart: { '/ivchart': pageOf(require('@/pages/IVChart')) },
  straddle: { '/straddle': pageOf(require('@/pages/StraddleChart')) },
  straddlepnl: { '/straddlepnl': pageOf(require('@/pages/CustomStraddle')) },
}

export default function SeriesToolsDom(p: ToolDomProps & DomEntryProps) {
  return <ToolEntry {...p} pages={PAGES} entry={ENTRY} shell={BareToolShell} prelude={PRELUDE} />
}

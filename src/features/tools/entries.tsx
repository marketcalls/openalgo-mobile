// Each tool page's DOM entry (design 7.8): seven 'use dom' bundles, by family, with Vol Surface,
// Strategy Builder and Strategy Portfolio each on their own (design 17.6, plan F rulings 7 and 12).
// The web preview build takes entries.web.tsx instead (dev only); both files share the .tsx
// extension, so Metro never pairs a .ts native file with the web one and bundles the real entry
// on web.
import type { ComponentType } from 'react'
import type { DomEntryProps, ToolDomProps, ToolPageId } from '~/dom/bridge/protocol'
import OptionToolsDom from '~/dom/tools/OptionToolsDom'
import PortfolioToolsDom from '~/dom/tools/PortfolioToolsDom'
import SectorRotationDom from '~/dom/tools/SectorRotationDom'
import SeriesToolsDom from '~/dom/tools/SeriesToolsDom'
import StrategyBuilderDom from '~/dom/tools/StrategyBuilderDom'
import StrategyPortfolioDom from '~/dom/tools/StrategyPortfolioDom'
import VolSurfaceDom from '~/dom/tools/VolSurfaceDom'

export const TOOL_ENTRY: Readonly<Record<ToolPageId, ComponentType<ToolDomProps & DomEntryProps>>> =
  {
    oitracker: OptionToolsDom,
    oirange: OptionToolsDom,
    maxpain: OptionToolsDom,
    ivsmile: OptionToolsDom,
    gex: OptionToolsDom,
    gammadensity: OptionToolsDom,
    'portfolio-backtester': PortfolioToolsDom,
    'sip-backtester': PortfolioToolsDom,
    'portfolio-analyzer': PortfolioToolsDom,
    'sector-rotation': SectorRotationDom,
    strikeprofile: OptionToolsDom,
    oiprofile: OptionToolsDom,
    ivchart: SeriesToolsDom,
    straddle: SeriesToolsDom,
    straddlepnl: SeriesToolsDom,
    volsurface: VolSurfaceDom,
    strategybuilder: StrategyBuilderDom,
    'strategybuilder-portfolio': StrategyPortfolioDom,
  }

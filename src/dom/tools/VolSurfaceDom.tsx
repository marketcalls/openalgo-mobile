'use dom'
// Vol Surface (design 7.8): the web's page, unchanged, on the bare shell (no router or query hook),
// with its session route answered on the phone. The page draws a Plotly 3D surface; on a phone it
// opens as the map, the 2D strike × expiry heatmap (plan F ruling 11), until native pushes the
// trader's choice (tool.surfaceMode, the header's Map | 3D). The map is drawn as well whenever 3D
// is switched off (VOL_SURFACE_3D) or the WebView has no WebGL, and from the moment a WebGL context
// is lost (the figure is drawn again as a map). plotlyTouch is imported first, so the fallback wraps
// its touch adaptation: the map gets the 2D touch settings, and the surface keeps its rotation with
// no scroll zoom (ux-bar F11-03, V4). The surface draws on open: the entry presses the page's Load
// Surface once per underlying and exchange (volSurfaceAutoLoad.ts).
//
// A 'use dom' file exports only its default component; the lifecycle is ToolEntry's.
import { PRELUDE } from '~/dom/web/prelude'
import './tool.css'
import './volsurface.phone.css'
import './plotlyTouch'

import type { DomEntryProps, SurfaceMode, ToolDomProps } from '~/dom/bridge/protocol'
import type { DomClient } from '~/dom/web/client'
import { probeWebGl } from '~/dom/web/webgl'
import { ToolEntry } from './entry'
import { type PageSet, pageOf, TOOL_PUSH_TOPICS } from './pages'
import { PHONE_MAX_WIDTH } from './phoneFigure'
import type { PlotlyDraw } from './plotlyTouch'
import { BareToolShell } from './shellCore'
import { autoLoadSurface } from './volSurfaceAutoLoad'
import { installSurfaceFallback, VOL_SURFACE_3D } from './volSurfacePlot'

const ENTRY = 'oa-entry:src/dom/tools/VolSurfaceDom.tsx'

const PAGES: PageSet = {
  volsurface: { '/volsurface': pageOf(require('@/pages/VolSurface')) },
}

// The core the page's Plot3D draws with (frontend lib/plotly-3d.ts registers the surface on it),
// with the heatmap trace beside it.
const core = require('plotly.js/lib/core') as PlotlyDraw & { register(m: unknown): void }
core.register(require('plotly.js/lib/heatmap'))

/** What the page can draw: WebGL as the entry loaded, false once a context is lost. */
let webglOk = false
/** The trader's choice from native; null until one comes. */
let chosen: SurfaceMode | null = null
const mode = (): SurfaceMode => chosen ?? (window.innerWidth < PHONE_MAX_WIDTH ? 'map' : '3d')
/** Whether the surface is drawn as the map now. */
const drawsMap = () => VOL_SURFACE_3D === 'off' || !webglOk || mode() === 'map'
const replot = installSurfaceFallback(core, drawsMap)

const isMode = (x: unknown): x is SurfaceMode => x === 'map' || x === '3d'

/** From the entry's load: WebGL probed, its loss and native's choice redraw the figure; the
 *  surface loads on open. */
function connect(onPush: DomClient['onPush']): () => void {
  webglOk = probeWebGl(document)
  chosen = null
  const onLost = () => {
    webglOk = false
    replot()
  }
  // capture: the event fires on the plot's canvas and does not bubble
  document.addEventListener('webglcontextlost', onLost, true)
  const offMode = onPush(TOOL_PUSH_TOPICS.surfaceMode, (m) => {
    if (!isMode(m) || m === chosen) return
    chosen = m
    replot()
  })
  const stopLoad = autoLoadSurface(document)
  return () => {
    document.removeEventListener('webglcontextlost', onLost, true)
    offMode()
    stopLoad()
  }
}

const readyInfo = () => ({ surface: drawsMap() ? ('heatmap' as const) : ('3d' as const) })

export default function VolSurfaceDom(p: ToolDomProps & DomEntryProps) {
  return (
    <ToolEntry
      {...p}
      pages={PAGES}
      entry={ENTRY}
      shell={BareToolShell}
      prelude={PRELUDE}
      connect={connect}
      readyInfo={readyInfo}
    />
  )
}

// Every chunk the openalgo-charts widget loads lazily, imported up front for Strategy Builder's
// strategy chart (the widget, through the frontend's OpenAlgoChart), so its DOM bundle has no
// async chunk: an Expo DOM export cannot load one (dom/chart/eagerChunks.ts, which the chart page
// keeps to itself, has the why). A tool page cannot import the chart's folder
// (dom-content-allowlist), so this is that list again, and scripts/eager-chunks.test.mjs holds
// both to the widget's lazy imports. Tied to openalgo-charts 2.7.3 (scripts/lib/pins.mjs).
import '../../../node_modules/openalgo-charts/dist/openalgo-charts.widget.chart-data-export-dialog-we0VDywF.mjs'
import '../../../node_modules/openalgo-charts/dist/openalgo-charts.widget.chart-type-settings-DYCCD4Ax.mjs'
import '../../../node_modules/openalgo-charts/dist/openalgo-charts.widget.grid-bar-CWfujvFQ.mjs'
import '../../../node_modules/openalgo-charts/dist/openalgo-charts.widget.grid-menus-Ujc8dpxO.mjs'
import '../../../node_modules/openalgo-charts/dist/openalgo-charts.widget.keymap-editor-Uozy6qFE.mjs'
import '../../../node_modules/openalgo-charts/dist/openalgo-charts.widget.layouts-menu-B7XYKPAW.mjs'
import '../../../node_modules/openalgo-charts/dist/openalgo-charts.widget.layouts-templates-menu-DPPa9Cn1.mjs'
import '../../../node_modules/openalgo-charts/dist/openalgo-charts.widget.storage-idb-JzCQh1Se.mjs'

// The openalgo-charts numbers native reads a web setup against before it resets anything (chart
// sync design 9). Native never imports the library at run time (design 15), so they are restated
// here and pinned to the installed package by libraryVersions.test.ts. Equal in 2.7.3 and 2.7.5.

/** The newest pane `chart.version` the bundled library's `restoreState` takes. */
export const CHART_STATE_VERSION = 2
/** The bundled library's major version: a setup whose `writer.library` major is above it waits. */
export const LIBRARY_MAJOR = 2

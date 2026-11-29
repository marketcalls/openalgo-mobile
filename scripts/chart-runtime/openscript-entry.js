// The entry of public/chart-runtime/openscript-0.9.0.js (chart sync design 11.3, 11.5), which
// scripts/gen-chart-runtime.mjs builds with Metro: the parts of openalgo-script the chart page
// compiles and registers an OpenScript study with, as the web does
// (frontend/src/lib/trading/openscriptStudies.ts programFor and loadOpenScriptStudies), on one
// global. The page loads it with a <script> only when its setup lists an OpenScript study; the
// language is interpreted (no eval), so it needs no policy change.
import {
  check,
  DiagnosticBag,
  emit,
  LANGUAGE_VERSIONS,
  lex,
  parseTokens,
  renderDiagnostics,
  sourceFile,
  VERSION,
} from 'openalgo-script'
import { descriptorFor } from 'openalgo-script/adapters/charts'

globalThis.OpenAlgoScriptRuntime = Object.freeze({
  VERSION,
  LANGUAGE_VERSIONS: Object.freeze([...LANGUAGE_VERSIONS]),
  lex,
  parseTokens,
  check,
  emit,
  sourceFile,
  DiagnosticBag,
  renderDiagnostics,
  descriptorFor,
})

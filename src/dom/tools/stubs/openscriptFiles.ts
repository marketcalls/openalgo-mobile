// The frontend's lib/trading/openscriptFiles.ts on the phone (plan F preflight conflict 2):
// OpenScript compiles with openalgo-script, which the app does not install, and design 7.9 leaves
// it out. Same exports; the phone has no scripts (listScripts is empty, no indicator id is a
// script's), nothing is fetched, and a call that would read, write or compile one rejects. Metro and
// jest resolve `@/lib/trading/openscriptFiles` here (metro.config.js, jest.config.js); Strategy
// Builder's indicator picker reaches it.

export interface StoredScript {
  file: string
  mtime: number
  bytes: number
  program: boolean
}
export interface EditorDiagnostic {
  code: string
  severity: 'error' | 'warning'
  line: number
  column: number
  length: number
  message: string
  fix: string
  sourceLine: string
}
export type ScriptKind = 'study' | 'strategy'
export interface CompileResult {
  ok: boolean
  diagnostics: EditorDiagnostic[]
  kind?: ScriptKind
  problem?: string
  line?: number
  program?: string
}

const NOT_HERE = "OpenScript isn't available in the app."
const refuse = <T>(): Promise<T> => Promise.reject(new Error(NOT_HERE))
const ID_PREFIX = 'openscript:'

export const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/
export const MAX_SOURCE_BYTES = 256 * 1024

export function fileNameFor(typed: string): string {
  return `${typed.trim().replace(/\.oscript$/i, '')}.oscript`
}
export function nameProblem(_typed: string): string | null {
  return NOT_HERE
}
export function listScripts(_signal?: AbortSignal): Promise<StoredScript[]> {
  return Promise.resolve([])
}
export function normalise(_source: string): Promise<string> {
  return refuse()
}
export function readScript(_file: string, _signal?: AbortSignal): Promise<string> {
  return refuse()
}
export function saveScript(
  _file: string,
  _source: string,
  _compiled?: CompileResult,
): Promise<StoredScript> {
  return refuse()
}
export function deleteScript(_file: string): Promise<void> {
  return refuse()
}
export function compileSource(_file: string, _source: string): Promise<CompileResult> {
  return Promise.resolve({ ok: false, diagnostics: [], problem: NOT_HERE })
}
export function idForScript(file: string): string {
  return `${ID_PREFIX}${file.replace(/\.oscript$/, '')}`
}
/** No indicator on the phone is a script's: the chart's are all built in. */
export function fileForScriptId(_indicatorId: string): string | null {
  return null
}
export function isScriptInstance(_instanceId: string): boolean {
  return false
}
export function kindOf(_source: string): Promise<ScriptKind | null> {
  return Promise.resolve(null)
}
export function starterFor(_name: string, _kind: ScriptKind): string {
  return ''
}

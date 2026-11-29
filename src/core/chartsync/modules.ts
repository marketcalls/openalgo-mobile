// The module cache (chart sync design 7.3): the trader's indicator and OpenScript sources, each a
// file named by the SHA-256 of its bytes under `<cache>/chart-sync/<pid>/modules/`, which neither
// iOS nor Android backs up (a file the system clears is fetched again by hash). Every file is
// hashed again before it is written and every time it is read: a mismatch is deleted and is
// `not_verified`. Bounded as the server bounds them; never more than four downloads at once.
import { utf8Length } from '~/dom/gateway/domStorage'
import {
  MODULE_FETCHES_AT_ONCE,
  MODULE_MAX_BYTES,
  MODULES_MAX_BYTES,
  type ModuleKind,
  type SkippedModule,
} from './contract'
import type { ChartSyncFiles } from './files'
import { SHA256 } from './schemas'

/** One manifest entry, either kind. */
export type ModuleListing = { kind: ModuleKind; file: string; sha256: string; bytes: number }

export function createModuleCache(d: {
  files: ChartSyncFiles
  /** `chart-sync/<pid>/modules`, under the cache root. */
  dir: string
  /**
   * The module's text from the server, or null when it has none for that hash (a 404: it changed
   * on OpenAlgo) or could not be had. The caller applies the 401, 403 and ban rules.
   */
  fetchModule: (sha256: string) => Promise<string | null>
}) {
  const pathOf = (sha: string) => `${d.dir}/${sha}`

  /** The file's text when it still hashes to its name; else the file is deleted and null. */
  async function read(sha: string): Promise<string | null> {
    if (!SHA256.test(sha)) return null
    const text = await d.files.read('cache', pathOf(sha))
    if (text === null) return null
    if (utf8Length(text) <= MODULE_MAX_BYTES && (await d.files.sha256(text)) === sha) return text
    await d.files.remove('cache', pathOf(sha)).catch(() => {})
    return null
  }

  /** Fetches, verifies and keeps one module; false when it did not arrive intact. */
  async function fetchOne(sha: string): Promise<boolean> {
    let text: string | null
    try {
      text = await d.fetchModule(sha)
    } catch {
      return false
    }
    if (text === null || utf8Length(text) > MODULE_MAX_BYTES) return false
    if ((await d.files.sha256(text)) !== sha) return false
    await d.files.write('cache', pathOf(sha), text)
    return true
  }

  return {
    read,

    /**
     * After a good state read: every listed module the cache lacks (or holds damaged) is fetched,
     * four at a time, within MODULE_MAX_BYTES each and MODULES_MAX_BYTES in all (in the
     * manifest's order); then every cached file neither `listed` nor in `keep` (the setup the
     * chart storage holds, while a newer one waits) is deleted. Answers the modules that did not
     * arrive intact.
     */
    async sync(
      listed: readonly ModuleListing[],
      keep: ReadonlySet<string>,
    ): Promise<SkippedModule[]> {
      const failed: SkippedModule[] = []
      const wanted: ModuleListing[] = []
      let total = 0
      for (const m of listed) {
        if (m.bytes > MODULE_MAX_BYTES || total + m.bytes > MODULES_MAX_BYTES) {
          failed.push({ file: m.file, reason: 'not_verified' })
          continue
        }
        total += m.bytes
        wanted.push(m)
      }
      const queue = [...wanted]
      const worker = async () => {
        for (let m = queue.shift(); m !== undefined; m = queue.shift()) {
          const ok = (await read(m.sha256)) !== null || (await fetchOne(m.sha256))
          if (!ok) failed.push({ file: m.file, reason: 'not_verified' })
        }
      }
      await Promise.all(
        Array.from({ length: Math.min(MODULE_FETCHES_AT_ONCE, queue.length) }, worker),
      )
      const kept = new Set([...listed.map((m) => m.sha256), ...keep])
      for (const name of await d.files.list('cache', d.dir)) {
        if (!kept.has(name)) await d.files.remove('cache', pathOf(name)).catch(() => {})
      }
      // In the manifest's order, whatever order the downloads finished in.
      const order = new Map(listed.map((m, i) => [m.file, i]))
      return failed.sort((a, b) => (order.get(a.file) ?? 0) - (order.get(b.file) ?? 0))
    },
  }
}

export type ModuleCache = ReturnType<typeof createModuleCache>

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
  const drop = (sha: string) => d.files.remove('cache', pathOf(sha)).catch(() => {})
  /** The text when it hashes to `sha` within the size limit; else null. */
  const intact = (sha: string, text: string | null): Promise<string | null> =>
    text === null || utf8Length(text) > MODULE_MAX_BYTES
      ? Promise.resolve(null)
      : d.files.sha256(text).then((h) => (h === sha ? text : null))

  /** The file's text when it still hashes to its name; else the file is deleted and null. */
  const read = (sha: string): Promise<string | null> =>
    !SHA256.test(sha)
      ? Promise.resolve(null)
      : d.files
          .read('cache', pathOf(sha))
          .then((text) =>
            text === null
              ? null
              : intact(sha, text).then((ok) => (ok === null ? drop(sha).then(() => null) : ok)),
          )

  /** Fetches, verifies and keeps one module; false when it did not arrive intact. */
  const fetchOne = (sha: string): Promise<boolean> =>
    d
      .fetchModule(sha)
      .then((text) => intact(sha, text))
      .then((ok) =>
        ok === null ? false : d.files.write('cache', pathOf(sha), ok).then(() => true),
      )
      .catch(() => false)

  return {
    read,

    /**
     * After a good state read: every listed module the cache lacks (or holds damaged) is fetched,
     * four at a time, within MODULE_MAX_BYTES each and MODULES_MAX_BYTES in all (in the
     * manifest's order); then every cached file neither `listed` nor in `keep` (the setup the
     * chart storage holds, while a newer one waits) is deleted. Answers the modules that did not
     * arrive intact, in the manifest's order.
     */
    sync(listed: readonly ModuleListing[], keep: ReadonlySet<string>): Promise<SkippedModule[]> {
      const failed = new Set<ModuleListing>()
      const queue: ModuleListing[] = []
      let total = 0
      for (const m of listed) {
        if (m.bytes > MODULE_MAX_BYTES || total + m.bytes > MODULES_MAX_BYTES) failed.add(m)
        else {
          total += m.bytes
          queue.push(m)
        }
      }
      const worker = (): Promise<void> => {
        const m = queue.shift()
        return m
          ? read(m.sha256)
              .then((text) => text !== null || fetchOne(m.sha256))
              .then((ok) => {
                if (!ok) failed.add(m)
                return worker()
              })
          : Promise.resolve()
      }
      const kept = new Set([...listed.map((m) => m.sha256), ...keep])
      return Promise.all(Array.from({ length: MODULE_FETCHES_AT_ONCE }, worker))
        .then(() => d.files.list('cache', d.dir))
        .then((names) => Promise.all(names.filter((n) => !kept.has(n)).map(drop)))
        .then(() =>
          listed
            .filter((m) => failed.has(m))
            .map((m) => ({ file: m.file, reason: 'not_verified' as const })),
        )
    },
  }
}

export type ModuleCache = ReturnType<typeof createModuleCache>

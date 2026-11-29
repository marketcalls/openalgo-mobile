// ChartSyncFiles in memory, for the tests and the compat suite (which run on Node, with no
// expo-file-system). The hash is the caller's: Node's crypto there, so this file imports none.
import type { ChartSyncFiles, FileRoot } from './files'

export type MemoryFiles = ChartSyncFiles & {
  /** Every file, as `<root>/<path>` to its text. */
  readonly data: Map<string, string>
}

export function memoryChartSyncFiles(sha256: (text: string) => Promise<string>): MemoryFiles {
  const data = new Map<string, string>()
  const at = (root: FileRoot, path: string) => `${root}/${path.replace(/^\/+|\/+$/g, '')}`
  return {
    data,
    async read(root, path) {
      return data.get(at(root, path)) ?? null
    },
    async write(root, path, text) {
      data.set(at(root, path), text)
    },
    async remove(root, path) {
      const key = at(root, path)
      for (const k of [...data.keys()]) if (k === key || k.startsWith(`${key}/`)) data.delete(k)
    },
    async list(root, dir) {
      const prefix = `${at(root, dir)}/`
      return [...data.keys()]
        .filter((k) => k.startsWith(prefix) && !k.slice(prefix.length).includes('/'))
        .map((k) => k.slice(prefix.length))
        .sort()
    },
    sha256,
  }
}

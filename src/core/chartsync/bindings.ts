// The native edges of chart sync (chart sync design 7): expo-file-system's File, Directory and
// Paths, and expo-crypto's SHA-256. Only deps.ts imports this file, so the services container,
// the controller and their tests stay free of native modules (as core/credentials/bindings.ts).
// Each method answers a promise (a synchronous throw of the native module becomes a rejection);
// they are plain functions, not async ones, which Hermes compiles much smaller.
import { CryptoDigestAlgorithm, CryptoEncoding, digestStringAsync } from 'expo-crypto'
import { Directory, File, Paths } from 'expo-file-system'
import type { ChartSyncFiles, FileRoot } from './files'

const rootOf = (root: FileRoot): Directory => (root === 'document' ? Paths.document : Paths.cache)
const partsOf = (path: string): string[] => path.split('/').filter(Boolean)
const later = <T>(fn: () => T | Promise<T>): Promise<T> => Promise.resolve().then(fn)

export const expoChartSyncFiles: ChartSyncFiles = {
  read: (root, path) =>
    later(() => {
      const file = new File(rootOf(root), ...partsOf(path))
      return file.exists ? file.text() : null
    }),
  write: (root, path, text) =>
    later(() => {
      const parts = partsOf(path)
      const name = parts.pop() as string
      const dir = new Directory(rootOf(root), ...parts)
      if (!dir.exists) dir.create({ intermediates: true, idempotent: true })
      const file = new File(dir, name)
      file.create({ overwrite: true })
      return file.write(text)
    }),
  remove: (root, path) =>
    later(() => {
      const dir = new Directory(rootOf(root), ...partsOf(path))
      if (dir.exists) return dir.delete()
      const file = new File(rootOf(root), ...partsOf(path))
      if (file.exists) file.delete()
    }),
  list: (root, path) =>
    later(() => {
      const dir = new Directory(rootOf(root), ...partsOf(path))
      return dir.exists
        ? dir
            .list()
            .filter((e): e is File => e instanceof File)
            .map((f) => f.name)
            .sort()
        : []
    }),
  sha256: (text) =>
    digestStringAsync(CryptoDigestAlgorithm.SHA256, text, { encoding: CryptoEncoding.HEX }),
}

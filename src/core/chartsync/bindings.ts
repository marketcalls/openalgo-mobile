// The native edges of chart sync (chart sync design 7): expo-file-system's File, Directory and
// Paths, and expo-crypto's SHA-256. Only deps.ts imports this file, so the services container,
// the controller and their tests stay free of native modules (as core/credentials/bindings.ts).
import { CryptoDigestAlgorithm, CryptoEncoding, digestStringAsync } from 'expo-crypto'
import { Directory, File, Paths } from 'expo-file-system'
import type { ChartSyncFiles, FileRoot } from './files'

const rootOf = (root: FileRoot): Directory => (root === 'document' ? Paths.document : Paths.cache)
const partsOf = (path: string): string[] => path.split('/').filter(Boolean)

export const expoChartSyncFiles: ChartSyncFiles = {
  async read(root, path) {
    const file = new File(rootOf(root), ...partsOf(path))
    if (!file.exists) return null
    return file.text()
  },
  async write(root, path, text) {
    const parts = partsOf(path)
    const name = parts.pop()
    if (name === undefined) throw new Error('chart sync: a file needs a name')
    const dir = new Directory(rootOf(root), ...parts)
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true })
    const file = new File(dir, name)
    file.create({ overwrite: true })
    await file.write(text)
  },
  async remove(root, path) {
    const parts = partsOf(path)
    const dir = new Directory(rootOf(root), ...parts)
    if (dir.exists) {
      dir.delete()
      return
    }
    const file = new File(rootOf(root), ...parts)
    if (file.exists) file.delete()
  },
  async list(root, path) {
    const dir = new Directory(rootOf(root), ...partsOf(path))
    if (!dir.exists) return []
    return dir
      .list()
      .filter((e): e is File => e instanceof File)
      .map((f) => f.name)
      .sort()
  },
  sha256: (text) =>
    digestStringAsync(CryptoDigestAlgorithm.SHA256, text, { encoding: CryptoEncoding.HEX }),
}

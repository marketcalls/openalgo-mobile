// The tests' files: in memory, hashed with Node's crypto (jest and the compat suite run on Node).
// Imported by tests only; the app binds expo-file-system and expo-crypto (bindings.ts).
import { createHash } from 'node:crypto'
import { type MemoryFiles, memoryChartSyncFiles } from './memoryFiles'

export const nodeSha256 = async (text: string): Promise<string> =>
  createHash('sha256').update(text, 'utf8').digest('hex')

export const testFiles = (): MemoryFiles => memoryChartSyncFiles(nodeSha256)

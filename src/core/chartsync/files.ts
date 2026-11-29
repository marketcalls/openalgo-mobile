// What chart sync needs of the phone's files (chart sync design 7): two roots, text files under
// them, and SHA-256 of a text. bindings.ts implements it over expo-file-system and expo-crypto
// (only deps.ts imports that file, so the services container stays free of native modules);
// memoryFiles.ts implements it in memory for the tests and the compat suite.

/**
 * `document`: kept and backed up by the system's own rules (the local copy, before-sync.json);
 * `cache`: never backed up and cleared by the system when it wants room (the module bytes).
 */
export type FileRoot = 'document' | 'cache'

export type ChartSyncFiles = {
  /** The text of the file at `path` (slash-separated, relative to `root`), or null when none. */
  read(root: FileRoot, path: string): Promise<string | null>
  /** Writes the file, creating its folders, replacing what was there. */
  write(root: FileRoot, path: string, text: string): Promise<void>
  /** Deletes the file or the folder with everything in it; nothing there is not an error. */
  remove(root: FileRoot, path: string): Promise<void>
  /** The names of the files directly in the folder; [] when there is none. */
  list(root: FileRoot, dir: string): Promise<string[]>
  /** SHA-256 of the text's UTF-8 bytes, as 64 lower-case hex characters. */
  sha256(text: string): Promise<string>
}

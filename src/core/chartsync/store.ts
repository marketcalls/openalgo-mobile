// The local copy (chart sync design 7.2, 7.4): the web's last document as a file per profile
// (`<document>/chart-sync/<pid>/state.json`; a setup can pass the ~2 MB per value Android's
// AsyncStorage holds), and its small record in ProfileStorage (name `chartSync`, not user
// content, so "clear data" drops it and the next open fetches afresh). The file is written first
// and the record last, so a crash leaves the old record over a file that is at least as new. A
// record whose origin is not the profile's (a server move) is discarded with the files, all but
// before-sync.json, which stays as long as the chart's records do.
import { z } from 'zod'
import type { ProfileStorage } from '~/core/config/storage'
import { log } from '~/core/log/logger'
import type { ChartRecordsCopy } from './contract'
import type { ChartSyncFiles } from './files'

const TAG = 'chartsync'
const RECORD_NAME = 'chartSync'

const ModuleRef = z.object({ sha256: z.string(), file: z.string() })
const ScriptRef = z.object({ sha256: z.string(), file: z.string(), id: z.string() })

/**
 * What the page is told about the setup the chart storage holds (design 10, 11): the setup pane's
 * flat settings, `custom_ids` and the manifest, kept with `applied` so a chart opened before a
 * pending revision is applied is told about the setup it shows, not the newer copy.
 */
const AppliedSetupSchema = z.object({
  settings: z.record(z.string(), z.unknown()).nullable(),
  customIds: z.record(z.string(), z.string()),
  modules: z.object({ indicators: z.array(ModuleRef), openscript: z.array(ScriptRef) }),
})
export type AppliedSetup = z.infer<typeof AppliedSetupSchema>

/**
 * Not strict: a field this build does not know is dropped on load, so a record an earlier build
 * wrote with a field this one no longer has still loads, its copy and epoch as they were.
 */
const ChartSyncRecordSchema = z.object({
  v: z.literal(1),
  /** The REST origin the copy was fetched from. */
  origin: z.string(),
  /** The copy in state.json: its ETag, store and revision; all null while there is none. */
  etag: z.string().nullable(),
  storeId: z.string().nullable(),
  revision: z.number().int().min(0).nullable(),
  savedAt: z.string().nullable(),
  /** When the copy was last confirmed by the server (a 200 or a 304), on the wall clock. */
  fetchedAt: z.number().nullable(),
  /** The copy the chart storage was last reset to. */
  applied: z
    .object({
      etag: z.string().nullable(),
      /** Its store: with the revision, what names it when either ETag is missing. */
      storeId: z.string().nullable().default(null),
      revision: z.number().int().min(0),
      at: z.number(),
      setup: AppliedSetupSchema,
    })
    .nullable(),
  /** The chart-storage epoch (design 10.1): 0 until the first apply, bumped by each. */
  epoch: z.number().int().min(0),
  /** before-sync.json was taken (or there was nothing to take) at the first apply. */
  beforeSyncTaken: z.boolean(),
  /** The last state read's outcome, for diagnostics. */
  lastResult: z.string().nullable(),
})
export type ChartSyncRecord = z.infer<typeof ChartSyncRecordSchema>

export function freshRecord(origin: string): ChartSyncRecord {
  return {
    v: 1,
    origin,
    etag: null,
    storeId: null,
    revision: null,
    savedAt: null,
    fetchedAt: null,
    applied: null,
    epoch: 0,
    beforeSyncTaken: false,
    lastResult: null,
  }
}

const RecordsCopySchema = z.object({
  drawings: z.array(z.object({ k: z.string(), v: z.string() })),
  prefs: z.array(z.object({ k: z.string(), v: z.string() })),
})

function parse(text: string | null): unknown {
  if (text === null) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

export function createChartSyncStore(d: {
  storage: Pick<ProfileStorage, 'getJSON' | 'setJSON' | 'del'>
  files: ChartSyncFiles
  pid: string
}) {
  const dir = `chart-sync/${d.pid}`
  const STATE = `${dir}/state.json`
  const BEFORE = `${dir}/before-sync.json`
  // Plain functions over promise chains: Hermes compiles an async function several times larger.
  /**
   * `chart-sync/<pid>/` under both roots and the record; with `keepBeforeSync`, before-sync.json
   * stays (the chart's records, user content, stay too, and are the web's setup by now).
   */
  const forget = (o: { keepBeforeSync?: boolean } = {}): Promise<void> =>
    d.files
      .remove('document', o.keepBeforeSync ? STATE : dir)
      .then(() => d.files.remove('cache', dir))
      .then(() => d.storage.del(RECORD_NAME))

  return {
    /** `<cache>/chart-sync/<pid>/modules`: the module bytes, by hash. */
    modulesDir: `${dir}/modules`,

    /**
     * The record for `origin`. None, or one this build cannot read, is the fresh record; one of
     * another origin is discarded with the files first. Loading stores nothing.
     */
    load: (origin: string): Promise<ChartSyncRecord> =>
      d.storage.getJSON(RECORD_NAME, ChartSyncRecordSchema).then((r) => {
        if (r === null) return freshRecord(origin)
        if (r.origin === origin) return r
        log.info(TAG, 'the server address changed: the local copy is discarded')
        // the chart's records stay through a move, so their copy from before any sync stays too
        return forget({ keepBeforeSync: true }).then(() => freshRecord(origin))
      }),
    save: (r: ChartSyncRecord): Promise<void> => d.storage.setJSON(RECORD_NAME, r),
    /** The document in state.json, parsed; null when there is none or it cannot be read. */
    readCopy: (): Promise<unknown> => d.files.read('document', STATE).then(parse),
    /** A new copy: the file first, then the record that names it. */
    writeCopy: (text: string, r: ChartSyncRecord): Promise<void> =>
      d.files.write('document', STATE, text).then(() => d.storage.setJSON(RECORD_NAME, r)),
    /**
     * The chart's records before the first apply, once: an existing file is never replaced (after
     * a sign-out that kept content, the records are the web's setup, not the phone's own).
     */
    writeBeforeSync: (copy: ChartRecordsCopy): Promise<void> =>
      d.files
        .read('document', BEFORE)
        .then((t) =>
          t === null ? d.files.write('document', BEFORE, JSON.stringify(copy)) : undefined,
        ),
    readBeforeSync: (): Promise<ChartRecordsCopy | null> =>
      d.files.read('document', BEFORE).then((t) => {
        const r = RecordsCopySchema.safeParse(parse(t))
        return r.success ? r.data : null
      }),
    /** Sign-out: `chart-sync/<pid>/` under both roots, and the record (see `forget`). */
    forget,
  }
}

export type ChartSyncStore = ReturnType<typeof createChartSyncStore>

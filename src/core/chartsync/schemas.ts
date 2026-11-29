// The envelope check (chart sync design 7.1): the shape of `GET /chart-sync/api/state`'s `data`,
// and nothing more. Never strict: every object passes its unknown keys through, at every level,
// because the server adds fields within version 1 (server design "Additive within a version").
// The chart internals (a pane's `chart`, a drawings document) are the library's to read in the
// chart page; native checks only what the projection and the module cache rely on.
import { z } from 'zod'
import { MODULES_MAX_PER_KIND } from './contract'

/** A module's name: the SHA-256 of its bytes. */
export const SHA256 = /^[0-9a-f]{64}$/
/** The server's `custom_ids` limit (server design "Limits"). */
export const MAX_CUSTOM_IDS = 512
/** The library's pane limit. */
export const MAX_PANES = 16

const Hash = z.string().regex(SHA256)
/** An object whose values are objects (unknown keys and all). */
const ObjectOf = <T extends z.ZodType>(v: T) => z.record(z.string(), v)

export const ModuleRefSchema = z.looseObject({
  file: z.string().min(1),
  sha256: Hash,
  bytes: z.number().int().min(0),
})
export const ScriptRefSchema = z.looseObject({
  file: z.string().min(1),
  id: z.string().regex(/^openscript:.+$/),
  sha256: Hash,
  bytes: z.number().int().min(0),
})
export const SkippedSchema = z.looseObject({
  file: z.string(),
  reason: z.string(),
  credential: z.string().optional(),
})
export const ModuleManifestSchema = z.looseObject({
  indicators: z.array(ModuleRefSchema).max(MODULES_MAX_PER_KIND),
  openscript: z.array(ScriptRefSchema).max(MODULES_MAX_PER_KIND),
  skipped: z.array(SkippedSchema),
})
export type ModuleManifest = z.infer<typeof ModuleManifestSchema>

export const PaneSchema = z.looseObject({
  id: z.string(),
  symbol: z.string(),
  exchange: z.string(),
  interval: z.string(),
  chartType: z.string(),
  chart: z.looseObject({}),
})
export type SetupPane = z.infer<typeof PaneSchema>

export const ChartSetupSchema = z.looseObject({
  format: z.string(),
  version: z.number().int(),
  store_id: z
    .string()
    .regex(/^[0-9a-f]{16}$/)
    .nullable(),
  revision: z.number().int().min(0),
  saved_at: z.string().nullable(),
  writer: z.looseObject({}).nullable(),
  workspace_context: z.string().nullable(),
  workspace: z.looseObject({ panes: z.array(PaneSchema).max(MAX_PANES) }).nullable(),
  /** `drawings[context][paneId][instrumentKey]`: the library's DrawingsDocument. */
  drawings: ObjectOf(ObjectOf(ObjectOf(z.looseObject({})))),
  /** The same tree, each leaf when the server last saw that entry change (ISO). */
  drawings_changed: ObjectOf(ObjectOf(ObjectOf(z.unknown()))),
  drawings_omitted: z.number().int().min(0),
  preferences: z.looseObject({}),
  custom_ids: z
    .record(z.string(), z.string())
    .refine((ids) => Object.keys(ids).length <= MAX_CUSTOM_IDS, 'too many custom ids'),
  modules: ModuleManifestSchema,
})
export type ChartSetup = z.infer<typeof ChartSetupSchema>

/** The whole reply: the API's envelope around the document. */
export const StateReplySchema = z.looseObject({ status: z.literal('success'), data: z.unknown() })

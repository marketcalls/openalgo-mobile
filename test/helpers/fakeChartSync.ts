// A ChartSync the chart host's tests drive by hand (chart sync design 16.2: track A builds the real
// one). Its state changes when the test says, `prepareChart` answers when the test opens it (or at
// once with `setup`), and every call is recorded. No token, no network, no file: the host never
// sees either, so the fake has nothing to stand in for there.
import type {
  ChartRecordsCopy,
  ChartSync,
  ChartSyncReport,
  ChartSyncState,
  ChartSyncStatus,
  ModuleKind,
} from '~/core/chartsync/contract'
import type {
  ChartSetupInit,
  DomReply,
  DomStorageMsg,
  Inst,
  JSONValue,
} from '~/dom/bridge/protocol'

/** A setup as track A builds one: revision 7 at epoch 1, no module unless the test gives one. */
export function fakeSetup(o: Partial<ChartSetupInit> = {}): ChartSetupInit {
  return {
    revision: 7,
    epoch: 1,
    settings: null,
    customIds: {},
    modules: { indicators: [], openscript: [] },
    customJs: false,
    ...o,
  }
}

const NO_REPORT: ChartSyncReport = { drawingsLeftOnWeb: 0, skippedModules: [] }

export type FakeChartSync = ChartSync & {
  /** Replaces part of the state, as an open or an apply would, and tells the subscribers. */
  set(p: { status?: ChartSyncStatus; report?: ChartSyncReport; epoch?: number }): void
  /** What `prepareChart` answers: a setup or null at once, or `'gate'` to wait for `open()`. */
  answer: ChartSetupInit | null | 'gate'
  /** Answers the prepareChart calls that wait (`answer: 'gate'`). */
  open(setup: ChartSetupInit | null): void
  /** Each prepareChart call's instrument, in order. */
  prepared: Inst[]
  /** The chartMounted holds now. */
  mounted(): number
  /** The epochs storageHandler was asked for, in order; and the messages each one got. */
  handlerEpochs: number[]
  storage: { epoch: number; m: DomStorageMsg }[]
  /** What storage answers (by default 204 to a set or remove, as the real store). */
  storageReply: (m: DomStorageMsg, epoch: number) => DomReply
  /** The modules readModule serves, by kind and hash. */
  modules: Partial<Record<ModuleKind, Record<string, string>>>
  readModuleCalls: { kind: ModuleKind; sha256: string }[]
  /** The instrument facts route's answer, or a rejection to throw. */
  facts: JSONValue | Error
  factsCalls: { q: { symbol: string; exchange: string }; signal: AbortSignal }[]
  dismissed: number
  copy: ChartRecordsCopy | null
}

export function fakeChartSync(
  o: { status?: ChartSyncStatus; report?: ChartSyncReport; epoch?: number } = {},
): FakeChartSync {
  let state: ChartSyncState = {
    status: o.status ?? { kind: 'synced', asOf: null },
    report: o.report ?? NO_REPORT,
    epoch: o.epoch ?? 1,
  }
  const listeners = new Set<() => void>()
  const waiting: Array<(s: ChartSetupInit | null) => void> = []
  let holds = 0

  const fake: FakeChartSync = {
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    set(p) {
      state = { ...state, ...p }
      for (const fn of Array.from(listeners)) fn()
    },
    answer: fakeSetup(),
    open(setup) {
      for (const resolve of waiting.splice(0)) resolve(setup)
    },
    prepared: [],
    prepareChart(inst) {
      fake.prepared.push(inst)
      const a = fake.answer
      if (a !== 'gate') return Promise.resolve(a)
      return new Promise((resolve) => waiting.push(resolve))
    },
    mounted: () => holds,
    chartMounted() {
      holds++
      let held = true
      return () => {
        if (held) holds--
        held = false
      }
    },
    handlerEpochs: [],
    storage: [],
    storageReply: (m) =>
      m.op === 'set' || m.op === 'remove'
        ? { status: 204, body: null }
        : { status: 200, body: m.op === 'entries' ? [] : null },
    storageHandler(pageEpoch) {
      fake.handlerEpochs.push(pageEpoch)
      return async (m) => {
        fake.storage.push({ epoch: pageEpoch, m })
        return fake.storageReply(m, pageEpoch)
      }
    },
    modules: {},
    readModuleCalls: [],
    async readModule(kind, sha256) {
      fake.readModuleCalls.push({ kind, sha256 })
      return fake.modules[kind]?.[sha256] ?? null
    },
    facts: { status: 'success' },
    factsCalls: [],
    async instrumentFacts(q, signal) {
      fake.factsCalls.push({ q, signal })
      if (fake.facts instanceof Error) throw fake.facts
      return fake.facts
    },
    dismissed: 0,
    async dismissOffer() {
      fake.dismissed++
      fake.set({ status: { kind: 'off' } })
    },
    copy: null,
    async beforeSync() {
      return fake.copy
    },
  }
  return fake
}

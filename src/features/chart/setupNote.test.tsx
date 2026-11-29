// The line under the chart header and its sheet (chart sync design 12.4, 14.3), over a fake chart
// sync: each status's sentence and tap, the hint after a change made here, the API-key offer's
// "Not now", the sheet's dropped rows with the server's reason first, and the 360 dp, font 1.3
// bar (ux-bar G4, G9, G12): one line with an ellipsis, 44 dp targets, a scrolling sheet.
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { useState } from 'react'
import { Dimensions, StyleSheet } from 'react-native'
import { ChartSyncContext, type ChartSyncStatus } from '~/core/chartsync/contract'
import type { DroppedReason } from '~/dom/bridge/protocol'
import { type FakeChartSync, fakeChartSync } from '../../../test/helpers/fakeChartSync'
import { ChartSetupNote } from './components/ChartSetupNote'
import { ChartSetupSheet } from './components/ChartSetupSheet'
import {
  droppedRows,
  fetchedWhen,
  HINT_MS,
  NO_PAGE_REPORT,
  type PageReport,
  SETUP_COPY,
  useChartSetupNote,
} from './hooks/useChartSetupNote'

/** 28 Nov 2026, 4:42 pm IST. */
const FETCHED = Date.UTC(2026, 10, 28, 11, 12)

let sync: FakeChartSync
const signIn = jest.fn()
let note: ReturnType<typeof useChartSetupNote> | null = null

function Harness({ page }: { page: PageReport }) {
  const n = useChartSetupNote(page)
  note = n
  const [open, setOpen] = useState(false)
  return (
    <>
      <ChartSetupNote
        line={n.line}
        onSheet={() => setOpen(true)}
        onSignIn={signIn}
        onDismissOffer={n.dismissOffer}
      />
      {open ? <ChartSetupSheet rows={n.rows} left={n.left} onClose={() => setOpen(false)} /> : null}
    </>
  )
}

async function show(status: ChartSyncStatus, page: PageReport = NO_PAGE_REPORT) {
  sync = fakeChartSync({ status })
  await render(
    <ChartSyncContext.Provider value={sync}>
      <Harness page={page} />
    </ChartSyncContext.Provider>,
  )
}

const pass = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms)
  })
const lineText = () => screen.getByTestId('chart-setup-note')
const flat = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style)

beforeEach(() => {
  jest.useFakeTimers()
  signIn.mockClear()
  note = null
  // a 360 dp phone at font scale 1.3: the ux-bar's global bar
  jest
    .spyOn(Dimensions, 'get')
    .mockImplementation(() => ({ width: 360, height: 740, scale: 3, fontScale: 1.3 }))
})
afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
})

test("the fetched time is the app's IST day and a 12-hour clock", () => {
  expect(fetchedWhen(FETCHED)).toBe('28 Nov at 4:42 pm')
  expect(fetchedWhen(Date.UTC(2026, 10, 28, 18, 35))).toBe('29 Nov at 12:05 am')
  expect(fetchedWhen(Date.UTC(2026, 0, 1, 7, 0))).toBe('1 Jan at 12:30 pm')
  expect(fetchedWhen(Date.UTC(2026, 11, 31, 3, 39))).toBe('31 Dec at 9:09 am')
})

test.each<[string, ChartSyncStatus, string, 'sheet' | 'signin' | null]>([
  ['synced', { kind: 'synced', asOf: null }, 'Chart setup comes from OpenAlgo web', 'sheet'],
  [
    'synced from the copy',
    { kind: 'synced', asOf: FETCHED },
    'Chart setup comes from OpenAlgo web, as fetched on 28 Nov at 4:42 pm',
    'sheet',
  ],
  [
    'waiting',
    { kind: 'waiting' },
    'Chart setup from OpenAlgo web will appear when OpenAlgo can be reached',
    'sheet',
  ],
  [
    'empty',
    { kind: 'empty' },
    'Open the chart on OpenAlgo web once to bring its setup here',
    'sheet',
  ],
  [
    'changed',
    { kind: 'changed' },
    'Chart setup changed on OpenAlgo web. Reopen the chart to see it.',
    'sheet',
  ],
  [
    "no_scope, the server's sentence",
    { kind: 'no_scope', message: 'Charts are not allowed for this device.' },
    'Charts are not allowed for this device.',
    null,
  ],
  [
    "no_scope, the app's",
    { kind: 'no_scope', message: null },
    'This device was not allowed to read charts. Sign it out and sign it in again with Charts ticked.',
    null,
  ],
  [
    'update_app',
    { kind: 'update_app' },
    'Update the app to use your chart setup from OpenAlgo web',
    null,
  ],
  [
    'offer',
    { kind: 'offer' },
    'Sign in with a code to use your chart setup from OpenAlgo web',
    'signin',
  ],
])('%s: its sentence on one line, and its tap', async (_name, status, sentence, tap) => {
  await show(status)
  expect(lineText()).toHaveTextContent(sentence)
  expect(lineText().props.accessibilityLabel).toBe(sentence)
  await fireEvent.press(lineText())
  if (tap === 'sheet') expect(screen.getByTestId('chart-setup-sheet')).toBeOnTheScreen()
  else expect(screen.queryByTestId('chart-setup-sheet')).toBeNull()
  expect(signIn).toHaveBeenCalledTimes(tap === 'signin' ? 1 : 0)
  expect(screen.queryByTestId('chart-setup-offer-dismiss') !== null).toBe(status.kind === 'offer')
})

test('off: no line at all, and none without a provider', async () => {
  await show({ kind: 'off' })
  expect(screen.queryByTestId('chart-setup-note')).toBeNull()
  await render(<Harness page={NO_PAGE_REPORT} />)
  expect(screen.queryByTestId('chart-setup-note')).toBeNull()
  expect(note?.line).toBeNull()
})

test('the hint after a change made here: 4 s on a synced or changed line, restarted by the next change', async () => {
  await show({ kind: 'synced', asOf: null })
  await act(async () => note?.changed())
  expect(lineText()).toHaveTextContent(SETUP_COPY.hint)
  await pass(3_000)
  // another change: four more seconds from it
  await act(async () => note?.changed())
  await pass(3_000)
  expect(lineText()).toHaveTextContent(SETUP_COPY.hint)
  await pass(HINT_MS - 3_000)
  expect(lineText()).toHaveTextContent(SETUP_COPY.synced)

  await act(async () => sync.set({ status: { kind: 'changed' } }))
  await act(async () => note?.changed())
  expect(lineText()).toHaveTextContent(SETUP_COPY.hint)
  await pass(HINT_MS)
  expect(lineText()).toHaveTextContent(SETUP_COPY.changed)

  // on the phone's own chart a change persists as today: no hint
  await act(async () => sync.set({ status: { kind: 'waiting' } }))
  await act(async () => note?.changed())
  expect(lineText()).toHaveTextContent(SETUP_COPY.waiting)
})

test('the offer\'s "Not now" asks chart sync to hide it (30 days, its own record); the line goes', async () => {
  await show({ kind: 'offer' })
  await fireEvent.press(screen.getByTestId('chart-setup-offer-dismiss'))
  expect(sync.dismissed).toBe(1)
  expect(screen.queryByTestId('chart-setup-note')).toBeNull()
  expect(signIn).not.toHaveBeenCalled()
})

const REASONS: [DroppedReason, string][] = [
  ['unknown_study', 'supertrend_x (needs a newer app)'],
  ['module_failed', 'supertrend_x (the indicator could not be loaded)'],
  [
    'module_not_loaded',
    'supertrend_x (comes from your indicator st.js, which this phone does not run)',
  ],
  ['custom_js_off', 'supertrend_x (not supported on this phone yet)'],
  ['not_allowed', 'supertrend_x (uses something this phone does not allow)'],
  ['settings_mismatch', "supertrend_x (its settings do not match this phone's version)"],
  ['script_newer', 'supertrend_x (needs a newer app)'],
  ['script_error', 'supertrend_x (could not be compiled)'],
]

test.each(REASONS)("a study dropped as %s reads as the design's sentence", (reason, sentence) => {
  const rows = droppedRows(
    { dropped: [{ id: 'supertrend_x', reason, file: 'st.js' }], customIds: {} },
    [],
  )
  expect(rows.map((r) => r.text)).toEqual([sentence])
})

test("a dropped study whose file the server skipped shows the server's reason first, its file from custom_ids when the page named none", () => {
  const skipped = [
    { file: 'oi_feed.js', reason: 'contains_credential', credential: 'broker_token' },
    { file: 'big.js', reason: 'too_large' },
    { file: 'many.js', reason: 'too_many' },
    { file: 'away.js', reason: 'outside_folder' },
    { file: 'bent.js', reason: 'not_verified' },
    { file: 'odd.js', reason: 'other' },
  ] as const
  const page: PageReport = {
    dropped: [
      { id: 'oi_feed', reason: 'custom_js_off' },
      { id: 'big', reason: 'module_not_loaded', file: 'big.js' },
      { id: 'many', reason: 'module_failed', file: 'many.js' },
      { id: 'away', reason: 'module_not_loaded', file: 'away.js' },
      { id: 'bent', reason: 'module_failed', file: 'bent.js' },
      // a reason this build does not know falls back to the page's
      { id: 'odd', reason: 'module_failed', file: 'odd.js' },
      { id: 'rsi_x', reason: 'unknown_study' },
    ],
    customIds: { oi_feed: 'oi_feed.js' },
  }
  expect(droppedRows(page, skipped).map((r) => r.text)).toEqual([
    'oi_feed (holds one of your saved keys or tokens, so OpenAlgo did not send it)',
    'big (too large to send to devices)',
    'many (more indicators than OpenAlgo sends to devices)',
    "away (not in OpenAlgo's indicator folder)",
    'bent (did not arrive intact; it is fetched again next time)',
    'odd (the indicator could not be loaded)',
    'rsi_x (needs a newer app)',
  ])
})

test("OpenAlgo 2.0.3.7's not_on_devices, which chart sync reads as other: the page's custom_js_off sentence", () => {
  // chart sync's report of the device manifest (controller.test.ts, the manifest a device gets)
  const skipped = [
    { file: 'oi_feed.js', reason: 'contains_credential', credential: 'api_key' },
    { file: 'vwap_bands.js', reason: 'other' },
  ] as const
  const page: PageReport = {
    dropped: [
      { id: 'ema', reason: 'custom_js_off', file: 'my_ema.js' },
      { id: 'vwap_bands', reason: 'custom_js_off', file: 'vwap_bands.js' },
      { id: 'oi_feed', reason: 'custom_js_off', file: 'oi_feed.js' },
    ],
    customIds: { ema: 'my_ema.js', vwap_bands: 'vwap_bands.js', oi_feed: 'oi_feed.js' },
  }
  expect(droppedRows(page, skipped).map((r) => r.text)).toEqual([
    'ema (not supported on this phone yet)',
    'vwap_bands (not supported on this phone yet)',
    'oi_feed (holds one of your saved keys or tokens, so OpenAlgo did not send it)',
  ])
})

test('the sheet: the explanation, "Not available on this phone:" with a row per study, and the instruments left on the web', async () => {
  sync = fakeChartSync({
    status: { kind: 'synced', asOf: null },
    report: { drawingsLeftOnWeb: 1, skippedModules: [] },
  })
  await render(
    <ChartSyncContext.Provider value={sync}>
      <Harness
        page={{
          dropped: [
            { id: 'ema', reason: 'module_not_loaded', file: 'my_ema.js' },
            { id: 'vwap_bands', reason: 'custom_js_off' },
          ],
          customIds: {},
        }}
      />
    </ChartSyncContext.Provider>,
  )
  await fireEvent.press(lineText())
  expect(screen.getByText(SETUP_COPY.explain)).toBeOnTheScreen()
  expect(screen.getByText('Not available on this phone:')).toBeOnTheScreen()
  expect(screen.getAllByTestId('chart-setup-dropped').map((n) => n.props.children)).toEqual([
    'ema (comes from your indicator my_ema.js, which this phone does not run)',
    'vwap_bands (not supported on this phone yet)',
  ])
  expect(screen.getByTestId('chart-setup-left')).toHaveTextContent(
    'Drawings on 1 instrument stayed on OpenAlgo web.',
  )
  await act(async () => sync.set({ report: { drawingsLeftOnWeb: 3, skippedModules: [] } }))
  expect(screen.getByTestId('chart-setup-left')).toHaveTextContent(
    'Drawings on 3 instruments stayed on OpenAlgo web.',
  )
  await fireEvent.press(screen.getByTestId('chart-setup-sheet-close'))
  expect(screen.queryByTestId('chart-setup-sheet')).toBeNull()
})

test('nothing left out: the sheet is the explanation alone', async () => {
  await show({ kind: 'empty' })
  await fireEvent.press(lineText())
  expect(screen.getByText(SETUP_COPY.explain)).toBeOnTheScreen()
  expect(screen.queryByText('Not available on this phone:')).toBeNull()
  expect(screen.queryByTestId('chart-setup-dropped')).toBeNull()
  expect(screen.queryByTestId('chart-setup-left')).toBeNull()
})

test('360 dp at font 1.3: one ellipsized line capped at 1.3, 44 dp targets, a sheet whose body scrolls and wraps', async () => {
  await show({ kind: 'offer' })
  const line = lineText()
  // the caption: one line, an ellipsis past the width, never larger than font 1.3
  const caption = screen.getByText(SETUP_COPY.offer)
  expect(caption.props.numberOfLines).toBe(1)
  expect(caption.props.maxFontSizeMultiplier).toBe(1.3)
  // G4: a 36 dp row with 4 dp of slop above and below
  const slop = line.props.hitSlop as { top: number; bottom: number }
  expect(flat('chart-setup-note').minHeight + slop.top + slop.bottom).toBeGreaterThanOrEqual(44)
  // the row gives the sentence what "Not now" leaves: it shrinks, never pushes past 360
  expect(flat('chart-setup-note')).toMatchObject({ flex: 1, minWidth: 0 })
  const dismiss = screen.getByTestId('chart-setup-offer-dismiss')
  const dslop = dismiss.props.hitSlop as { top: number; bottom: number }
  expect(
    flat('chart-setup-offer-dismiss').minHeight + dslop.top + dslop.bottom,
  ).toBeGreaterThanOrEqual(44)
  expect(flat('chart-setup-offer-dismiss').minWidth).toBeGreaterThanOrEqual(44)

  await act(async () => sync.set({ status: { kind: 'synced', asOf: FETCHED } }))
  await fireEvent.press(lineText())
  expect(flat('chart-setup-sheet-close')).toMatchObject({ minHeight: 44, minWidth: 44 })
  // the body scrolls (BottomSheet's), and its rows wrap: no row is cut to a line
  expect(screen.getByTestId('chart-setup-sheet-body').type).toBe('RCTScrollView')
  expect(screen.getByText(SETUP_COPY.explain).props.numberOfLines).toBeUndefined()
})

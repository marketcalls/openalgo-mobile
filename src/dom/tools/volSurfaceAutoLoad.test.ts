// The Vol Surface auto-load against Vol Surface's header as the WebView shows it from one commit to
// the next (frontend VolSurface.tsx): the exchange select, the underlying picker, Load Surface (or
// "Loading..."), the expiry chips row and, with a surface, its badges. React in the WebView commits
// a new underlying's name a task before the page's effect clears the old expiries (review of
// ab3038a), an order jsdom's page tests do not show: each step here is one commit, and the entry
// looks after each, as its MutationObserver does.
import { autoLoadSurface } from './volSurfaceAutoLoad'

type Header = {
  exchange: string
  underlying: string
  /** The chips row; null when the page has no expiries for the underlying. */
  expiries: string[] | null
  selected: string[]
  loading: boolean
  /** The surface's badges are shown. */
  surface: boolean
}

/** One commit of the page's header, as VolSurface.tsx renders it. */
function render(h: Header) {
  const root = document.getElementById('oa-tool') as HTMLElement
  const disabled = h.loading || h.selected.length === 0
  root.innerHTML =
    `<button data-slot="select-trigger">${h.exchange}</button>` +
    `<button data-slot="popover-trigger">${h.underlying}</button>` +
    `<button data-slot="select-trigger">40 Strikes</button>` +
    `<button data-slot="button"${disabled ? ' disabled' : ''}>${h.loading ? 'Loading...' : 'Load Surface'}</button>` +
    (h.expiries
      ? `<div><span>Expiries:</span>${h.expiries.map((e) => `<button>${e}</button>`).join('')}</div>`
      : '') +
    (h.surface ? '<span data-slot="badge">Spot: 1</span>' : '')
}

/** Each harness's entry, stopped after its test whatever the test's outcome. */
const stops: Array<() => void> = []

/** The entry over a scripted header; `presses` records what each press would have sent. */
function harness(first: Header) {
  document.body.innerHTML = '<main id="oa-tool"></main>'
  const root = document.getElementById('oa-tool') as HTMLElement
  let now = first
  const presses: { underlying: string; expiries: string[] }[] = []
  // a press is the page's loadData: what it sends is the render's state at the press
  root.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).textContent !== 'Load Surface') return
    presses.push({ underlying: now.underlying, expiries: now.selected })
  })
  render(now)
  stops.push(autoLoadSurface(document))
  /** The next commit, then the entry's look at it. */
  const commit = async (patch: Partial<Header>) => {
    now = { ...now, ...patch }
    render(now)
    await new Promise((r) => setTimeout(r, 0))
  }
  return { presses, commit, look: () => new Promise((r) => setTimeout(r, 0)) }
}

const N = ['01-DEC-26', '08-DEC-26']
const B = ['02-DEC-26', '09-DEC-26']
const NIFTY: Header = {
  exchange: 'NFO',
  underlying: 'NIFTY',
  expiries: null,
  selected: [],
  loading: false,
  surface: false,
}

afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  jest.restoreAllMocks()
  document.body.innerHTML = ''
})

test('open: one press, once the expiries are in and the button is pressable', async () => {
  const h = harness(NIFTY)
  await h.look()
  expect(h.presses).toEqual([])
  await h.commit({ expiries: N, selected: N })
  expect(h.presses).toEqual([{ underlying: 'NIFTY', expiries: N }])
  await h.commit({ loading: true })
  await h.commit({ loading: false, surface: true })
  // an expiry off and on, or a load the trader asks for, is not the entry's
  await h.commit({ selected: [N[0] as string] })
  await h.commit({ selected: N })
  expect(h.presses).toHaveLength(1)
})

test('a failed load, then another underlying: no press with the old expiries; one with its own', async () => {
  const h = harness(NIFTY)
  await h.commit({ expiries: N, selected: N })
  await h.commit({ loading: true })
  // it failed: no surface, NIFTY's expiries still selected, the button pressable
  await h.commit({ loading: false })
  expect(h.presses).toHaveLength(1)
  // BANKNIFTY's name shows a commit before the page's effect clears NIFTY's expiries
  await h.commit({ underlying: 'BANKNIFTY' })
  expect(h.presses).toHaveLength(1)
  await h.commit({ expiries: null, selected: [] })
  expect(h.presses).toHaveLength(1)
  await h.commit({ expiries: B, selected: B })
  expect(h.presses).toEqual([
    { underlying: 'NIFTY', expiries: N },
    { underlying: 'BANKNIFTY', expiries: B },
  ])
  // and that one failing too is not tried again
  await h.commit({ loading: true })
  await h.commit({ loading: false })
  await h.look()
  expect(h.presses).toHaveLength(2)
})

test('another underlying while the first load runs: one press for it, once that load ends, over the old surface', async () => {
  const h = harness(NIFTY)
  await h.commit({ expiries: N, selected: N })
  await h.commit({ loading: true })
  // the trader picks BANKNIFTY while NIFTY's load is out
  await h.commit({ underlying: 'BANKNIFTY' })
  await h.commit({ expiries: null, selected: [] })
  await h.commit({ expiries: B, selected: B })
  expect(h.presses).toHaveLength(1)
  // NIFTY's reply lands: its surface under BANKNIFTY's name, the button pressable again
  await h.commit({ loading: false, surface: true })
  expect(h.presses).toEqual([
    { underlying: 'NIFTY', expiries: N },
    { underlying: 'BANKNIFTY', expiries: B },
  ])
  await h.commit({ loading: true })
  await h.commit({ loading: false, surface: true })
  expect(h.presses).toHaveLength(2)
})

test("the trader's own press uses up the underlying's turn; another exchange brings the next", async () => {
  const h = harness({ ...NIFTY, expiries: N, selected: N, loading: true })
  await h.look()
  await h.commit({ loading: false })
  expect(h.presses).toEqual([])
  // another exchange: its default underlying, the expiries cleared, then its own
  await h.commit({ exchange: 'BFO', underlying: 'SENSEX', expiries: null, selected: [] })
  await h.commit({ expiries: B, selected: B })
  expect(h.presses).toEqual([{ underlying: 'SENSEX', expiries: B }])
})

test('nothing while the WebView is hidden; the press when it is shown', async () => {
  const state = jest.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  const h = harness(NIFTY)
  await h.commit({ expiries: N, selected: N })
  expect(h.presses).toEqual([])
  state.mockReturnValue('visible')
  document.dispatchEvent(new Event('visibilitychange'))
  expect(h.presses).toEqual([{ underlying: 'NIFTY', expiries: N }])
})

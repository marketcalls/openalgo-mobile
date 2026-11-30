// Vol Surface draws on open (owner request, 28 Nov 2026): the page loads its surface only from its
// "Load Surface" button (frontend VolSurface.tsx loadData), after it has picked the first four
// expiries of the underlying. The entry presses that button for the trader: once per exchange and
// underlying, as soon as that underlying's own expiries are selected and the button is pressable.
// - Never with another underlying's expiries. In the WebView the new name is committed a task
//   before the page's effect clears the old expiries (and a failed load leaves the button
//   pressable), so a press is due only after the page has been seen with no expiry selected since
//   the name changed: what it selects next is the new underlying's.
// - A load, the trader's or ours, is charged to the underlying it began under. A switch while one
//   is out brings one press for the new underlying when the button comes back, even over the
//   surface the old load then draws under the new name (that surface is stale; the press replaces
//   it).
// - Never twice for one underlying: not for an expiry toggle, the strike count, or a failed load
//   (the trader taps the button to try again).
// - Nothing is pressed while the WebView is hidden; native's gateway also holds every request a
//   hidden tool makes until the screen is in front again.

/** The page's button, idle and while it loads (VolSurface.tsx). */
const IDLE = 'Load Surface'
const BUSY = 'Loading...'
/** The label of the page's expiry chips row, shown only while it has expiries for the underlying. */
const CHIPS = 'Expiries:'

/** What the page shows that decides a press: null until its header is there. */
type Seen = {
  /** The exchange and the underlying, as the header's pickers show them. */
  key: string
  /** Load Surface while idle; null while the page shows Loading... */
  button: HTMLButtonElement | null
  loading: boolean
  /** No expiry is selected: the chips row is gone (the page cleared them) or the idle button is
   *  disabled, which the page does only with none selected. */
  noneSelected: boolean
}

function look(doc: Document): Seen | null {
  const root = doc.getElementById('oa-tool')
  if (root === null) return null
  const exchange = root.querySelector('[data-slot="select-trigger"]')
  const underlying = root.querySelector('[data-slot="popover-trigger"]')
  if (exchange === null || underlying === null) return null
  const label = (e: Element) => e.textContent?.trim() ?? ''
  const buttons = [...root.querySelectorAll('button')]
  const button = buttons.find((b) => label(b) === IDLE) ?? null
  const loading = buttons.some((b) => label(b) === BUSY)
  const chips = [...root.querySelectorAll('span')].some((s) => label(s) === CHIPS)
  return {
    key: `${label(exchange)}|${label(underlying)}`,
    button,
    loading,
    noneSelected: !chips || (!loading && button?.disabled === true),
  }
}

/** Presses Load Surface once per underlying and exchange, as above; returns the stop. */
export function autoLoadSurface(doc: Document): () => void {
  /** The exchange and underlying the header showed at the last look. */
  let key: string | null = null
  /** Since `key` came, the page has been seen with no expiry selected: its next ones are key's. */
  let fresh = false
  /** The key the load under way began under; null while none is. */
  let loadingFor: string | null = null
  /** The key whose one load has begun. */
  let spent: string | null = null
  const check = () => {
    const seen = look(doc)
    if (seen === null) return
    if (seen.key !== key) {
      key = seen.key
      fresh = false
    }
    if (seen.noneSelected) fresh = true
    if (seen.loading) {
      if (loadingFor === null) {
        loadingFor = key
        spent = key
      }
      return
    }
    loadingFor = null
    if (spent === key || !fresh || seen.button === null || seen.button.disabled) return
    if (doc.visibilityState === 'hidden') return
    spent = key
    seen.button.click()
  }
  const observer = new (doc.defaultView ?? window).MutationObserver(check)
  observer.observe(doc.body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['disabled'],
  })
  doc.addEventListener('visibilitychange', check)
  check()
  return () => {
    observer.disconnect()
    doc.removeEventListener('visibilitychange', check)
  }
}

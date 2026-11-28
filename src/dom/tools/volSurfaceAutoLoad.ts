// Vol Surface draws on open (owner request, 28 Nov 2026): the page loads its surface only from its
// "Load Surface" button (frontend VolSurface.tsx loadData), after it has picked the first four
// expiries of the underlying. The entry presses that button for the trader, once: when the page
// shows no surface, is not loading, and the button has just become pressable. A press of any kind
// (this one or the trader's) uses that turn up. The next turn comes only with another underlying or
// exchange, for which the page clears its surface; an expiry or strike-count change never brings
// one, and neither does a failed load (the trader taps the button to try again). Nothing is pressed
// while the WebView is hidden; native's gateway also holds every request a hidden tool makes until
// the screen is in front again.

/** The page's button, idle and while it loads (VolSurface.tsx). */
const IDLE = 'Load Surface'
const BUSY = 'Loading...'

/** What the page shows that decides a press: null until its header is there. */
type Seen = {
  /** The exchange and the underlying, as the header's pickers show them. */
  key: string
  button: HTMLButtonElement | null
  loading: boolean
  /** A surface is drawn: its badges (Spot, ATM, Expiries, Strikes) show only with one. */
  surface: boolean
}

function look(doc: Document): Seen | null {
  const root = doc.getElementById('oa-tool')
  if (root === null) return null
  const exchange = root.querySelector('[data-slot="select-trigger"]')
  const underlying = root.querySelector('[data-slot="popover-trigger"]')
  if (exchange === null || underlying === null) return null
  const label = (b: Element) => b.textContent?.trim() ?? ''
  const buttons = [...root.querySelectorAll('button')]
  const button = buttons.find((b) => label(b) === IDLE) ?? null
  return {
    key: `${label(exchange)}|${label(underlying)}`,
    button,
    loading: buttons.some((b) => label(b) === BUSY),
    surface: root.querySelector('[data-slot="badge"]') !== null,
  }
}

/** Presses Load Surface once per underlying and exchange, as above; returns the stop. */
export function autoLoadSurface(doc: Document): () => void {
  /** The underlying and exchange whose one press is used up; null while a press is due. */
  let spent: string | null = null
  const check = () => {
    const seen = look(doc)
    if (seen === null) return
    if (spent !== null) {
      if (seen.key === spent) return
      spent = null
    }
    // a load under way, the trader's or ours, is this underlying's turn
    if (seen.loading) {
      spent = seen.key
      return
    }
    if (seen.surface || seen.button === null || seen.button.disabled) return
    if (doc.visibilityState === 'hidden') return
    spent = seen.key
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

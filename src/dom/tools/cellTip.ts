// A table cell's title as a tip a finger can read (ux-bar F11-06): a phone has no hover, so a
// page's `title` on a cell (Strike Profile's per-strike Call and Put GEX, with their OI) never
// shows. A tap on a titled cell shows its text in one fixed line above the bottom edge
// (phone.css) and rings the cell; a tap on it again, a tap elsewhere, any scroll or native's back
// (the shell's closeOpenLayer) closes it. The page's markup is never changed, only read.

const CELL = '#oa-tool td[title], #oa-tool th[title]'
const TIP = '[data-oa-tip]'
export const TIP_CELL = 'data-oa-tip-cell'

export function installCellTips(win: Window): () => void {
  const doc = win.document
  let tip: HTMLElement | null = null
  let cell: Element | null = null

  function close() {
    tip?.remove()
    cell?.removeAttribute(TIP_CELL)
    tip = null
    cell = null
  }

  function onClick(e: Event) {
    const target = e.target as Element | null
    const hit = typeof target?.closest === 'function' ? target.closest(CELL) : null
    if (hit === null) return
    // the same cell again closes its tip; native's back may have closed it already
    const again = hit === cell && tip?.isConnected === true
    close()
    const text = hit.getAttribute('title') ?? ''
    if (again || text.trim() === '') return
    tip = doc.createElement('div')
    tip.setAttribute('data-oa-tip', '')
    tip.setAttribute('role', 'status')
    tip.textContent = text
    doc.body.append(tip)
    cell = hit
    hit.setAttribute(TIP_CELL, '')
  }

  function onPointerDown(e: Event) {
    if (tip === null) return
    const target = e.target as Element | null
    if (typeof target?.closest === 'function' && target.closest(`${TIP}, ${CELL}`)) return
    close()
  }

  const onScroll = () => {
    if (tip !== null) close()
  }

  win.addEventListener('click', onClick)
  win.addEventListener('pointerdown', onPointerDown, true)
  // capture: a scroll inside the page's own scroller (the strike table) closes it too
  win.addEventListener('scroll', onScroll, true)
  return () => {
    win.removeEventListener('click', onClick)
    win.removeEventListener('pointerdown', onPointerDown, true)
    win.removeEventListener('scroll', onScroll, true)
    close()
  }
}

// A readable few strike labels on an index bar chart whose every bar is a tick (strikeLabels.ts).
import { attachStrikeLabels, thinStrikeLabels } from './strikeLabels'

const SVG = 'http://www.w3.org/2000/svg'

/** A drawn OI Tracker x axis, as far as the thinning reads it: 47 strikes over 307 px, the ATM
 *  line at index 23, and a label and grid line drawn for each index in `drawn`. */
function chart(drawn: number[], o: { tickvals?: number[] } = {}) {
  const gd = document.createElement('div') as HTMLDivElement & Record<string, unknown>
  const svg = document.createElementNS(SVG, 'svg')
  gd.append(svg)
  for (const x of drawn) {
    const g = document.createElementNS(SVG, 'g') as SVGGElement & { __data__?: unknown }
    g.setAttribute('class', 'xtick')
    g.__data__ = { x, text: String(23_000 + x * 50) }
    g.append(document.createElementNS(SVG, 'text'))
    const path = document.createElementNS(SVG, 'path') as SVGPathElement & { __data__?: unknown }
    path.setAttribute('class', 'xgrid crisp')
    path.__data__ = { x }
    svg.append(g, path)
  }
  gd._fullLayout = {
    xaxis: {
      tickmode: 'array',
      tickvals: o.tickvals ?? Array.from({ length: 47 }, (_, i) => i),
      _length: 307,
    },
  }
  gd.layout = { shapes: [{ type: 'line', x0: 23, x1: 23, y0: 0, y1: 1, yref: 'paper' }] }
  const handlers: Record<string, () => void> = {}
  gd.on = (event: string, fn: () => void) => {
    handlers[event] = fn
  }
  return { gd, handlers }
}

const shown = (gd: HTMLElement) =>
  [...gd.querySelectorAll('g.xtick')]
    .filter((g) => (g.querySelector('text') as SVGTextElement).style.visibility !== 'hidden')
    .map((g) => (g as Element & { __data__: { x: number } }).__data__.x)
const gridShown = (gd: HTMLElement) =>
  [...gd.querySelectorAll('path.xgrid')]
    .filter((p) => (p as SVGPathElement).style.visibility !== 'hidden')
    .map((p) => (p as Element & { __data__: { x: number } }).__data__.x)

const all = Array.from({ length: 47 }, (_, i) => i)

test('the whole chain: five labels and their grid lines, the ATM strike among them', () => {
  const { gd } = chart(all)
  thinStrikeLabels(gd as never)
  expect(shown(gd)).toEqual([3, 13, 23, 33, 43])
  expect(gridShown(gd)).toEqual([3, 13, 23, 33, 43])
})

test('pinched to ten strikes, more of them are labelled, on the same grid as a pan moves it', () => {
  const { gd } = chart(Array.from({ length: 10 }, (_, i) => 18 + i))
  thinStrikeLabels(gd as never)
  expect(shown(gd)).toEqual([20, 23, 26])
  const moved = chart(Array.from({ length: 10 }, (_, i) => 19 + i)).gd
  thinStrikeLabels(moved as never)
  expect(shown(moved)).toEqual([20, 23, 26])
})

test('a label hidden on one draw shows again on the next if it is kept', () => {
  const { gd, handlers } = chart(all)
  attachStrikeLabels(gd as never)
  expect(shown(gd)).not.toContain(5)
  // the same nodes on a plot five times as wide: every second strike, on the ATM's grid
  ;(gd._fullLayout as { xaxis: { _length: number } }).xaxis._length = 307 * 5
  handlers.plotly_afterplot?.()
  expect(shown(gd)).toContain(5)
  expect(shown(gd)).not.toContain(4)
})

test("a shown label the plot's edge would cut is hidden; the others are measured, never all", () => {
  const { gd } = chart(all)
  const rect = (left: number, width: number) =>
    ({ left, right: left + width, width, top: 0, bottom: 14, height: 14 }) as DOMRect
  gd.getBoundingClientRect = () => rect(0, 360)
  const measured: number[] = []
  for (const g of gd.querySelectorAll('g.xtick')) {
    const x = (g as Element & { __data__: { x: number } }).__data__.x
    // the last shown label (43) runs 10 px past the plot's right edge
    ;(g.querySelector('text') as SVGTextElement).getBoundingClientRect = () => {
      measured.push(x)
      return rect(x === 43 ? 340 : 48 + x * 6, 30)
    }
  }
  thinStrikeLabels(gd as never)
  expect(shown(gd)).toEqual([3, 13, 23, 33])
  // its grid line stays, as Plotly's 'hide past div' kept it
  expect(gridShown(gd)).toEqual([3, 13, 23, 33, 43])
  expect(measured.sort((a, b) => a - b)).toEqual([3, 13, 23, 33, 43])
})

test("any other chart's ticks are left alone", () => {
  const { gd } = chart(all, { tickvals: [0, 10, 20, 30, 40] })
  thinStrikeLabels(gd as never)
  expect(shown(gd)).toEqual(all)
})

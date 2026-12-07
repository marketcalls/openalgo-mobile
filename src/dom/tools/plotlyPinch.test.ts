// Pinch, pan, double tap and the zoom buttons on a tool page's Plotly chart (plotlyPinch.ts).
import { attachPinch, panRange, pinchRange, ZOOM_BAND, ZOOM_STEP } from './plotlyPinch'

const FULL: [number, number] = [0, 100]

describe('the zoom arithmetic', () => {
  test('a pinch narrows around the fingers: the value under them stays under them', () => {
    // fingers at 40% of a 200 px plot, spread twice as wide: half the span, 40 still at 40%
    expect(pinchRange([0, 100], 2, 80, 80, 200, FULL)).toEqual([20, 70])
    // the fingers also moved 20 px right: the view follows them
    expect(pinchRange([0, 100], 2, 80, 100, 200, FULL)).toEqual([15, 65])
  })

  test('never wider than the whole range, never narrower than a fiftieth, never outside it', () => {
    expect(pinchRange([20, 70], 0.1, 100, 100, 200, FULL)).toEqual([0, 100])
    expect(pinchRange([0, 100], 1000, 100, 100, 200, FULL)).toEqual([49, 51])
    expect(pinchRange([0, 50], 0.8, 0, 0, 200, FULL)).toEqual([0, 62.5])
  })

  test('a pan moves the view with the finger and stops at either end', () => {
    expect(panRange([20, 70], -40, 200, FULL)).toEqual([30, 80])
    expect(panRange([20, 70], 400, 200, FULL)).toEqual([0, 50])
    expect(panRange([20, 70], -400, 200, FULL)).toEqual([50, 100])
  })
})

/** A drawn Plotly chart, as far as the gestures read one: one x axis of 0..100 over 200 px. */
function chart(o: { scene?: boolean } = {}) {
  const gd = document.createElement('div') as HTMLDivElement & Record<string, unknown>
  document.body.append(gd)
  const xaxis = {
    range: [0, 100],
    _length: 200,
    _offset: 0,
    r2l: (v: unknown) => Number(v),
    l2r: (v: number) => v,
  }
  gd._fullLayout = {
    xaxis,
    _size: { l: 0, t: 0, w: 200, h: 100 },
    ...(o.scene ? { scene: {} } : {}),
  }
  const updates: Record<string, unknown>[] = []
  const relayout = (_: HTMLElement, u: Record<string, unknown>) => {
    updates.push(u)
    const r = u['xaxis.range'] as [number, number] | undefined
    if (r) xaxis.range = r
    if (u['xaxis.autorange']) xaxis.range = [0, 100]
  }
  attachPinch(gd as never, relayout)
  return { gd, updates, xaxis }
}

const touch = (x: number, y = 50) => ({ clientX: x, clientY: y }) as Touch
function fire(el: Element, type: string, touches: Touch[], changed = touches) {
  const e = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(e, 'touches', { value: touches })
  Object.defineProperty(e, 'changedTouches', { value: changed })
  el.dispatchEvent(e)
  return e
}
const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)))

afterEach(() => {
  document.body.innerHTML = ''
})

test('the chart scrolls the page vertically: it is touch-action pan-y', () => {
  const { gd } = chart()
  expect(gd.style.touchAction).toBe('pan-y')
})

test('two fingers zoom the x axis around them, the page never zooms, and the y axis autoranges', async () => {
  const { gd, updates } = chart()
  fire(gd, 'touchstart', [touch(60), touch(100)])
  const move = fire(gd, 'touchmove', [touch(40), touch(120)])
  expect(move.defaultPrevented).toBe(true)
  await frame()
  // 40 px between the fingers became 80: half the span, the middle (40) kept under them
  expect(updates.at(-1)).toEqual({ 'yaxis.autorange': true, 'xaxis.range': [20, 70] })
})

test('one finger: a vertical drag is the page scroll; a sideways one pans a zoomed chart', async () => {
  const { gd, updates, xaxis } = chart()
  // unzoomed, a sideways drag is Plotly's hover, not a pan
  fire(gd, 'touchstart', [touch(100)])
  expect(fire(gd, 'touchmove', [touch(60)]).defaultPrevented).toBe(false)
  fire(gd, 'touchend', [], [touch(60)])
  // zoomed to 20..70
  fire(gd, 'touchstart', [touch(60), touch(100)])
  fire(gd, 'touchmove', [touch(40), touch(120)])
  await frame()
  fire(gd, 'touchend', [], [touch(40), touch(120)])
  expect(xaxis.range).toEqual([20, 70])
  // a vertical drag: not ours
  fire(gd, 'touchstart', [touch(100, 50)])
  expect(fire(gd, 'touchmove', [touch(102, 120)]).defaultPrevented).toBe(false)
  fire(gd, 'touchend', [], [touch(102, 120)])
  // a sideways drag of 40 px left: the view moves 10 right
  fire(gd, 'touchstart', [touch(100)])
  expect(fire(gd, 'touchmove', [touch(60)]).defaultPrevented).toBe(true)
  await frame()
  expect(updates.at(-1)).toEqual({ 'yaxis.autorange': true, 'xaxis.range': [30, 80] })
})

test('a double tap gives the whole range back', async () => {
  const { gd, updates } = chart()
  fire(gd, 'touchstart', [touch(60), touch(100)])
  fire(gd, 'touchmove', [touch(40), touch(120)])
  await frame()
  fire(gd, 'touchend', [], [touch(40), touch(120)])
  for (let i = 0; i < 2; i++) {
    fire(gd, 'touchstart', [touch(100)])
    fire(gd, 'touchend', [], [touch(100)])
  }
  await frame()
  expect(updates.at(-1)).toEqual({ 'yaxis.autorange': true, 'xaxis.autorange': true })
})

test('a zoom takes the value box away', async () => {
  const gd = document.createElement('div') as HTMLDivElement & Record<string, unknown>
  document.body.append(gd)
  gd._fullLayout = {
    xaxis: { range: [0, 100], _length: 200, _offset: 0, r2l: Number, l2r: (v: number) => v },
    _size: { l: 0, t: 0, w: 200, h: 100 },
  }
  const unhover = jest.fn()
  attachPinch(gd as never, () => {}, unhover)
  ;(gd.querySelector('.oa-zoom button[aria-label="Zoom in"]') as HTMLButtonElement).click()
  await frame()
  expect(unhover).toHaveBeenCalledWith(gd)
})

test('the buttons zoom in and out around the middle, and reset', async () => {
  const { gd, updates } = chart()
  const press = (label: string) =>
    (gd.querySelector(`.oa-zoom button[aria-label="${label}"]`) as HTMLButtonElement).click()
  expect(gd.querySelector('.oa-zoom')?.getAttribute('aria-label')).toBe('Chart zoom')
  press('Zoom in')
  await frame()
  const span = 100 / ZOOM_STEP
  expect(updates.at(-1)?.['xaxis.range']).toEqual([50 - span / 2, 50 + span / 2])
  press('Zoom out')
  await frame()
  expect(updates.at(-1)?.['xaxis.range']).toEqual([0, 100])
  press('Zoom in')
  await frame()
  press('Reset zoom')
  await frame()
  expect(updates.at(-1)).toEqual({ 'yaxis.autorange': true, 'xaxis.autorange': true })
})

test('a 3D scene keeps its own rotation: no buttons, no gestures', async () => {
  const { gd, updates } = chart({ scene: true })
  expect((gd.querySelector('.oa-zoom') as HTMLElement).style.display).toBe('none')
  fire(gd, 'touchstart', [touch(60), touch(100)])
  expect(fire(gd, 'touchmove', [touch(40), touch(120)]).defaultPrevented).toBe(false)
  await frame()
  expect(updates).toEqual([])
})

test('a chart drawn again is set up once', () => {
  const { gd } = chart()
  attachPinch(gd as never, () => {})
  expect(gd.querySelectorAll('.oa-zoom')).toHaveLength(1)
})

test("the buttons sit in the band over the plot, at the plot's right edge, never on its data", () => {
  const { gd } = chart()
  const bar = gd.querySelector('.oa-zoom') as HTMLElement
  // plotlyTouch.ts adds ZOOM_BAND px over the plot; the bar is 36 px tall at 2 px from the top
  expect(ZOOM_BAND).toBeGreaterThanOrEqual(2 + 36)
  expect(bar.style.top).toBe('2px')
  expect(bar.style.left).toBe('200px')
})

import { cleanup, render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { Segmented, type SegmentedProps } from './Segmented'

// Literal values from the Paper file "OpenAlgo Mobile v3" (component Ca1I, Segmented), pinned on
// purpose: a token change must show up as a failing test, not pass silently. Translucent values are
// the Paper's colour-mix percentages as #rrggbbaa: side edge at 40% is 66 in hex. The selected
// neutral segment is the shared segmented look (Segmented.look.test.ts), not the Paper's lift.
const LIVE_LIGHT = {
  raised: '#f6f6f6',
  surface: '#ffffff',
  pressed: '#ebebeb',
  line: '#e3e3e3',
  lineStrong: '#cacaca',
  text: '#0f0f0f',
  text2: '#525252',
  accent: '#c003a0',
  accentSoft: '#ffe6f7',
  buy: '#1957d2',
  sell: '#c14900',
  buySoft: '#e4efff',
  sellSoft: '#ffe9d5',
  buyEdge: '#1957d266',
  sellEdge: '#c1490066',
}

const LIVE_DARK = {
  raised: '#131313',
  surface: '#0a0a0a',
  pressed: '#242424',
  line: '#1e1e1e',
  lineStrong: '#3d3d3d',
  text: '#f3f3f3',
  text2: '#ababab',
  accent: '#f94ad3',
  accentSoft: '#401035',
  buy: '#5ea1ff',
  sell: '#fe973b',
  buySoft: '#0e2648',
  sellSoft: '#412308',
  buyEdge: '#5ea1ff66',
  sellEdge: '#fe973b66',
}

const OPTIONS = ['MIS', 'CNC', 'NRML']

afterEach(() => {
  cleanup()
})

async function renderSegmented(props: Partial<SegmentedProps> = {}) {
  await render(<Segmented testID="seg" options={OPTIONS} theme="light" {...props} />)
  const root = StyleSheet.flatten(screen.getByTestId('seg').props.style)
  const seg = (i: number) => StyleSheet.flatten(screen.getByTestId(`seg-segment-${i}`).props.style)
  const label = (i: number) => StyleSheet.flatten(screen.getByText(OPTIONS[i] ?? '').props.style)
  return { root, seg, label }
}

describe('Segmented: Live light', () => {
  it('default: raised track, the selected segment accent soft inside the accent with an accent label at 600, the others text2 at 500', async () => {
    const { root, seg, label } = await renderSegmented({ theme: 'light' })
    expect(root.backgroundColor).toBe(LIVE_LIGHT.raised)
    expect(root.height).toBe(28)
    expect(root.padding).toBe(2)
    expect(root.borderRadius).toBe(6)
    expect(root.opacity).toBe(1)
    expect(seg(0).backgroundColor).toBe(LIVE_LIGHT.accentSoft)
    expect(seg(0).borderColor).toBe(LIVE_LIGHT.accent)
    expect(label(0).color).toBe(LIVE_LIGHT.accent)
    expect(label(0).fontWeight).toBe('600')
    expect(seg(1).backgroundColor).toBe('transparent')
    expect(seg(1).borderColor).toBe('transparent')
    expect(label(1).color).toBe(LIVE_LIGHT.text2)
    expect(label(1).fontWeight).toBe('500')
  })

  it('canvas: surface track, the selected segment accent soft', async () => {
    const { root, seg } = await renderSegmented({ theme: 'light', ground: 'canvas' })
    expect(root.backgroundColor).toBe(LIVE_LIGHT.surface)
    expect(seg(0).backgroundColor).toBe(LIVE_LIGHT.accentSoft)
  })

  it('onCanvas behaves as ground canvas', async () => {
    const { root, seg } = await renderSegmented({ theme: 'light', onCanvas: true })
    expect(root.backgroundColor).toBe(LIVE_LIGHT.surface)
    expect(seg(0).backgroundColor).toBe(LIVE_LIGHT.accentSoft)
  })

  it('overlay: raised track, the selected segment accent soft inside the accent', async () => {
    const { root, seg } = await renderSegmented({ theme: 'light', ground: 'overlay' })
    expect(root.backgroundColor).toBe(LIVE_LIGHT.raised)
    expect(seg(0).backgroundColor).toBe(LIVE_LIGHT.accentSoft)
    expect(seg(0).borderColor).toBe(LIVE_LIGHT.accent)
  })

  it('tone buy: selected segment takes buy soft ground, buy text and a 40% buy edge', async () => {
    const { seg, label } = await renderSegmented({ theme: 'light', tone: 'buy' })
    expect(seg(0).backgroundColor).toBe(LIVE_LIGHT.buySoft)
    expect(seg(0).borderColor).toBe(LIVE_LIGHT.buyEdge)
    expect(label(0).color).toBe(LIVE_LIGHT.buy)
    expect(label(0).fontWeight).toBe('600')
  })

  it('tone sell: selected segment takes sell soft ground, sell text and a 40% sell edge', async () => {
    const { seg, label } = await renderSegmented({ theme: 'light', tone: 'sell', selected: 2 })
    expect(seg(2).backgroundColor).toBe(LIVE_LIGHT.sellSoft)
    expect(seg(2).borderColor).toBe(LIVE_LIGHT.sellEdge)
    expect(label(2).color).toBe(LIVE_LIGHT.sell)
  })

  it('tone sides: first option reads as buy, second as sell', async () => {
    const first = await renderSegmented({ theme: 'light', tone: 'sides', selected: 0 })
    expect(first.seg(0).backgroundColor).toBe(LIVE_LIGHT.buySoft)
    expect(first.label(0).color).toBe(LIVE_LIGHT.buy)
  })

  it('tone sides: the second option reads as sell', async () => {
    const second = await renderSegmented({ theme: 'light', tone: 'sides', selected: 1 })
    expect(second.seg(1).backgroundColor).toBe(LIVE_LIGHT.sellSoft)
    expect(second.label(1).color).toBe(LIVE_LIGHT.sell)
  })

  it('tone sides: a selected option past the second stays neutral', async () => {
    const { seg, label } = await renderSegmented({ theme: 'light', tone: 'sides', selected: 2 })
    expect(seg(2).backgroundColor).toBe(LIVE_LIGHT.accentSoft)
    expect(label(2).color).toBe(LIVE_LIGHT.accent)
  })
})

describe('Segmented: Live dark', () => {
  it('default: raised track, the selected segment accent soft inside the accent with an accent label at 600', async () => {
    const { root, seg, label } = await renderSegmented({ theme: 'dark' })
    expect(root.backgroundColor).toBe(LIVE_DARK.raised)
    expect(seg(0).backgroundColor).toBe(LIVE_DARK.accentSoft)
    expect(seg(0).borderColor).toBe(LIVE_DARK.accent)
    expect(label(0).color).toBe(LIVE_DARK.accent)
    expect(label(0).fontWeight).toBe('600')
    expect(label(1).color).toBe(LIVE_DARK.text2)
    expect(label(1).fontWeight).toBe('500')
  })

  it('overlay: track drops to surface, the selected segment accent soft inside the accent', async () => {
    const { root, seg } = await renderSegmented({ theme: 'dark', ground: 'overlay' })
    expect(root.backgroundColor).toBe(LIVE_DARK.surface)
    expect(seg(0).backgroundColor).toBe(LIVE_DARK.accentSoft)
    expect(seg(0).borderColor).toBe(LIVE_DARK.accent)
  })

  it('canvas: surface track, the selected segment accent soft', async () => {
    const { root, seg } = await renderSegmented({ theme: 'dark', ground: 'canvas' })
    expect(root.backgroundColor).toBe(LIVE_DARK.surface)
    expect(seg(0).backgroundColor).toBe(LIVE_DARK.accentSoft)
  })

  it('tone buy: buy soft ground and buy text', async () => {
    const { seg, label } = await renderSegmented({ theme: 'dark', tone: 'buy' })
    expect(seg(0).backgroundColor).toBe(LIVE_DARK.buySoft)
    expect(seg(0).borderColor).toBe(LIVE_DARK.buyEdge)
    expect(label(0).color).toBe(LIVE_DARK.buy)
  })

  it('tone sell: sell soft ground and sell text', async () => {
    const { seg, label } = await renderSegmented({ theme: 'dark', tone: 'sell', selected: 1 })
    expect(seg(1).backgroundColor).toBe(LIVE_DARK.sellSoft)
    expect(seg(1).borderColor).toBe(LIVE_DARK.sellEdge)
    expect(label(1).color).toBe(LIVE_DARK.sell)
  })
})

describe('Segmented: sizes', () => {
  it.each([
    [24, 7, 12, 16],
    [28, 7, 12, 16],
    [32, 11, 12, 16],
    [36, 11, 14, 20],
    [44, 11, 14, 20],
  ] as const)(
    'size %i: height %i, horizontal padding %i, font %i/%i',
    async (size, padding, fontSize, lineHeight) => {
      const { root, seg, label } = await renderSegmented({ size })
      expect(root.height).toBe(size)
      expect(seg(0).paddingHorizontal).toBe(padding)
      expect(seg(0).borderRadius).toBe(4)
      expect(label(0).fontSize).toBe(fontSize)
      expect(label(0).lineHeight).toBe(lineHeight)
      // the selected label at 600, the others at 500
      expect(label(0).fontWeight).toBe('600')
      expect(label(1).fontWeight).toBe('500')
    },
  )
})

describe('Segmented: labels and layout', () => {
  it('mono labels use a monospace face', async () => {
    const { label } = await renderSegmented({ mono: true })
    expect(label(0).fontFamily).toBeDefined()
  })

  it('words use the sans default face', async () => {
    const { label } = await renderSegmented({ mono: false })
    expect(label(0).fontFamily).toBeUndefined()
  })

  it('fit-content by default', async () => {
    const { root, seg } = await renderSegmented()
    expect(root.width).toBeUndefined()
    expect(seg(0).flex).toBeUndefined()
  })

  it('stretch fills the width with equal segments', async () => {
    const { root, seg } = await renderSegmented({ stretch: true })
    expect(root.width).toBe('100%')
    expect(seg(0).flex).toBe(1)
  })
})

describe('Segmented: states', () => {
  it('disabled: whole control at 50% opacity', async () => {
    const { root } = await renderSegmented({ state: 'disabled' })
    expect(root.opacity).toBe(0.5)
  })

  it('focus: no ring by default, 2px accent ring at 2px offset when focused, dark accent in Live dark', async () => {
    const plain = await render(<Segmented testID="seg" options={OPTIONS} theme="light" />)
    expect(plain.queryByTestId('seg-focus')).toBeNull()
    await plain.unmount()

    const light = await render(
      <Segmented testID="seg" options={OPTIONS} theme="light" state="focus" />,
    )
    const lightRing = StyleSheet.flatten(light.getByTestId('seg-focus').props.style)
    expect(lightRing.borderWidth).toBe(2)
    expect(lightRing.borderColor).toBe(LIVE_LIGHT.accent)
    expect(lightRing.top).toBe(-4)
    expect(lightRing.left).toBe(-4)
    expect(lightRing.right).toBe(-4)
    expect(lightRing.bottom).toBe(-4)
    await light.unmount()

    const dark = await render(
      <Segmented testID="seg" options={OPTIONS} theme="dark" state="focus" />,
    )
    const darkRing = StyleSheet.flatten(dark.getByTestId('seg-focus').props.style)
    expect(darkRing.borderColor).toBe(LIVE_DARK.accent)
  })
})

import { render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { Tag, type TagGround, type TagTone, type TagVariant } from './Tag'
import { buildTheme, useTheme } from './theme'

jest.mock('./theme', () => {
  const actual = jest.requireActual('./theme')
  return { ...actual, useTheme: jest.fn(() => actual.buildTheme('dark')) }
})

const mockedTheme = jest.mocked(useTheme)

// Literal values from the Paper file "OpenAlgo Mobile v3" (Foundations, Tag CaT), pinned on purpose:
// a token change must show up as a failing test, not pass silently. Translucent values are the
// Paper's colour-mix percentages as #rrggbbaa: info soft 16%, outline and canvas edge 40%.
type Row = {
  soft: string
  softText: string
  solidBg: string
  solidText: string
  edge: string
}

const LIGHT: Record<TagTone, Row> = {
  neutral: {
    soft: '#f6f6f6',
    softText: '#525252',
    solidBg: '#0f0f0f',
    solidText: '#fcfcfc',
    edge: '#e3e3e3',
  },
  accent: {
    soft: '#ffe6f7',
    softText: '#c003a0',
    solidBg: '#c003a0',
    solidText: '#ffffff',
    edge: '#c003a066',
  },
  profit: {
    soft: '#dcf7e2',
    softText: '#007a34',
    solidBg: '#007a34',
    solidText: '#ffffff',
    edge: '#007a3466',
  },
  loss: {
    soft: '#ffe7e5',
    softText: '#cd1622',
    solidBg: '#cd1622',
    solidText: '#ffffff',
    edge: '#cd162266',
  },
  buy: {
    soft: '#e4efff',
    softText: '#1957d2',
    solidBg: '#1957d2',
    solidText: '#ffffff',
    edge: '#1957d266',
  },
  sell: {
    soft: '#ffe9d5',
    softText: '#c14900',
    solidBg: '#c14900',
    solidText: '#ffffff',
    edge: '#c1490066',
  },
  warning: {
    soft: '#fbeec9',
    softText: '#976200',
    solidBg: '#976200',
    solidText: '#ffffff',
    edge: '#97620066',
  },
  info: {
    soft: '#006c9d29',
    softText: '#006c9d',
    solidBg: '#006c9d',
    solidText: '#ffffff',
    edge: '#006c9d66',
  },
}

const DARK: Record<TagTone, Row> = {
  neutral: {
    soft: '#131313',
    softText: '#ababab',
    solidBg: '#f3f3f3',
    solidText: '#0a0a0a',
    edge: '#1e1e1e',
  },
  accent: {
    soft: '#401035',
    softText: '#f94ad3',
    solidBg: '#f94ad3',
    solidText: '#0a0a0a',
    edge: '#f94ad366',
  },
  profit: {
    soft: '#0a371b',
    softText: '#3ddf7d',
    solidBg: '#3ddf7d',
    solidText: '#0a0a0a',
    edge: '#3ddf7d66',
  },
  loss: {
    soft: '#491414',
    softText: '#ff5e5e',
    solidBg: '#ff5e5e',
    solidText: '#0a0a0a',
    edge: '#ff5e5e66',
  },
  buy: {
    soft: '#0e2648',
    softText: '#5ea1ff',
    solidBg: '#5ea1ff',
    solidText: '#0a0a0a',
    edge: '#5ea1ff66',
  },
  sell: {
    soft: '#412308',
    softText: '#fe973b',
    solidBg: '#fe973b',
    solidText: '#0a0a0a',
    edge: '#fe973b66',
  },
  warning: {
    soft: '#3a2c01',
    softText: '#f9c635',
    solidBg: '#f9c635',
    solidText: '#0a0a0a',
    edge: '#f9c63566',
  },
  info: {
    soft: '#6ec3eb29',
    softText: '#6ec3eb',
    solidBg: '#6ec3eb',
    solidText: '#0a0a0a',
    edge: '#6ec3eb66',
  },
}

const TONES = Object.keys(LIGHT) as TagTone[]
const VARIANTS: TagVariant[] = ['soft', 'solid', 'outline']
const GROUNDS: TagGround[] = ['surface', 'canvas']

const renderTag = async (props: Parameters<typeof Tag>[0]) => {
  await render(<Tag {...props} testID="tag" />)
  const box = StyleSheet.flatten(screen.getByTestId('tag').props.style)
  const label = StyleSheet.flatten(screen.getByText(props.label).props.style)
  return { box, label }
}

beforeEach(() => {
  mockedTheme.mockImplementation(() => buildTheme('dark'))
})

describe('Tag: Live light', () => {
  it.each(TONES)('soft %s on surface: raised ground, no edge', async (tone) => {
    const { box, label } = await renderTag({ label: 'NSE', theme: 'light', tone, variant: 'soft' })
    expect(box.backgroundColor).toBe(LIGHT[tone].soft)
    expect(label.color).toBe(LIGHT[tone].softText)
    expect(box.borderWidth).toBe(1)
    expect(box.borderColor).toBe('transparent')
  })

  it.each(TONES)('solid %s: full fill, on-fill text, transparent edge', async (tone) => {
    const { box, label } = await renderTag({ label: 'BUY', theme: 'light', tone, variant: 'solid' })
    expect(box.backgroundColor).toBe(LIGHT[tone].solidBg)
    expect(label.color).toBe(LIGHT[tone].solidText)
    expect(box.borderColor).toBe('transparent')
  })

  it.each(TONES)('outline %s: no ground, tone text, 1px edge', async (tone) => {
    const { box, label } = await renderTag({
      label: 'MIS',
      theme: 'light',
      tone,
      variant: 'outline',
    })
    expect(box.backgroundColor).toBe('transparent')
    expect(label.color).toBe(LIGHT[tone].softText)
    expect(box.borderColor).toBe(LIGHT[tone].edge)
  })

  it('canvas ground: a neutral soft tag fills surface with a line edge', async () => {
    const { box, label } = await renderTag({ label: 'LIVE', theme: 'light', ground: 'canvas' })
    expect(box.backgroundColor).toBe('#ffffff')
    expect(label.color).toBe('#525252')
    expect(box.borderColor).toBe('#e3e3e3')
    expect(box.borderWidth).toBe(1)
  })

  it('canvas ground does not change a coloured soft tag', async () => {
    const { box } = await renderTag({ label: 'BUY', theme: 'light', tone: 'buy', ground: 'canvas' })
    expect(box.backgroundColor).toBe('#e4efff')
    expect(box.borderColor).toBe('transparent')
  })
})

describe('Tag: Live dark', () => {
  it.each(TONES)('soft %s on surface: raised ground, no edge', async (tone) => {
    const { box, label } = await renderTag({ label: 'NSE', theme: 'dark', tone, variant: 'soft' })
    expect(box.backgroundColor).toBe(DARK[tone].soft)
    expect(label.color).toBe(DARK[tone].softText)
    expect(box.borderWidth).toBe(1)
    expect(box.borderColor).toBe('transparent')
  })

  it.each(TONES)('solid %s: full fill, on-fill text, transparent edge', async (tone) => {
    const { box, label } = await renderTag({ label: 'SELL', theme: 'dark', tone, variant: 'solid' })
    expect(box.backgroundColor).toBe(DARK[tone].solidBg)
    expect(label.color).toBe(DARK[tone].solidText)
    expect(box.borderColor).toBe('transparent')
  })

  it.each(TONES)('outline %s: no ground, tone text, 1px edge', async (tone) => {
    const { box, label } = await renderTag({
      label: 'MIS',
      theme: 'dark',
      tone,
      variant: 'outline',
    })
    expect(box.backgroundColor).toBe('transparent')
    expect(label.color).toBe(DARK[tone].softText)
    expect(box.borderColor).toBe(DARK[tone].edge)
  })

  it('canvas ground: a neutral soft tag fills surface with a line edge', async () => {
    const { box, label } = await renderTag({ label: 'LIVE', theme: 'dark', ground: 'canvas' })
    expect(box.backgroundColor).toBe('#0a0a0a')
    expect(label.color).toBe('#ababab')
    expect(box.borderColor).toBe('#1e1e1e')
  })
})

describe('Tag: every variant and ground combination', () => {
  it.each(
    [...(['light', 'dark'] as const)].flatMap((theme) =>
      TONES.flatMap((tone) =>
        VARIANTS.flatMap((variant) => GROUNDS.map((ground) => ({ theme, tone, variant, ground }))),
      ),
    ),
  )('renders $theme $tone $variant on $ground', async ({ theme, tone, variant, ground }) => {
    const { box, label } = await renderTag({ label: 'X', theme, tone, variant, ground })
    // at least the board's 20, never capped: at a larger OS font scale the tag grows with its label
    expect(box.minHeight).toBe(20)
    expect(box.height).toBeUndefined()
    expect(box.paddingHorizontal).toBe(6)
    expect(box.borderRadius).toBe(4)
    expect(box.flexShrink).toBe(0)
    expect(label.fontSize).toBe(12)
    expect(label.lineHeight).toBe(16)
    expect(label.fontWeight).toBe('500')
    expect(typeof box.backgroundColor).toBe('string')
    expect(typeof label.color).toBe('string')
  })
})

// The label is never clipped (review 2026-12-21: a fixed 20 high box held the 16 line and its 1 px
// edges at 1.0, 18 in all, but at the OS font scale 1.3 the line is 20.8 and the label, 22.8 with
// the edges, was cut). RNTL lays nothing out, so the box is reckoned from its style: the label's
// line at the scale and the edge above and below.
describe.each([1, 1.3])('Tag at the OS font scale %s', (scale) => {
  it.each(VARIANTS)(
    '%s: the box holds its whole label, and is the board 20 high at 1.0',
    async (variant) => {
      const { box, label } = await renderTag({ label: 'NSE', theme: 'light', variant })
      // the label's line at the scale, and the edge above and below: 18 at 1.0, 22.8 at 1.3
      const content = (label.lineHeight as number) * scale + 2 * (box.borderWidth as number)
      // no fixed or capped height clips the label: the box takes the larger of its least and its label
      expect(box.height).toBeUndefined()
      expect(box.maxHeight).toBeUndefined()
      expect(box.minHeight).toBe(20)
      const drawn = Math.max(box.minHeight as number, content)
      // at 1.0 the label fits the board's 20, so the tag keeps the board's height; at 1.3 it grows
      expect(drawn).toBeCloseTo(scale === 1 ? 20 : 22.8, 5)
    },
  )
})

describe('Tag: mono and sans', () => {
  it('uses a mono face for codes by default', async () => {
    const { label } = await renderTag({ label: 'NSE', theme: 'light' })
    expect(label.fontFamily).toBeDefined()
  })

  it('uses the system sans face for words when mono is off', async () => {
    const { label } = await renderTag({ label: 'Filled', theme: 'light', mono: false })
    expect(label.fontFamily).toBeUndefined()
  })
})

describe('Tag: theme fallback', () => {
  it('takes the app scheme when no theme is given', async () => {
    mockedTheme.mockImplementation(() => buildTheme('light'))
    const { box, label } = await renderTag({ label: 'NSE', tone: 'profit', variant: 'soft' })
    expect(box.backgroundColor).toBe('#dcf7e2')
    expect(label.color).toBe('#007a34')
  })
})

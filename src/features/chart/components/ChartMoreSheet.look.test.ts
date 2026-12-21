import { render, screen } from '@testing-library/react-native'
import { createElement } from 'react'
import { StyleSheet } from 'react-native'
import { contrastRatio } from '~/ui/contrast'
import { tokens } from '~/ui/v3-tokens'
import { ChartMoreSheet, chartMoreRowInk, chartMoreSheetLook } from './ChartMoreSheet'

/**
 * What is behind the sheet's bare words: the board's overlay ground, and the shared BottomSheet's
 * own panel (src/ui/BottomSheet draws it on the palette's card colour), which is what the app shows.
 */
const grounds = (scheme: 'light' | 'dark') => [
  chartMoreSheetLook(scheme).overlay,
  tokens[scheme].card,
]

describe('the More sheet stays readable', () => {
  test.each(['light', 'dark'] as const)(
    "Live %s: the title, the names and the captions reach 4.5:1 on the board's ground and on the shared sheet's",
    (scheme) => {
      const look = chartMoreSheetLook(scheme)
      const plain = chartMoreRowInk(look, false)
      for (const ground of grounds(scheme)) {
        for (const [role, ink] of [
          ['title', look.text],
          ['name', plain.name],
          ['caption', look.text3],
        ] as const) {
          expect([role, ground, contrastRatio(ink, ground) >= 4.5]).toEqual([role, ground, true])
        }
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the chart's type's name reaches 4.5:1 and its tick 3:1 on its accent soft tint",
    (scheme) => {
      const look = chartMoreSheetLook(scheme)
      const on = chartMoreRowInk(look, true)
      expect(on.tint).toBe(look.accentSoft)
      expect(contrastRatio(on.name, on.tint)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(on.tick, on.tint)).toBeGreaterThanOrEqual(3)
    },
  )
})

const TYPES = [
  { id: 'candlestick', label: 'Candles' },
  { id: 'line', label: 'Line' },
]

describe('the More sheet as drawn', () => {
  async function draw() {
    await render(
      createElement(ChartMoreSheet, {
        chartTypes: TYPES,
        chartType: 'candlestick',
        depth: true,
        setupLine: null,
        onChartType: () => {},
        onPanel: () => {},
        onDepth: () => {},
        onSetupLine: () => {},
        onClose: () => {},
        onReplay: () => {},
      }),
    )
  }
  const ROWS = [
    'chart-more-type-CANDLESTICK',
    'chart-more-type-LINE',
    'chart-more-settings',
    'chart-more-objects',
    'chart-more-goto',
    'chart-more-replay',
    'chart-more-depth',
  ]

  test('every row is a 44 dp target at the least', async () => {
    await draw()
    for (const id of ROWS) {
      expect([id, StyleSheet.flatten(screen.getByTestId(id).props.style).minHeight]).toEqual([
        id,
        44,
      ])
    }
  })

  test("the chart's type is the tinted row with its name in the accent and a tick; the rest are plain, nothing faded", async () => {
    await draw()
    const look = chartMoreSheetLook('dark')
    const row = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style)
    const words = (label: string) => StyleSheet.flatten(screen.getByText(label).props.style)
    expect(row('chart-more-type-CANDLESTICK').backgroundColor).toBe(look.accentSoft)
    expect(words('Candles').color).toBe(look.accent)
    expect(words('Candles').fontWeight).toBe('600')
    // one tick, on the chart's type's row
    expect(screen.getAllByTestId('chart-more-current')).toHaveLength(1)
    expect(
      screen
        .getByTestId('chart-more-type-CANDLESTICK')
        .queryAll((n) => n.props.testID === 'chart-more-current').length,
    ).toBeGreaterThan(0)
    expect(row('chart-more-type-LINE').backgroundColor).toBe('transparent')
    expect(words('Line').color).toBe(look.text)
    for (const id of ROWS) expect([id, row(id).opacity]).toEqual([id, undefined])
    for (const label of ['Chart type', 'Chart']) {
      expect(words(label).color).toBe(look.text3)
      expect(words(label).opacity).toBeUndefined()
    }
  })
})

// The More sheet's look, pinned to the Paper board "Chart / Live dark / More sheet" (a759; sheet
// a75Q) in file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3), with the ChartSheet
// component's light tones (CaF3) for Live light, which no board draws. If the board changes,
// change this too.
describe('the v3 More sheet look', () => {
  test('Live dark', () => {
    expect(chartMoreSheetLook('dark')).toEqual({
      overlay: '#171717',
      text: '#f3f3f3',
      text3: '#828282',
      accent: '#f94ad3',
      accentSoft: '#401035',
    })
  })

  test('Live light', () => {
    expect(chartMoreSheetLook('light')).toEqual({
      overlay: '#ffffff',
      text: '#0f0f0f',
      text3: '#6e6e6e',
      accent: '#c003a0',
      accentSoft: '#ffe6f7',
    })
  })

  test.each(['light', 'dark'] as const)(
    "Live %s: each colour is the v3 palette's role of the same name",
    (scheme) => {
      const look = chartMoreSheetLook(scheme)
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the board's rows: the name in the text colour on no tint; the chart's type in the accent on the accent soft tint",
    (scheme) => {
      const look = chartMoreSheetLook(scheme)
      expect(chartMoreRowInk(look, false)).toEqual({
        tint: 'transparent',
        name: look.text,
        tick: look.accent,
      })
      expect(chartMoreRowInk(look, true)).toEqual({
        tint: look.accentSoft,
        name: look.accent,
        tick: look.accent,
      })
    },
  )
})

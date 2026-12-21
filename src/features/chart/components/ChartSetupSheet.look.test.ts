import { render, screen } from '@testing-library/react-native'
import { createElement } from 'react'
import { StyleSheet } from 'react-native'
import { contrastRatio } from '~/ui/contrast'
import { tokens } from '~/ui/v3-tokens'
import { SETUP_COPY } from '../hooks/useChartSetupNote'
import { ChartSetupSheet, chartSetupSheetLook } from './ChartSetupSheet'

/**
 * What is behind the sheet's words: the spec's overlay ground, and the shared BottomSheet's own
 * panel (src/ui/BottomSheet draws it on the palette's card colour), which is what the app shows.
 */
const grounds = (scheme: 'light' | 'dark') => [
  chartSetupSheetLook(scheme).overlay,
  tokens[scheme].card,
]

const ROWS = [
  { key: 'ema', text: 'ema (comes from your indicator my_ema.js, which this phone does not run)' },
  { key: 'vwap', text: 'vwap_bands (not supported on this phone yet)' },
]
const LEFT = 'Drawings on 2 instruments stayed on OpenAlgo web.'

async function draw() {
  await render(createElement(ChartSetupSheet, { rows: ROWS, left: LEFT, onClose: () => {} }))
}
const flat = (node: { props: { style?: unknown } }) =>
  StyleSheet.flatten(node.props.style as never) as Record<string, unknown>

describe('the setup sheet stays readable', () => {
  test.each(['light', 'dark'] as const)(
    "Live %s: every word reaches 4.5:1 on the spec's ground and on the shared sheet's",
    (scheme) => {
      const look = chartSetupSheetLook(scheme)
      for (const ground of grounds(scheme)) {
        for (const [role, ink] of [
          ['title', look.text],
          ['explanation and studies', look.text],
          ['Close', look.text2],
          ['instruments left on the web', look.text2],
          ['caption', look.text3],
        ] as const) {
          expect([role, ground, contrastRatio(ink, ground) >= 4.5]).toEqual([role, ground, true])
        }
      }
    },
  )

  test('every word is at full strength: nothing faded', async () => {
    await draw()
    const words = [
      SETUP_COPY.title,
      SETUP_COPY.close,
      SETUP_COPY.explain,
      SETUP_COPY.droppedTitle,
      ...ROWS.map((r) => r.text),
      LEFT,
    ]
    for (const w of words) expect([w, flat(screen.getByText(w)).opacity]).toEqual([w, undefined])
    for (const id of [
      'chart-setup-sheet-head',
      'chart-setup-sheet-close',
      'chart-setup-sheet-content',
    ]) {
      expect([id, flat(screen.getByTestId(id)).opacity]).toEqual([id, undefined])
    }
  })

  test('Close is a 44 dp target at the least, and keeps its word', async () => {
    await draw()
    const close = flat(screen.getByTestId('chart-setup-sheet-close'))
    expect(close.minHeight).toBeGreaterThanOrEqual(44)
    expect(close.minWidth).toBeGreaterThanOrEqual(44)
    expect(screen.getByTestId('chart-setup-sheet-close')).toHaveTextContent(SETUP_COPY.close)
  })
})

// The setup sheet's look. No board draws it: it is pinned to the components it follows in file
// "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3): MobileSheet (CaE6), ActionSheetBody (CaEK),
// SetupHelpBody (CaF2), MobileSection (CaE8), ChartSheet (CaF3) and Button (CaS). If they change,
// change this too.
describe('the v3 setup sheet look', () => {
  test('Live dark', () => {
    expect(chartSetupSheetLook('dark')).toEqual({
      overlay: '#171717',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
    })
  })

  test('Live light', () => {
    expect(chartSetupSheetLook('light')).toEqual({
      overlay: '#ffffff',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
    })
  })

  test.each(['light', 'dark'] as const)(
    "Live %s: each colour is the v3 palette's role of the same name",
    (scheme) => {
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(chartSetupSheetLook(scheme))) {
        expect([role, hex]).toEqual([role, roles[role]])
      }
    },
  )

  test("the sheet frame's header: the 52 dp head, the title and Close's word", async () => {
    await draw()
    const look = chartSetupSheetLook('dark')
    expect(flat(screen.getByTestId('chart-setup-sheet-head'))).toEqual({
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 52,
      paddingLeft: 16,
      paddingRight: 4,
    })
    expect(flat(screen.getByText(SETUP_COPY.title))).toMatchObject({
      fontSize: 18,
      lineHeight: 28,
      fontWeight: '600',
      color: look.text,
    })
    expect(screen.getByText(SETUP_COPY.title).props.numberOfLines).toBe(1)
    expect(flat(screen.getByTestId('chart-setup-sheet-close'))).toEqual({
      minHeight: 44,
      minWidth: 44,
      paddingHorizontal: 12,
      alignItems: 'center',
      justifyContent: 'center',
    })
    expect(flat(screen.getByText(SETUP_COPY.close))).toMatchObject({
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '500',
      color: look.text2,
    })
  })

  test('the body: the paragraphs, the caption over the studies and the note', async () => {
    await draw()
    const look = chartSetupSheetLook('dark')
    expect(flat(screen.getByTestId('chart-setup-sheet-content'))).toEqual({
      paddingHorizontal: 16,
      paddingBottom: 16,
      gap: 16,
    })
    for (const w of [SETUP_COPY.explain, ...ROWS.map((r) => r.text)]) {
      expect([w, flat(screen.getByText(w))]).toMatchObject([
        w,
        { fontSize: 16, lineHeight: 24, color: look.text },
      ])
    }
    // the sentence as written: no capitals, no tracking
    const caption = flat(screen.getByText(SETUP_COPY.droppedTitle))
    expect(caption).toMatchObject({
      fontSize: 12,
      lineHeight: 16,
      fontWeight: '500',
      color: look.text3,
    })
    expect(caption.textTransform).toBeUndefined()
    expect(caption.letterSpacing).toBeUndefined()
    expect(flat(screen.getByText(LEFT))).toMatchObject({
      fontSize: 14,
      lineHeight: 20,
      color: look.text2,
    })
  })
})

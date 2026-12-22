import { fireEvent, render, screen, within } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { type EdgeInsets, SafeAreaInsetsContext } from 'react-native-safe-area-context'
import { usePrefs } from '~/core/config/prefs'
import { contrastRatio } from '~/ui/contrast'
import { ThemeProvider } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import {
  ArbFilterBar,
  ArbFiltersSheet,
  arbFiltersLook,
  chipInk,
  type Filters,
  fieldEdge,
  NO_FILTERS,
} from './ArbFilters'

/**
 * What is behind the sheet's bare words: MobileSheet's overlay ground, and the shared BottomSheet's
 * own panel (src/ui/BottomSheet draws it on the palette's card colour), which is what the app shows.
 */
const sheetGrounds = (scheme: 'light' | 'dark') => [
  arbFiltersLook(scheme).overlay,
  tokens[scheme].card,
]

describe('the arbitrage filters stay readable', () => {
  test.each(['light', 'dark'] as const)(
    "Live %s: a chip's word at rest reaches 4.5:1 on the bar's canvas, a picked chip's on its accent soft plate",
    (scheme) => {
      const look = arbFiltersLook(scheme)
      // a chip at rest is see-through: its word sits on the bar's canvas
      const rest = chipInk(look, false)
      expect(rest.plate).toBe('transparent')
      expect(contrastRatio(rest.ink, look.canvas)).toBeGreaterThanOrEqual(4.5)
      const picked = chipInk(look, true)
      expect(picked.plate).toBe(look.accentSoft)
      expect(contrastRatio(picked.ink, picked.plate)).toBeGreaterThanOrEqual(4.5)
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: what is typed and the placeholders reach 4.5:1 on the fields' raised fill; the glyphs 3:1",
    (scheme) => {
      const look = arbFiltersLook(scheme)
      expect(contrastRatio(look.text, look.raised)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(look.text3, look.raised)).toBeGreaterThanOrEqual(4.5)
      // the search glyph and the clear's cross are the placeholder's colour on the same fill
      expect(contrastRatio(look.text3, look.raised)).toBeGreaterThanOrEqual(3)
      // the filters glyph sits bare on the bar's canvas
      expect(contrastRatio(look.text2, look.canvas)).toBeGreaterThanOrEqual(3)
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: a field's edge marks its box (3:1) on the bar's canvas and on the sheet the app draws, at rest and in focus",
    (scheme) => {
      const look = arbFiltersLook(scheme)
      for (const focused of [false, true]) {
        const edge = fieldEdge(look, focused)
        expect(contrastRatio(edge, look.canvas)).toBeGreaterThanOrEqual(3)
        expect(contrastRatio(edge, tokens[scheme].card)).toBeGreaterThanOrEqual(3)
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: Re-rank's word and the count's digit reach 4.5:1 on the ink",
    (scheme) => {
      const look = arbFiltersLook(scheme)
      expect(contrastRatio(look.onInk, look.ink)).toBeGreaterThanOrEqual(4.5)
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the sheet's title, label and switch row reach 4.5:1 on MobileSheet's ground and on the shared sheet's",
    (scheme) => {
      const look = arbFiltersLook(scheme)
      for (const ground of [...sheetGrounds(scheme), look.surface]) {
        expect([ground, contrastRatio(look.text, ground) >= 4.5]).toEqual([ground, true])
      }
    },
  )
})

// The filters' look, pinned to the "Filter bar" of the component ArbitrageBody (CaEV) on the Paper
// boards "Arbitrage / Live light" (a6YS; header a6YV.d, filter bar a6YV.u, search box a6YV.x.f,
// filters glyph a6YV.z, chips a6YV.a@All and a6YV.a@NFO, rule a6YV.B) and "Arbitrage / Live dark"
// (a6YN; the same layers under a6YQ), and for what no board draws (the filters sheet, Re-rank, the
// count) to the components MobileSheet (CaE6), Field (Ca1O), Input (Ca1E), MobileListRow (CaE7)
// and Button (CaS) in each look's tones, in file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3).
// If the board or a component changes, change this too.
describe('the v3 arbitrage filters look', () => {
  test('Live dark', () => {
    expect(arbFiltersLook('dark')).toEqual({
      canvas: '#040404',
      surface: '#0a0a0a',
      overlay: '#171717',
      raised: '#131313',
      line: '#1e1e1e',
      edge: '#636363',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      accent: '#f94ad3',
      accentSoft: '#401035',
      ink: '#f3f3f3',
      onInk: '#0a0a0a',
    })
  })

  test('Live light', () => {
    expect(arbFiltersLook('light')).toEqual({
      canvas: '#f5f5f5',
      surface: '#ffffff',
      overlay: '#ffffff',
      raised: '#f6f6f6',
      line: '#e3e3e3',
      edge: '#808080',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      accent: '#c003a0',
      accentSoft: '#ffe6f7',
      ink: '#0f0f0f',
      onInk: '#fcfcfc',
    })
  })

  test.each(['light', 'dark'] as const)(
    "Live %s: each colour is the v3 palette's role of the same name",
    (scheme) => {
      const look = arbFiltersLook(scheme)
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: a chip is text 2 inside the line at rest and the accent on the accent soft plate inside the accent when picked; a field takes the accent edge only in focus',
    (scheme) => {
      const look = arbFiltersLook(scheme)
      expect(chipInk(look, false)).toEqual({
        plate: 'transparent',
        edge: look.line,
        ink: look.text2,
      })
      expect(chipInk(look, true)).toEqual({
        plate: look.accentSoft,
        edge: look.accent,
        ink: look.accent,
      })
      expect(fieldEdge(look, false)).toBe(look.edge)
      expect(fieldEdge(look, true)).toBe(look.accent)
    },
  )
})

// --- What the bar and the sheet draw: each part with its helper -------------------------------

const INSETS: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 }
/** Two of the sheet's filters on: the count shows 2. */
const SOME: Filters = { ...NO_FILTERS, minText: '0.5', liquid: true }

type Node = ReturnType<typeof screen.getByTestId>
const flat = (n: Node | null | undefined) =>
  (StyleSheet.flatten(n?.props.style) ?? {}) as Record<string, unknown>

async function drawBar(scheme: 'light' | 'dark', value: Filters) {
  usePrefs.setState({ theme: scheme })
  await render(
    <ThemeProvider>
      <ArbFilterBar value={value} onChange={() => {}} onMore={() => {}} onRerank={() => {}} />
    </ThemeProvider>,
  )
}

describe('the arbitrage filters draw each part with its helper', () => {
  test.each(['light', 'dark'] as const)(
    'Live %s: the bar on the canvas over its rule; the picked chips on the accent soft inside the accent, the rest text 2 inside the line',
    async (scheme) => {
      const look = arbFiltersLook(scheme)
      await drawBar(scheme, NO_FILTERS)
      expect(flat(screen.getByTestId('arb-filter-bar'))).toMatchObject({
        backgroundColor: look.canvas,
        borderBottomColor: look.line,
      })
      for (const [id, word, on] of [
        ['arb-ex-ALL', 'All', true],
        ['arb-ex-NFO', 'NFO', false],
        ['arb-ex-MCX', 'MCX', false],
        ['arb-type-ALL', 'All pairs', true],
        ['arb-type-NEAR-NEXT', 'Near–Next', false],
        ['arb-type-NEAR-THIRD', 'Near–Third', false],
      ] as const) {
        const ink = chipInk(look, on)
        expect([id, flat(screen.getByTestId(id))]).toMatchObject([
          id,
          { backgroundColor: ink.plate, borderColor: ink.edge, borderWidth: 1 },
        ])
        expect([id, flat(within(screen.getByTestId(id)).getByText(word)).color]).toEqual([
          id,
          ink.ink,
        ])
        expect(screen.getByTestId(id).props.accessibilityState).toEqual({ selected: on })
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the search's box takes its edge at rest and the accent edge with Input's 2 dp accent ring in focus",
    async (scheme) => {
      const look = arbFiltersLook(scheme)
      await drawBar(scheme, NO_FILTERS)
      const box = () => screen.getByTestId('arb-search').parent
      expect(flat(box())).toMatchObject({
        backgroundColor: look.raised,
        borderColor: fieldEdge(look, false),
        borderWidth: 1,
      })
      expect(screen.queryByTestId('arb-search-ring')).toBeNull()
      await fireEvent(screen.getByTestId('arb-search'), 'focus')
      expect(flat(box())).toMatchObject({ borderColor: fieldEdge(look, true) })
      expect(flat(screen.getByTestId('arb-search-ring'))).toMatchObject({
        borderColor: look.accent,
        borderWidth: 2,
      })
      await fireEvent(screen.getByTestId('arb-search'), 'blur')
      expect(flat(box())).toMatchObject({ borderColor: fieldEdge(look, false) })
      expect(screen.queryByTestId('arb-search-ring')).toBeNull()
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: Re-rank's word and the count's digit are the on-ink on the ink",
    async (scheme) => {
      const look = arbFiltersLook(scheme)
      await drawBar(scheme, SOME)
      expect(flat(screen.getByTestId('arb-rerank'))).toMatchObject({ backgroundColor: look.ink })
      expect(flat(within(screen.getByTestId('arb-rerank')).getByText('Re-rank')).color).toBe(
        look.onInk,
      )
      const count = screen.getByTestId('arb-filters-count')
      expect(within(screen.getByTestId('arb-filters')).getByText('2')).toBe(count)
      expect(flat(count).color).toBe(look.onInk)
      expect(flat(count.parent)).toMatchObject({ backgroundColor: look.ink })
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the sheet's minimum takes its edge at rest and the accent edge and ring in focus; its words the text colour",
    async (scheme) => {
      const look = arbFiltersLook(scheme)
      usePrefs.setState({ theme: scheme })
      await render(
        <SafeAreaInsetsContext.Provider value={INSETS}>
          <ThemeProvider>
            <ArbFiltersSheet value={SOME} onChange={() => {}} onClose={() => {}} />
          </ThemeProvider>
        </SafeAreaInsetsContext.Provider>,
      )
      const box = () => screen.getByTestId('arb-min').parent
      expect(flat(box())).toMatchObject({
        backgroundColor: look.raised,
        borderColor: fieldEdge(look, false),
      })
      expect(screen.queryByTestId('arb-min-ring')).toBeNull()
      await fireEvent(screen.getByTestId('arb-min'), 'focus')
      expect(flat(box())).toMatchObject({ borderColor: fieldEdge(look, true) })
      expect(flat(screen.getByTestId('arb-min-ring'))).toMatchObject({ borderColor: look.accent })
      for (const word of ['Filters', 'Minimum spread %', 'Two-sided quotes only']) {
        expect([word, flat(screen.getByText(word)).color]).toEqual([word, look.text])
      }
    },
  )
})

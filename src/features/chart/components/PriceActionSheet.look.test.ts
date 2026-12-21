import { fireEvent, render, screen } from '@testing-library/react-native'
import { createElement } from 'react'
import { StyleSheet } from 'react-native'
import { usePrefs } from '~/core/config/prefs'
import { priceActions } from '~/market/chart/priceActions'
import { contrastRatio } from '~/ui/contrast'
import { ThemeProvider } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import { PriceActionSheet, priceActionRows, priceActionSheetLook } from './PriceActionSheet'

const RELIANCE = { exchange: 'NSE', symbol: 'RELIANCE' }
const TITLE = 'RELIANCE @ 1,410.00'
/** Above the LTP: a SELL limit and a BUY stop, one of each side. */
const ACTIONS = priceActions({ inst: RELIANCE, price: 1410, ltp: 1400, quoteOnly: false, units: 1 })
const IDS = ['chart-price-sell-limit', 'chart-price-buy-stop', 'chart-price-cancel']

/**
 * What is behind the title: the spec's overlay ground, and the shared Sheet's own (src/ui/Sheet
 * draws the iOS page on the palette's background and the Android card on its card colour), which
 * is what the app shows.
 */
const grounds = (scheme: 'light' | 'dark') => [
  priceActionSheetLook(scheme).overlay,
  tokens[scheme].background,
  tokens[scheme].card,
]

async function draw(
  theme: 'light' | 'dark',
  o: { onPick?: () => void; onClose?: () => void } = {},
) {
  usePrefs.setState({ theme })
  await render(
    createElement(
      ThemeProvider,
      null,
      createElement(PriceActionSheet, {
        title: TITLE,
        actions: ACTIONS,
        onPick: o.onPick ?? (() => {}),
        onClose: o.onClose ?? (() => {}),
      }),
    ),
  )
}
const flat = (node: { props: { style?: unknown } }) =>
  StyleSheet.flatten(node.props.style as never) as Record<string, unknown>

describe('the price sheet stays readable', () => {
  test.each(['light', 'dark'] as const)(
    "Live %s: the title reaches 4.5:1 on the spec's ground and on the shared sheet's",
    (scheme) => {
      const look = priceActionSheetLook(scheme)
      for (const ground of grounds(scheme)) {
        expect([ground, contrastRatio(look.text, ground) >= 4.5]).toEqual([ground, true])
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: a BUY's and a SELL's word reach 4.5:1 on their fills, and Cancel's on its raised fill",
    (scheme) => {
      const look = priceActionSheetLook(scheme)
      for (const [role, ink, fill] of [
        ['BUY', look.onFill, look.buy],
        ['SELL', look.onFill, look.sell],
        ['Cancel', look.text, look.raised],
      ] as const) {
        expect([role, contrastRatio(ink, fill) >= 4.5]).toEqual([role, true])
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: every button is a 44 dp target at the least, and nothing is faded',
    async (scheme) => {
      await draw(scheme)
      for (const id of IDS) {
        const button = flat(screen.getByTestId(id))
        expect([id, (button.minHeight as number) >= 44]).toEqual([id, true])
        expect([id, button.opacity]).toEqual([id, undefined])
      }
      for (const w of [TITLE, 'Sell limit', 'Buy stop', 'Cancel']) {
        expect([w, flat(screen.getByText(w)).opacity]).toEqual([w, undefined])
      }
    },
  )

  test('the title wraps rather than cut the price', async () => {
    await draw('dark')
    expect(screen.getByTestId('chart-price-title').props.numberOfLines).toBeUndefined()
  })
})

describe('the price sheet acts as before', () => {
  // a pick and the ticket it opens are pinned in intents.test.tsx
  test('Cancel closes the sheet and picks nothing', async () => {
    const onPick = jest.fn()
    const onClose = jest.fn()
    await draw('dark', { onPick, onClose })
    fireEvent.press(screen.getByTestId('chart-price-cancel'))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onPick).not.toHaveBeenCalled()
  })
})

// The price sheet's look. No board draws it: it is pinned to the spec it follows in file
// "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3): the boards "Portfolio / Live dark / Position
// sheet" (a6R0; sheet a6RA.d, title a6RB.d, actions a6RB.n, SELL a6RE, BUY a6RG, secondary a6RI)
// and "Portfolio / Live light / Position sheet" (a6SC; sheet a6SE.d, title a6SF.d, actions a6SF.n),
// the components ActionSheetBody (CaEK), MobileSheet (CaE6) and Button (CaS). If they change,
// change this too.
describe('the v3 price sheet look', () => {
  test('Live dark', () => {
    expect(priceActionSheetLook('dark')).toEqual({
      overlay: '#171717',
      text: '#f3f3f3',
      raised: '#131313',
      line: '#1e1e1e',
      buy: '#5ea1ff',
      sell: '#fe973b',
      onFill: '#0a0a0a',
    })
  })

  test('Live light', () => {
    expect(priceActionSheetLook('light')).toEqual({
      overlay: '#ffffff',
      text: '#0f0f0f',
      raised: '#f6f6f6',
      line: '#e3e3e3',
      buy: '#1957d2',
      sell: '#c14900',
      onFill: '#ffffff',
    })
  })

  test.each(['light', 'dark'] as const)(
    "Live %s: each colour is the v3 palette's role of the same name",
    (scheme) => {
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(priceActionSheetLook(scheme))) {
        expect([role, hex]).toEqual([role, roles[role]])
      }
    },
  )

  test("the spec's action rows: the actions in their order, up to two to a row", () => {
    expect(priceActionRows([])).toEqual([])
    expect(priceActionRows(['a'])).toEqual([['a']])
    expect(priceActionRows(['a', 'b'])).toEqual([['a', 'b']])
    expect(priceActionRows(['a', 'b', 'c'])).toEqual([['a', 'b'], ['c']])
  })

  test.each(['light', 'dark'] as const)(
    "Live %s: the title is the body's mono 18 on a 28 dp line in the text colour, 16 dp over the actions",
    async (scheme) => {
      await draw(scheme)
      const look = priceActionSheetLook(scheme)
      expect(flat(screen.getByTestId('chart-price-sheet'))).toEqual({ gap: 16 })
      expect(flat(screen.getByTestId('chart-price-title'))).toMatchObject({
        fontSize: 18,
        lineHeight: 28,
        fontWeight: '600',
        color: look.text,
      })
      expect(typeof flat(screen.getByTestId('chart-price-title')).fontFamily).toBe('string')
      expect(flat(screen.getByTestId('chart-price-actions'))).toEqual({ gap: 8 })
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: BUY is the buy blue and SELL the sell orange, each word on-fill; Cancel is raised inside a 1 dp line, its word in the text colour',
    async (scheme) => {
      await draw(scheme)
      const look = priceActionSheetLook(scheme)
      for (const [id, word, fill, edge, ink] of [
        ['chart-price-buy-stop', 'Buy stop', look.buy, 'transparent', look.onFill],
        ['chart-price-sell-limit', 'Sell limit', look.sell, 'transparent', look.onFill],
        ['chart-price-cancel', 'Cancel', look.raised, look.line, look.text],
      ] as const) {
        expect([id, flat(screen.getByTestId(id))]).toMatchObject([
          id,
          { backgroundColor: fill, borderColor: edge, borderWidth: 1, borderRadius: 6 },
        ])
        expect([word, flat(screen.getByText(word))]).toMatchObject([
          word,
          { color: ink, fontSize: 14, lineHeight: 20, fontWeight: '500' },
        ])
      }
    },
  )
})

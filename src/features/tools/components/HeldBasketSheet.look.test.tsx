import { render, screen, within } from '@testing-library/react-native'
import { StyleSheet, Text } from 'react-native'
import { usePrefs } from '~/core/config/prefs'
import { basketReviewLook } from '~/features/order'
import { contrastRatio } from '~/ui/contrast'
import { ThemeProvider } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import { HeldBasketFrame, heldBasketLook } from './HeldBasketSheet'

const SCHEMES = ['light', 'dark'] as const

/**
 * What is behind the review's bare words: the spec's overlay ground, and the shared BottomSheet's
 * own panel (src/ui/BottomSheet draws it on the palette's card colour), which is what the app shows.
 */
const grounds = (scheme: 'light' | 'dark') => [
  heldBasketLook(scheme).overlay,
  heldBasketLook(scheme).surface,
  tokens[scheme].card,
]

const flat = (id: string) =>
  (StyleSheet.flatten(screen.getByTestId(id).props.style as never) ?? {}) as Record<string, unknown>

async function draw(theme: 'light' | 'dark', dismissible = true) {
  usePrefs.setState({ theme })
  return render(
    <ThemeProvider>
      <HeldBasketFrame dismissible={dismissible} onClose={() => {}}>
        <Text testID="tool-held-basket-review">Short Straddle</Text>
      </HeldBasketFrame>
    </ThemeProvider>,
  )
}

describe('the held basket sheet stays readable', () => {
  test.each(SCHEMES)(
    "Live %s: every bare word of the review reaches 4.5:1 on the spec's ground and on the shared sheet's",
    (scheme) => {
      const look = heldBasketLook(scheme)
      for (const ground of grounds(scheme)) {
        for (const [role, ink] of [
          ['strategy, legs and outcome', look.text],
          ['exchange, margin, reason and legging in ANALYZE', look.text3],
          ['BUY side', look.buy],
          ['SELL side', look.sell],
          ['refusal and failed leg', look.loss],
          ['legging while LIVE and unclear leg', look.warning],
        ] as const) {
          expect([role, ground, contrastRatio(ink, ground) >= 4.5]).toEqual([role, ground, true])
        }
      }
    },
  )

  test.each(SCHEMES)('Live %s: the net and the margin reach 4.5:1 in the summary box', (scheme) => {
    const look = heldBasketLook(scheme)
    for (const [role, ink] of [
      ['net', look.text],
      ['margin', look.text3],
    ] as const) {
      expect([role, contrastRatio(ink, look.canvas) >= 4.5]).toEqual([role, true])
    }
  })

  test.each(SCHEMES)(
    'Live %s: the look is what the review and the shared sheet draw on this sheet',
    (scheme) => {
      const look = heldBasketLook(scheme)
      const review = basketReviewLook(scheme)
      // the review's own inks (src/features/order/components/BasketReview.tsx)
      expect({
        canvas: review.canvas,
        line: review.line,
        text: review.text,
        text3: review.text3,
        buy: review.buy,
        sell: review.sell,
        warning: review.warning,
      }).toEqual({
        canvas: look.canvas,
        line: look.line,
        text: look.text,
        text3: look.text3,
        buy: look.buy,
        sell: look.sell,
        warning: look.warning,
      })
      // the palette names the review reads through the theme, and the shared sheet's ground
      const c = tokens[scheme]
      expect({
        card: c.card,
        foreground: c.foreground,
        mutedForeground: c.mutedForeground,
        destructive: c.destructive,
        border: c.border,
        buy: tokens.trade[scheme].buy,
        sell: tokens.trade[scheme].sell,
      }).toEqual({
        card: look.surface,
        foreground: look.text,
        mutedForeground: look.text3,
        destructive: look.loss,
        border: look.line,
        buy: look.buy,
        sell: look.sell,
      })
    },
  )

  test.each(SCHEMES)('Live %s: the review sits on the surface the look names', async (scheme) => {
    await draw(scheme)
    expect(flat('tool-held-basket-panel').backgroundColor).toBe(heldBasketLook(scheme).surface)
  })

  test.each(SCHEMES)('Live %s: nothing on the sheet is faded', async (scheme) => {
    for (const dismissible of [true, false]) {
      const view = await draw(scheme, dismissible)
      for (const id of [
        'tool-held-basket',
        'tool-held-basket-panel',
        'tool-held-basket-header',
        'tool-held-basket-handle',
        'tool-held-basket-body',
        'tool-held-basket-review',
      ]) {
        expect([id, dismissible, flat(id).opacity]).toEqual([id, dismissible, undefined])
      }
      await view.unmount()
    }
  })

  test('the grabber keeps a 44 dp target at the least', async () => {
    await draw('dark')
    const handle = screen.getByTestId('tool-held-basket-handle')
    const pad = Number(flat('tool-held-basket-handle').paddingVertical ?? 0)
    const first = handle.children[0]
    if (first === undefined || typeof first === 'string') throw new Error('no grabber')
    const grip = StyleSheet.flatten(first.props.style as never) as { height: number }
    const slop = handle.props.hitSlop as number | { top?: number; bottom?: number }
    const [above, below] =
      typeof slop === 'number' ? [slop, slop] : [slop?.top ?? 0, slop?.bottom ?? 0]
    expect(pad * 2 + grip.height + above + below).toBeGreaterThanOrEqual(44)
  })

  test('the sheet has no header row: the review carries its own head', async () => {
    await draw('light')
    // the drag area holds the grabber alone (the spec's title '' hides its header row), and the
    // review is the body
    const header = within(screen.getByTestId('tool-held-basket-header'))
    expect(header.getByTestId('tool-held-basket-handle')).toBeTruthy()
    expect(header.queryAllByText(/./)).toHaveLength(0)
    expect(
      within(screen.getByTestId('tool-held-basket-body')).getByTestId('tool-held-basket-review'),
    ).toBeTruthy()
  })
})

// The held basket sheet's look. No board draws it: it is pinned to the spec it follows in file
// "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3): the component MobileSheet (CaE6) on the
// boards "Portfolio / Live dark / Position sheet" (a6R0; scrim a6RA.c, sheet a6RA.d, grabber
// a6RA.f) and "Portfolio / Live light / Position sheet" (a6SC; scrim a6SE.c, sheet a6SE.d, grabber
// a6SE.f), with the review's inks from the palette of the order ticket's review board (a6UE). If
// they change, change this too.
describe('the v3 held basket sheet look', () => {
  test('Live dark', () => {
    expect(heldBasketLook('dark')).toEqual({
      overlay: '#171717',
      surface: '#0a0a0a',
      canvas: '#040404',
      line: '#1e1e1e',
      lineStrong: '#3d3d3d',
      scrim: '#00000099',
      text: '#f3f3f3',
      text3: '#828282',
      buy: '#5ea1ff',
      sell: '#fe973b',
      loss: '#ff5e5e',
      warning: '#f9c635',
    })
  })

  test('Live light', () => {
    expect(heldBasketLook('light')).toEqual({
      overlay: '#ffffff',
      surface: '#ffffff',
      canvas: '#f5f5f5',
      line: '#e3e3e3',
      lineStrong: '#cacaca',
      scrim: '#0f0f0f80',
      text: '#0f0f0f',
      text3: '#6e6e6e',
      buy: '#1957d2',
      sell: '#c14900',
      loss: '#cd1622',
      warning: '#976200',
    })
  })

  test.each(SCHEMES)(
    "Live %s: each colour but the scrim is the v3 palette's role of the same name",
    (scheme) => {
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(heldBasketLook(scheme))) {
        if (role === 'scrim') continue
        expect([role, hex]).toEqual([role, roles[role]])
      }
    },
  )
})

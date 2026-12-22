import { render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { usePrefs } from '~/core/config/prefs'
import { CHECKING } from '~/market/orders/outcome'
import { waitText } from '~/market/orders/result'
import type { Side } from '~/market/types'
import { Button } from '~/ui/Button'
import { contrastRatio } from '~/ui/contrast'
import { ThemeProvider } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import { heldQueueLine } from '../model'
import {
  HeldFooter,
  HeldHead,
  HeldOutcome,
  HeldRule,
  heldOrderLook,
  heldSideInk,
} from './HeldOrderSheet'

const SCHEMES = ['light', 'dark'] as const
const SIDES: readonly Side[] = ['BUY', 'SELL']
const SYMBOL = 'NIFTY30DEC2524000CE'
const META = 'NFO · NRML · from Max Pain'

/**
 * What is behind the sheet's words: the spec's overlay ground, and the shared Sheet's own
 * (src/ui/Sheet draws the iOS page on the palette's background and the Android card on its card
 * colour), which is what the app shows.
 */
const grounds = (scheme: 'light' | 'dark') => [
  heldOrderLook(scheme).overlay,
  tokens[scheme].background,
  tokens[scheme].card,
]

const flat = (id: string) =>
  StyleSheet.flatten(screen.getByTestId(id).props.style as never) as Record<string, unknown>

async function draw(theme: 'light' | 'dark', side: Side = 'SELL') {
  usePrefs.setState({ theme })
  await render(
    <ThemeProvider>
      <HeldRule side={side} />
      <HeldHead side={side} symbol={SYMBOL} meta={META} />
      <HeldOutcome line={CHECKING} wait={waitText(30)} />
      <HeldFooter more={2} bottom={0}>
        <Button
          testID="tool-held-confirm"
          title={`Place ${side} order`}
          variant={side === 'BUY' ? 'buy' : 'sell'}
          onPress={() => {}}
        />
        <Button testID="tool-held-cancel" title="Cancel" variant="secondary" onPress={() => {}} />
      </HeldFooter>
    </ThemeProvider>,
  )
}

describe('the held order sheet stays readable', () => {
  test.each(SCHEMES)(
    "Live %s: every word reaches 4.5:1 on the spec's ground and on the shared sheet's",
    (scheme) => {
      const look = heldOrderLook(scheme)
      for (const ground of grounds(scheme)) {
        for (const [role, ink] of [
          ['symbol', look.text],
          ['caption', look.text3],
          ['queue', look.text2],
          ['BUY', look.buy],
          ['SELL', look.sell],
        ] as const) {
          expect([role, ground, contrastRatio(ink, ground) >= 4.5]).toEqual([role, ground, true])
        }
      }
    },
  )

  test.each(SCHEMES)("Live %s: the outcome's words reach 4.5:1 on its card", (scheme) => {
    const look = heldOrderLook(scheme)
    for (const [role, ink] of [
      ['line', look.text],
      ['wait', look.text2],
    ] as const) {
      expect([role, contrastRatio(ink, look.canvas) >= 4.5]).toEqual([role, true])
    }
  })

  test.each(SCHEMES)('Live %s: nothing on the sheet is faded', async (scheme) => {
    await draw(scheme)
    for (const id of [
      'tool-held-rule',
      'tool-held-head',
      'tool-held-headline',
      'tool-held-side',
      'tool-held-meta',
      'tool-held-outcome',
      'tool-held-result',
      'tool-held-result-wait',
      'tool-held-footer',
      'tool-held-queue',
      'tool-held-confirm',
      'tool-held-cancel',
    ]) {
      expect([id, flat(id).opacity]).toEqual([id, undefined])
    }
  })

  test('every action is a 44 dp target at the least', async () => {
    await draw('dark')
    for (const id of ['tool-held-confirm', 'tool-held-cancel']) {
      expect([id, (flat(id).minHeight as number) >= 44]).toEqual([id, true])
    }
  })

  // the side and the contract are never cut: past 13 dp they take a second line
  // (HeldOrderSheet.fit.test.tsx)
  test('the caption and the queue line keep to one line; the head and the outcome wrap', async () => {
    await draw('light')
    for (const id of ['tool-held-meta', 'tool-held-queue']) {
      expect([id, screen.getByTestId(id).props.numberOfLines]).toEqual([id, 1])
    }
    for (const id of ['tool-held-headline', 'tool-held-result', 'tool-held-result-wait']) {
      expect([id, screen.getByTestId(id).props.numberOfLines]).toEqual([id, undefined])
    }
  })
})

describe('the held order sheet draws the spec', () => {
  test.each(SCHEMES.flatMap((scheme) => SIDES.map((side) => [scheme, side] as const)))(
    'Live %s: a %s takes its colour on the rule and the side, buy blue or sell orange',
    async (scheme, side) => {
      const look = heldOrderLook(scheme)
      await draw(scheme, side)
      const ink = side === 'BUY' ? look.buy : look.sell
      expect(heldSideInk(side, look)).toBe(ink)
      expect(flat('tool-held-rule')).toMatchObject({ height: 4, backgroundColor: ink })
      expect(flat('tool-held-side').color).toBe(ink)
      expect(screen.getByTestId('tool-held-side').props.children).toBe(side)
    },
  )

  test.each(SCHEMES)(
    'Live %s: the head is the side and the symbol in mono 18 on 28, over the caption in mono 12 in text 3',
    async (scheme) => {
      const look = heldOrderLook(scheme)
      await draw(scheme)
      expect(flat('tool-held-head')).toMatchObject({ gap: 2 })
      for (const id of ['tool-held-headline', 'tool-held-side']) {
        expect([id, flat(id)]).toMatchObject([
          id,
          { fontSize: 18, lineHeight: 28, fontWeight: '600' },
        ])
        expect(typeof flat(id).fontFamily).toBe('string')
      }
      expect(flat('tool-held-headline').color).toBe(look.text)
      expect(flat('tool-held-meta')).toMatchObject({
        fontSize: 12,
        lineHeight: 16,
        color: look.text3,
      })
      expect(typeof flat('tool-held-meta').fontFamily).toBe('string')
      expect(screen.getByTestId('tool-held-meta').props.children).toBe(META)
    },
  )

  test('the head shows a skeleton while the contract is read', async () => {
    usePrefs.setState({ theme: 'dark' })
    await render(
      <ThemeProvider>
        <HeldHead side="BUY" symbol={SYMBOL} meta={null} />
      </ThemeProvider>,
    )
    expect(screen.queryByTestId('tool-held-meta')).toBeNull()
    expect(screen.getByTestId('skeleton')).toBeTruthy()
  })

  test.each(SCHEMES)(
    'Live %s: the outcome is the result card: canvas inside a 1 dp line, its line in the text colour and the wait in text 2',
    async (scheme) => {
      const look = heldOrderLook(scheme)
      await draw(scheme)
      expect(flat('tool-held-outcome')).toMatchObject({
        backgroundColor: look.canvas,
        borderColor: look.line,
        borderWidth: 1,
        borderRadius: 6,
        padding: 16,
        gap: 6,
      })
      expect(flat('tool-held-result')).toMatchObject({
        fontSize: 14,
        lineHeight: 20,
        color: look.text,
      })
      expect(flat('tool-held-result-wait')).toMatchObject({
        fontSize: 14,
        lineHeight: 20,
        color: look.text2,
      })
    },
  )

  test.each(SCHEMES)(
    "Live %s: the footer is the sheet's: a 1 dp line over it, the queue line in text 2",
    async (scheme) => {
      const look = heldOrderLook(scheme)
      await draw(scheme)
      expect(flat('tool-held-footer')).toMatchObject({
        gap: 8,
        paddingTop: 12,
        borderTopWidth: 1,
        borderTopColor: look.line,
        paddingBottom: 0,
      })
      expect(flat('tool-held-queue')).toMatchObject({
        fontSize: 12,
        lineHeight: 16,
        color: look.text2,
      })
      expect(screen.getByTestId('tool-held-queue').props.children).toBe(heldQueueLine(2))
    },
  )

  test('no queue line when nothing waits', async () => {
    usePrefs.setState({ theme: 'light' })
    await render(
      <ThemeProvider>
        <HeldFooter more={0} bottom={24}>
          {null}
        </HeldFooter>
      </ThemeProvider>,
    )
    expect(screen.queryByTestId('tool-held-queue')).toBeNull()
    expect(flat('tool-held-footer').paddingBottom).toBe(24)
  })
})

// The held order sheet's look. No board draws it: it is pinned to the spec it follows in file
// "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3): the boards "Order ticket / Live dark /
// Review" (a6UE; ticket a6UH.f, rule a6UH.g, head a6UH.j, review a6UH.S), "Order ticket / Live
// dark / Placed" (a6UJ; result a6UM.ab, card a6UM.ac, its lines a6UM.ag and a6UM.ah) and "Order
// ticket / Live light" (a6U4; ticket a6U7.f, rule a6U7.g, head a6U7.j), the components OrderTicket
// (CaEO) and MobileSheet (CaE6). If they change, change this too.
describe('the v3 held order sheet look', () => {
  test('Live dark', () => {
    expect(heldOrderLook('dark')).toEqual({
      overlay: '#171717',
      canvas: '#040404',
      line: '#1e1e1e',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      buy: '#5ea1ff',
      sell: '#fe973b',
    })
  })

  test('Live light', () => {
    expect(heldOrderLook('light')).toEqual({
      overlay: '#ffffff',
      canvas: '#f5f5f5',
      line: '#e3e3e3',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      buy: '#1957d2',
      sell: '#c14900',
    })
  })

  test.each(SCHEMES)("Live %s: each colour is the v3 palette's role of the same name", (scheme) => {
    const roles: Record<string, string> = tokens.roles[scheme]
    for (const [role, hex] of Object.entries(heldOrderLook(scheme))) {
      expect([role, hex]).toEqual([role, roles[role]])
    }
  })
})

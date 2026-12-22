// The held order's head is the one place its review shows the contract (review 2026-12-22: the
// head 'SELL <symbol>' was one line cut at its end, so on a 360 dp phone a long option lost its
// strike and CE or PE). It shrinks to fit the head's width, to 0.75 of the board's 18 at the
// least, and a line still too long is cut in the middle, never at its end. The whole sheet at
// 360 dp and font scale 1.0 and 1.3 is in tools.test.tsx ('held order review', 'at 360 dp').
// RNTL lays nothing out, so a line's width is reckoned from the mono face's advance: 0.602 em
// (Menlo regular and bold, CoreText; Android's monospace, Droid Sans Mono, is 0.600 em).
import { fireEvent, render, screen } from '@testing-library/react-native'
import { Dimensions, StyleSheet } from 'react-native'
import { usePrefs } from '~/core/config/prefs'
import { ThemeProvider } from '~/ui/theme'
import { HEAD_LEAST, HeldHead, headSize } from './HeldOrderSheet'

const MONO_EM = 0.602
const WIDTH = 360
const META = 'NFO · NRML · from Max Pain'

const sizeOf = (id: string) =>
  (StyleSheet.flatten(screen.getByTestId(id).props.style) as { fontSize: number }).fontSize

function at(fontScale: number) {
  jest
    .spyOn(Dimensions, 'get')
    .mockImplementation(() => ({ width: WIDTH, height: 740, scale: 3, fontScale }))
}

async function draw(symbol: string) {
  usePrefs.setState({ theme: 'dark' })
  await render(
    <ThemeProvider>
      <HeldHead side="SELL" symbol={symbol} meta={META} />
    </ThemeProvider>,
  )
}

afterEach(() => jest.restoreAllMocks())

describe("the held order's head", () => {
  test("the board's 18 where the line fits, and never above it nor under 0.75 of it", () => {
    expect(HEAD_LEAST).toBe(0.75)
    expect(headSize('SELL NIFTY30DEC2626000CE', 328, 1)).toBe(18)
    for (const scale of [1, 1.3, 2]) {
      for (let room = 0; room <= 800; room += 7) {
        const size = headSize('SELL BANKNIFTY30DEC2658000PE', room, scale)
        expect([scale, room, size >= 13.5 && size <= 18]).toEqual([scale, room, true])
      }
    }
  })

  test('a line too long even at 0.75 is drawn at 0.75 and cut in the middle, never at its end', async () => {
    at(1.3)
    // longer than any contract listed today, so it cannot fit the 360 dp sheet at 1.3
    const symbol = 'NIFTYMIDSMALLCAP30DEC2614000CE'
    await draw(symbol)
    expect(sizeOf('tool-held-headline')).toBe(18 * 0.75)
    expect(sizeOf('tool-held-side')).toBe(18 * 0.75)
    const line = screen.getByTestId('tool-held-headline').props
    expect([line.numberOfLines, line.ellipsizeMode]).toEqual([1, 'middle'])
    // the words stay whole in the text; only the drawing is cut
    expect(screen.getByTestId('tool-held-side').props.children).toBe('SELL')
    expect(line.children[1]).toBe(` ${symbol}`)
  })

  test("once laid out, the head's own width sets the size", async () => {
    at(1)
    const symbol = 'BANKNIFTY30DEC2658000PE'
    await draw(symbol)
    // before layout: the sheet's width, the window less its 16 dp padding each side
    expect(sizeOf('tool-held-headline')).toBe(18)
    await fireEvent(screen.getByTestId('tool-held-head'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 250, height: 46 } },
    })
    const size = sizeOf('tool-held-headline')
    expect(sizeOf('tool-held-side')).toBe(size)
    expect(size).toBeLessThan(18)
    expect(size).toBeGreaterThanOrEqual(18 * 0.75)
    expect(`SELL ${symbol}`.length * MONO_EM * size).toBeLessThanOrEqual(250)
  })
})

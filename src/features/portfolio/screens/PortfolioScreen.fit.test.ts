// The size the Portfolio tab reckons for its total P&L (React Native 0.88's layout never reads
// minimumFontScale, so the tab sizes the total itself), in sp (the style's), for the room beside
// More on a 360 dp phone (280 dp: 16 and 8 of padding, More's 44 and the 12 between). The figures
// come from the estimate: 0.602 em a glyph, 3% and 2 dp spare.
import { totalPnlSize } from './PortfolioScreen'

const ROOM = 280
/** Longer than any book's total: it takes the floor and stays one line. */
const EXTREME = '-₹12,34,56,78,90,12,345.60'

describe('totalPnlSize at 360 dp', () => {
  test.each([
    // the figure, font scale, size in sp, drawn in dp
    ['+₹50.00', 1, 30, 30],
    ['-₹12,34,567.89', 1, 30, 30],
    ['-₹1,23,45,678.90', 1, 28.02, 28.02],
    ['+₹1,23,45,67,890.12', 1, 23.6, 23.6],
    [EXTREME, 1, 18, 18],
    ['+₹50.00', 1.3, 30, 39],
    ['-₹12,34,567.89', 1.3, 24.63, 32.02],
    ['-₹1,23,45,678.90', 1.3, 21.56, 28.02],
    ['+₹1,23,45,67,890.12', 1.3, 18.15, 23.6],
    [EXTREME, 1.3, 18, 23.4],
  ] as const)('%s at %s: %s sp, %s dp', (figure, scale, sp, dp) => {
    const size = totalPnlSize(figure, ROOM, scale)
    expect(size).toBeCloseTo(sp, 1)
    expect(size * scale).toBeCloseTo(dp, 1)
  })

  test('never under the floor (18 dp at 1.0), never over 30, at 320, 360 and 412 dp', () => {
    for (const width of [320, 360, 412]) {
      for (const scale of [0.85, 1, 1.3, 2]) {
        for (const figure of ['+₹50.00', '-₹12,34,567.89', '+₹1,23,45,67,890.12', EXTREME]) {
          // beside More, and alone when nothing is open
          for (const room of [width - 80, width - 24]) {
            const size = totalPnlSize(figure, room, scale)
            expect([width, scale, figure, size >= 18 && size <= 30]).toEqual([
              width,
              scale,
              figure,
              true,
            ])
          }
        }
      }
    }
  })
})

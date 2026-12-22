import { contrastRatio } from '~/ui/contrast'
import { resultLook, resultMark } from './ResultView'

// The placed result's look, pinned to the Paper board "Order ticket / Live dark / Placed" (a6UJ)
// and "GTT ticket / Live dark / Placed" (a6V8) in file "OpenAlgo Mobile v3"
// (01MAAQHKM6HBVERCW4HKKQRZE3). The card is the board's canvas with its hairline; the tick is the
// profit colour. The Live light values follow the same tokens on the light look. If the board
// changes, change this too.
describe('the v3 placed result look', () => {
  test('Live dark', () => {
    expect(resultLook('dark')).toEqual({
      canvas: '#040404',
      line: '#1e1e1e',
      text: '#f3f3f3',
      text2: '#ababab',
      profit: '#3ddf7d',
      loss: '#ff5e5e',
    })
  })

  test('Live light', () => {
    expect(resultLook('light')).toEqual({
      canvas: '#f5f5f5',
      line: '#e3e3e3',
      text: '#0f0f0f',
      text2: '#525252',
      profit: '#007a34',
      loss: '#cd1622',
    })
  })
})

// The mark beside "Order placed" follows what became of the order: the board's profit tick while
// it stands, and once the broker rejected it the error mark in the loss colour, as the rejection
// line under it (and the error haptic) say. Never a green tick on a rejected order. Both are outline
// marks on iOS, as the board's ring is (Lucide circle-check, stroke only, a6UM.ae) and as the app's
// error mark is elsewhere; Android's Material names stay.
const TICK = { ios: 'checkmark.circle', android: 'check_circle' }
const ERROR = { ios: 'exclamationmark.circle', android: 'error' }

describe("the placed result's mark follows the outcome", () => {
  test.each([
    ['dark', '#3ddf7d'],
    ['light', '#007a34'],
  ] as const)(
    'Live %s: placed, and any status but rejected, keeps the profit tick',
    (scheme, profit) => {
      for (const status of [null, undefined, 'open', 'trigger pending', 'complete', 'cancelled']) {
        expect(resultMark(scheme, status)).toEqual({ name: TICK, color: profit })
      }
    },
  )

  test.each([
    ['dark', '#ff5e5e'],
    ['light', '#cd1622'],
  ] as const)('Live %s: rejected by the broker shows the error mark in loss', (scheme, loss) => {
    expect(resultMark(scheme, 'rejected')).toEqual({ name: ERROR, color: loss })
  })

  test.each(['light', 'dark'] as const)(
    'Live %s: each mark, and the rejection line, reach 4.5:1 on the card',
    (scheme) => {
      const look = resultLook(scheme)
      for (const status of [null, 'rejected']) {
        expect(contrastRatio(resultMark(scheme, status).color, look.canvas)).toBeGreaterThanOrEqual(
          4.5,
        )
      }
      expect(contrastRatio(look.loss, look.canvas)).toBeGreaterThanOrEqual(4.5)
    },
  )
})

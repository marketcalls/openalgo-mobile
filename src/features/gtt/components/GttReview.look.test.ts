import { gttReviewLook } from './GttReview'

// The GTT review's look, pinned to the Paper board "GTT ticket / Live dark / Review" (a6V3) in file
// "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3). The Live light values follow the same tokens on
// the light look; no light review board exists yet, so the light pins come from the Foundations
// tokens. If the board changes, change this too.
describe('the v3 GTT review look', () => {
  test('Live dark', () => {
    expect(gttReviewLook('dark')).toEqual({
      canvas: '#040404',
      line: '#1e1e1e',
      text: '#f3f3f3',
      text2: '#ababab',
      buy: '#5ea1ff',
      sell: '#fe973b',
    })
  })

  test('Live light', () => {
    expect(gttReviewLook('light')).toEqual({
      canvas: '#f5f5f5',
      line: '#e3e3e3',
      text: '#0f0f0f',
      text2: '#525252',
      buy: '#1957d2',
      sell: '#c14900',
    })
  })
})

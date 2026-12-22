import { basketReviewLook } from './BasketReview'

// The basket review's look, pinned to the v3 palette in file "OpenAlgo Mobile v3"
// (01MAAQHKM6HBVERCW4HKKQRZE3): the summary box follows the order ticket's review board
// "Order ticket / Live dark / Review" (a6UE), with buy and sell from its side colours. No basket
// board exists in the file, so the legging and unclear tones come from the palette's warning.
// If the board changes, change this too.
describe('the v3 basket review look', () => {
  test('Live dark', () => {
    expect(basketReviewLook('dark')).toEqual({
      canvas: '#040404',
      line: '#1e1e1e',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      buy: '#5ea1ff',
      sell: '#fe973b',
      profit: '#3ddf7d',
      loss: '#ff5e5e',
      warning: '#f9c635',
    })
  })

  test('Live light', () => {
    expect(basketReviewLook('light')).toEqual({
      canvas: '#f5f5f5',
      line: '#e3e3e3',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      buy: '#1957d2',
      sell: '#c14900',
      profit: '#007a34',
      loss: '#cd1622',
      warning: '#976200',
    })
  })
})

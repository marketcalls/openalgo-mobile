import { resultLook } from './ResultView'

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

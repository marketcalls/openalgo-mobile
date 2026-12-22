import { gttResultLook } from './GttResultView'

// The placed GTT result's look, pinned to the Paper board "GTT ticket / Live dark / Placed" (a6V8)
// in file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3). The card is the board's canvas with its
// hairline; the tick is the profit colour. The Live light values follow the same tokens on the
// light look. If the board changes, change this too.
describe('the v3 GTT placed result look', () => {
  test('Live dark', () => {
    expect(gttResultLook('dark')).toEqual({
      canvas: '#040404',
      line: '#1e1e1e',
      text: '#f3f3f3',
      profit: '#3ddf7d',
    })
  })

  test('Live light', () => {
    expect(gttResultLook('light')).toEqual({
      canvas: '#f5f5f5',
      line: '#e3e3e3',
      text: '#0f0f0f',
      profit: '#007a34',
    })
  })
})

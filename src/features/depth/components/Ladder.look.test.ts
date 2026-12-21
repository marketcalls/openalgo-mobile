import { ladderLook } from './Ladder'

// The depth ladder's look, pinned to the Paper board "Market depth / Live light" (a6XE, levels
// frame a6XM.r) and "Market depth / Live dark" (a6X1, levels frame a6X4.r) in file "OpenAlgo
// Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3). If the board changes, change this too.
describe('the v3 depth ladder look', () => {
  test('Live dark', () => {
    expect(ladderLook('dark')).toEqual({
      line: '#1e1e1e',
      grid: '#141414',
      text: '#f3f3f3',
      text3: '#828282',
      buy: '#5ea1ff',
      sell: '#fe973b',
      buySoft: '#0e2648',
      sellSoft: '#412308',
    })
  })

  test('Live light', () => {
    expect(ladderLook('light')).toEqual({
      line: '#e3e3e3',
      grid: '#f0f0f0',
      text: '#0f0f0f',
      text3: '#6e6e6e',
      buy: '#1957d2',
      sell: '#c14900',
      buySoft: '#e4efff',
      sellSoft: '#ffe9d5',
    })
  })
})

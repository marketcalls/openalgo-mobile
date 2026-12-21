import { depthLook } from './DepthScreen'

// The depth screen's look, pinned to the Paper boards "Market depth / Live dark" (a6X1, body a6X4,
// footer a6X8) and "Market depth / Live light" (a6XE, body a6XM, footer a6XG) in file "OpenAlgo
// Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3). If the board changes, change this too.
describe('the v3 depth screen look', () => {
  test('Live dark', () => {
    expect(depthLook('dark')).toEqual({
      surface: '#0a0a0a',
      line: '#1e1e1e',
      text: '#f3f3f3',
      text3: '#828282',
      profit: '#3ddf7d',
      loss: '#ff5e5e',
    })
  })

  test('Live light', () => {
    expect(depthLook('light')).toEqual({
      surface: '#ffffff',
      line: '#e3e3e3',
      text: '#0f0f0f',
      text3: '#6e6e6e',
      profit: '#007a34',
      loss: '#cd1622',
    })
  })
})

import { depthPanelLook } from './DepthPanel'

// The depth panel's look, pinned to the Paper board "Market depth / Live light" (a6XE, levels
// frame a6XM.r) and "Market depth / Live dark" (a6X1, levels frame a6X4.r) in file "OpenAlgo
// Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3). If the board changes, change this too.
describe('the v3 depth panel look', () => {
  test('Live dark', () => {
    expect(depthPanelLook('dark')).toEqual({
      switchBg: '#0a0a0a',
      segOn: '#242424',
      segOnBorder: '#3d3d3d',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      buy: '#5ea1ff',
      sell: '#fe973b',
    })
  })

  test('Live light', () => {
    expect(depthPanelLook('light')).toEqual({
      switchBg: '#f6f6f6',
      segOn: '#ffffff',
      segOnBorder: '#e3e3e3',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      buy: '#1957d2',
      sell: '#c14900',
    })
  })
})

import { instrumentLook } from './InstrumentSheet'

// The instrument sheet's own look, pinned to the Paper boards "Instrument sheet / Live light" (a6XO,
// sheet a6XQ.aG) and "Instrument sheet / Live dark" (a6W7, sheet a6WL.aG) in file "OpenAlgo Mobile
// v3" (01MAAQHKM6HBVERCW4HKKQRZE3). If the board changes, change this too.
describe('the v3 instrument sheet look', () => {
  test('Live dark', () => {
    expect(instrumentLook('dark')).toEqual({
      overlay: '#171717',
      line: '#1e1e1e',
      lineStrong: '#3d3d3d',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      profit: '#3ddf7d',
      loss: '#ff5e5e',
      buy: '#5ea1ff',
      sell: '#fe973b',
    })
  })

  test('Live light', () => {
    expect(instrumentLook('light')).toEqual({
      overlay: '#ffffff',
      line: '#e3e3e3',
      lineStrong: '#cacaca',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      profit: '#007a34',
      loss: '#cd1622',
      buy: '#1957d2',
      sell: '#c14900',
    })
  })
})

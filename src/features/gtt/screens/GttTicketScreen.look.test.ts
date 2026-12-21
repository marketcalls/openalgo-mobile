import { gttScreenLook } from './GttTicketScreen'

// The GTT ticket sheet's own look, pinned to the Paper board "GTT ticket / Live dark" (a6UO, sheet
// a6UR.g) and "GTT ticket / Live light" (a6UT, sheet a6UW.g) in file "OpenAlgo Mobile v3"
// (01MAAQHKM6HBVERCW4HKKQRZE3). If the board changes, change this too.
describe('the v3 GTT ticket sheet look', () => {
  test('Live dark', () => {
    expect(gttScreenLook('dark')).toEqual({
      overlay: '#171717',
      lineStrong: '#3d3d3d',
      text: '#f3f3f3',
      text3: '#828282',
    })
  })

  test('Live light', () => {
    expect(gttScreenLook('light')).toEqual({
      overlay: '#ffffff',
      lineStrong: '#cacaca',
      text: '#0f0f0f',
      text3: '#6e6e6e',
    })
  })
})

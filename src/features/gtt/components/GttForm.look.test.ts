import { contrastRatio } from '~/ui/contrast'
import { segmentedLook } from '~/ui/Segmented'
import { gttTicketLook } from './GttForm'

// The GTT ticket's look, pinned to the Paper board "GTT ticket / Live dark" and "/ Live light"
// (file "OpenAlgo Mobile v3", boards a6UO and a6UT). If the board changes, change both.
describe('the v3 GTT ticket look', () => {
  test('Live dark', () => {
    expect(gttTicketLook('dark')).toEqual({
      canvas: '#040404',
      overlay: '#171717',
      surface: '#0a0a0a',
      raised: '#131313',
      track: '#0a0a0a',
      line: '#1e1e1e',
      lineStrong: '#3d3d3d',
      edge: '#636363',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      ink: '#f3f3f3',
      onInk: '#0a0a0a',
      buy: '#5ea1ff',
      sell: '#fe973b',
      onFill: '#0a0a0a',
      loss: '#ff5e5e',
    })
  })

  test('Live light', () => {
    expect(gttTicketLook('light')).toEqual({
      canvas: '#f5f5f5',
      overlay: '#ffffff',
      surface: '#ffffff',
      raised: '#f6f6f6',
      track: '#f6f6f6',
      line: '#e3e3e3',
      lineStrong: '#cacaca',
      edge: '#808080',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      ink: '#0f0f0f',
      onInk: '#fcfcfc',
      buy: '#1957d2',
      sell: '#c14900',
      onFill: '#ffffff',
      loss: '#cd1622',
    })
  })
})

// The type choice: the chosen one in the shared segmented look (src/ui/Segmented), the other bare
// on the track. The board's lifted segment read 1.08:1 (light) and 1.28:1 (dark) on its track.
describe("the GTT ticket's type choice", () => {
  test.each(['light', 'dark'] as const)(
    'Live %s: the chosen edge reaches 3:1 on the track, the chosen word 4.5:1 on its fill, the other 4.5:1 on the track',
    (scheme) => {
      const v = gttTicketLook(scheme)
      const { chosen, other } = segmentedLook(scheme)
      expect(contrastRatio(chosen.edge, v.track)).toBeGreaterThanOrEqual(3)
      expect(contrastRatio(chosen.text, chosen.fill)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(other.text, v.track)).toBeGreaterThanOrEqual(4.5)
      expect(chosen.weight).toBe('600')
    },
  )
})

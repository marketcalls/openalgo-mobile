import { contrastRatio } from '~/ui/contrast'
import { segmentedLook } from '~/ui/Segmented'
import { depthPanelLook } from './DepthPanel'

// The depth panel's look, pinned to the Paper board "Market depth / Live light" (a6XE, levels
// frame a6XM.r) and "Market depth / Live dark" (a6X1, levels frame a6X4.r) in file "OpenAlgo
// Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3). If the board changes, change this too.
describe('the v3 depth panel look', () => {
  test('Live dark', () => {
    expect(depthPanelLook('dark')).toEqual({
      switchBg: '#0a0a0a',
      text2: '#ababab',
      text3: '#828282',
      buy: '#5ea1ff',
      sell: '#fe973b',
    })
  })

  test('Live light', () => {
    expect(depthPanelLook('light')).toEqual({
      switchBg: '#f6f6f6',
      text2: '#525252',
      text3: '#6e6e6e',
      buy: '#1957d2',
      sell: '#c14900',
    })
  })
})

// The level switch: the chosen level in the shared segmented look (src/ui/Segmented), the others
// bare on the track. The board's lifted segment read 1.08:1 (light) and 1.28:1 (dark) on its track.
describe("the depth panel's level switch", () => {
  test.each(['light', 'dark'] as const)(
    'Live %s: the chosen edge reaches 3:1 on the track, the chosen level 4.5:1 on its fill, the others 4.5:1 on the track',
    (scheme) => {
      const look = depthPanelLook(scheme)
      const { chosen, other } = segmentedLook(scheme)
      expect(contrastRatio(chosen.edge, look.switchBg)).toBeGreaterThanOrEqual(3)
      expect(contrastRatio(chosen.text, chosen.fill)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(other.text, look.switchBg)).toBeGreaterThanOrEqual(4.5)
      expect(chosen.weight).toBe('600')
    },
  )
})

import { contrastRatio } from '~/ui/contrast'
import { segmentedLook } from '~/ui/Segmented'
import { ticketFormLook } from './TicketForm'

// The ticket form's look, pinned to the Paper board "Order ticket / Live light" and "/ Live dark"
// (file "OpenAlgo Mobile v3", boards a6U4 and a6TZ). If the board changes, change both.
describe('the v3 ticket form look', () => {
  test('Live dark', () => {
    expect(ticketFormLook('dark')).toEqual({
      canvas: '#040404',
      raised: '#131313',
      edge: '#636363',
      line: '#1e1e1e',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      buy: '#5ea1ff',
      sell: '#fe973b',
      onFill: '#0a0a0a',
      loss: '#ff5e5e',
    })
  })

  test('Live light', () => {
    expect(ticketFormLook('light')).toEqual({
      canvas: '#f5f5f5',
      raised: '#f6f6f6',
      edge: '#808080',
      line: '#e3e3e3',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      buy: '#1957d2',
      sell: '#c14900',
      onFill: '#ffffff',
      loss: '#cd1622',
    })
  })
})

// The product and type choices: the chosen one in the shared segmented look (src/ui/Segmented),
// the others bare on the ticket's raised track. At v0.5.1 the chosen one was filled and bold; the
// board's white lift on the raised grey read 1.08:1.
describe("the ticket's product and type choices", () => {
  test.each(['light', 'dark'] as const)(
    'Live %s: the chosen edge reaches 3:1 on the track, the chosen word 4.5:1 on its fill, the others 4.5:1 on the track',
    (scheme) => {
      const v = ticketFormLook(scheme)
      const { chosen, other } = segmentedLook(scheme)
      expect(contrastRatio(chosen.edge, v.raised)).toBeGreaterThanOrEqual(3)
      expect(contrastRatio(chosen.text, chosen.fill)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(other.text, v.raised)).toBeGreaterThanOrEqual(4.5)
      expect(chosen.weight).toBe('600')
    },
  )
})

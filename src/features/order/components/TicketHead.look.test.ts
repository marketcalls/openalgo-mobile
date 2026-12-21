import { ticketHeadLook } from './TicketHead'

// The ticket head's look, pinned to the Paper board "Order ticket / Live light" and "/ Live dark"
// (file "OpenAlgo Mobile v3", boards a6U4 and a6TZ; the head is layer a6U2.j, its rule a6U2.g).
// If the board changes, change this too.
describe('the v3 ticket head look', () => {
  test('Live dark', () => {
    expect(ticketHeadLook('dark')).toEqual({
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      buy: '#5ea1ff',
      sell: '#fe973b',
    })
  })

  test('Live light', () => {
    expect(ticketHeadLook('light')).toEqual({
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      buy: '#1957d2',
      sell: '#c14900',
    })
  })
})

import { ticketFormLook } from './TicketForm'

// The ticket form's look, pinned to the Paper board "Order ticket / Live light" and "/ Live dark"
// (file "OpenAlgo Mobile v3", boards a6U4 and a6TZ). If the board changes, change both.
describe('the v3 ticket form look', () => {
  test('Live dark', () => {
    expect(ticketFormLook('dark')).toEqual({
      canvas: '#040404',
      surface: '#0a0a0a',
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
      surface: '#ffffff',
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

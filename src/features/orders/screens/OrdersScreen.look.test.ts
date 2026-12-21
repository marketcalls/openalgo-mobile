import { contrastRatio } from '~/ui/contrast'
import { tokens } from '~/ui/v3-tokens'
import { ordersLook } from './OrdersScreen'

describe('the Orders tab stays readable', () => {
  test.each(['light', 'dark'] as const)(
    "Live %s: the tabs' labels, current and not, reach 4.5:1 on the body",
    (scheme) => {
      const look = ordersLook(scheme)
      for (const ink of [look.text, look.text2]) {
        expect(contrastRatio(ink, look.surface)).toBeGreaterThanOrEqual(4.5)
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: a chip's word and every count (Buy blue, Sell orange) reach 4.5:1 on its raised ground",
    (scheme) => {
      const look = ordersLook(scheme)
      for (const ink of [look.text2, look.text, look.buy, look.sell]) {
        expect(contrastRatio(ink, look.raised)).toBeGreaterThanOrEqual(4.5)
      }
    },
  )
})

// The Orders tab's look, pinned to the Paper boards "Orders / Live dark" (a6ON; body a6OO.f, tabs
// a6OR, statistics a6OS) and "Orders / Live light" (a6OW; body a6OX.f, tabs a6P2, statistics a6P1)
// in file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3), with the Tabs (Ca1J) and BookStats
// (CaEF) components. If the board changes, change this too.
describe('the v3 Orders tab look', () => {
  test('Live dark', () => {
    expect(ordersLook('dark')).toEqual({
      surface: '#0a0a0a',
      raised: '#131313',
      line: '#1e1e1e',
      accent: '#f94ad3',
      text: '#f3f3f3',
      text2: '#ababab',
      buy: '#5ea1ff',
      sell: '#fe973b',
    })
  })

  test('Live light', () => {
    expect(ordersLook('light')).toEqual({
      surface: '#ffffff',
      raised: '#f6f6f6',
      line: '#e3e3e3',
      accent: '#c003a0',
      text: '#0f0f0f',
      text2: '#525252',
      buy: '#1957d2',
      sell: '#c14900',
    })
  })

  test.each(['light', 'dark'] as const)(
    "Live %s: each colour is the v3 palette's role of the same name",
    (scheme) => {
      const look = ordersLook(scheme)
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
    },
  )
})

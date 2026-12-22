import { contrastRatio } from '~/ui/contrast'
import { tokens } from '~/ui/v3-tokens'
import { halfGround, strikeRowLook } from '../components/StrikeRow'
import { optionChainScreenLook } from './OptionChainScreen'

describe('the chain screen stays readable', () => {
  test.each(['light', 'dark'] as const)(
    'Live %s: the footer line and the refresh line reach 4.5:1 on their canvas',
    (scheme) => {
      const look = optionChainScreenLook(scheme)
      for (const ink of [look.text2, look.warning]) {
        expect(contrastRatio(ink, look.canvas)).toBeGreaterThanOrEqual(4.5)
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: Back to ATM's word reaches 4.5:1 on its ink fill",
    (scheme) => {
      const look = optionChainScreenLook(scheme)
      expect(contrastRatio(look.onInk, look.ink)).toBeGreaterThanOrEqual(4.5)
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: the ink fill stands 3:1 off every ground of the ladder under it, as a control must',
    (scheme) => {
      const look = optionChainScreenLook(scheme)
      const roles = tokens.roles[scheme]
      // the row's surface, the raised ground, and the in-the-money halves' warm fill
      for (const ground of [look.surface, roles.raised, halfGround(true, strikeRowLook(scheme))]) {
        expect(contrastRatio(look.ink, ground)).toBeGreaterThanOrEqual(3)
      }
    },
  )

  // The empty and error states are the app's EmptyState, ErrorState and Button: their words are
  // the palette's foreground on this screen's surface.
  test.each(['light', 'dark'] as const)(
    "Live %s: the screen's ground is the palette's background, so the empty and error states read on it",
    (scheme) => {
      const look = optionChainScreenLook(scheme)
      expect(look.surface).toBe(tokens[scheme].background)
      expect(contrastRatio(tokens[scheme].foreground, look.surface)).toBeGreaterThanOrEqual(4.5)
    },
  )
})

// The chain screen's look, pinned to the Paper boards "Option chain / Live dark" (a6Y3; screen
// a6Y4, body a6Y6, footer line a6Y6.T) and "Option chain / Live light" (a6Y8; screen a6Y9, body
// a6YB, footer line a6YB.T) in file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3), with the
// ToolFrame component's failed status line (CaEW) for the refresh line and the Button component's
// primary (CaS) for Back to ATM, which no board draws. If the boards change, change this too.
describe('the v3 chain screen look', () => {
  test('Live dark', () => {
    expect(optionChainScreenLook('dark')).toEqual({
      canvas: '#040404',
      surface: '#0a0a0a',
      line: '#1e1e1e',
      text2: '#ababab',
      warning: '#f9c635',
      ink: '#f3f3f3',
      onInk: '#0a0a0a',
    })
  })

  test('Live light', () => {
    expect(optionChainScreenLook('light')).toEqual({
      canvas: '#f5f5f5',
      surface: '#ffffff',
      line: '#e3e3e3',
      text2: '#525252',
      warning: '#976200',
      ink: '#0f0f0f',
      onInk: '#fcfcfc',
    })
  })

  test.each(['light', 'dark'] as const)(
    "Live %s: each colour is the v3 palette's role of the same name",
    (scheme) => {
      const look = optionChainScreenLook(scheme)
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
    },
  )
})

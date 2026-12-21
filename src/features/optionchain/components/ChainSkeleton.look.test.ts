import { tokens } from '~/ui/v3-tokens'
import { chainSkeletonLook } from './ChainSkeleton'

// The chain skeleton draws no words (its "Loading" is for a screen reader only), so no text
// contrast applies: what it must keep is the Skeleton component's pairing, a raised block on the
// surface ground, with the ladder's grid rule under each row.
describe('the chain skeleton keeps the Skeleton pairing', () => {
  test.each(['light', 'dark'] as const)('Live %s', (scheme) => {
    const look = chainSkeletonLook(scheme)
    const roles = tokens.roles[scheme]
    // the ladder's ground is the screen's (OptionChainScreen sets the palette's background)
    expect(look.surface).toBe(tokens[scheme].background)
    // a block on a surface ground is raised, never the ground itself
    expect(look.raised).toBe(roles.raised)
    expect(look.raised).not.toBe(look.surface)
    // the rule is the board's grid, not the header's line
    expect(look.grid).toBe(roles.grid)
  })
})

// The chain skeleton's look, pinned to the ladder of the Paper boards "Option chain / Live light"
// (a6Y8; body a6YB, ladder rows a6YB.J) and "Option chain / Live dark" (a6Y3; body a6Y6, ladder
// rows a6Y6.J), with the Skeleton component's tone on a surface ground (Ca10; Live light aAE, Live
// dark aAC), in file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3). No board draws the chain
// while it loads. If the boards change, change this too.
describe('the v3 chain skeleton look', () => {
  test('Live dark', () => {
    expect(chainSkeletonLook('dark')).toEqual({
      surface: '#0a0a0a',
      raised: '#131313',
      grid: '#141414',
    })
  })

  test('Live light', () => {
    expect(chainSkeletonLook('light')).toEqual({
      surface: '#ffffff',
      raised: '#f6f6f6',
      grid: '#f0f0f0',
    })
  })

  test.each(['light', 'dark'] as const)(
    "Live %s: each colour is the v3 palette's role of the same name",
    (scheme) => {
      const look = chainSkeletonLook(scheme)
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
    },
  )
})

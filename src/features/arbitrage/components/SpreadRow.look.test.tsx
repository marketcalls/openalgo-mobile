import { render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { usePrefs } from '~/core/config/prefs'
import type { SpreadRow } from '~/market/arbitrage/spread'
import type { ArbPair } from '~/market/arbitrage/universe'
import { contrastRatio } from '~/ui/contrast'
import { ThemeProvider } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import {
  freshInks,
  pctInk,
  rowColumns,
  rowId,
  SpreadRowView,
  sideInk,
  spreadRowLook,
  staleInks,
} from './SpreadRow'

const SCHEMES = ['light', 'dark'] as const

/** `top` at `alpha` laid over `under`, both #rrggbb: what a faded layer shows. */
const blend = (top: string, alpha: number, under: string) => {
  const at = (hex: string, i: number) => Number.parseInt(hex.slice(i, i + 2), 16)
  const mix = (i: number) =>
    Math.round(at(top, i) * alpha + at(under, i) * (1 - alpha))
      .toString(16)
      .padStart(2, '0')
  return `#${mix(1)}${mix(3)}${mix(5)}`
}

const PAIR: ArbPair = {
  id: 'NFO:NIFTY:near-next',
  underlying: 'NIFTY',
  exchange: 'NFO',
  type: 'near-next',
  near: {
    symbol: 'NIFTY30DEC26FUT',
    exchange: 'NFO',
    expiry: '30-DEC-26',
    lotsize: 75,
    tick_size: 0.1,
  },
  far: {
    symbol: 'NIFTY27JAN27FUT',
    exchange: 'NFO',
    expiry: '27-JAN-27',
    lotsize: 75,
    tick_size: 0.1,
  },
}
const ID = rowId(PAIR)

const row = (patch: Partial<SpreadRow> = {}): SpreadRow => ({
  pair: PAIR,
  nearMid: 24117.3,
  farMid: 24284.6,
  bestCredit: 167.3,
  direction: 'SHORT_SPREAD',
  spreadPct: 0.69,
  fresh: true,
  liquid: true,
  hasData: true,
  ...patch,
})

type Node = { props: { style?: unknown }; children?: unknown[] }
const flat = (node: Node) => StyleSheet.flatten(node.props.style as never) ?? {}

async function show(theme: 'light' | 'dark', r: SpreadRow) {
  usePrefs.setState({ theme })
  await render(
    <ThemeProvider>
      <SpreadRowView row={r} pending={false} columns={rowColumns(412, 1)} onPress={() => {}} />
    </ThemeProvider>,
  )
  return {
    row: flat(screen.getByTestId(`arb-row-${ID}`)),
    mark: flat(screen.getByTestId(`arb-row-fresh-${ID}`)),
    name: flat(screen.getByText('NIFTY')),
    sub: flat(screen.getByText('NFO · DEC→JAN')),
    // the near leg's mid (its letter and a space are the text before it)
    mid: flat(screen.getByTestId(`arb-row-near-${ID}`)),
    letterB: flat(screen.getByText('B')),
    letterS: flat(screen.getByText('S')),
    pct: flat(screen.getByTestId(`arb-row-pct-${ID}`)),
    net: flat(screen.getByTestId(`arb-row-net-${ID}`)),
  }
}

/** Every style under the row, the row's own included. */
function stylesUnder(id: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = []
  const walk = (n: unknown) => {
    if (typeof n !== 'object' || n === null) return
    const node = n as Node
    out.push(flat(node) as Record<string, unknown>)
    for (const c of node.children ?? []) walk(c)
  }
  walk(screen.getByTestId(id))
  return out
}

describe('the spread row stays readable', () => {
  test.each(SCHEMES)(
    'Live %s: every word and figure of a live and a stale row reaches 4.5:1 on the row',
    (scheme) => {
      const look = spreadRowLook(scheme)
      for (const ink of [freshInks(look), staleInks(look)]) {
        const all = [
          ...Object.entries(ink),
          ['B', sideInk('B', look)],
          ['S', sideInk('S', look)],
          ['up', pctInk(1, look, ink)],
          ['down', pctInk(-1, look, ink)],
          ['flat', pctInk(0, look, ink)],
        ]
        for (const [role, hex] of all) {
          expect([role, contrastRatio(hex as string, look.surface) >= 4.5]).toEqual([role, true])
        }
      }
    },
  )

  test.each(SCHEMES)(
    'Live %s: the marks (the live dot, the stale ring) reach 3:1 on the row and on the header canvas under the legend',
    (scheme) => {
      const look = spreadRowLook(scheme)
      for (const ground of [look.surface, tokens.roles[scheme].canvas]) {
        expect(contrastRatio(look.profit, ground)).toBeGreaterThanOrEqual(3)
        expect(contrastRatio(look.text3, ground)).toBeGreaterThanOrEqual(3)
      }
    },
  )

  test.each(SCHEMES)(
    'Live %s: a stale row recedes through quieter colours at full strength, not a fade',
    async (scheme) => {
      const look = spreadRowLook(scheme)
      const fresh = freshInks(look)
      const stale = staleInks(look)
      expect(stale).toEqual({ ...fresh, mid: look.text3 })
      expect(contrastRatio(stale.mid, look.surface)).toBeLessThan(
        contrastRatio(fresh.mid, look.surface),
      )
      // every ink is a solid #rrggbb: nothing here is drawn at part strength
      for (const hex of Object.values(stale)) expect(hex).toMatch(/^#[0-9a-f]{6}$/)

      const drawn = await show(scheme, row({ fresh: false }))
      const under = stylesUnder(`arb-row-${ID}`)
      // the walk reaches every zone, line, mark and text under the row
      expect(under.length).toBeGreaterThanOrEqual(14)
      for (const style of under) expect(style.opacity).toBeUndefined()
      expect(drawn.mid.color).toBe(look.text3)
      // the side letters and the spread % keep their colours; the ring is the stale mark
      expect(drawn.letterB.color).toBe(look.buy)
      expect(drawn.letterS.color).toBe(look.sell)
      expect(drawn.pct.color).toBe(look.profit)
      expect(drawn.mark).toMatchObject({ borderWidth: 1.5, borderColor: look.text3 })
      expect(drawn.mark.backgroundColor).toBeUndefined()
    },
  )

  test("the board's 60% stale legs and spread would fall under 4.5:1", () => {
    const light = spreadRowLook('light')
    const dark = spreadRowLook('dark')
    const faded = (hex: string, look: typeof light) =>
      contrastRatio(blend(hex, 0.6, look.surface), look.surface)
    for (const hex of [light.text2, light.text3, light.sell, light.profit, light.buy]) {
      expect(faded(hex, light)).toBeLessThan(4.5)
    }
    for (const hex of [dark.text2, dark.text3, dark.loss]) {
      expect(faded(hex, dark)).toBeLessThan(4.5)
    }
  })

  test.each(SCHEMES)('Live %s: the row is a 44 dp target at the least', async (scheme) => {
    const { row: r } = await show(scheme, row())
    expect(r.minHeight).toBeGreaterThanOrEqual(44)
  })
})

describe('the spread row draws the board', () => {
  test.each(SCHEMES)('Live %s: a live row', async (scheme) => {
    const look = spreadRowLook(scheme)
    const d = await show(scheme, row())
    expect(d.row).toMatchObject({
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 60,
      paddingHorizontal: 16,
      borderBottomWidth: 1,
      borderBottomColor: look.grid,
      backgroundColor: look.surface,
    })
    expect(d.mark).toMatchObject({ width: 8, height: 8, backgroundColor: look.profit })
    expect(d.name).toMatchObject({
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '600',
      color: look.text,
    })
    expect(d.sub).toMatchObject({ fontSize: 12, lineHeight: 16, color: look.text3 })
    expect(d.mid).toMatchObject({ fontSize: 12, lineHeight: 18, color: look.text2 })
    // the side's letter and a space, on the mid's line in its size
    expect(screen.getByText('B').props.children).toBe('B ')
    for (const [letter, hex] of [
      [d.letterB, look.buy],
      [d.letterS, look.sell],
    ] as const) {
      expect(letter).toMatchObject({ fontSize: 12, lineHeight: 18, fontWeight: '600', color: hex })
    }
    expect(d.pct).toMatchObject({
      fontSize: 16,
      lineHeight: 22,
      fontWeight: '600',
      color: look.profit,
    })
    expect(d.net).toMatchObject({ fontSize: 12, lineHeight: 16, color: look.text3 })
    // every word and figure in the one mono face
    const faces = [d.name, d.sub, d.mid, d.letterB, d.pct, d.net].map((s) => s.fontFamily)
    expect(new Set(faces).size).toBe(1)
    expect(faces[0]).toBeTruthy()
  })
})

// The spread row's look, pinned to a spread row of the component ArbitrageBody (CaEV) on the Paper
// boards "Arbitrage / Live light" (a6YS; body a6YV, rows a6YV.D, live "NIFTY NFO · DEC→FEB" and
// stale "CRUDEOIL MCX · JAN→FEB") and "Arbitrage / Live dark" (a6YN; the same layers under a6YQ),
// with the Skeleton component's tone on a surface ground (Ca10), in file "OpenAlgo Mobile v3"
// (01MAAQHKM6HBVERCW4HKKQRZE3). If the board changes, change this too.
describe('the v3 spread row look', () => {
  test('Live dark', () => {
    expect(spreadRowLook('dark')).toEqual({
      surface: '#0a0a0a',
      raised: '#131313',
      grid: '#141414',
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
    expect(spreadRowLook('light')).toEqual({
      surface: '#ffffff',
      raised: '#f6f6f6',
      grid: '#f0f0f0',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      profit: '#007a34',
      loss: '#cd1622',
      buy: '#1957d2',
      sell: '#c14900',
    })
  })

  test.each(SCHEMES)("Live %s: each colour is the v3 palette's role of the same name", (scheme) => {
    const look = spreadRowLook(scheme)
    const roles: Record<string, string> = tokens.roles[scheme]
    for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
  })

  test.each(SCHEMES)(
    "Live %s: a live row's inks are the board's; the spread % takes its sign's colour, the letters their side's",
    (scheme) => {
      const look = spreadRowLook(scheme)
      const ink = freshInks(look)
      expect(ink).toEqual({
        name: look.text,
        sub: look.text3,
        mid: look.text2,
        net: look.text3,
        flat: look.text3,
      })
      expect(pctInk(0.5, look, ink)).toBe(look.profit)
      expect(pctInk(-0.5, look, ink)).toBe(look.loss)
      expect(pctInk(0, look, ink)).toBe(look.text3)
      expect(pctInk(undefined, look, ink)).toBe(look.text3)
      expect(sideInk('B', look)).toBe(look.buy)
      expect(sideInk('S', look)).toBe(look.sell)
    },
  )
})

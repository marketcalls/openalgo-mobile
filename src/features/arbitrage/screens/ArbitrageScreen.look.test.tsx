import { render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { usePrefs } from '~/core/config/prefs'
import { toneColors } from '~/ui/Badge'
import { contrastRatio } from '~/ui/contrast'
import { buildTheme, ThemeProvider } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import { spreadRowLook } from '../components/SpreadRow'
import {
  ArbHeaderRow,
  type ArbitrageScreenLook,
  ArbSkeleton,
  arbitrageScreenLook,
  DOWNLOADING,
  HeaderTag,
  type HeaderTone,
  Legend,
  ModePlate,
  modePlate,
  type RETRY_SLOP,
  refreshInk,
  SnapshotBanner,
  tagColours,
} from './ArbitrageScreen'

jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn(), push: jest.fn() }) }))
// The icon's tint and size come through to the host View, so the icons' colours can be read.
jest.mock('expo-symbols', () => {
  const { createElement } = require('react')
  const { View } = require('react-native')
  return {
    SymbolView: (p: { testID?: string; tintColor?: string; size?: number }) =>
      createElement(View, { testID: p.testID, tintColor: p.tintColor, size: p.size }),
  }
})

const SCHEMES = ['light', 'dark'] as const
const TONES: readonly HeaderTone[] = ['neutral', 'warning', 'loss']
const BANNER_TEXT = "Couldn't read the prices."

type Node = { props: Record<string, unknown>; children?: unknown[] }
const flat = (id: string) =>
  (StyleSheet.flatten(screen.getByTestId(id).props.style as never) ?? {}) as Record<string, unknown>
const flatOf = (n: Node) =>
  (StyleSheet.flatten(n.props.style as never) ?? {}) as Record<string, unknown>
/** An icon's tint and size (decorative, so hidden from a screen reader). */
const symbol = (testID: string) => {
  const { tintColor, size } = screen.getByTestId(testID, { includeHiddenElements: true }).props
  return { tintColor, size }
}

/** Every style under `id`, its own included. */
function stylesUnder(id: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = []
  const walk = (n: unknown) => {
    if (typeof n !== 'object' || n === null) return
    const node = n as Node
    out.push(flatOf(node))
    for (const c of node.children ?? []) walk(c)
  }
  walk(screen.getByTestId(id))
  return out
}

async function draw(theme: 'light' | 'dark', onRetry: () => void = () => {}) {
  usePrefs.setState({ theme })
  const look = arbitrageScreenLook(theme)
  await render(
    <ThemeProvider>
      <ModePlate mode="live" look={look} testID="t-live" />
      <ModePlate mode="analyze" look={look} testID="t-analyze" />
      <HeaderTag testID="t-neutral" label="Feed: live" tone="neutral" look={look} />
      <HeaderTag testID="t-warning" label="Not encrypted" tone="warning" look={look} />
      <HeaderTag testID="t-loss" label="Broker logged out" tone="loss" look={look} />
      <Legend look={look} />
      <SnapshotBanner testID="t-banner" text={BANNER_TEXT} look={look} onRetry={onRetry} />
      <ArbSkeleton slow look={look} />
    </ThemeProvider>,
  )
  return look
}

describe('the scanner screen stays readable', () => {
  test.each(SCHEMES)(
    "Live %s: the title, the status line's words and the legend's reach 4.5:1 on the header's canvas",
    (scheme) => {
      const look = arbitrageScreenLook(scheme)
      for (const [role, ink] of [
        ['title', look.text],
        ['status and legend', look.text2],
      ]) {
        expect([role, contrastRatio(ink as string, look.canvas) >= 4.5]).toEqual([role, true])
      }
    },
  )

  test.each(SCHEMES)(
    "Live %s: each tag's word reaches 4.5:1 on its own plate, and so does each mode plate's",
    (scheme) => {
      const look = arbitrageScreenLook(scheme)
      for (const tone of TONES) {
        const k = tagColours(tone, look)
        expect([tone, contrastRatio(k.ink, k.plate) >= 4.5]).toEqual([tone, true])
      }
      for (const mode of ['live', 'analyze'] as const) {
        const m = modePlate(mode, look)
        expect([mode, contrastRatio(m.ink, m.plate) >= 4.5]).toEqual([mode, true])
      }
    },
  )

  test("Live light's soft warning tag would read under 4.5:1, so it takes the solid form; Live dark's soft one reads", () => {
    const light = arbitrageScreenLook('light')
    const dark = arbitrageScreenLook('dark')
    expect(contrastRatio(light.warning, light.warningSoft)).toBeLessThan(4.5)
    expect(light.warningTag).toBe('solid')
    expect(contrastRatio(dark.warning, dark.warningSoft)).toBeGreaterThanOrEqual(4.5)
    expect(dark.warningTag).toBe('soft')
  })

  test.each(SCHEMES)(
    "Live %s: the banner's words and Retry reach 4.5:1 on its raised ground; the closed and downloading lines on the surface",
    (scheme) => {
      const look = arbitrageScreenLook(scheme)
      expect(contrastRatio(look.text, look.raised)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(look.text2, look.surface)).toBeGreaterThanOrEqual(4.5)
    },
  )

  // the figures, so a change to the danger tone shows here: 5.62:1 in Live light, 6.61:1 in Live
  // dark (as the chart's and the option chain's LIVE plates, e9100a4)
  test.each([
    ['light', 5.62],
    ['dark', 6.61],
  ] as const)('Live %s: the LIVE word on its red plate reads %s:1', (scheme, ratio) => {
    const m = modePlate('live', arbitrageScreenLook(scheme))
    expect(contrastRatio(m.ink, m.plate)).toBeCloseTo(ratio, 2)
  })

  // Review 2026-12-22: Refresh live in text 2 beside Refresh held in text 3 read 1.53:1 (light) and
  // 1.67:1 (dark) apart, so whether it would refresh was hard to tell. Live is the text colour now,
  // 3:1 or more from the held glyph; the held one still reads 4.5:1 on the canvas behind it.
  test.each(SCHEMES)(
    'Live %s: Refresh live and Refresh held read clearly apart, and the held glyph still reads 4.5:1 on the canvas',
    (scheme) => {
      const look = arbitrageScreenLook(scheme)
      const live = refreshInk(true, look)
      const held = refreshInk(false, look)
      expect(contrastRatio(live, held)).toBeGreaterThanOrEqual(3)
      expect(contrastRatio(held, look.canvas)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(live, look.canvas)).toBeGreaterThanOrEqual(4.5)
    },
  )

  test.each(SCHEMES)(
    "Live %s: the glyphs reach 3:1 on what is behind them: Back and Refresh (live or held) on the canvas, the banner's glyph and rule on its ground",
    (scheme) => {
      const look = arbitrageScreenLook(scheme)
      for (const ink of [look.text, refreshInk(true, look), refreshInk(false, look)]) {
        expect([ink, contrastRatio(ink, look.canvas) >= 3]).toEqual([ink, true])
      }
      expect(contrastRatio(look.warning, look.raised)).toBeGreaterThanOrEqual(3)
      // the legend's marks are the rows' own, on the header's canvas
      const row = spreadRowLook(scheme)
      expect(contrastRatio(row.profit, look.canvas)).toBeGreaterThanOrEqual(3)
      expect(contrastRatio(row.text3, look.canvas)).toBeGreaterThanOrEqual(3)
    },
  )

  test.each(SCHEMES)(
    'Live %s: nothing the screen draws is faded: every look is a solid colour, every layer full strength',
    async (scheme) => {
      const look = await draw(scheme)
      for (const [role, hex] of Object.entries(look)) {
        if (role === 'warningTag') continue
        expect([role, hex]).toEqual([role, expect.stringMatching(/^#[0-9a-f]{6}$/)])
      }
      const under = [
        't-live-plate',
        't-analyze-plate',
        't-neutral',
        't-warning',
        't-loss',
        'arb-legend',
        't-banner',
        'arb-skeleton',
      ].flatMap(stylesUnder)
      expect(under.length).toBeGreaterThan(40)
      for (const s of under) expect(s.opacity ?? 1).toBe(1)
    },
  )

  test('Retry is a 44 dp target: its 36 dp box, 44 wide, and 4 dp of slop above and below', async () => {
    const onRetry = jest.fn()
    await draw('dark', onRetry)
    const box = flat('t-banner-retry')
    expect(box.minHeight as number).toBeGreaterThanOrEqual(36)
    expect(box.minWidth as number).toBeGreaterThanOrEqual(44)
    const slop = screen.getByTestId('t-banner-retry').props.hitSlop as typeof RETRY_SLOP
    expect((box.minHeight as number) + slop.top + slop.bottom).toBeGreaterThanOrEqual(44)
    expect(screen.getByTestId('t-banner-retry').props.accessibilityRole).toBe('button')
  })

  test('the plates and tags grow with the OS font rather than clip: at least 20 dp high, never exactly', async () => {
    await draw('dark')
    for (const id of ['t-live-plate', 't-neutral', 't-warning', 't-loss']) {
      expect([id, flat(id).minHeight, flat(id).height]).toEqual([id, 20, undefined])
    }
  })
})

describe('the scanner screen draws the board', () => {
  test.each(SCHEMES)(
    'Live %s: the mode plate: LIVE red (the loss fill, its word on-fill), ANALYZE in the accent on its soft plate inside a dashed edge',
    async (scheme) => {
      const look = await draw(scheme)
      expect(flat('t-live-plate')).toMatchObject({
        minHeight: 20,
        paddingHorizontal: 6,
        borderRadius: 4,
        borderWidth: 1,
        backgroundColor: look.loss,
        borderColor: look.loss,
        borderStyle: 'solid',
      })
      expect(flat('t-live')).toMatchObject({
        fontSize: 12,
        lineHeight: 16,
        fontWeight: '500',
        letterSpacing: 0.72,
        color: look.onFill,
      })
      expect(screen.getByTestId('t-live').props.children).toBe('LIVE')
      expect(flat('t-analyze-plate')).toMatchObject({
        backgroundColor: look.accentSoft,
        borderColor: look.accent,
        borderStyle: 'dashed',
      })
      expect(flat('t-analyze')).toMatchObject({ color: look.accent })
      expect(screen.getByTestId('t-analyze').props.children).toBe('ANALYZE')
      // the plate's word in the mono face, the tags' in the sans
      expect(flat('t-live').fontFamily).toBeTruthy()
    },
  )

  test.each(SCHEMES)(
    'Live %s: Refresh is drawn in the text colour while it can refresh, and recedes to text 3 while there is nothing to refresh yet',
    async (scheme) => {
      usePrefs.setState({ theme: scheme })
      const look = arbitrageScreenLook(scheme)
      const row = (ready: boolean) => (
        <ThemeProvider>
          <ArbHeaderRow
            look={look}
            mode="live"
            feed="live"
            ready={ready}
            onBack={() => {}}
            onRefresh={() => {}}
          />
        </ThemeProvider>
      )
      await render(row(true))
      expect(symbol('arb-refresh-icon')).toEqual({ tintColor: look.text, size: 18 })
      expect(symbol('arb-back-icon')).toEqual({ tintColor: look.text, size: 22 })
      await render(row(false))
      expect(symbol('arb-refresh-icon')).toEqual({ tintColor: look.text3, size: 18 })
    },
  )

  test.each(SCHEMES)(
    'Live %s: the tags: 20 high, 6 at the sides, radius 4, the word 12 (500) on a 16 dp line in words',
    async (scheme) => {
      const look = await draw(scheme)
      for (const tone of TONES) {
        const id = `t-${tone}`
        const k = tagColours(tone, look)
        expect(flat(id)).toMatchObject({
          minHeight: 20,
          paddingHorizontal: 6,
          borderRadius: 4,
          borderWidth: 1,
          borderColor: 'transparent',
          backgroundColor: k.plate,
        })
        const word = screen.getByTestId(id).children[0] as unknown as Node
        expect(flatOf(word)).toMatchObject({
          fontSize: 12,
          lineHeight: 16,
          fontWeight: '500',
          color: k.ink,
        })
        expect(flatOf(word).fontFamily).toBeUndefined()
      }
    },
  )

  test.each(SCHEMES)(
    'Live %s: the legend: each mark 4 dp before its word, 12 dp between the two, the words 12 on a 16 dp line in text 2',
    async (scheme) => {
      const look = await draw(scheme)
      expect(flat('arb-legend')).toMatchObject({ flexDirection: 'row', gap: 12 })
      for (const word of ['Live', 'Stale']) {
        expect(screen.getByText(word)).toHaveStyle({
          fontSize: 12,
          lineHeight: 16,
          color: look.text2,
        })
        const key = (screen.getByText(word) as unknown as { parent: Node }).parent
        expect(flatOf(key)).toMatchObject({ flexDirection: 'row', gap: 4 })
      }
    },
  )

  test.each(SCHEMES)(
    'Live %s: a failed snapshot is the ShellBanner in the warning tone, with Retry',
    async (scheme) => {
      const look = await draw(scheme)
      expect(flat('t-banner')).toMatchObject({
        flexDirection: 'row',
        gap: 12,
        paddingTop: 12,
        paddingBottom: 8,
        paddingLeft: 13,
        paddingRight: 16,
        backgroundColor: look.raised,
        borderLeftWidth: 3,
        borderLeftColor: look.warning,
        borderBottomWidth: 1,
        borderBottomColor: look.line,
      })
      expect(symbol('t-banner-icon')).toEqual({ tintColor: look.warning, size: 18 })
      expect(screen.getByText(BANNER_TEXT)).toHaveStyle({
        fontSize: 14,
        lineHeight: 20,
        color: look.text,
      })
      expect(screen.getByText('Retry')).toHaveStyle({
        fontSize: 14,
        lineHeight: 20,
        fontWeight: '600',
        color: look.text,
      })
    },
  )

  test.each(SCHEMES)(
    "Live %s: the skeleton: the spread row's frame with the Skeleton's bars, and the downloading line in the status line's voice",
    async (scheme) => {
      const look = await draw(scheme)
      expect(screen.getByTestId('arb-downloading').props.children).toBe(DOWNLOADING)
      expect(flat('arb-downloading')).toMatchObject({
        fontSize: 12,
        lineHeight: 16,
        paddingHorizontal: 16,
        color: look.text2,
      })
      expect(flat('arb-skeleton-row-a')).toMatchObject({
        minHeight: 60,
        paddingHorizontal: 16,
        borderBottomWidth: 1,
        borderBottomColor: look.grid,
      })
      const bars = (screen.getByTestId('arb-skeleton-row-a').children as unknown as Node[]).map(
        flatOf,
      )
      expect(bars).toHaveLength(2)
      for (const bar of bars) {
        expect(bar).toMatchObject({ height: 12, borderRadius: 4, backgroundColor: look.raised })
      }
    },
  )
})

// The scanner screen's look, pinned to the Paper boards "Arbitrage / Live light" (a6YS; screen
// a6YT, body a6YT.f, header a6YV.d, row a6YV.e, back a6YV.f, title a6YV.h, mode a6YV.i, feed
// a6YV.j, refresh a6YV.k, status a6YV.m, legend a6YV.o and a6YV.r) and "Arbitrage / Live dark"
// (a6YN; the same layers under a6YO and a6YQ), and for what no board draws to the components
// ModePlate (CaU), Tag (CaT), ShellBanner (CaF0) and Skeleton (Ca10) in each look's tones, in file
// "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3). If the board or a component changes, change
// this too.
describe('the v3 scanner screen look', () => {
  test('Live dark', () => {
    expect(arbitrageScreenLook('dark')).toEqual({
      canvas: '#040404',
      surface: '#0a0a0a',
      raised: '#131313',
      line: '#1e1e1e',
      grid: '#141414',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      accent: '#f94ad3',
      accentSoft: '#401035',
      warning: '#f9c635',
      warningSoft: '#3a2c01',
      onFill: '#0a0a0a',
      loss: '#ff5e5e',
      lossSoft: '#491414',
      warningTag: 'soft',
    })
  })

  test('Live light', () => {
    expect(arbitrageScreenLook('light')).toEqual({
      canvas: '#f5f5f5',
      surface: '#ffffff',
      raised: '#f6f6f6',
      line: '#e3e3e3',
      grid: '#f0f0f0',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      accent: '#c003a0',
      accentSoft: '#ffe6f7',
      warning: '#976200',
      warningSoft: '#fbeec9',
      onFill: '#ffffff',
      loss: '#cd1622',
      lossSoft: '#ffe7e5',
      warningTag: 'solid',
    })
  })

  test.each(SCHEMES)("Live %s: each colour is the v3 palette's role of the same name", (scheme) => {
    const look: Partial<ArbitrageScreenLook> = { ...arbitrageScreenLook(scheme) }
    delete look.warningTag
    const roles: Record<string, string> = tokens.roles[scheme]
    for (const [role, hex] of Object.entries(look)) expect([role, hex]).toEqual([role, roles[role]])
  })

  test.each(SCHEMES)(
    "Live %s: the screen's ground is the palette's background, the rows' surface, so the list, the empty states and the gesture inset share it",
    (scheme) => {
      const look = arbitrageScreenLook(scheme)
      expect(look.surface).toBe(tokens[scheme].background)
      expect(look.surface).toBe(spreadRowLook(scheme).surface)
    },
  )

  test.each(SCHEMES)(
    "Live %s: the feed tag is the Tag's neutral soft plate; a loss its soft plate; a warning its soft or solid form; the mode plate the ModePlate's with LIVE red; Refresh the text colour, held text 3",
    (scheme) => {
      const look = arbitrageScreenLook(scheme)
      expect(tagColours('neutral', look)).toEqual({ plate: look.raised, ink: look.text2 })
      expect(tagColours('loss', look)).toEqual({ plate: look.lossSoft, ink: look.loss })
      expect(tagColours('warning', look)).toEqual(
        look.warningTag === 'solid'
          ? { plate: look.warning, ink: look.onFill }
          : { plate: look.warningSoft, ink: look.warning },
      )
      // LIVE red: the loss fill, its word on-fill
      expect(modePlate('live', look)).toEqual({
        plate: look.loss,
        edge: look.loss,
        edgeStyle: 'solid',
        ink: look.onFill,
      })
      expect(modePlate('analyze', look)).toEqual({
        plate: look.accentSoft,
        edge: look.accent,
        edgeStyle: 'dashed',
        ink: look.accent,
      })
      expect(refreshInk(true, look)).toBe(look.text)
      expect(refreshInk(false, look)).toBe(look.text3)
    },
  )

  // Review 2026-12-22: the redesign drew LIVE on the ink fill (black, or white in Live dark) here,
  // where 0.5.1 drew it red (ModeBadge, the danger tone) and this screen's own trade sheet and
  // basket review still do. LIVE is the danger tone of the app's Badge, as StatusBadges draws it.
  test.each(SCHEMES)(
    "Live %s: LIVE is drawn in exactly StatusBadges' LIVE colours, the Badge's danger tone",
    (scheme) => {
      const danger = toneColors('danger', buildTheme(scheme))
      expect(modePlate('live', arbitrageScreenLook(scheme))).toMatchObject({
        plate: danger.bg,
        edge: danger.bg,
        ink: danger.fg,
      })
    },
  )
})

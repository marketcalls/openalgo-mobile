import { render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { usePrefs } from '~/core/config/prefs'
import { contrastRatio } from '~/ui/contrast'
import { ThemeProvider } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import { toolSkeletonLook } from '../components/ToolSkeleton'
import { PORTFOLIO_NOTE, SIM_NOTICE, TOOL_GONE_COPY, TOOL_TIMEOUT_COPY } from '../model'
import { PortfolioNote, SimNotice, TOOL_WEBVIEW, ToolBlank, toolScreenLook } from './ToolScreen'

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

type Node = { props: Record<string, unknown>; children: (Node | string)[] }
const flat = (id: string) =>
  StyleSheet.flatten(screen.getByTestId(id).props.style as never) as Record<string, unknown>
const textOf = (n: Node | string): string =>
  typeof n === 'string' ? n : n.children.map(textOf).join('')
/** An icon's tint and size (decorative, so hidden from a screen reader). */
const symbol = (testID: string) => {
  const { tintColor, size } = screen.getByTestId(testID, { includeHiddenElements: true }).props
  return { tintColor, size }
}

async function draw(theme: 'light' | 'dark', copy = TOOL_TIMEOUT_COPY) {
  usePrefs.setState({ theme })
  const look = toolScreenLook(theme)
  await render(
    <ThemeProvider>
      <SimNotice testID="tool-sim-notice" look={look} />
      <PortfolioNote look={look} onDismiss={() => {}} />
      <ToolBlank title={copy} look={look} onReload={() => {}} />
    </ThemeProvider>,
  )
  return look
}

describe('the tool screen stays readable', () => {
  test.each(SCHEMES)('Live %s: every word reaches 4.5:1 on the surface behind it', (scheme) => {
    const look = toolScreenLook(scheme)
    // the notes' words, and the blank's message: all on the screen's surface
    for (const ink of [look.text3, look.text]) {
      expect([ink, contrastRatio(ink, look.surface) >= 4.5]).toEqual([ink, true])
    }
    // Reload's word on the primary Button's fill
    expect(
      contrastRatio(tokens[scheme].primaryForeground, tokens[scheme].primary),
    ).toBeGreaterThanOrEqual(4.5)
  })

  test.each(SCHEMES)('Live %s: the × and the alert icon reach 3:1 on the surface', (scheme) => {
    const look = toolScreenLook(scheme)
    expect(contrastRatio(look.text2, look.surface)).toBeGreaterThanOrEqual(3)
    expect(contrastRatio(look.text3, look.surface)).toBeGreaterThanOrEqual(3)
  })

  test.each(SCHEMES)(
    'Live %s: the screen, the WebView and the cover share one ground, so nothing flashes',
    (scheme) => {
      const look = toolScreenLook(scheme)
      expect(look.surface).toBe(TOOL_WEBVIEW[scheme].style.backgroundColor)
      expect(look.surface).toBe(toolSkeletonLook(scheme).surface)
      expect(look.surface).toBe(tokens[scheme].background)
    },
  )

  test.each(SCHEMES)('Live %s: nothing the screen draws is faded', async (scheme) => {
    await draw(scheme)
    for (const id of [
      'tool-sim-notice',
      'tool-note',
      'tool-note-text',
      'tool-note-dismiss',
      'tool-blank',
      'tool-blank-title',
      'tool-reload',
    ]) {
      expect([id, flat(id).opacity]).toEqual([id, undefined])
    }
  })

  test('the × is a 44 dp target, and so is Reload', async () => {
    await draw('dark')
    expect(flat('tool-note-dismiss')).toMatchObject({ width: 44, height: 44 })
    expect(flat('tool-reload').minHeight).toBeGreaterThanOrEqual(44)
  })

  test('the notes grow with the OS font to 1.3, and wrap', async () => {
    await draw('dark')
    for (const id of ['tool-sim-notice', 'tool-note-text']) {
      const words = screen.getByTestId(id)
      expect([id, words.props.maxFontSizeMultiplier]).toEqual([id, 1.3])
      expect([id, words.props.numberOfLines]).toEqual([id, undefined])
    }
  })
})

describe('the tool screen draws the board', () => {
  test.each(SCHEMES)(
    "Live %s: the simulation notice is the ToolFrame's note, over a rule",
    async (scheme) => {
      const look = await draw(scheme)
      expect(textOf(screen.getByTestId('tool-sim-notice') as unknown as Node)).toBe(SIM_NOTICE)
      expect(flat('tool-sim-notice')).toMatchObject({
        fontSize: 12,
        lineHeight: 16,
        paddingHorizontal: 16,
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: look.line,
        color: look.text3,
      })
      expect(flat('tool-sim-notice').position).toBeUndefined()
    },
  )

  test.each(SCHEMES)(
    "Live %s: Strategy Portfolio's note is the same note, with the header's icon button",
    async (scheme) => {
      const look = await draw(scheme)
      expect(flat('tool-note')).toMatchObject({
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: 16,
        paddingRight: 4,
        borderBottomWidth: 1,
        borderBottomColor: look.line,
      })
      expect(textOf(screen.getByTestId('tool-note-text') as unknown as Node)).toBe(PORTFOLIO_NOTE)
      expect(flat('tool-note-text')).toMatchObject({
        fontSize: 12,
        lineHeight: 16,
        paddingVertical: 8,
        color: look.text3,
      })
      expect(screen.getByTestId('tool-note-dismiss').props.accessibilityLabel).toBe('Dismiss note')
      expect(symbol('tool-note-dismiss-icon')).toEqual({ tintColor: look.text2, size: 18 })
    },
  )

  test.each(SCHEMES)(
    "Live %s: a page that did not load is the ToolFrame's blank, with Reload",
    async (scheme) => {
      for (const copy of [TOOL_TIMEOUT_COPY, TOOL_GONE_COPY]) {
        const look = await draw(scheme, copy)
        expect(flat('tool-blank')).toEqual({
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          gap: 16,
          paddingHorizontal: 32,
          paddingBottom: 80,
        })
        expect(symbol('tool-blank-icon')).toEqual({ tintColor: look.text3, size: 32 })
        expect(textOf(screen.getByTestId('tool-blank-title') as unknown as Node)).toBe(copy)
        expect(flat('tool-blank-title')).toMatchObject({
          fontSize: 16,
          lineHeight: 24,
          fontWeight: '500',
          textAlign: 'center',
          color: look.text,
        })
        // Reload: the primary Button, ink with its on-ink word
        expect(flat('tool-reload').backgroundColor).toBe(tokens[scheme].primary)
        expect(textOf(screen.getByTestId('tool-reload') as unknown as Node)).toBe('Reload')
      }
    },
  )
})

// The tool screen's look, pinned to the Paper boards "Hosted tool / Live light" (a6Z3; screen
// a6Z4, ToolFrame a6Z6) and "Hosted tool / Live dark" (a6YX; ToolFrame a6Z0), the blank on "Hosted
// tool / Live dark / Didn't load" (a6Z9; ToolFrame a6ZC), and the ToolFrame component's note and
// light tones (CaEW), in file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3). If the board
// changes, change this too.
describe('the v3 tool screen look', () => {
  test('Live dark', () => {
    expect(toolScreenLook('dark')).toEqual({
      surface: '#0a0a0a',
      line: '#1e1e1e',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
    })
  })

  test('Live light', () => {
    expect(toolScreenLook('light')).toEqual({
      surface: '#ffffff',
      line: '#e3e3e3',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
    })
  })

  test.each(SCHEMES)("Live %s: each colour is the v3 palette's role of the same name", (scheme) => {
    const look = toolScreenLook(scheme)
    const roles: Record<string, string> = tokens.roles[scheme]
    for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
  })
})

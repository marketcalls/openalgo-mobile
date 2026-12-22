import { render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { usePrefs } from '~/core/config/prefs'
import { contrastRatio } from '~/ui/contrast'
import { buildTheme, ThemeProvider } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import { USING_THE_APP, UsingTheApp, usingTheAppLook } from './UsingTheApp'

const SCHEMES = ['light', 'dark'] as const

async function show(theme: 'light' | 'dark') {
  usePrefs.setState({ theme })
  await render(
    <ThemeProvider>
      <UsingTheApp />
    </ThemeProvider>,
  )
  const flat = (node: { props: { style?: unknown } }) =>
    StyleSheet.flatten(node.props.style as Parameters<typeof StyleSheet.flatten>[0])
  return {
    list: flat(screen.getByTestId('using-the-app')),
    items: screen.getAllByTestId('using-the-app-item').map(flat),
    questions: USING_THE_APP.map(({ q }) => flat(screen.getByText(q))),
    answers: USING_THE_APP.map(({ a }) => flat(screen.getByText(a))),
  }
}

describe('"Using the app" stays readable', () => {
  test.each(SCHEMES)(
    'Live %s: the questions and answers reach 4.5:1 on the help body',
    (scheme) => {
      const look = usingTheAppLook(scheme)
      expect(contrastRatio(look.text, look.surface)).toBeGreaterThanOrEqual(4.5)
    },
  )

  test.each(SCHEMES)(
    'Live %s: the ground counted is the one the help body lays behind the section',
    (scheme) => {
      // SetupHelpScreen's ScrollView is on the theme's background
      expect(buildTheme(scheme).c.background).toBe(usingTheAppLook(scheme).surface)
    },
  )
})

// The section's look, pinned to the SetupHelpBody component (CaF2) of the Paper file "OpenAlgo
// Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3), each look's roles of these names: the boards "Help &
// about / Live dark" (a6ZX) and "Help & about / Live light" (a71R) could not be read (see
// UsingTheApp.tsx). If the boards differ, change this too.
describe('the v3 "Using the app" look', () => {
  test('Live dark', () => {
    expect(usingTheAppLook('dark')).toEqual({ surface: '#0a0a0a', text: '#f3f3f3' })
  })

  test('Live light', () => {
    expect(usingTheAppLook('light')).toEqual({ surface: '#ffffff', text: '#0f0f0f' })
  })

  test.each(SCHEMES)("Live %s: each colour is the v3 palette's role of the same name", (scheme) => {
    const look = usingTheAppLook(scheme)
    const roles: Record<string, string> = tokens.roles[scheme]
    for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
  })
})

describe('"Using the app" draws the spec', () => {
  test.each(SCHEMES)(
    'Live %s: semibold questions over paragraph answers, 16 on 24, in the text colour',
    async (scheme) => {
      const look = usingTheAppLook(scheme)
      const s = await show(scheme)
      expect(s.list).toMatchObject({ gap: 16 })
      expect(s.items).toHaveLength(USING_THE_APP.length)
      for (const item of s.items) expect(item).toMatchObject({ gap: 4 })
      for (const q of s.questions) {
        expect(q).toMatchObject({
          fontSize: 16,
          lineHeight: 24,
          fontWeight: '600',
          color: look.text,
        })
      }
      for (const a of s.answers) {
        expect(a).toMatchObject({ fontSize: 16, lineHeight: 24, color: look.text })
        expect(a?.fontWeight).toBeUndefined()
      }
    },
  )

  test('the words grow with the OS font, uncapped, as they did', async () => {
    await show('light')
    for (const { q, a } of USING_THE_APP) {
      expect(screen.getByText(q).props.maxFontSizeMultiplier).toBeUndefined()
      expect(screen.getByText(a).props.maxFontSizeMultiplier).toBeUndefined()
    }
  })

  test('the words stay as they were, each question over its answer, in order', async () => {
    await show('dark')
    expect(screen.getByTestId('using-the-app')).toHaveTextContent(
      USING_THE_APP.map(({ q, a }) => `${q}${a}`).join(''),
    )
    expect(USING_THE_APP).toEqual([
      {
        q: 'How does this phone sign in?',
        a: "With a short code you approve on your OpenAlgo web, at its /device page. The phone never holds your API key, and the web's Connected devices page lists it and can sign it out.",
      },
      {
        q: 'What does View only mean?',
        a: 'The phone was signed in without Trading ticked: it shows prices, charts, orders and positions, but it cannot place, change or cancel an order. To trade here, sign out of this device and sign in again with Trading ticked.',
      },
      {
        q: 'LIVE or ANALYZE?',
        a: "LIVE sends orders to your broker. ANALYZE is OpenAlgo's sandbox: orders are simulated on your server and nothing reaches the broker. The badge at the top shows which one is on; switch it on the OpenAlgo web.",
      },
      {
        q: 'How do I open a chart?',
        a: 'Tap a symbol in the watchlist or in search, then Chart. Its history and live prices come from your OpenAlgo server. BUY and SELL on the chart open the order ticket, unless One-tap trading is on (Account, One-tap trading).',
      },
      {
        q: 'Where do my orders go?',
        a: "To your OpenAlgo server, which places them with your broker in LIVE, or in its sandbox in ANALYZE. Each one is reviewed on the ticket before it is sent, unless One-tap trading is on. The Orders tab lists them, with the day's trades and GTT orders.",
      },
    ])
  })
})

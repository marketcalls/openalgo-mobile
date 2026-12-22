import { render, screen, userEvent } from '@testing-library/react-native'
import { Linking, StyleSheet } from 'react-native'
import { usePrefs } from '~/core/config/prefs'
import type { UpdateNotice } from '~/core/update/check'
import { contrastRatio } from '~/ui/contrast'
import { ThemeProvider } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import { UPDATE_ACTION_SLOP, UpdateBanner, updateBannerLook } from './update'

// the banner never reads the app's native bindings; the check's hooks are not under test here
jest.mock('~/core/services/deps', () => ({ defaultDeps: {} }))
// The icon's tint and size come through to the host View, so its colour can be read.
jest.mock('expo-symbols', () => {
  const { createElement } = require('react')
  const { View } = require('react-native')
  return {
    SymbolView: (p: { testID?: string; tintColor?: string; size?: number }) =>
      createElement(View, { testID: p.testID, tintColor: p.tintColor, size: p.size }),
  }
})

const SCHEMES = ['light', 'dark'] as const
const NOTICE: UpdateNotice = { version: '99.0.0', url: 'https://example.com/releases/v99.0.0' }

const flat = (id: string) =>
  (StyleSheet.flatten(screen.getByTestId(id).props.style as never) ?? {}) as Record<string, unknown>
const textStyle = (text: string) =>
  (StyleSheet.flatten(screen.getByText(text).props.style as never) ?? {}) as Record<string, unknown>
/** The icon's tint and size (decorative, so hidden from a screen reader). */
const symbol = (testID: string) => {
  const { tintColor, size } = screen.getByTestId(testID, { includeHiddenElements: true }).props
  return { tintColor, size }
}

async function show(scheme: 'light' | 'dark', onDismiss = jest.fn()) {
  usePrefs.setState({ theme: scheme })
  await render(
    <ThemeProvider>
      <UpdateBanner notice={NOTICE} onDismiss={onDismiss} />
    </ThemeProvider>,
  )
  return onDismiss
}

describe('the update banner stays readable and easy to tap', () => {
  test.each(SCHEMES)(
    'Live %s: the words and both word buttons reach 4.5:1 on the banner, its rule and glyph 3:1',
    (scheme) => {
      const look = updateBannerLook(scheme)
      // the notice and View
      expect(contrastRatio(look.text, look.raised)).toBeGreaterThanOrEqual(4.5)
      // Dismiss
      expect(contrastRatio(look.text2, look.raised)).toBeGreaterThanOrEqual(4.5)
      // the rule and the glyph, beside the tabs' ground (the surface) too
      expect(contrastRatio(look.text2, look.raised)).toBeGreaterThanOrEqual(3)
      expect(contrastRatio(look.text2, tokens.roles[scheme].surface)).toBeGreaterThanOrEqual(3)
    },
  )

  test.each(SCHEMES)(
    'Live %s: View and Dismiss each answer to a 44 dp target or more',
    async (s) => {
      await show(s)
      for (const id of ['update-view', 'update-dismiss']) {
        const box = flat(id)
        const { hitSlop } = screen.getByTestId(id).props
        expect(hitSlop).toBe(UPDATE_ACTION_SLOP)
        expect((box.minHeight as number) + 2 * UPDATE_ACTION_SLOP).toBeGreaterThanOrEqual(44)
        expect((box.minWidth as number) + 2 * UPDATE_ACTION_SLOP).toBeGreaterThanOrEqual(44)
        expect(box.minWidth).toBeGreaterThanOrEqual(44)
        expect(screen.getByTestId(id).props.accessibilityRole).toBe('button')
      }
    },
  )
})

// The banner's look, pinned to the ShellBanner component (CaF0) in its neutral tone, of the Paper
// file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3), as its instances draw it on the board
// "Watchlist / Live dark / Banners" (a723), with each look's colour tokens: no board draws the
// update banner itself (see update.tsx). If the ShellBanner changes, change this too.
describe('the v3 update banner look', () => {
  test('Live dark', () => {
    expect(updateBannerLook('dark')).toEqual({
      raised: '#131313',
      line: '#1e1e1e',
      text: '#f3f3f3',
      text2: '#ababab',
    })
  })

  test('Live light', () => {
    expect(updateBannerLook('light')).toEqual({
      raised: '#f6f6f6',
      line: '#e3e3e3',
      text: '#0f0f0f',
      text2: '#525252',
    })
  })

  test.each(SCHEMES)("Live %s: each colour is the v3 palette's role of the same name", (scheme) => {
    const look = updateBannerLook(scheme)
    const roles: Record<string, string> = tokens.roles[scheme]
    for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
  })
})

describe('the update banner draws the ShellBanner', () => {
  test.each(SCHEMES)(
    'Live %s: the raised ground, its neutral rule and foot, the info glyph, the words, View then Dismiss',
    async (scheme) => {
      const look = updateBannerLook(scheme)
      await show(scheme)
      expect(screen.getByTestId('update-banner')).toHaveTextContent(
        'Version 99.0.0 is availableViewDismiss',
      )
      expect(flat('update-banner')).toMatchObject({
        flexDirection: 'row',
        gap: 12,
        paddingTop: 12,
        paddingBottom: 8,
        paddingLeft: 13,
        paddingRight: 16,
        backgroundColor: look.raised,
        borderLeftWidth: 3,
        borderLeftColor: look.text2,
        borderBottomWidth: 1,
        borderBottomColor: look.line,
      })
      expect(symbol('update-banner-icon')).toEqual({ tintColor: look.text2, size: 18 })
      expect(textStyle('Version 99.0.0 is available')).toMatchObject({
        fontSize: 14,
        lineHeight: 20,
        color: look.text,
      })
      expect(textStyle('View')).toMatchObject({
        fontSize: 14,
        lineHeight: 20,
        fontWeight: '600',
        color: look.text,
      })
      expect(textStyle('Dismiss')).toMatchObject({
        fontSize: 14,
        lineHeight: 20,
        fontWeight: '600',
        color: look.text2,
      })
      for (const id of ['update-view', 'update-dismiss']) {
        expect(flat(id)).toMatchObject({ minHeight: 36, justifyContent: 'center' })
      }
    },
  )

  test('View opens the release page, and Dismiss dismisses', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined)
    try {
      const onDismiss = await show('dark')
      await userEvent.press(screen.getByTestId('update-view'))
      expect(open).toHaveBeenCalledWith(NOTICE.url)
      expect(onDismiss).not.toHaveBeenCalled()
      await userEvent.press(screen.getByTestId('update-dismiss'))
      expect(onDismiss).toHaveBeenCalledTimes(1)
    } finally {
      open.mockRestore()
    }
  })
})

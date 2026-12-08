import fs from 'node:fs'
import path from 'node:path'
import { type Href, router, Stack, Tabs, useLocalSearchParams } from 'expo-router'
import {
  act,
  fireEvent,
  type RenderRouterResult,
  renderRouter,
  screen,
} from 'expo-router/testing-library'
import { useEffect } from 'react'
import { Platform, Pressable, Text } from 'react-native'
import { openOverSheet, SheetBack } from '~/features/instrument/screens/overSheet'
import { depthHref, instrumentHref } from '~/market/links'

// The market depth page opened from the instrument sheet (UX re-score 2026-12-07: its Back closed
// the sheet and landed on the bare watchlist). Over the app's own route tree: the (app) stack with
// the sheet as its transparent modal, the tab shell and the depth page, each a stand-in at the path
// of a real route file. The sheet's Depth goes through the sheet's own openOverSheet; only where it
// lands, and where Back goes, is under test.
let sheetMounts = 0
let sheetUnmounts = 0
function Sheet() {
  useEffect(() => {
    sheetMounts += 1
    return () => {
      sheetUnmounts += 1
    }
  }, [])
  return (
    <Pressable onPress={() => openOverSheet(router, depthHref('NSE', 'RELIANCE'))}>
      <Text>sheet Depth</Text>
    </Pressable>
  )
}

/** The depth route as the real one is: its page, and the sheet's Back when it came from there. */
function DepthPage() {
  const { from } = useLocalSearchParams<{ from?: string }>()
  return (
    <>
      <SheetBack from={from} exchange="NSE" symbol="RELIANCE" />
      <Text>depth page</Text>
    </>
  )
}

const routes = {
  '(app)/_layout': () => (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="instrument/[key]" options={{ presentation: 'transparentModal' }} />
      <Stack.Screen name="depth/[key]" options={{ headerShown: true }} />
    </Stack>
  ),
  '(app)/(tabs)/_layout': () => (
    <Tabs>
      <Tabs.Screen name="index" />
    </Tabs>
  ),
  '(app)/(tabs)/index': () => <Text>watchlist</Text>,
  '(app)/instrument/[key]': Sheet,
  '(app)/depth/[key]': DepthPage,
}

type Nav = { routes: { name: string; state?: Nav }[]; index?: number }
/** The (app) stack's route names, bottom first. */
function appStack(view: RenderRouterResult): string[] {
  const root = view.getRouterState() as Nav | undefined
  const find = (s: Nav | undefined): Nav | undefined => {
    if (!s) return undefined
    const app = s.routes.find((r) => r.name === '(app)')
    return app ? app.state : s.routes.map((r) => find(r.state)).find(Boolean)
  }
  return find(root)?.routes.map((r) => r.name) ?? []
}

beforeEach(() => {
  sheetMounts = 0
  sheetUnmounts = 0
})
afterEach(() => jest.restoreAllMocks())

test('every stand-in is a real route file', () => {
  const app = path.resolve(__dirname, '..', '..', 'src', 'app')
  for (const route of Object.keys(routes)) {
    expect([route, fs.existsSync(path.join(app, `${route}.tsx`))]).toEqual([route, true])
  }
})

test('Android: Depth stacks the depth page over the sheet, and Back returns to the same sheet', async () => {
  jest.replaceProperty(Platform, 'OS', 'android')
  const view = await renderRouter(routes, { initialUrl: '/' })
  await act(async () => router.push(instrumentHref('NSE', 'RELIANCE') as Href))
  expect(appStack(view)).toEqual(['(tabs)', 'instrument/[key]'])

  await act(async () => fireEvent.press(screen.getByText('sheet Depth')))
  expect(appStack(view)).toEqual(['(tabs)', 'instrument/[key]', 'depth/[key]'])
  expect(screen.getByText('depth page')).toBeOnTheScreen()

  // Back (the header's, or Android's) pops the depth page: the sheet it came from, never mounted
  // again, never the bare watchlist
  await act(async () => router.back())
  expect(appStack(view)).toEqual(['(tabs)', 'instrument/[key]'])
  expect(screen.getByText('sheet Depth')).toBeOnTheScreen()
  expect([sheetMounts, sheetUnmounts]).toEqual([1, 0])
})

test('iOS: Depth replaces the sheet, as the sheet opens every page there', async () => {
  jest.replaceProperty(Platform, 'OS', 'ios')
  const view = await renderRouter(routes, { initialUrl: '/' })
  await act(async () => router.push(instrumentHref('NSE', 'RELIANCE') as Href))
  await act(async () => fireEvent.press(screen.getByText('sheet Depth')))
  expect(appStack(view)).toEqual(['(tabs)', 'depth/[key]'])
})

// 0.5.1: on iOS the depth page that replaced the sheet went Back to the bare watchlist
test("iOS: the depth page's Back opens the sheet again in its place, and its edge swipe is off", async () => {
  jest.replaceProperty(Platform, 'OS', 'ios')
  const view = await renderRouter(routes, { initialUrl: '/' })
  await act(async () => router.push(instrumentHref('NSE', 'RELIANCE') as Href))
  await act(async () => fireEvent.press(screen.getByText('sheet Depth')))
  expect(appStack(view)).toEqual(['(tabs)', 'depth/[key]'])
  await act(async () => fireEvent.press(screen.getByTestId('sheet-back')))
  expect(appStack(view)).toEqual(['(tabs)', 'instrument/[key]'])
  expect(screen.getByText('sheet Depth')).toBeOnTheScreen()
})

test('Android: the depth page keeps the platform Back (the sheet is under it), and no sheet Back', async () => {
  jest.replaceProperty(Platform, 'OS', 'android')
  await renderRouter(routes, { initialUrl: '/' })
  await act(async () => router.push(instrumentHref('NSE', 'RELIANCE') as Href))
  await act(async () => fireEvent.press(screen.getByText('sheet Depth')))
  expect(screen.queryByTestId('sheet-back')).toBeNull()
})

test('a depth page opened anywhere else keeps the platform Back on iOS too', async () => {
  jest.replaceProperty(Platform, 'OS', 'ios')
  await renderRouter(routes, { initialUrl: '/' })
  await act(async () => router.push(depthHref('NSE', 'RELIANCE') as Href))
  expect(screen.getByText('depth page')).toBeOnTheScreen()
  expect(screen.queryByTestId('sheet-back')).toBeNull()
})

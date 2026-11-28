import fs from 'node:fs'
import path from 'node:path'
import { type Href, router, Stack, Tabs } from 'expo-router'
import { act, type RenderRouterResult, renderRouter, screen } from 'expo-router/testing-library'
import { useEffect } from 'react'
import { Text } from 'react-native'
import { orderBookHref, ordersHref, toolHref } from '~/market/links'

// "View in order book" from a tool (ux-bar F12-04) over the app's own route tree: the (app) stack,
// the tab shell with its Orders tab, the tool route and the order book's stack screen, each a
// stand-in at the path of a real route file. Only where a push lands, and where Back goes, is
// under test: expo-router resolves a push at the (app) stack, whose focused route is the tool.
let toolMounts = 0
let toolUnmounts = 0
function Tool() {
  useEffect(() => {
    toolMounts += 1
    return () => {
      toolUnmounts += 1
    }
  }, [])
  return <Text>tool live</Text>
}

const routes = {
  '(app)/_layout': () => <Stack screenOptions={{ headerShown: false }} />,
  '(app)/(tabs)/_layout': () => (
    <Tabs>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="orders" />
    </Tabs>
  ),
  '(app)/(tabs)/index': () => <Text>watchlist</Text>,
  '(app)/(tabs)/orders': () => <Text>orders tab</Text>,
  '(app)/tools/[toolId]': Tool,
  '(app)/orderbook': () => <Text>order book</Text>,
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
  toolMounts = 0
  toolUnmounts = 0
})

test('every stand-in is a real route file', () => {
  const app = path.resolve(__dirname, '..', '..', 'src', 'app')
  for (const route of Object.keys(routes)) {
    expect([route, fs.existsSync(path.join(app, `${route}.tsx`))]).toEqual([route, true])
  }
})

test('the Orders tab pushed from a tool stacks a second tab shell, the reason for /orderbook', async () => {
  const view = await renderRouter(routes, { initialUrl: '/' })
  await act(async () => router.push(toolHref('strategybuilder') as Href))
  await act(async () => router.push(ordersHref({ segment: 'all' }) as Href))
  expect(appStack(view)).toEqual(['(tabs)', 'tools/[toolId]', '(tabs)'])
})

test('"View in order book" from a tool is one stack screen over the live tool, and Back returns to it', async () => {
  const view = await renderRouter(routes, { initialUrl: '/' })
  await act(async () => router.push(toolHref('strategybuilder') as Href))
  expect(screen.getByText('tool live')).toBeOnTheScreen()
  await act(async () => router.push(orderBookHref({ segment: 'all' }) as Href))

  // the book over the tool, the tab shell only once, under both
  expect(appStack(view)).toEqual(['(tabs)', 'tools/[toolId]', 'orderbook'])
  expect(screen).toHavePathname('/orderbook')
  expect(screen).toHaveSearchParams({ segment: 'all' })
  expect(screen.getByText('order book')).toBeOnTheScreen()

  // Back (the header's, or Android's) pops the book: the same tool, never mounted again
  await act(async () => router.back())
  expect(screen).toHavePathname('/tools/strategybuilder')
  expect(appStack(view)).toEqual(['(tabs)', 'tools/[toolId]'])
  expect(screen.getByText('tool live')).toBeOnTheScreen()
  expect([toolMounts, toolUnmounts]).toEqual([1, 0])
})

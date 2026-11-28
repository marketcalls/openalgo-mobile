/**
 * @jest-environment jsdom
 * @jest-environment-options {"url": "file:///android_asset/www.bundle/x.html"}
 */
// Android's WebView gives a DOM page window.localStorage === null (no DOM storage), and the web
// frontend's persisted stores throw on their first setState there (CI run 46091731232).
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { createMemoryStorage, ensureLocalStorage, isMemoryStorage } from './memoryStorage'
import { safeLocalStorage } from './storage'

const own = Object.getOwnPropertyDescriptor(window, 'localStorage')
afterEach(() => {
  if (own) Object.defineProperty(window, 'localStorage', own)
  else delete (window as { localStorage?: Storage }).localStorage
})
const use = (d: PropertyDescriptor) =>
  Object.defineProperty(window, 'localStorage', { configurable: true, ...d })

/** A frontend-style store: zustand persist on its default storage, made after the prelude ran. */
const persisted = () =>
  create<{ mode: string }>()(persist(() => ({ mode: 'light' }), { name: 'openalgo-theme' }))

test("Android's WebView: a persisted store made over a null localStorage throws on setState", () => {
  use({ value: null })
  const store = persisted()
  expect(() => store.setState({ mode: 'dark' })).toThrow(
    "Cannot read properties of null (reading 'setItem')",
  )
})

test.each([
  ['null (Android WebView)', { value: null }],
  ['absent (opaque file:// origin)', { value: undefined }],
  [
    'throwing',
    {
      get: () => {
        throw new DOMException('denied', 'SecurityError')
      },
    },
  ],
])('a localStorage that is %s gets the in-memory stand-in, and the stores work', (_, d) => {
  use(d)
  expect(ensureLocalStorage(window)).toBe('memory')
  expect(isMemoryStorage(window.localStorage)).toBe(true)
  const store = persisted()
  store.setState({ mode: 'dark' })
  expect(store.getState().mode).toBe('dark')
  expect(JSON.parse(window.localStorage.getItem('openalgo-theme') ?? 'null')).toEqual({
    state: { mode: 'dark' },
    version: 0,
  })
  // never the chart's journal: it does not outlive the page
  expect(safeLocalStorage()).toBeNull()
})

test('a working localStorage is left alone', () => {
  const data = new Map<string, string>()
  const real = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  }
  use({ value: real })
  expect(ensureLocalStorage(window)).toBe('page')
  expect(window.localStorage).toBe(real)
})

test('the stand-in is a Storage: length, key, clear, strings', () => {
  const s = createMemoryStorage()
  s.setItem('a', 1 as unknown as string)
  s.setItem('b', 'x')
  expect([s.length, s.key(0), s.key(1), s.key(2), s.getItem('a'), s.getItem('z')]).toEqual([
    2,
    'a',
    'b',
    null,
    '1',
    null,
  ])
  s.removeItem('a')
  expect(s.length).toBe(1)
  s.clear()
  expect(s.length).toBe(0)
})

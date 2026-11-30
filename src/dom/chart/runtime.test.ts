// Where the chart page finds its runtime files (chart sync design 11.3): beside its own bundle in a
// release build (file://…/www.bundle/), at the dev server's root under __DEV__; each loaded once.
import { loadRuntime, RUNTIME_FILES, runtimeUrl } from './runtime'

afterEach(() => jest.restoreAllMocks())

test('a file resolves against the bundle script, or the root under __DEV__', () => {
  const bundle = 'file:///android_asset/www.bundle/8a1f.js'
  expect(runtimeUrl(RUNTIME_FILES.openscript, false, bundle)).toBe(
    'file:///android_asset/www.bundle/chart-runtime/openscript-0.9.0.js',
  )
  expect(runtimeUrl(RUNTIME_FILES.worker, false, 'file:///private/var/app/www.bundle/x.js')).toBe(
    'file:///private/var/app/www.bundle/chart-runtime/indicator-worker-2.7.5.js',
  )
  // Metro serves public/ at its root; a page with no bundle script found asks the root too
  expect(runtimeUrl(RUNTIME_FILES.worker, true, bundle)).toBe(
    '/chart-runtime/indicator-worker-2.7.5.js',
  )
  expect(runtimeUrl(RUNTIME_FILES.worker, false, null)).toBe(
    '/chart-runtime/indicator-worker-2.7.5.js',
  )
})

test('a runtime loads once with a script of the page, and fails when its global does not come', async () => {
  const srcs: string[] = []
  jest.spyOn(HTMLScriptElement.prototype, 'src', 'set').mockImplementation(function (
    this: HTMLScriptElement,
    src: string,
  ) {
    srcs.push(src)
    queueMicrotask(() => {
      if (src.endsWith('openscript-0.9.0.js')) {
        ;(window as { OpenAlgoScriptRuntime?: unknown }).OpenAlgoScriptRuntime = {}
      }
      this.dispatchEvent(new Event('load'))
    })
  })
  await Promise.all([
    loadRuntime(RUNTIME_FILES.openscript, 'OpenAlgoScriptRuntime'),
    loadRuntime(RUNTIME_FILES.openscript, 'OpenAlgoScriptRuntime'),
  ])
  await loadRuntime(RUNTIME_FILES.openscript, 'OpenAlgoScriptRuntime')
  expect(srcs).toEqual(['/chart-runtime/openscript-0.9.0.js'])
  expect(document.head.querySelectorAll('script')).toHaveLength(1)
  // a script that loads but sets nothing
  await expect(loadRuntime(RUNTIME_FILES.worker, 'OpenAlgoChartWorker')).rejects.toThrow(
    'chart-runtime/indicator-worker-2.7.5.js set no OpenAlgoChartWorker',
  )
})

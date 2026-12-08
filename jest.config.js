// babel-preset-expo is nested under expo, so resolve it from there.
const expoPreset = require.resolve('babel-preset-expo', {
  paths: [require.resolve('expo/package.json')],
})

// The ~ alias, and @ for the pinned web frontend (npm run sync-openalgo -- --extract), for both
// projects; jest.compat.config.js and jest.real.config.js read it from here. Two frontend modules
// are the phone's stubs first, as metro.config.js resolves them (plan F preflight conflict 2).
const moduleNameMapper = {
  '^@/lib/trading/customIndicators$': '<rootDir>/src/dom/tools/stubs/customIndicators.ts',
  '^@/lib/trading/openscriptFiles$': '<rootDir>/src/dom/tools/stubs/openscriptFiles.ts',
  '^~/(.*)$': '<rootDir>/src/$1',
  '^@/(.*)$': '<rootDir>/openalgo/frontend/src/$1',
}

// The node_modules packages babel compiles like app code: openalgo-charts ships ESM (.mjs) only,
// and so does expo/dom, which a 'use dom' entry imports for useDOMImperativeHandle; openalgo-script
// (ESM only), which the chart page's tests compile OpenScript with; then the web frontend's DOM
// packages. The dom project, jest.compat.config.js and jest.real.config.js use it.
const ESM_PACKAGES = [
  'openalgo-charts',
  'openalgo-script',
  'expo/build/dom',
  'axios',
  'lucide-react',
  '@radix-ui',
  'cmdk',
  'sonner',
  'react-router',
  // react-router's ESM-only dependencies (@remix-run/route-pattern since react-router 8.5)
  'cookie-es',
  '@remix-run/route-pattern',
  'tailwind-merge',
  'class-variance-authority',
  'clsx',
  'plotly.js',
  'react-plotly.js',
]
const transformIgnorePatterns = [`/node_modules/(?!(${ESM_PACKAGES.join('|')})/)`]

// The native project's: jest-expo's own list (jest-preset.js), with FlashList compiled too, as it
// ships ESM only (the Option Chain's ladder). A jest-expo whose list no longer reads so fails here.
const { transformIgnorePatterns: expoIgnore } = require('jest-expo/jest-preset')
const nativeTransformIgnorePatterns = expoIgnore.map((p, i) =>
  i === 0 ? p.replace('(?!(', '(?!(@shopify/flash-list|') : p,
)
if (nativeTransformIgnorePatterns[0] === expoIgnore[0]) {
  throw new Error('jest-expo transformIgnorePatterns changed: add @shopify/flash-list again')
}

/** @type {import('jest').Config} */
module.exports = {
  moduleNameMapper,
  transformIgnorePatterns,
  // The jest-expo preset set this as the root config; inside a project it cannot set a global.
  passWithNoTests: true,
  projects: [
    {
      displayName: 'native',
      preset: 'jest-expo',
      // Maps Reanimated's web-only modules for Jest and chains the worklets resolver.
      resolver: 'react-native-reanimated/jest/resolver',
      setupFiles: ['<rootDir>/jest.setup.ts'],
      transformIgnorePatterns: nativeTransformIgnorePatterns,
      moduleNameMapper,
      // Scratch space: the golden pipeline's server and its Python environment, whose
      // package.json files collide in the haste map (scripts/gen-golden.mjs).
      modulePathIgnorePatterns: ['<rootDir>/.cache/'],
      testPathIgnorePatterns: [
        '/node_modules/',
        '<rootDir>/openalgo/',
        '<rootDir>/spike/',
        '<rootDir>/dev/',
        '<rootDir>/scripts/',
        '<rootDir>/test/compat/',
        '<rootDir>/test/real/',
        // WebView content runs in the "dom" project.
        '<rootDir>/src/dom/(web|chart|tools)/',
      ],
    },
    {
      // WebView content (design 7.7) runs in a browser: jsdom, built for web as Expo exports a
      // DOM page. The jest-expo preset cannot host jsdom (its React Native setup redefines
      // window), and its ios caller would turn a 'use dom' file into a WebView proxy.
      displayName: 'dom',
      testEnvironment: 'jsdom',
      roots: ['<rootDir>/src/dom'],
      testMatch: ['<rootDir>/src/dom/{web,chart,tools}/**/*.test.{ts,tsx}'],
      transform: {
        '\\.[mc]?[jt]sx?$': [
          'babel-jest',
          {
            presets: [expoPreset],
            caller: { name: 'metro', bundler: 'metro', platform: 'web' },
          },
        ],
      },
      transformIgnorePatterns,
      moduleNameMapper,
      globals: { __DEV__: false },
      testPathIgnorePatterns: ['/node_modules/', '<rootDir>/openalgo/'],
    },
  ],
}

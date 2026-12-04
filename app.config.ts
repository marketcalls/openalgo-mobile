import type { ConfigContext, ExpoConfig } from 'expo/config'
import pkg from './package.json'

function buildNumber(): number {
  const raw = process.env.BUILD_NUMBER
  if (raw === undefined || raw === '') return 1
  if (!/^[1-9][0-9]*$/.test(raw)) {
    throw new Error(`BUILD_NUMBER must be a positive integer, got "${raw}"`)
  }
  return Number(raw)
}

/**
 * Where this build is distributed (owner 2026-12-03): "github", the APK on GitHub releases, which
 * checks GitHub for a newer release, or "play", the Google Play build, which never asks GitHub and
 * never tells anyone to install an APK (src/core/platform/distribution.ts reads it from
 * extra.distribution). CI builds the APK with "github" and the AAB with "play".
 */
function distribution(): 'github' | 'play' {
  const raw = process.env.OPENALGO_DISTRIBUTION
  if (raw === undefined || raw === '') return 'github'
  if (raw === 'github' || raw === 'play') return raw
  throw new Error(`OPENALGO_DISTRIBUTION must be "github" or "play", got "${raw}"`)
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const build = buildNumber()
  const dist = distribution()
  return {
    ...config,
    name: 'OpenAlgo',
    slug: 'openalgo-mobile',
    version: pkg.version,
    scheme: 'openalgo',
    orientation: 'portrait',
    icon: './assets/images/icon.png',
    userInterfaceStyle: 'automatic',
    ios: {
      bundleIdentifier: 'in.openalgo.mobile',
      buildNumber: String(build),
      infoPlist: {
        // Local-network HTTP only; the URL rule in app code gates everything else.
        NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
        NSLocalNetworkUsageDescription:
          'OpenAlgo connects to your OpenAlgo server on your home network.',
      },
    },
    android: {
      package: 'in.openalgo.mobile',
      versionCode: build,
      allowBackup: false,
      predictiveBackGestureEnabled: false,
      // Added by the template, expo-file-system or expo-screen-capture, and used by nothing: files
      // stay in the app's cache, no screenshot listener is added, nothing draws over other apps.
      // DETECT_SCREEN_CAPTURE stays (expo-screen-capture needs it on Android 14+); the list is
      // pinned in test/app.config.test.ts, from scripts/android-permissions.mjs.
      blockedPermissions: [
        'android.permission.READ_EXTERNAL_STORAGE',
        'android.permission.WRITE_EXTERNAL_STORAGE',
        'android.permission.READ_MEDIA_IMAGES',
        'android.permission.SYSTEM_ALERT_WINDOW',
      ],
      // The white OpenAlgo mark on black; assets/brand/README.md says how the images are made.
      adaptiveIcon: {
        backgroundColor: '#000000',
        foregroundImage: './assets/images/android-icon-foreground.png',
        monochromeImage: './assets/images/android-icon-monochrome.png',
      },
    },
    plugins: [
      'expo-router',
      [
        'expo-splash-screen',
        // The white logo (mark and wordmark) on black, the same in light and dark mode.
        {
          backgroundColor: '#000000',
          image: './assets/images/splash-icon.png',
          imageWidth: 200,
        },
      ],
      [
        'expo-local-authentication',
        { faceIDPermission: 'OpenAlgo uses Face ID to unlock the app.' },
      ],
      './plugins/withReleaseSigning',
      // GWP-ASan off: its free-site stack walk faults on Hermes' own stacks (plugins/gwpAsan.js)
      './plugins/withGwpAsanNever',
      // no app data in backups or device-to-device transfer, on every Android (plugins/backupRules.js)
      './plugins/withNoBackup',
      ['expo-build-properties', { android: { usesCleartextTraffic: true } }],
    ],
    web: { favicon: './assets/images/favicon.png' },
    experiments: { typedRoutes: true, reactCompiler: true },
    extra: { minServerVersion: '2.0.3.0', distribution: dist },
  }
}

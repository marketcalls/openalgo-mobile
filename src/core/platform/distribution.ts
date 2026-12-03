// Where this build is distributed (owner 2026-12-03), from the app config the build embeds:
// app.config.ts puts OPENALGO_DISTRIBUTION in extra.distribution. "github" is the APK on GitHub
// releases, which checks GitHub once a day for a newer release; "play" is the Google Play build,
// which Play updates: it never asks GitHub (no request to api.github.com, no notice, no Account
// setting for it) and never tells anyone to install an APK.
import Constants from 'expo-constants'

export type Distribution = 'github' | 'play'

/** "play" only when the config says so; anything else, or a config from before it, is github. */
export function readDistribution(extra: unknown): Distribution {
  if (!extra || typeof extra !== 'object') return 'github'
  return (extra as { distribution?: unknown }).distribution === 'play' ? 'play' : 'github'
}

/** This build's distribution. */
export function distribution(): Distribution {
  return readDistribution(Constants.expoConfig?.extra)
}

/** Whether this build checks GitHub for a newer release: the GitHub build only. */
export function hasUpdateCheck(): boolean {
  return distribution() === 'github'
}

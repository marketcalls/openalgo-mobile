import { Platform } from 'react-native'

/**
 * Whether a form-sheet route's screen draws its own grabber. The routes ask for the system's
 * (`sheetGrabberVisible` in src/app/(app)/_layout.tsx), which only iOS draws: react-native-screens
 * marks the option iOS-only, and Android's form sheet keeps it unused. So the screen draws one
 * only off iOS, and iOS never shows two. Read at render, so a test can set Platform.OS.
 */
export function drawsOwnGrabber(): boolean {
  return Platform.OS !== 'ios'
}

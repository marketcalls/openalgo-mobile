// The device kit's native bindings: the only file in core/auth that touches expo modules.
import * as Device from 'expo-device'
import * as Linking from 'expo-linking'
import * as WebBrowser from 'expo-web-browser'

/**
 * A Custom Tab on Android, SFSafariViewController on iOS: the user comes straight back to the
 * polling screen, and the app cannot read the page (never a WebView, PRD rule 1).
 */
export async function openInBrowserTab(url: string): Promise<void> {
  await WebBrowser.openBrowserAsync(url)
}

/** The system browser: the fallback when no browser tab can be shown. */
export async function openInSystemBrowser(url: string): Promise<void> {
  await Linking.openURL(url)
}

/** The phone's model ("Pixel 8"), or null when the platform does not say. */
export const deviceModelName = (): string | null => Device.modelName

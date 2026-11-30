// The phone's status bar (time, battery) in the colours the app's resolved theme needs: dark
// icons on the light theme, light ones on the dark theme. Without it Android drew white icons on
// the light theme's white header (pre-release UI audit, 30 Nov). The theme is the app's own
// setting (System, Dark or Light), so the bar follows it rather than the phone's scheme alone.
import { StatusBar } from 'expo-status-bar'
import { type Scheme, useTheme } from './theme'

/** expo-status-bar's style for a scheme: the icons' colour, the opposite of the background's. */
export const statusBarStyle = (scheme: Scheme): 'dark' | 'light' =>
  scheme === 'light' ? 'dark' : 'light'

export function ThemedStatusBar() {
  const { scheme } = useTheme()
  return <StatusBar style={statusBarStyle(scheme)} />
}

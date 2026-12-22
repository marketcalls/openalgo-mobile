// React Native's Switch in the v3 skin (Paper "Switch", both looks). Android draws an unstyled switch
// from the app's light native theme, so in the dark theme a switch that was off showed a black track
// on black (UX review 2026-12-07). Use this one, never react-native's, so every switch reads in both themes.
// On: accent track, onAccent knob. Off: edge-grey track (theme.ui.switchOff), text knob. Disabled: 50% opacity.
import { Switch as RNSwitch, type SwitchProps } from 'react-native'
import { useTheme } from './theme'
import { tokens } from './v3-tokens'

export function Switch(props: SwitchProps) {
  const { scheme, ui } = useTheme()
  const roles = tokens.roles[scheme]
  return (
    <RNSwitch
      trackColor={{ false: ui.switchOff.track, true: roles.accent }}
      thumbColor={props.value ? roles.onAccent : ui.switchOff.thumb}
      ios_backgroundColor={ui.switchOff.track}
      {...props}
      style={[props.disabled ? { opacity: 0.5 } : null, props.style]}
    />
  )
}

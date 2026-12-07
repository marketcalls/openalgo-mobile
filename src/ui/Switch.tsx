// React Native's Switch in the app's colours. Android draws an unstyled switch from the app's light
// native theme, so in the dark theme a switch that was off showed a black track on black (UX review
// 2026-12-07). Use this one, never react-native's, so every switch reads in both themes.
import { Switch as RNSwitch, type SwitchProps } from 'react-native'
import { useTheme } from './theme'

export function Switch(props: SwitchProps) {
  const { ui } = useTheme()
  const off = ui.switchOff
  if (!off) return <RNSwitch {...props} />
  return (
    <RNSwitch
      trackColor={{ false: off.track, true: undefined }}
      thumbColor={props.value ? undefined : off.thumb}
      ios_backgroundColor={off.track}
      {...props}
    />
  )
}

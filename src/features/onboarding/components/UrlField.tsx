import { type StyleProp, StyleSheet, TextInput, type TextStyle } from 'react-native'
import { useTheme } from '~/ui/theme'

/**
 * A server or live-feed address: no autocorrect, no capitals, the URL keyboard. `style` lays a
 * screen's own look over the field (the v3 board's address field); it does not change behaviour.
 */
export function UrlField({
  value,
  onChangeText,
  placeholder,
  label,
  editable = true,
  testID,
  style,
}: {
  value: string
  onChangeText: (text: string) => void
  placeholder: string
  label: string
  editable?: boolean
  testID: string
  style?: StyleProp<TextStyle>
}) {
  const { c } = useTheme()
  return (
    <TextInput
      testID={testID}
      accessibilityLabel={label}
      value={value}
      onChangeText={onChangeText}
      editable={editable}
      placeholder={placeholder}
      placeholderTextColor={c.mutedForeground}
      autoCorrect={false}
      spellCheck={false}
      autoCapitalize="none"
      autoComplete="off"
      keyboardType="url"
      style={[styles.input, { borderColor: c.input, color: c.foreground }, style]}
    />
  )
}

const styles = StyleSheet.create({
  input: { minHeight: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 15 },
})

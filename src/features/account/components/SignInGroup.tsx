// Account's "Sign-in" group (device sign-in design 12.1): this phone signs in as a device, with
// its name, permissions and sign-in date, and signs out of it from here. Quiet rows; the device
// id, tokens and codes are never shown.
import { useRouter } from 'expo-router'
import { StyleSheet, View } from 'react-native'
import { useAuthState } from '~/core/auth/contract'
import { ListRow } from '~/ui/ListRow'
import { Text } from '~/ui/Text'
import { MAX_SCALE, quoted, SIGN_IN_COPY } from '../signIn'

export function SignInGroup() {
  const router = useRouter()
  const a = useAuthState()
  // null only before the sign-in record has been read
  const device = a.device

  return (
    <View testID="account-signin" style={styles.signin}>
      <View style={styles.group}>
        <Text variant="heading">{SIGN_IN_COPY.heading}</Text>
        <Text testID="account-signin-method" maxFontSizeMultiplier={MAX_SCALE}>
          {SIGN_IN_COPY.device}
        </Text>
        {device ? (
          <>
            <Text testID="account-device-name" maxFontSizeMultiplier={MAX_SCALE}>
              {quoted(device.name)}
            </Text>
            <Text
              testID="account-device-scopes"
              variant="caption"
              tone="muted"
              maxFontSizeMultiplier={MAX_SCALE}
            >
              {SIGN_IN_COPY.permissions(device.scopes)}
            </Text>
            <Text
              testID="account-device-since"
              variant="caption"
              tone="muted"
              maxFontSizeMultiplier={MAX_SCALE}
            >
              {SIGN_IN_COPY.since(device.signedInAt)}
            </Text>
            {a.viewOnly ? (
              <Text testID="account-device-viewonly" maxFontSizeMultiplier={MAX_SCALE}>
                {SIGN_IN_COPY.viewOnly}
              </Text>
            ) : null}
          </>
        ) : null}
      </View>
      {/* Red and ruled off: it ends this phone's sign-in. The screen it opens explains what
          stays and asks; nothing happens until its own Sign out (UX review 2026-12-07). */}
      <View style={styles.rows}>
        <ListRow
          testID="device-sign-out"
          title={SIGN_IN_COPY.signOutDevice}
          destructive
          separated
          accessibilityHint="Asks before signing out"
          onPress={() => router.push('/account/sign-out')}
        />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  // the Account screen's gap between a group's lines and its rows (AccountScreen `body`)
  signin: { gap: 20 },
  group: { gap: 8 },
  // the screen pads 16; the row's own 16 sits at the edge, its text in line with the headings
  rows: { marginHorizontal: -16 },
})

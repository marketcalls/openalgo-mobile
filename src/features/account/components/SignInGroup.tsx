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
      <View>
        <ListRow
          testID="device-sign-out"
          title={SIGN_IN_COPY.signOutDevice}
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
})

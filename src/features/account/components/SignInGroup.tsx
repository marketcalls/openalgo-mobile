// Account's "Sign-in" group (device sign-in design 12.1): how this phone signs in, and the ways to
// the other method. An API key profile whose server offers device sign-in also gets the one-time
// migration card (design 13). Quiet rows; the device id, tokens and codes are never shown.
import { useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { z } from 'zod'
import { useAuthControl, useAuthState } from '~/core/auth/contract'
import { log } from '~/core/log/logger'
import { useServices } from '~/core/services/services'
import { Button } from '~/ui/Button'
import { ListRow } from '~/ui/ListRow'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { MAX_SCALE, OFFER_DISMISSED, quoted, SIGN_IN_COPY } from '../signIn'

/** Track B's in-app switch to device sign-in (design 12.2). */
export const DEVICE_SIGN_IN_HREF = '/account/device-sign-in'

export function SignInGroup() {
  const router = useRouter()
  const a = useAuthState()
  const device = a.method === 'device' ? a.device : null
  const on = a.availability?.kind === 'on'

  return (
    <View testID="account-signin" style={styles.signin}>
      <View style={styles.group}>
        <Text variant="heading">{SIGN_IN_COPY.heading}</Text>
        <Text testID="account-signin-method" maxFontSizeMultiplier={MAX_SCALE}>
          {device ? SIGN_IN_COPY.device : SIGN_IN_COPY.apiKey}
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
        ) : (
          <>
            {a.availability?.kind === 'unknown' ? <CheckAgain /> : null}
            {on ? <DeviceOffer onGo={() => router.push(DEVICE_SIGN_IN_HREF)} /> : null}
          </>
        )}
      </View>
      {device ? (
        <View>
          <ListRow
            testID="device-sign-out"
            title={SIGN_IN_COPY.signOutDevice}
            onPress={() => router.push('/account/sign-out')}
          />
          <ListRow
            testID="link-use-key"
            title={SIGN_IN_COPY.useKey}
            onPress={() => router.push('/account/key')}
          />
        </View>
      ) : (
        <View>
          <ListRow
            testID="link-key"
            title={SIGN_IN_COPY.changeKey}
            onPress={() => router.push('/account/key')}
          />
          {on ? (
            <ListRow
              testID="link-device-signin"
              title={SIGN_IN_COPY.useDevice}
              onPress={() => router.push(DEVICE_SIGN_IN_HREF)}
            />
          ) : null}
        </View>
      )}
    </View>
  )
}

/** The last discovery read got no usable answer: read it again on request (design 13). */
function CheckAgain() {
  const auth = useAuthControl()
  const [busy, setBusy] = useState(false)
  const check = async () => {
    setBusy(true)
    try {
      await auth.refreshAvailability()
    } catch (e) {
      log.warn('account', 'device sign-in check failed', e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Text variant="caption" tone="muted" maxFontSizeMultiplier={MAX_SCALE}>
        {SIGN_IN_COPY.checkFailed}
      </Text>
      <Button
        testID="account-device-check"
        title={SIGN_IN_COPY.checkAgain}
        variant="secondary"
        loading={busy}
        onPress={() => void check()}
      />
    </>
  )
}

/**
 * The one-time card for a 0.1.0 profile (design 13). "Not now" is kept per profile; until the
 * stored answer is read the card stays hidden, so a dismissed card never flashes.
 */
function DeviceOffer({ onGo }: { onGo: () => void }) {
  const s = useServices()
  const { c } = useTheme()
  const [dismissed, setDismissed] = useState<boolean | null>(null)

  useEffect(() => {
    let live = true
    s.storage
      .getJSON(OFFER_DISMISSED, z.boolean())
      .then((v) => live && setDismissed(v === true))
      .catch((e: unknown) => {
        log.warn('account', 'could not read the device offer choice', e)
        if (live) setDismissed(false)
      })
    return () => {
      live = false
    }
  }, [s])

  if (dismissed !== false) return null
  const dismiss = () => {
    setDismissed(true)
    s.storage.setJSON(OFFER_DISMISSED, true).catch((e: unknown) => {
      log.warn('account', 'could not store the device offer choice', e)
    })
  }
  return (
    <View testID="account-device-offer" style={[styles.card, { borderColor: c.border }]}>
      <Text style={styles.cardTitle} maxFontSizeMultiplier={MAX_SCALE}>
        {SIGN_IN_COPY.offerTitle}
      </Text>
      <Text tone="muted" maxFontSizeMultiplier={MAX_SCALE}>
        {SIGN_IN_COPY.offerBody}
      </Text>
      {/* stacked, full width: a two-up row would wrap both labels at 360 dp and font 1.3 */}
      <Button testID="account-device-offer-go" title={SIGN_IN_COPY.offerGo} onPress={onGo} />
      <Button
        testID="account-device-offer-dismiss"
        title={SIGN_IN_COPY.offerDismiss}
        variant="secondary"
        onPress={dismiss}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  // the Account screen's gap between a group's lines and its rows (AccountScreen `body`)
  signin: { gap: 20 },
  group: { gap: 8 },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 12, gap: 8 },
  cardTitle: { fontWeight: '600' },
})

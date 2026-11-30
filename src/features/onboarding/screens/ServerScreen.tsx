// Onboarding step 1 and 2 (design 7.1): the server address, the one-time http warning, then the
// version check and the device sign-in check (device-only design 3). A server that offers device
// sign-in goes to /device, one that cannot sign this phone in to /device-off, a too-old one to
// /update; anything else that fails is said here.
import { useState } from 'react'
import { ScrollView, StyleSheet } from 'react-native'
import { normalizeServerUrl } from '~/core/config/urlRules'
import { Banner } from '~/ui/Banner'
import { BrandMark } from '~/ui/BrandMark'
import { Button } from '~/ui/Button'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { UrlField } from '../components/UrlField'
import { useOnboarding } from '../context'
import { COPY, urlErrorText, usingUrl } from '../copy'
import { useServerSubmit } from '../useServerSubmit'

export function ServerScreen() {
  const { deps, draft, update } = useOnboarding()
  const { c } = useTheme()
  const [input, setInput] = useState(draft.existing?.restOrigin ?? '')
  const [askAck, setAskAck] = useState(false)
  const { busy, errors, setErrors, submit: run } = useServerSubmit()

  const check = normalizeServerUrl(input, { allowDevHosts: deps.allowDevHosts })

  const submit = async (acked: boolean) => {
    setErrors([])
    if (!check.ok) {
      setErrors([urlErrorText(check.reason)])
      return
    }
    const home = check.hostClass === 'home'
    if (check.scheme === 'http' && home && !acked) {
      setAskAck(true)
      return
    }
    setAskAck(false)
    await run(input, { host: check.host, home })
  }

  const acknowledge = () => {
    update({ httpAcked: true })
    void submit(true)
  }

  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      {/* Decorative: the header above it says "Connect to OpenAlgo". */}
      <BrandMark testID="onboarding-mark" size={56} decorative style={styles.mark} />
      <Text tone="muted">The address of your OpenAlgo server, as you open it in a browser.</Text>
      <UrlField
        testID="server-url"
        label="Server address"
        placeholder="https://algo.example.com or 192.168.1.20"
        value={input}
        editable={!busy}
        onChangeText={(next) => {
          setInput(next)
          setAskAck(false)
          setErrors([])
        }}
      />
      {check.ok && check.stripped ? (
        <Text testID="server-using" variant="caption" tone="muted">
          {usingUrl(check.url)}
        </Text>
      ) : null}
      {errors.map((line) => (
        <Text key={line} style={{ color: c.destructive }}>
          {line}
        </Text>
      ))}
      {askAck ? (
        <>
          <Banner tone="warning" text={COPY.httpWarning} />
          <Button testID="http-ack" title={COPY.httpAck} onPress={acknowledge} />
        </>
      ) : (
        <Button
          testID="server-continue"
          title="Continue"
          loading={busy}
          onPress={() => void submit(draft.httpAcked)}
        />
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16 },
  mark: { alignSelf: 'center', marginVertical: 8 },
})

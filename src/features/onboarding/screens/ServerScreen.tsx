// Onboarding step 1 and 2 (design 7.1): the server address, the one-time http warning, then the
// version check and the device sign-in check (device-only design 3). A server that offers device
// sign-in goes to /device, one that cannot sign this phone in to /device-off, a too-old one to
// /update; anything else that fails is said here.
import { useState } from 'react'
import { Platform, ScrollView, StyleSheet } from 'react-native'
import { normalizeServerUrl } from '~/core/config/urlRules'
import { Banner } from '~/ui/Banner'
import { BrandMark } from '~/ui/BrandMark'
import { Button } from '~/ui/Button'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import { UrlField } from '../components/UrlField'
import { useOnboarding } from '../context'
import { COPY, urlErrorText, usingUrl } from '../copy'
import { useServerSubmit } from '../useServerSubmit'

// The address is data, so it sets in the mono face (Paper: Geist Mono; the platform mono stands in).
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

export function ServerScreen() {
  const { deps, draft, update } = useOnboarding()
  const { c, scheme } = useTheme()
  const roles = tokens.roles[scheme]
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
      <Text style={[styles.lead, { color: roles.text2 }]}>
        The address of your OpenAlgo server, as you open it in a browser.
      </Text>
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
        style={[styles.field, { backgroundColor: roles.raised, color: roles.text }]}
      />
      {check.ok && check.stripped ? (
        <Text testID="server-using" variant="caption" style={[styles.note, { color: roles.text2 }]}>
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

// Paper "Connect to OpenAlgo" (v3 board): 32 top, 16 bottom and sides, 16 between the blocks.
const styles = StyleSheet.create({
  body: { paddingTop: 32, paddingBottom: 16, paddingHorizontal: 16, gap: 16 },
  mark: { alignSelf: 'center', marginBottom: 8 },
  lead: { fontSize: 14, lineHeight: 20 },
  // the board's 48 at least; at a larger OS font scale the field grows with its text, never clips it
  field: {
    minHeight: 48,
    borderRadius: 6,
    paddingHorizontal: 12,
    fontFamily: MONO_FONT,
    fontSize: 16,
    lineHeight: 24,
  },
  note: { fontSize: 12, lineHeight: 16, marginTop: -8 },
})

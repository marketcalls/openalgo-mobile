// What works on which OpenAlgo setup, and the lines that fix the common ones (design 7.1), then
// what the app is (About: the disclosure's three lines, always shown). Onboarding and the app's
// polling banner both open it. A contents list heads it, each entry scrolling to its section;
// the app's Help puts its "Using the app" section (`lead`) first (UX review 2026-12-07).
import { type ReactNode, useRef } from 'react'
import { Pressable, ScrollView, type ScrollViewInstance, StyleSheet, View } from 'react-native'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { DisclosureLines } from '../components/DisclosureLines'
import { ENV_LINES, HELP } from '../copy'

/** A section another screen adds ahead of the setup help. */
export type HelpSection = { id: string; title: string; content: ReactNode }

export function SetupHelpScreen({ lead }: { lead?: HelpSection } = {}) {
  const { c } = useTheme()
  const scroll = useRef<ScrollViewInstance>(null)
  const tops = useRef(new Map<string, number>())
  const code = [styles.code, { backgroundColor: c.muted, color: c.foreground }]

  const sections: (HelpSection & { testID: string })[] = [
    ...(lead ? [{ ...lead, testID: `help-${lead.id}` }] : []),
    {
      id: 'where',
      testID: 'help-where',
      title: 'What works where',
      content: HELP.matrix.map((row) => (
        <View key={row.setup} style={[styles.card, { borderColor: c.border }]}>
          <Text style={styles.setup}>{row.setup}</Text>
          <Text variant="caption" tone="muted">{`Server: ${row.rest}`}</Text>
          <Text variant="caption" tone="muted">{`Live feed: ${row.feed}`}</Text>
          <Text variant="caption">{row.note}</Text>
        </View>
      )),
    },
    {
      id: 'pc',
      testID: 'help-pc',
      title: 'OpenAlgo on your PC',
      content: (
        <>
          <Text>{HELP.envIntro}</Text>
          {ENV_LINES.map((line) => (
            <Text key={line} variant="mono" style={code}>
              {line}
            </Text>
          ))}
          <Text>{HELP.dockerRun}</Text>
        </>
      ),
    },
    {
      id: 'device',
      testID: 'help-device',
      title: HELP.device.title,
      content: HELP.device.lines.map((line) => <Text key={line}>{line}</Text>),
    },
    {
      id: 'tunnels',
      testID: 'help-tunnels',
      title: 'Tunnels',
      content: (
        <>
          <Text>{HELP.tunnels}</Text>
          <Text>{HELP.cloudflaredIntro}</Text>
          <Text variant="mono" style={code}>
            {HELP.cloudflaredRule}
          </Text>
        </>
      ),
    },
    { id: 'about', testID: 'help-disclosure', title: 'About', content: <DisclosureLines /> },
  ]

  const go = (id: string) => {
    const y = tops.current.get(id)
    if (y !== undefined) scroll.current?.scrollTo({ y, animated: true })
  }

  return (
    <ScrollView ref={scroll} contentContainerStyle={styles.body}>
      <View testID="help-contents" style={[styles.contents, { borderColor: c.border }]}>
        <Text variant="caption" tone="muted" style={styles.contentsTitle}>
          Contents
        </Text>
        {sections.map((sec) => (
          <Pressable
            key={sec.id}
            testID={`help-toc-${sec.id}`}
            accessibilityRole="button"
            accessibilityLabel={`Go to ${sec.title}`}
            onPress={() => go(sec.id)}
            style={styles.entry}
          >
            <Text style={styles.entryText}>{sec.title}</Text>
          </Pressable>
        ))}
      </View>
      {sections.map((sec) => (
        <View
          key={sec.id}
          testID={sec.testID}
          style={styles.section}
          onLayout={(e) => tops.current.set(sec.id, e.nativeEvent.layout.y)}
        >
          <Text variant="heading" accessibilityRole="header">
            {sec.title}
          </Text>
          {sec.content}
        </View>
      ))}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 24 },
  contents: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, paddingVertical: 4 },
  contentsTitle: {
    paddingHorizontal: 12,
    paddingTop: 8,
    fontWeight: '600',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  entry: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 },
  entryText: { fontWeight: '600' },
  section: { gap: 12 },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 12, gap: 2 },
  setup: { fontWeight: '600' },
  code: { borderRadius: 6, padding: 8 },
})

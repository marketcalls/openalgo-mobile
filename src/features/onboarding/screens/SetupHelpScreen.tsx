// What works on which OpenAlgo setup, and the lines that fix the common ones (design 7.1), then
// what the app is (About: the disclosure's three lines, always shown). Onboarding and the app's
// polling banner both open it. A contents list heads it, each entry scrolling to its section;
// the app's Help puts its "Using the app" section (`lead`) first (UX review 2026-12-07).
// Restyled to the Paper board "Setup help" (both looks, a74H dark and a74N light) in "OpenAlgo
// Mobile v3": a bordered contents box with 44 px rows and a chevron, 18 px section headings on 28 px,
// 16 px body on 24 px, setup cards with 14 px titles and 12 px server and feed lines, mono chips for
// the .env lines, and a raised code block for the cloudflared rule. Colours come from the theme
// (src/ui/v3-tokens.ts) only. Words, testIDs, order and the scroll behaviour are unchanged.
import { type ReactNode, useRef } from 'react'
import { Pressable, ScrollView, type ScrollViewInstance, StyleSheet, View } from 'react-native'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import { DisclosureLines } from '../components/DisclosureLines'
import { ENV_LINES, HELP } from '../copy'

/** A section another screen adds ahead of the setup help. */
export type HelpSection = { id: string; title: string; content: ReactNode }

const CHEVRON_DOWN: IconName = { ios: 'chevron.down', android: 'keyboard_arrow_down' }

export function SetupHelpScreen({ lead }: { lead?: HelpSection } = {}) {
  const { c, scheme } = useTheme()
  // The board's secondary line (server and feed) is text 2, which the theme's palette does not carry.
  const secondary = tokens.roles[scheme].text2
  const scroll = useRef<ScrollViewInstance>(null)
  const tops = useRef(new Map<string, number>())
  const chip = [styles.chip, { backgroundColor: c.muted }]
  const codeBlock = [styles.codeBlock, { backgroundColor: c.muted }]

  const sections: (HelpSection & { testID: string })[] = [
    ...(lead ? [{ ...lead, testID: `help-${lead.id}` }] : []),
    {
      id: 'where',
      testID: 'help-where',
      title: 'What works where',
      content: HELP.matrix.map((row) => (
        <View key={row.setup} testID="help-card" style={[styles.card, { borderColor: c.border }]}>
          <Text style={styles.setup}>{row.setup}</Text>
          <Text variant="caption" style={[styles.meta, { color: secondary }]}>
            {`Server: ${row.rest}`}
          </Text>
          <Text variant="caption" style={[styles.meta, { color: secondary }]}>
            {`Live feed: ${row.feed}`}
          </Text>
          <Text variant="caption" style={styles.meta}>
            {row.note}
          </Text>
        </View>
      )),
    },
    {
      id: 'pc',
      testID: 'help-pc',
      title: 'OpenAlgo on your PC',
      content: (
        <>
          <Text style={styles.para}>{HELP.envIntro}</Text>
          {ENV_LINES.map((line) => (
            <Text key={line} variant="mono" style={[styles.mono, chip]}>
              {line}
            </Text>
          ))}
          <Text style={styles.para}>{HELP.dockerRun}</Text>
        </>
      ),
    },
    {
      id: 'device',
      testID: 'help-device',
      title: HELP.device.title,
      content: HELP.device.lines.map((line) => (
        <Text key={line} style={styles.para}>
          {line}
        </Text>
      )),
    },
    {
      id: 'tunnels',
      testID: 'help-tunnels',
      title: 'Tunnels',
      content: (
        <>
          <Text style={styles.para}>{HELP.tunnels}</Text>
          <Text style={styles.para}>{HELP.cloudflaredIntro}</Text>
          <View testID="help-code" style={codeBlock}>
            <Text variant="mono" style={styles.mono}>
              {HELP.cloudflaredRule}
            </Text>
          </View>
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
    <ScrollView
      ref={scroll}
      testID="help-body"
      style={{ backgroundColor: c.background }}
      contentContainerStyle={styles.body}
    >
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
            <Icon name={CHEVRON_DOWN} size={16} color={c.mutedForeground} />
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
          <Text variant="heading" accessibilityRole="header" style={styles.heading}>
            {sec.title}
          </Text>
          {sec.content}
        </View>
      ))}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  // Board: 16 px padding, 24 px between the contents box and each section
  body: { padding: 16, gap: 24 },
  // Board: a 1 px line border on a 6 px radius, 12 px above the title and 12 px at the sides
  contents: {
    borderWidth: 1,
    borderRadius: 6,
    paddingTop: 12,
    paddingHorizontal: 12,
    paddingBottom: 4,
  },
  // Board: 12 px on 16 px, weight 600, tracking 0.06em, caps, 4 px under
  contentsTitle: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    letterSpacing: 0.72,
    textTransform: 'uppercase',
    paddingBottom: 4,
  },
  // Board: 44 px rows, the title at 16 px on 24 px, the chevron at the end
  entry: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  entryText: { flex: 1, fontSize: 16, lineHeight: 24 },
  section: { gap: 12 },
  // Board: 18 px on 28 px, weight 600
  heading: { fontSize: 18, lineHeight: 28, fontWeight: '600' },
  // Board: 16 px on 24 px body text
  para: { fontSize: 16, lineHeight: 24 },
  // Board: a setup card with a 1 px line border, 6 px radius, 12 px padding and 4 px between lines
  card: { borderWidth: 1, borderRadius: 6, padding: 12, gap: 4 },
  // Board: 14 px on 20 px, weight 600
  setup: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  // Board: 12 px on 16 px
  meta: { lineHeight: 16 },
  // Board: 13 px on 20 px mono
  mono: { fontSize: 13, lineHeight: 20 },
  // Board: a chip at the start, 4 px radius, 8 px across and 4 px down
  chip: {
    alignSelf: 'flex-start',
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  // Board: a raised block, 6 px radius, 12 px padding
  codeBlock: { borderRadius: 6, padding: 12 },
})

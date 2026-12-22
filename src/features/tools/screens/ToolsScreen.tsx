// The Tools tab (design 7.8): every tool the web frontend lists, in dense rows grouped as a trader
// looks for them, Option Chain first, under a "Tools" title as Account has its own. A tool opens when this build hosts it and the server has
// what it needs; otherwise its row says why, and a tap says it in full without opening anything.
// The v3 look is the boards "Tools / Live dark" and "Tools / Live light" (Paper file "OpenAlgo
// Mobile v3", page "PaA Tools"): the "MobileHeader" (CaE1) title, then the "ToolsBody" (CaEM) of
// three "MobileSection"s (CaE8) on the surface. The title band is the header's: on the canvas
// ground, 56 dp, 16 at the sides, over a 1 dp rule in the line colour, "Tools" 24 (600) on a 32 dp
// line, tracked -0.02em, in the text colour. Each section's micro label is 12 (500) on a 16 dp line,
// tracked 0.06em, in capitals, in text 3, 16 at the sides, 20 above and 8 below; its rows sit
// between a 1 dp rule above and below in the line colour, and the last row has no rule of its own
// (ToolTile's `last`). The body ends 24 dp under the last section.
// Departures, each to keep what the tab already promised:
// - The title is the list's first item and scrolls away under the tabs layout's pinned header,
//   which holds the status badges (the registry's flagged decision), so the board's mode plate is
//   that header's, not drawn here; the band is at least 56 dp rather than exactly, so a title
//   grown by the OS font is not clipped.
// - The micro label keeps its 1.3 cap on the font scale; its 90% width cannot be drawn in React
//   Native, and Paper's Mona Sans is not bundled, so the system face stands in.
// - The status bar and the tab bar are the system's and the tabs layout's, not this screen's.
import { type Href, useRouter } from 'expo-router'
import { useMemo, useSyncExternalStore } from 'react'
import { SectionList, StyleSheet, View } from 'react-native'
import { useServices } from '~/core/services/services'
import { toolHref } from '~/market/links'
import type { ToolEntry } from '~/market/tools/registry'
import { Text } from '~/ui/Text'
import { toast } from '~/ui/Toast'
import { type Scheme, useTheme } from '~/ui/theme'
import { ToolTile } from '../components/ToolTile'
import { gatedToast, TOOL_GROUPS, tileState, toolOf } from '../model'

type Section = { title: string; data: ToolEntry[] }

const SECTIONS: readonly Section[] = TOOL_GROUPS.map((g) => ({
  title: g.title,
  data: g.ids.flatMap((id) => {
    const t = toolOf(id)
    return t ? [t] : []
  }),
}))
const COUNT = SECTIONS.reduce((n, sec) => n + sec.data.length, 0)

/** The title band's least height (the board's header, 56). */
export const TITLE_MIN_HEIGHT = 56

/** `tools-section-0`: a section's micro label, by its place on the tab. */
export const sectionId = (i: number) => `tools-section-${i}`
/** `tools-section-end-0`: the rule under a section's rows. */
export const sectionEndId = (i: number) => `tools-section-end-${i}`

/** The Tools tab's colours for one look: literal copies of the board's values. */
export type ToolsLook = {
  /** The title band's ground. */
  canvas: string
  /** The body's ground, under the micro labels and the rows. */
  surface: string
  /** The rule under the title band, and above and below each section's rows. */
  line: string
  /** The title. */
  text: string
  /** A section's micro label. */
  text3: string
}

// Read from the Paper file "OpenAlgo Mobile v3": boards "Tools / Live dark" (a6T7; header a6T9,
// body a6T8.f, ToolsBody a6TB) and "Tools / Live light" (a6TD; header a6TH, body a6TE.f, ToolsBody
// a6TG), with the MobileHeader (CaE1), MobileSection (CaE8) and ToolsBody (CaEM) components.
const TOOLS_DARK: ToolsLook = {
  canvas: '#040404',
  surface: '#0a0a0a',
  line: '#1e1e1e',
  text: '#f3f3f3',
  text3: '#828282',
}

const TOOLS_LIGHT: ToolsLook = {
  canvas: '#f5f5f5',
  surface: '#ffffff',
  line: '#e3e3e3',
  text: '#0f0f0f',
  text3: '#6e6e6e',
}

/** The Tools tab's colours for one look (Live light or Live dark). */
export function toolsLook(scheme: Scheme): ToolsLook {
  return scheme === 'dark' ? TOOLS_DARK : TOOLS_LIGHT
}

export function ToolsScreen() {
  const s = useServices()
  const router = useRouter()
  const { scheme } = useTheme()
  const look = toolsLook(scheme)
  const caps = useSyncExternalStore(s.caps.subscribe, s.caps.get)
  const states = useMemo(
    () => new Map(SECTIONS.flatMap((sec) => sec.data).map((t) => [t.id, tileState(t.id, caps)])),
    [caps],
  )

  const open = (t: ToolEntry) => {
    const state = states.get(t.id) ?? tileState(t.id, caps)
    if (state.kind === 'open') router.push(toolHref(t.id) as Href)
    else toast(gatedToast(state, caps?.version ?? null))
  }

  return (
    <SectionList
      testID="tools-grid"
      sections={SECTIONS}
      keyExtractor={(t) => t.id}
      // twenty rows: all of them at once (a section's header and footer count as items), so the
      // list never fills in under a fast scroll
      initialNumToRender={COUNT + 2 * SECTIONS.length}
      stickySectionHeadersEnabled={false}
      style={{ backgroundColor: look.surface }}
      contentContainerStyle={styles.body}
      ListHeaderComponent={
        <View
          testID="tools-title-band"
          style={[styles.band, { backgroundColor: look.canvas, borderBottomColor: look.line }]}
        >
          <Text
            testID="tools-title"
            variant="title"
            accessibilityRole="header"
            numberOfLines={1}
            style={[styles.title, { color: look.text }]}
          >
            Tools
          </Text>
        </View>
      }
      renderSectionHeader={({ section }) => {
        const i = SECTIONS.indexOf(section)
        return (
          <View
            testID={sectionId(i)}
            style={[styles.header, { backgroundColor: look.surface, borderBottomColor: look.line }]}
          >
            <Text maxFontSizeMultiplier={1.3} style={[styles.headerText, { color: look.text3 }]}>
              {section.title}
            </Text>
          </View>
        )
      }}
      renderSectionFooter={({ section }) => (
        <View
          testID={sectionEndId(SECTIONS.indexOf(section))}
          style={[styles.end, { backgroundColor: look.line }]}
        />
      )}
      renderItem={({ item, index, section }) => (
        <ToolTile
          tool={item}
          state={states.get(item.id) ?? { kind: 'later' }}
          last={index === section.data.length - 1}
          onPress={() => open(item)}
        />
      )}
    />
  )
}

const styles = StyleSheet.create({
  // the body ends 24 dp under the last section (ToolsBody)
  body: { paddingBottom: 24 },
  // the header's band: at least 56 dp, 16 at the sides, a 1 dp rule under it
  band: {
    minHeight: TITLE_MIN_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    borderBottomWidth: 1,
  },
  // the tab title: 24 on a 32 dp line, 600, tracked -0.02em
  title: {
    flex: 1,
    minWidth: 0,
    fontSize: 24,
    lineHeight: 32,
    fontWeight: '600',
    letterSpacing: -0.48,
  },
  // the micro label, 16 at the sides, 20 above and 8 below, over the rule above the rows
  header: { paddingHorizontal: 16, paddingTop: 20, paddingBottom: 8, borderBottomWidth: 1 },
  // 12 on a 16 dp line, 500, tracked 0.06em, in capitals
  headerText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.72,
    textTransform: 'uppercase',
  },
  // the rule under a section's rows
  end: { height: 1 },
})

// A page opened from the instrument sheet whose Back returns to the sheet (the market depth page,
// UX re-score 2026-12-07: Back landed on the bare watchlist).
//
// Android pushes the page over the sheet's transparent modal, which stays mounted under it, so
// Back pops back to the same sheet. UIKit puts a screen pushed after a modal beneath the modal, so
// iOS replaces the sheet, as it does for every page the sheet opens; until 0.5.1 Back there then
// went to the watchlist. The page now knows it came from the sheet (`?from=sheet`) and, on iOS,
// its header's Back opens the sheet again in its place; the edge swipe, which would pop to the
// watchlist without asking, is off on that page.
import { type Href, Stack, useRouter } from 'expo-router'
import { Platform, Pressable, StyleSheet } from 'react-native'
import { instrumentHref } from '~/market/links'
import { Icon } from '~/ui/Icon'

/** The `from` param of a page that replaced the sheet on iOS. */
export const FROM_SHEET = 'sheet'

type Nav = { push(href: Href): void; replace(href: Href): void }

/** Opens `href` from the sheet so that its Back returns to the sheet, on either platform. */
export function openOverSheet(router: Nav, href: string) {
  if (Platform.OS === 'ios') router.replace(`${href}?from=${FROM_SHEET}` as Href)
  else router.push(href as Href)
}

/** The sheet again, in place of the page that replaced it. */
export function backToSheet(router: Nav, exchange: string, symbol: string) {
  router.replace(instrumentHref(exchange, symbol) as Href)
}

/**
 * The header of a page opened over the sheet: on iOS, when the page replaced the sheet, a Back that
 * opens the sheet again and no edge swipe; elsewhere nothing changes.
 */
export function SheetBack({
  from,
  exchange,
  symbol,
}: {
  from: string | undefined
  exchange: string
  symbol: string
}) {
  const router = useRouter()
  if (Platform.OS !== 'ios' || from !== FROM_SHEET) return null
  return (
    <Stack.Screen
      options={{
        gestureEnabled: false,
        headerLeft: () => (
          <Pressable
            testID="sheet-back"
            accessibilityRole="button"
            accessibilityLabel="Back"
            hitSlop={12}
            style={styles.back}
            onPress={() => backToSheet(router, exchange, symbol)}
          >
            <Icon name={{ ios: 'chevron.backward', android: 'arrow_back' }} size={22} />
          </Pressable>
        ),
      }}
    />
  )
}

const styles = StyleSheet.create({
  back: { paddingRight: 8, paddingVertical: 4 },
})

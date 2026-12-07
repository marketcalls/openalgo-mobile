import { render, screen } from '@testing-library/react-native'
import { Platform, StyleSheet, Text } from 'react-native'
import { SafeAreaInsetsContext } from 'react-native-safe-area-context'
import { Sheet } from './Sheet'

const INSETS = { top: 24, right: 0, bottom: 32, left: 0 }

async function renderSheet(insets: typeof INSETS | null) {
  await render(
    <SafeAreaInsetsContext.Provider value={insets}>
      <Sheet visible onClose={() => {}}>
        <Text>Done</Text>
      </Sheet>
    </SafeAreaInsetsContext.Provider>,
  )
  return StyleSheet.flatten(screen.getByTestId('sheet-card').props.style)
}

// UX review 2026-12-07: the watchlist's sheets ended their buttons on the gesture bar
describe.each(['android', 'ios'] as const)('%s', (os) => {
  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', os)
  })

  test('the last button ends above the bottom safe area (the gesture bar or home indicator)', async () => {
    expect((await renderSheet(INSETS)).paddingBottom).toBe(16 + INSETS.bottom)
  })

  test('without a safe-area provider it pads as before', async () => {
    expect((await renderSheet(null)).paddingBottom).toBe(16)
  })
})

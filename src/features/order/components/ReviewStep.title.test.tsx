// Where the review's mode badge sits by its title: beside it on the ticket, as before; under it, 8
// dp down and at its own width, for a sheet whose title is the order's side and contract (a tool's
// held order, modeUnderTitle), so that title has the whole width (review 2026-12-22).
import { render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { usePrefs } from '~/core/config/prefs'
import { Text } from '~/ui/Text'
import { ThemeProvider } from '~/ui/theme'
import { ReviewStep } from './ReviewStep'

type Node = { type: string; props: Record<string, unknown>; parent: Node | null }
const styleOf = (n: Node) =>
  (StyleSheet.flatten(n.props.style as never) ?? {}) as Record<string, unknown>

async function draw(modeUnderTitle?: boolean) {
  usePrefs.setState({ theme: 'dark' })
  await render(
    <ThemeProvider>
      <ReviewStep
        title={<Text testID="the-title">SELL BANKNIFTY30DEC2658000PE</Text>}
        modeUnderTitle={modeUnderTitle}
        summary="LIMIT 2L (150) @ 120.50"
        split={null}
        side="SELL"
        mode="live"
        onRetryRead={() => {}}
        bookPending={false}
        otherOut={false}
        earlier={null}
        sending={false}
        blocked={false}
        onConfirm={() => {}}
        onBack={() => {}}
      />
    </ThemeProvider>,
  )
  const title = screen.getByTestId('the-title') as unknown as Node
  const badge = screen.getByTestId('review-mode-badge') as unknown as Node
  return { title, badge }
}

describe("the review's mode badge by its title", () => {
  test('the ticket: beside the title, in one row, as before', async () => {
    const { title, badge } = await draw()
    const row = title.parent as Node
    expect(styleOf(row)).toMatchObject({ flexDirection: 'row', alignItems: 'center', gap: 8 })
    // the badge's plate is the row's own child
    expect(badge.parent?.parent).toBe(row)
    expect(screen.getByTestId('review-mode-badge').props.children).toBe('LIVE')
  })

  test('modeUnderTitle: the title has the whole width, the badge 8 dp under it at its own width', async () => {
    const { title, badge } = await draw(true)
    const column = title.parent as Node
    const st = styleOf(column)
    expect(st.flexDirection).toBeUndefined()
    expect(st.gap).toBe(8)
    // the badge's plate sits in a holder that keeps it to its own width, in the same column
    const holder = badge.parent?.parent as Node
    expect(holder.parent).toBe(column)
    expect(styleOf(holder).alignSelf).toBe('flex-start')
    expect(screen.getByTestId('review-mode-badge').props.children).toBe('LIVE')
  })
})

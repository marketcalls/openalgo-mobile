import { awaitSymbolPick, deliverSymbolPick, PICK_TOKEN } from './symbolPick'

const TCS = { exchange: 'NSE', symbol: 'TCS' }
const INFY = { exchange: 'NSE', symbol: 'INFY' }

test('a token is delivered once; a cancelled or replaced waiter gets nothing', () => {
  const first = jest.fn()
  const a = awaitSymbolPick(first)
  expect(a.token).toMatch(PICK_TOKEN)
  // a token nobody waits on
  expect(deliverSymbolPick('abc123def456', TCS)).toBe(false)
  // only the two fields go on, whatever else the row carried
  expect(deliverSymbolPick(a.token, { ...TCS, name: 'TCS LTD', lotsize: 1 } as typeof TCS)).toBe(
    true,
  )
  expect(first.mock.calls).toEqual([[TCS]])
  // once
  expect(deliverSymbolPick(a.token, INFY)).toBe(false)
  expect(first).toHaveBeenCalledTimes(1)

  // cancelled: nothing reaches it
  const second = jest.fn()
  const b = awaitSymbolPick(second)
  expect(b.token).not.toBe(a.token)
  b.cancel()
  expect(deliverSymbolPick(b.token, TCS)).toBe(false)
  expect(second).not.toHaveBeenCalled()

  // replaced: one waiter at a time, and the last one's cancel leaves the new one waiting
  const third = jest.fn()
  const fourth = jest.fn()
  const c = awaitSymbolPick(third)
  const d = awaitSymbolPick(fourth)
  expect(deliverSymbolPick(c.token, TCS)).toBe(false)
  c.cancel()
  expect(deliverSymbolPick(d.token, INFY)).toBe(true)
  expect(third).not.toHaveBeenCalled()
  expect(fourth.mock.calls).toEqual([[INFY]])
  // a cancel after the delivery changes nothing
  d.cancel()
  expect(deliverSymbolPick(d.token, INFY)).toBe(false)
})

test('tokens are 12 lower-case letters or digits, and differ', () => {
  const tokens = new Set<string>()
  for (let i = 0; i < 50; i++) {
    const w = awaitSymbolPick(() => {})
    expect(w.token).toMatch(PICK_TOKEN)
    tokens.add(w.token)
    w.cancel()
  }
  expect(tokens.size).toBe(50)
  for (const bad of ['', 'ABC123DEF456', 'abc123def45', 'abc123def4567', 'abc-123def45']) {
    expect([bad, PICK_TOKEN.test(bad)]).toEqual([bad, false])
  }
})

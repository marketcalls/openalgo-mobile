// The chart's symbol button and the search it opens (0.3.0 design 8.5). The chart waits for a
// pick under a token it puts in search's route (`/search?pick=<token>`); search hands the row it
// picked back under that token, and the chart asks its page to show it, in place. One chart waits
// at a time: a new wait cancels the last. A token is good for one delivery, and a chart that
// closes cancels its wait, so a pick that comes later, or under a token nobody issued, reaches
// nobody: search then opens the instrument as it would without one.

export type PickedInst = { exchange: string; symbol: string }

/** What a token looks like: what a route param must match before search passes it on. */
export const PICK_TOKEN = /^[a-z0-9]{12}$/

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'
const TOKEN_LENGTH = 12

const newToken = (): string => {
  let t = ''
  for (let i = 0; i < TOKEN_LENGTH; i++) t += ALPHABET[Math.floor(Math.random() * ALPHABET.length)]
  return t
}

type Waiter = { token: string; onPick: (inst: PickedInst) => void }
let waiting: Waiter | null = null

/** Waits for search's pick under a new token; cancel() drops the wait if it is still this one. */
export function awaitSymbolPick(onPick: (inst: PickedInst) => void): {
  token: string
  cancel(): void
} {
  let token = newToken()
  while (token === waiting?.token) token = newToken()
  const me: Waiter = { token, onPick }
  waiting = me
  return {
    token,
    cancel() {
      if (waiting === me) waiting = null
    },
  }
}

/** Hands a pick to the chart waiting on `token`, once: false when nobody waits on it. */
export function deliverSymbolPick(token: string, inst: PickedInst): boolean {
  const w = waiting
  if (w === null || w.token !== token) return false
  waiting = null
  // the instrument alone: a search row carries more
  w.onPick({ exchange: inst.exchange, symbol: inst.symbol })
  return true
}

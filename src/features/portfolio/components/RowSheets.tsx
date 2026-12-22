// The sheets a Portfolio row opens (Kite's): a position's figures with Close, Add and Chart, a
// holding's with Sell, Add and Chart, and the positions' overflow with Close all. Each order
// button takes the colour of the side it sends (a long's Close is a SELL, a short's a BUY), so
// BUY is blue and SELL orange everywhere. A view-only phone, a blocked broker or a close still out
// disables the order buttons, and the sheet says why.
// The v3 look is the board "Portfolio / Live dark / Position sheet" and "Portfolio / Live light /
// Position sheet" (Paper file "OpenAlgo Mobile v3", page "Pa9 Portfolio"), the component
// "ActionSheetBody" (CaEK) in the overlay: the symbol in the mono face 18 over the exchange and
// product in mono 12, the close glyph at the right; the figures two to a line in a square box on
// the canvas ground inside a 1 dp line, a caption label over each mono 14 figure, the P&L in profit
// green or loss red; then the notes (the board's neutral note: 14 in text 2) and the actions, 8 dp
// apart: Close in the colour of the side it sends and Add in the position's (BUY blue, SELL
// orange), Chart a raised secondary under them. The holding sheet and the positions' overflow take
// the same component's look; the board draws neither.
// Departures: the buttons keep the app's 48 dp target (the board draws 44); a long figure keeps
// 8 dp off its neighbouring cell (the board has none); the sheet's own frame (its ground, corners,
// grabber, scrim and shadow) stays the shared Sheet's (src/ui/Sheet), which every sheet in the app
// uses, so it draws on the surface rather than the board's overlay ground (every text here keeps
// 4.5:1 on either, pinned in RowSheets.look.test.ts); the view-only reason stays the shared
// ViewOnlyNote in its warning colours.
import type { ReactNode } from 'react'
import { StyleSheet } from 'react-native'
import type { LivePnl } from '~/market/books/livePnl'
import type { HoldingRow, PositionRow } from '~/market/books/schemas'
import {
  ActionSheet,
  type ActionSheetLook,
  type SheetAction,
  SheetFigures,
} from '~/market/components/ActionSheet'
import { ViewOnlyNote } from '~/market/components/ViewOnlyNote'
import type { Side } from '~/market/types'
import { fmtPct, fmtPrice, fmtQty, fmtRupee, fmtSignedRupee } from '~/ui/format'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { CLOSE_ALL_OUT, CLOSE_OUT } from '../hooks/usePositionWrites'
import { holdingId } from './HoldingRow'
import { pnlTone, positionId } from './PositionRow'

/** `+₹9.00 (+0.90%)`, or the amount alone when the percentage is not known. */
const pnlText = (live: LivePnl) =>
  live.pnlPct === undefined
    ? fmtSignedRupee(live.pnl)
    : `${fmtSignedRupee(live.pnl)} (${fmtPct(live.pnlPct)})`

const variantOf = (side: Side) => (side === 'BUY' ? 'buy' : 'sell')
const other = (side: Side): Side => (side === 'BUY' ? 'SELL' : 'BUY')

/** The row sheets' colours for one look: literal copies of the board's values. */
export type RowSheetLook = ActionSheetLook & {
  /**
   * The board's sheet ground, kept for reference: the shared Sheet draws its own (the surface),
   * and every text here is checked against both.
   */
  overlay: string
}

// Read from the Paper file "OpenAlgo Mobile v3": board "Portfolio / Live light / Position sheet"
// (a6SC; sheet a6SE.d, head a6SF.b, figures a6SF.h, P&L a6SF.k@P&L) and "Portfolio / Live dark /
// Position sheet" (a6R0; sheet a6RA.d, head a6RB.b, figures a6RB.h, P&L a6RB.k@P&L), with the
// ActionSheetBody component's tones (CaEK: its note in text 2, a P&L in loss red below zero).
const ROW_SHEET_LIGHT: RowSheetLook = {
  overlay: '#ffffff',
  canvas: '#f5f5f5',
  line: '#e3e3e3',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
  profit: '#007a34',
  loss: '#cd1622',
}

const ROW_SHEET_DARK: RowSheetLook = {
  overlay: '#171717',
  canvas: '#040404',
  line: '#1e1e1e',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
  profit: '#3ddf7d',
  loss: '#ff5e5e',
}

/** The row sheets' colours for one look (Live light or Live dark). */
export function rowSheetLook(scheme: Scheme): RowSheetLook {
  return scheme === 'dark' ? ROW_SHEET_DARK : ROW_SHEET_LIGHT
}

/** The row sheets' look for the theme in force. */
const useLook = () => rowSheetLook(useTheme().scheme)

/** A line of the sheet's own over the actions: the board's neutral note, 14 in text 2. */
const noteStyle = (look: RowSheetLook) => [styles.note, { color: look.text2 }]

/** Why the order buttons wait, beside the view-only reason. */
function Notes({ out, look }: { out: string | null; look: RowSheetLook }) {
  return (
    <>
      <ViewOnlyNote />
      {out ? (
        <Text testID="pf-sheet-out" style={noteStyle(look)}>
          {out}
        </Text>
      ) : null}
    </>
  )
}

export function PositionSheet(p: {
  row: PositionRow
  live: LivePnl
  /** Blocked, view only, a write of the tab's on its way, or this position's close out. */
  ordersDisabled: boolean
  /** A close of this position (or close all) is out: Close waits for it. */
  closeOut: boolean
  onCloseOne: () => void
  onAdd: (side: Side) => void
  onChart: () => void
  onClose: () => void
}) {
  const look = useLook()
  const { row: r, live } = p
  const id = positionId(r)
  const open = r.quantity !== 0
  // a long is closed by a SELL and added to by a BUY; a short the other way round
  const side: Side = r.quantity > 0 ? 'BUY' : 'SELL'
  const orders: SheetAction[] = open
    ? [
        {
          testID: `pos-close-${id}`,
          label: `Close (${other(side)} ${fmtQty(Math.abs(r.quantity))})`,
          variant: variantOf(other(side)),
          disabled: p.ordersDisabled || p.closeOut,
          onPress: p.onCloseOne,
        },
        {
          testID: `pos-add-${id}`,
          label: `Add (${side})`,
          variant: variantOf(side),
          disabled: p.ordersDisabled,
          onPress: () => p.onAdd(side),
        },
      ]
    : []
  return (
    <ActionSheet
      testID="pos-sheet"
      title={r.symbol}
      subtitle={`${r.exchange} · ${r.product}${open ? '' : ' · closed'}`}
      look={look}
      note={open ? <Notes out={p.closeOut ? CLOSE_OUT : null} look={look} /> : null}
      actions={[
        ...(orders.length ? [orders] : []),
        [{ testID: `pos-chart-${id}`, label: 'Chart', variant: 'secondary', onPress: p.onChart }],
      ]}
      onClose={p.onClose}
    >
      <SheetFigures
        look={look}
        figures={[
          { testID: 'pos-sheet-qty', label: 'Net qty', value: fmtQty(r.quantity) },
          { testID: 'pos-sheet-avg', label: 'Avg price', value: fmtPrice(r.average_price) },
          { testID: 'pos-sheet-ltp', label: 'LTP', value: fmtPrice(live.ltp) },
          {
            testID: 'pos-sheet-pnl',
            label: 'P&L',
            value: pnlText(live),
            tone: pnlTone(live.pnl),
          },
        ]}
      />
    </ActionSheet>
  )
}

export function HoldingSheet(p: {
  row: HoldingRow
  live: LivePnl
  /** The holding's P&L on the day, when its previous close is known. */
  dayPnl: number | undefined
  /** Blocked or view only. */
  ordersDisabled: boolean
  onSell: () => void
  onAdd: () => void
  onChart: () => void
  onClose: () => void
}) {
  const look = useLook()
  const { row: r, live } = p
  const id = holdingId(r)
  const value = live.ltp === undefined ? undefined : live.ltp * r.quantity
  const invested = r.average_price === undefined ? undefined : r.average_price * r.quantity
  return (
    <ActionSheet
      testID="hold-sheet"
      title={r.symbol}
      subtitle={`${r.exchange} · ${r.product}`}
      look={look}
      note={<Notes out={null} look={look} />}
      actions={[
        [
          {
            testID: `hold-sell-${id}`,
            label: `Sell (${fmtQty(r.quantity)})`,
            variant: 'sell',
            disabled: p.ordersDisabled,
            onPress: p.onSell,
          },
          {
            testID: `hold-add-${id}`,
            label: 'Add (BUY)',
            variant: 'buy',
            disabled: p.ordersDisabled,
            onPress: p.onAdd,
          },
        ],
        [{ testID: `hold-chart-${id}`, label: 'Chart', variant: 'secondary', onPress: p.onChart }],
      ]}
      onClose={p.onClose}
    >
      <SheetFigures
        look={look}
        figures={[
          { testID: 'hold-sheet-qty', label: 'Qty', value: fmtQty(r.quantity) },
          { testID: 'hold-sheet-avg', label: 'Avg price', value: fmtPrice(r.average_price) },
          { testID: 'hold-sheet-ltp', label: 'LTP', value: fmtPrice(live.ltp) },
          {
            testID: 'hold-sheet-pnl',
            label: 'P&L',
            value: pnlText(live),
            tone: pnlTone(live.pnl),
          },
          {
            testID: 'hold-sheet-day',
            label: "Day's P&L",
            value: fmtSignedRupee(p.dayPnl),
            tone: pnlTone(p.dayPnl),
          },
          { testID: 'hold-sheet-value', label: 'Current value', value: fmtRupee(value) },
          { testID: 'hold-sheet-invested', label: 'Invested', value: fmtRupee(invested) },
        ]}
      />
    </ActionSheet>
  )
}

/**
 * The positions' overflow: Close all, out of the tab's prime position. Its confirm says what it
 * does; a close still out holds it.
 */
export function PositionsMoreSheet(p: {
  open: number
  disabled: boolean
  closeOut: boolean
  onCloseAll: () => void
  onClose: () => void
}): ReactNode {
  const look = useLook()
  return (
    <ActionSheet
      testID="pf-more-sheet"
      title="Positions"
      subtitle={`${p.open} open`}
      look={look}
      note={
        <>
          <Text testID="pf-more-note" style={noteStyle(look)}>
            Close all sends a MARKET order for every open position in the account, after a confirm.
          </Text>
          <Notes out={p.closeOut ? CLOSE_ALL_OUT : null} look={look} />
        </>
      }
      actions={[
        [
          {
            testID: 'pf-close-all',
            label: `Close all ${p.open} ${p.open === 1 ? 'position' : 'positions'}`,
            variant: 'sell',
            disabled: p.disabled || p.closeOut,
            onPress: p.onCloseAll,
          },
        ],
      ]}
      onClose={p.onClose}
    />
  )
}

const styles = StyleSheet.create({
  // the board's note: the sans face 14 on a 20 line
  note: { fontSize: 14, lineHeight: 20 },
})

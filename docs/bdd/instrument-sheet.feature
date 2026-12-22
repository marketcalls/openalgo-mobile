@area:instrument-sheet
Feature: Instrument sheet
  A draggable sheet for any symbol, with BUY and SELL, Chart, the option chain where it has one,
  Create GTT where the server serves GTT, Depth, inline market depth and the quote details.

  Background:
    Given the phone is signed in with Trading on the live feed

  @MOB-IS-01 @e2e:watchlist-kite.yaml @unit:src/features/instrument/instrument.test.tsx
  Scenario: The sheet for a stock
    Given the server serves GTT for the broker in this mode
    When the trader opens RELIANCE from the watchlist
    Then the sheet shows the symbol, the exchange, the last price and the change in its colour
    And one row of actions holds Chart, the Option chain when the stock lists options, Create GTT and Depth, never wrapped
    And BUY and SELL are pinned in the footer

  @MOB-IS-01 @unit:src/features/instrument/instrument.test.tsx
  Scenario Outline: What an index or a dead contract offers
    When the trader opens <instrument>
    Then the sheet <offers>

    Examples:
      | instrument                 | offers                                                          |
      | NIFTY                      | no BUY, SELL, Depth or GTT, and its own option chain            |
      | INDIAVIX                   | no option chain                                                 |
      | an expired contract        | "Expired or unknown" and nothing else                           |

  @MOB-IS-02 @MOB-SAFE-10 @unit:src/features/instrument/instrument.test.tsx
  Scenario: A view-only phone
    Given the device was signed in without Trading
    When the trader opens a stock's sheet
    Then BUY, SELL and Create GTT are disabled with the reason over them
    And the sheet shows View only next to the mode plate

  @MOB-IS-02 @e2e:trading-analyzer.yaml @unit:src/features/instrument/instrument.test.tsx
  Scenario: BUY opens the order ticket
    When the trader taps BUY on the sheet
    Then the order ticket replaces the sheet on the BUY side

  @MOB-IS-03 @unit:src/features/instrument/instrument.test.tsx
  Scenario: What is held
    Given the trader holds the stock and has an open position in it
    Then the sheet shows the holding at its average and each position with its product
    And each carries its P&L at the live price in the colour of its sign

  @MOB-IS-04 @MOB-MD-02 @unit:src/features/instrument/instrument.test.tsx
  Scenario: Inline depth opens a limit ticket at a level
    Given the sheet shows the depth ladder
    When the trader taps a bid
    Then a SELL LIMIT ticket opens at that bid's price

  @MOB-IS-04 @e2e:watchlist-kite.yaml @unit:src/features/instrument/instrument.test.tsx @unit:src/features/instrument/components/QuoteDetails.look.test.tsx
  Scenario: Quote details at full height
    When the trader drags the sheet to full height
    Then the quote details show Open, High, Low and Prev close, and for a traded instrument Volume, Avg price, Last qty and Last trade
    And a figure the quote does not carry is left out

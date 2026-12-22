@area:arbitrage
Feature: Arbitrage
  A native scanner of futures calendar spreads on NFO and MCX, ranked, with both legs sent as one
  basket through the basket review.

  Background:
    Given the phone is signed in with Trading on the live feed
    And the Arbitrage tool is open

  @MOB-AR-01 @unit:src/features/arbitrage/arbitrage.test.tsx
  Scenario: Only visible legs are held on the feed
    Given about 900 contracts are listed
    Then only the visible legs are held on the feed, never more than 200
    And legs scrolled away are released after 2 s

  @MOB-AR-01 @unit:src/features/arbitrage/arbitrage.test.tsx
  Scenario: The scanner's snapshots
    When the scanner opens
    Then it reads two multiquotes calls at open, then one round every 60 s while shown, and none while hidden
    And it re-ranks only at the top, idle, with no sheet open; otherwise it offers a Re-rank pill

  @MOB-AR-01 @unit:src/features/arbitrage/arbitrage.test.tsx
  Scenario: After hours
    Given NFO is closed and MCX is trading
    When the scanner opens
    Then it opens on MCX

  @MOB-AR-02 @MOB-OT-07 @e2e:arbitrage-analyzer.yaml @unit:src/features/arbitrage/arbitrage.test.tsx
  Scenario: Trade a NIFTY near-next spread in ANALYZE
    Given the server is in ANALYZE mode
    When the trader opens the NIFTY near-next row and taps Review spread with no scroll
    Then the basket review shows both legs with the ANALYZE plate and Confirm in view
    When the trader confirms
    Then one basketorder with the strategy tag calendar_arbitrage is sent
    And it reads "Sandbox · 2 of 2 legs placed"

  @MOB-AR-02 @MOB-SAFE-10 @unit:src/features/arbitrage/arbitrage.test.tsx
  Scenario: A view-only phone on Arbitrage
    Given the device was signed in without Trading
    When the trader opens a spread's trade sheet
    Then Review spread is disabled with the reason over it

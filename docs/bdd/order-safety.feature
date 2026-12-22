@area:order-safety @safety
Feature: Order safety
  Every write to the trader's broker goes through one shared path that shows the server's mode,
  reads it again before sending, sends once and never retries.

  How each write is confirmed before anything is sent:
    - a new order, a GTT, a basket and a tool's order: a review screen with the LIVE or ANALYZE plate;
    - modify: the modify sheet's confirm, with the plate;
    - cancel, cancel all, a GTT cancel, close one and close all: a native confirm titled "LIVE · ..." or "ANALYZE · ...";
    - a chart BUY or SELL with one-tap trading on: no review. One-tap is off until the trader turns it on.

  Background:
    Given the phone is signed in with Trading
    And the broker session is logged in

  @MOB-SAFE-01 @e2e:gtt-analyzer.yaml @e2e:trading-semiauto.yaml @unit:src/ui/StatusBadges.test.tsx
  Scenario Outline: The LIVE/ANALYZE plate shows the server's mode
    Given the server is in <mode> mode
    When the trader opens any screen that can place an order
    Then its plate reads <mode> in <tone>

    Examples:
      | mode    | tone                 |
      | LIVE    | the danger tone      |
      | ANALYZE | the accent colour    |

  @MOB-SAFE-01 @unit:src/features/account/account.test.tsx
  Scenario: The phone never switches the mode
    When the trader opens Account
    Then there is no LIVE/ANALYZE switch
    And it says "On a signed-in device, switch LIVE and ANALYZE on the OpenAlgo web."

  @MOB-SAFE-02 @unit:src/features/order/ticket.test.tsx @unit:src/market/orders/submit.test.ts
  Scenario: A mode that changed since the review sends nothing
    Given the trader reviewed an order in ANALYZE
    And the server switched to LIVE after the review
    When the trader confirms
    Then the app reads the mode again before sending
    And nothing is sent
    And the review shows again with the LIVE plate

  @MOB-SAFE-02 @unit:src/market/orders/confirmWrite.test.ts @unit:src/features/orders/orders.test.tsx
  Scenario: A cancel confirm names the mode it read
    Given the server is in ANALYZE mode
    When the trader cancels an open order
    Then the native confirm's title starts with ANALYZE
    And the cancel is checked against that mode before it goes

  @MOB-SAFE-03 @unit:src/features/order/ticket.test.tsx @unit:src/features/portfolio/portfolio.test.tsx
  Scenario: A LIVE reply after an ANALYZE review is a danger notice
    Given the trader reviewed an order in ANALYZE
    When the reply carries no sandbox mark
    Then the app says the order was placed in LIVE mode and "The server switched to LIVE after your review."
    And it plays the error haptic and never shows a success

  @MOB-SAFE-04 @e2e:trading-semiauto.yaml @unit:src/market/orders/liveRisk.test.ts @unit:src/features/order/ticket.test.tsx
  Scenario: The first LIVE order shows the Live order notice once
    Given the server is in LIVE mode
    And no LIVE order was placed on this install
    When the trader confirms an order
    Then the app shows "Live order" with "This order goes to your broker and uses real money. Most individual traders in equity F&O lose money (SEBI studies). Only trade what you can afford to lose."
    When the trader taps "I understand"
    Then the mode is read again and the order goes
    And the notice is not shown for later orders

  @MOB-SAFE-04 @unit:src/features/order/ticket.test.tsx
  Scenario: Cancel on the Live order notice sends nothing
    Given the Live order notice is open
    When the trader taps Cancel
    Then nothing is sent and the review stays as it was

  @MOB-SAFE-04 @unit:src/market/orders/submit.test.ts
  Scenario Outline: Which writes ask the Live order notice
    Given the server is in LIVE mode and the notice was never acknowledged
    When the trader confirms <write>
    Then the notice <shows>

    Examples:
      | write              | shows      |
      | a new order        | is shown   |
      | a modify           | is shown   |
      | a close all        | is shown   |
      | a GTT              | is shown   |
      | a basket           | is shown   |
      | a cancel           | is not shown |
      | a cancel all       | is not shown |
      | a GTT cancel       | is not shown |

  @MOB-SAFE-05 @unit:src/market/orders/guard.test.tsx @unit:src/features/order/ticket.test.tsx @unit:src/features/chart/bar.test.tsx
  Scenario: A double tap sends one order
    Given an order is on its review
    When the trader taps confirm twice quickly
    Then exactly one placeorder is sent
    And two taps on the chart bar less than 120 ms apart are one trade

  @MOB-SAFE-06 @unit:src/features/order/ticket.test.tsx @unit:src/features/gtt/gtt.test.tsx
  Scenario: No biometric prompt on a LIVE order
    Given biometrics are enrolled on the phone
    When the trader confirms a LIVE order
    Then no biometric prompt is shown and the order goes once

  @MOB-SAFE-07 @unit:src/market/linkGuard.test.ts @unit:test/app/nativeIntent.test.tsx
  Scenario Outline: Orders cannot be opened from a link
    When a link from outside the app opens <route>
    Then the app opens the instrument sheet or the watchlist instead
    And it says "Orders can't be opened from a link"
    And no ticket opens

    Examples:
      | route                 |
      | /order/new            |
      | /order/{id}/modify    |
      | /gtt/new              |
      | /gtt/{id}/modify      |

  @MOB-SAFE-08 @unit:src/features/portfolio/portfolio.test.tsx
  Scenario: A position with a working exit is not closed again
    Given a position has a working order on its closing side
    When the trader taps Close
    Then no confirm is shown and nothing is sent
    And the line names the working order

  @MOB-SAFE-09 @unit:src/features/account/account.test.tsx @unit:src/core/config/prefs.test.ts
  Scenario: One-tap trading is off until the trader turns it on
    Given a fresh install
    When the trader opens Account
    Then One-tap trading reads Off
    When the trader turns on One-tap chart trading
    Then the app asks "Turn on one-tap trading?" with "BUY and SELL on the chart will send a MARKET order at once, with no review, in the segment's product and quantity set here."

  @MOB-SAFE-09 @unit:src/features/chart/intents.test.tsx @unit:src/market/orders/oneTap.test.ts
  Scenario: With one-tap on, BUY in the chart's bar sends one MARKET order
    Given one-tap trading is on with NRML and 1 lot for F&O
    When the trader taps BUY in the bar of an NFO contract's chart
    Then the mode is read and one MARKET order with the strategy tag mobile-chart is sent
    And a tap during the send is ignored

  @MOB-SAFE-09 @unit:src/features/chart/intents.test.tsx
  Scenario Outline: One-tap sends nothing when it should not
    Given one-tap trading is on
    When the trader taps BUY in the chart's bar while <condition>
    Then nothing is sent and the app says why

    Examples:
      | condition                                  |
      | the quantity is above the freeze quantity  |
      | the chart is an index                      |
      | the broker session has ended               |
      | the mode is not known yet                  |
      | another order's outcome is not known yet   |

  @MOB-SAFE-10 @unit:test/compat/deviceSignIn.test.ts @unit:src/features/orders/orders.test.tsx @unit:src/features/portfolio/portfolio.test.tsx
  Scenario: A view-only phone sends no order at all
    Given the phone is signed in again without Trading ticked
    Then every order control shows "View only: this phone was signed in without Trading. Sign in again with Trading ticked to trade."
    And no order request is sent from any screen

  @MOB-SAFE-11 @unit:src/features/chart/intents.test.tsx
  Scenario: A rejected order is never shown as placed
    Given a one-tap order was placed
    When the broker then rejects it
    Then the app says so in the danger tone

  @MOB-SAFE-12 @e2e:trading-semiauto.yaml @unit:src/features/order/ticket.test.tsx @unit:src/market/components/components.test.tsx
  Scenario: Semi-Auto orders wait for the web Action Center
    Given the account uses Semi-Auto orders
    When the trader places an order
    Then the result says "Queued for approval in the web Action Center" with "Open Action Center"
    And the Orders tab shows "Orders need approval in the web Action Center"
    And nothing is retried

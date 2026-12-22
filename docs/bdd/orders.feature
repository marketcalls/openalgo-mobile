@area:orders
Feature: Orders and trades
  The Orders tab lists the day's orders and trades, and the GTT book where GTT is served, with
  Modify, Cancel and Cancel all behind the mode-titled confirms.

  Background:
    Given the phone is signed in with Trading
    And the Orders tab is open

  @MOB-OB-01 @unit:src/features/orders/orders.test.tsx
  Scenario: Open, All orders and Trades
    Then Open lists the working orders
    And All orders lists every order, newest first, with the statistics in the header
    And Trades lists the trade book, without the order summary or Cancel all
    And each status shows in its own colour

  @MOB-OB-01 @unit:src/features/orders/orders.test.tsx @unit:src/market/books/queries.test.tsx
  Scenario: The order book refreshes from order events
    When an order update arrives on the live feed
    Then the order book is read once, 500 ms later

  @MOB-OB-01 @unit:src/market/books/queries.test.tsx
  Scenario Outline: The order book without a live order stream
    Given there is no live order stream
    And the book has <orders>
    Then it is read every <rate>

    Examples:
      | orders            | rate |
      | an order working  | 5 s  |
      | no order working  | 30 s |

  @MOB-OB-02 @e2e:trading-analyzer.yaml @unit:src/features/orders/orders.test.tsx
  Scenario: Modify and cancel an open order
    Given an open LIMIT order
    When the trader modifies its price and confirms
    Then the modify sends all fields and the row shows the new price
    When the trader cancels it and confirms
    Then the order is cancelled

  @MOB-OB-02 @unit:src/features/orders/orders.test.tsx
  Scenario: Cancel all names the count
    Given two open orders
    When the trader taps Cancel all
    Then the confirm names 2 orders and its title starts with the mode

  @MOB-OB-02 @unit:src/features/orders/orders.test.tsx
  Scenario: A 502 on cancel is checked, not re-sent
    When a cancel is answered with 502
    Then the order book is read and the row shows its new status
    And the cancel is not sent again

  @MOB-OB-01 @unit:src/features/orders/orders.test.tsx
  Scenario: A logged-out broker
    Given the broker session is logged out
    Then the banner shows, the rows are dimmed under the stale note
    And no orderbook call is made for 60 s

  @MOB-OB-03 @e2e:gtt-analyzer.yaml @unit:src/features/orders/orders.test.tsx
  Scenario: The GTT segment
    When the trader opens the GTT segment
    Then the GTT book is read once and each row shows its status, triggers and legs

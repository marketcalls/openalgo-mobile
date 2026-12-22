@area:market-depth
Feature: Market depth
  Bids and offers with price, orders and quantity per level, 5 levels or 20 where the broker's
  feed serves them, and limit orders from a level.

  Background:
    Given the phone is signed in with Trading on the live feed

  @MOB-MD-01 @unit:src/features/depth/depth.test.tsx @unit:src/features/depth/components/ladderFit.test.ts
  Scenario: The ladder fits every digit
    When the trader opens market depth for a stock
    Then the heads read Bid, Orders, Qty and Offer, Orders, Qty
    And each column is as wide as its widest figure and never narrows as prices tick
    And figures shrink to fit, never under 9 dp

  @MOB-MD-02 @e2e:trading-analyzer.yaml @unit:src/features/depth/depth.test.tsx
  Scenario Outline: A level opens a limit ticket at its price
    When the trader taps <level>
    Then a <side> LIMIT ticket opens at that level's price

    Examples:
      | level  | side |
      | a bid  | SELL |
      | an ask | BUY  |

  @MOB-MD-02 @unit:src/features/depth/depth.test.tsx
  Scenario: A logged-out broker
    Given the broker session is logged out
    Then the broker banner shows
    And BUY, SELL and level taps open nothing

  @MOB-MD-03 @e2e:depth-levels.yaml @unit:src/features/depth/depth.test.tsx
  Scenario: Twenty levels where the broker's feed serves them
    Given the broker's feed serves 20 levels on NSE
    When the trader opens the instrument sheet at full height and picks 20 levels
    Then the ladder shows 20 levels

  @MOB-MD-03 @unit:src/features/depth/depth.test.tsx
  Scenario: Back to 5 when the feed does not deliver 20
    Given the trader picked 20 levels
    When the first two ticks after the subscribe carry 5 levels
    Then the ladder goes back to 5 for that broker and exchange for the session

  @MOB-MD-03 @unit:src/features/depth/depth.test.tsx
  Scenario: No switch in polling mode
    Given the profile is in polling mode
    Then the levels switch is hidden and the screen says deeper levels need the live feed

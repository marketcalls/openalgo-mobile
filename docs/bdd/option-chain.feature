@area:option-chain
Feature: Option chain
  A native option chain with live prices, Greeks and BUY or SELL from any strike, through the
  order ticket's review.

  Background:
    Given the phone is signed in with Trading on the live feed

  @MOB-OC-01 @e2e:optionchain-analyzer.yaml @unit:src/features/optionchain/optionchain.test.tsx
  Scenario: The chain opens on NIFTY
    When the trader opens Option Chain from the Tools tab
    Then it shows NIFTY on NFO at the nearest expiry, 21 rows, with the ATM strike in view
    And the ATM strike is marked and the in-the-money side is shaded
    And one mode plate sits in the header

  @MOB-OC-01 @unit:src/features/optionchain/optionchain.test.tsx
  Scenario Outline: Strike counts
    When the trader picks <n> strikes each side
    Then the chain shows <rows> rows

    Examples:
      | n  | rows |
      | 10 | 21   |
      | 25 | 51   |

  @MOB-OC-02 @unit:src/features/optionchain/optionchain.test.tsx
  Scenario: Greeks
    When the trader switches to the Greeks view
    Then each side shows IV and delta
    And the Greek chips switch to gamma and vega, two at a time

  @MOB-OC-03 @unit:src/features/optionchain/optionchain.test.tsx @unit:test/compat/optionChainLive.test.ts
  Scenario Outline: Refresh rates
    Given the profile is <mode>
    When the chain is in front
    Then the chain is read every <rate>

    Examples:
      | mode                       | rate |
      | on the live feed           | 30 s |
      | polling on a home network  | 5 s  |
      | polling on a public host   | 10 s |

  @MOB-OC-04 @MOB-SAFE-01 @e2e:optionchain-analyzer.yaml @unit:src/features/optionchain/optionchain.test.tsx
  Scenario: BUY an ATM call through the review
    Given the server is in ANALYZE mode
    When the trader taps the ATM call and BUY on its leg sheet
    Then the order ticket opens on LIMIT at the ask for the lot size in units
    When the trader reviews and places it
    Then the review shows ANALYZE and the order is placed
    And Done returns to the chain

  @MOB-OC-04 @MOB-SAFE-10 @unit:src/features/optionchain/optionchain.test.tsx
  Scenario: A view-only phone on the chain
    Given the device was signed in without Trading
    When the trader taps a strike
    Then the leg sheet shows the reason and BUY and SELL are disabled

@area:portfolio
Feature: Positions, holdings and funds
  The Portfolio tab shows positions, holdings and funds at live prices, with Close, Close all,
  Add and Sell behind the mode-titled confirms or the order ticket.

  Background:
    Given the phone is signed in with Trading
    And the Portfolio tab is open

  @MOB-PF-01 @unit:src/features/portfolio/portfolio.test.tsx
  Scenario: A tick updates a position with no refetch
    Given an open RELIANCE position
    When a RELIANCE tick arrives
    Then the row's P&L and the total update with no request

  @MOB-PF-02 @e2e:trading-analyzer.yaml @unit:src/features/portfolio/portfolio.test.tsx
  Scenario: Close a position in ANALYZE
    Given the server is in ANALYZE mode and a position is open
    When the trader taps Close on the position's sheet
    Then a confirm titled with ANALYZE names the position
    When the trader confirms
    Then one smart order at market with the row's product is sent
    And the outcome reads "Sandbox · Position is closed"

  @MOB-PF-02 @unit:src/features/portfolio/portfolio.test.tsx
  Scenario: A 500 on close is checked against the position book
    When a close is answered with 500
    Then the app reads the position book
    And it says whether the position is closed, still open with a closing order working, or still open

  @MOB-PF-02 @unit:src/features/portfolio/portfolio.test.tsx
  Scenario: Close all names the count
    Given three open positions
    When the trader taps Close all
    Then the confirm names the count
    And with nothing open there is no Close all

  @MOB-PF-03 @e2e:trading-analyzer.yaml @unit:src/features/portfolio/portfolio.test.tsx
  Scenario: Sell a holding
    When the trader taps Sell on a holding
    Then a SELL ticket opens on LIMIT

  @MOB-PF-03 @MOB-SAFE-10 @unit:src/features/portfolio/portfolio.test.tsx
  Scenario: A view-only phone on Portfolio
    Given the phone is signed in again without Trading ticked
    Then Close, Add, Close all and Sell are disabled, each with the reason
    And a holding's Chart still opens

  @MOB-PF-04 @unit:src/features/portfolio/portfolio.test.tsx
  Scenario: Funds
    When the trader opens Funds
    Then it shows the available margin, Used margin, Collateral, Unrealised M2M and Realised M2M
    And the time they were read, in IST
    And they are read again every 60 s while visible

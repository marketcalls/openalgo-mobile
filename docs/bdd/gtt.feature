@area:gtt
Feature: GTT
  Good-till-triggered orders, SINGLE or OCO, where the server serves GTT for the trader's broker in
  the server's mode, reviewed with the mode plate.

  Background:
    Given the phone is signed in with Trading

  @MOB-GT-01 @unit:src/market/gtt/support.test.ts @unit:src/features/instrument/instrument.test.tsx
  Scenario Outline: Where Create GTT is offered
    Given <condition>
    Then Create GTT is <shown>

    Examples:
      | condition                                          | shown  |
      | the server served GTT for this broker in this mode | shown  |
      | support for this broker is not known yet           | hidden |
      | the broker has no GTT on this server               | hidden |
      | the instrument is an index                         | hidden |

  @MOB-GT-02 @e2e:gtt-analyzer.yaml @unit:src/features/gtt/gtt.test.tsx
  Scenario: A SELL GTT reviewed in ANALYZE, listed, then cancelled
    Given the server is in ANALYZE mode
    And the server serves GTT for this broker in this mode
    When the trader creates a SELL GTT from the instrument sheet
    Then the GTT review shows the ANALYZE plate
    When the trader confirms
    Then one placegttorder is sent
    And the Orders tab's GTT segment lists it as active
    When the trader cancels it
    Then it leaves the active list

  @MOB-GT-02 @unit:src/features/gtt/gtt.test.tsx @unit:src/market/gtt/ticket.test.ts
  Scenario: An OCO GTT checks its four fields
    Given the server serves GTT for this broker in this mode
    When the trader picks OCO
    Then the form asks for the stop-loss trigger and limit and the target trigger and limit
    And triggers out of order show a mistake under the target

  @MOB-GT-02 @unit:src/market/gtt/ticket.test.ts
  Scenario Outline: The product a GTT goes with
    Given the server serves GTT for this broker in this mode
    When the trader creates a GTT on <exchange>
    Then it is sent as <product>

    Examples:
      | exchange | product |
      | NSE      | CNC     |
      | NFO      | NRML    |

  @MOB-GT-02 @unit:src/features/gtt/gtt.test.tsx
  Scenario: A trigger crossed during the review is not sent
    Given the server serves GTT for this broker in this mode
    And a GTT is on its review
    When the last price crosses the trigger
    Then nothing is sent
    And the ticket says "The price moved since the review. The GTT was not sent."

  @MOB-GT-03 @unit:src/features/gtt/gtt.test.tsx
  Scenario: Only an active GTT can be modified
    Given the server serves GTT for this broker in this mode
    And a GTT that already fired
    When the trader tries to modify it
    Then the app says "Only an active GTT can be modified."

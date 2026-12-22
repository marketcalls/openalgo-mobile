@area:order-ticket
Feature: Order ticket and review
  The order ticket has an edit step and a review step. Nothing is sent before the trader confirms
  on the review, which shows the server's LIVE or ANALYZE mode.

  Background:
    Given the phone is signed in with Trading
    And the broker session is logged in

  @MOB-OT-01 @e2e:trading-analyzer.yaml @unit:src/features/order/ticket.test.tsx
  Scenario: A ticket opens on LIMIT at the last price
    When the trader opens a BUY ticket for ITC from its instrument sheet
    Then the type is LIMIT and the price is the last price on the tick
    And the trader can type another price over it

  @MOB-OT-01 @unit:src/features/order/ticket.test.tsx @unit:src/market/orders/ticket.test.ts
  Scenario Outline: The form checks itself
    When the trader <edits>
    Then the ticket <reacts>

    Examples:
      | edits                                       | reacts                                                     |
      | types a price off the tick and leaves it    | snaps the price to the tick                                |
      | picks MARKET                                | hides the price and sends none                             |
      | picks LIMIT and clears the price            | cannot go to review                                        |
      | opens a ticket for an NFO contract          | takes lots, shows the units, and offers MIS and NRML       |
      | types a decimal comma                       | reads it as the decimal point                              |

  @MOB-OT-01 @unit:src/features/order/ticket.test.tsx
  Scenario: A logged-out broker disables Review
    Given the broker session is logged out
    When the trader opens a ticket
    Then the broker banner shows and Review is disabled

  @MOB-OT-02 @unit:src/features/order/ticket.test.tsx
  Scenario: The margin preview
    When the trader makes three edits within 600 ms
    Then the app makes one margin call and shows the required margin beside the funds
    And a CNC sell says "A CNC sell delivers shares you hold, so it needs no margin."

  @MOB-OT-03 @MOB-SAFE-01 @e2e:trading-analyzer.yaml @unit:src/features/order/ticket.test.tsx
  Scenario: Review, then place, in ANALYZE
    Given the server is in ANALYZE mode
    When the trader taps Review BUY
    Then the review shows the ANALYZE plate and a one-line summary of what will be sent
    When the trader taps Place BUY order
    Then one placeorder is sent with the strategy tag mobile
    And the result shows the order id with the sandbox mark

  @MOB-OT-03 @unit:src/features/order/ticket.test.tsx
  Scenario: Back from the review keeps the ticket
    Given the review is open
    When the trader taps Back
    Then the edit step shows the ticket as it was

  @MOB-OT-03 @unit:src/features/order/ticket.test.tsx
  Scenario: A stop crossed since the review is not sent
    Given an SL order is on its review
    When the last price crosses the trigger before the confirm
    Then nothing is sent and the ticket goes back to edit
    And it says "The price moved since the review. The order was not sent."

  @MOB-OT-04 @unit:src/features/order/ticket.test.tsx @unit:src/market/orders/ticket.test.ts
  Scenario: An order above the freeze quantity is split
    Given an NFO contract with a freeze quantity
    When the trader enters a quantity above it
    Then the review says how many orders it is sent as
    And each child is the largest whole number of lots within the limit, the last taking the rest

  @MOB-OT-04 @unit:src/market/orders/ticket.test.ts
  Scenario: A split of more than 100 orders is refused
    When the quantity would need more than 100 orders
    Then the ticket says OpenAlgo splits into 100 at most and nothing goes

  @MOB-OT-05 @MOB-SAFE-05 @unit:src/features/order/ticket.test.tsx @unit:test/compat/trading.test.ts
  Scenario Outline: Status unknown is reconciled, never re-sent
    Given the trader confirmed an order
    When the server <fails>
    Then the app reads the order book to find the order
    And it sends nothing again

    Examples:
      | fails                                   |
      | answers 502 after taking the order      |
      | answers 502 without taking it           |
      | answers later than the 15 s timeout     |

  @MOB-OT-06 @unit:src/features/order/ticket.test.tsx
  Scenario: The ticket is held while its order is out
    Given an order is on its way
    When the trader tries to dismiss the ticket
    Then the ticket says "The order is being sent. Wait for its outcome."
    And if it goes anyway, the outcome shows as a toast and no other ticket sends until it is known

  @MOB-OT-07 @e2e:tools-strategy-basket.yaml @unit:src/features/order/basket.test.tsx
  Scenario: A basket review warns about legging
    Given a two-leg strategy is ready to execute in ANALYZE mode
    When the trader taps Execute
    Then the basket review lists both legs with the ANALYZE plate
    And it says "The legs are sent together but fill on their own: one can fill without the other."
    When the trader confirms
    Then the result reads "Sandbox · 2 of 2 legs placed"

@area:watchlist
Feature: Watchlist
  Watchlists are kept on the phone, per server profile, with live prices, sorting, groups and an
  index strip. A row has no BUY or SELL of its own: a press opens the instrument sheet.

  Background:
    Given the phone is signed in on the live feed
    And the Watchlist tab is open

  @MOB-WL-01 @MOB-WL-08 @e2e:watchlist-kite.yaml @unit:src/features/watchlist/watchlist.test.tsx
  Scenario: A first load seeds the default list
    Given no watchlist was saved for this profile
    Then one list named "Watchlist" shows RELIANCE, TCS, INFY, HDFCBANK, ICICIBANK, SBIN and NIFTY
    And the count reads 7/250

  @MOB-WL-01 @unit:src/market/watchlists/model.test.ts @unit:src/features/watchlist/watchlist.test.tsx @manual
  Scenario Outline: Watchlist limits
    When the trader tries to <action>
    Then the app says "<message>"

    Examples:
      | action                                   | message                                 |
      | add a 51st list                          | You can keep up to 50 watchlists.       |
      | add a 21st group to a list               | You can keep up to 20 groups.           |
      | name a list with 31 characters           | Use 1 to 30 characters for the name.    |
      | delete the last list                     | Keep at least one watchlist.            |

  @MOB-WL-02 @unit:src/features/watchlist/watchlist.test.tsx @unit:src/features/watchlist/components/ListTabs.test.tsx
  Scenario: A new list, then delete it with a confirm
    When the trader taps New watchlist and names it
    Then the new list appears as the active tab and starts empty
    When the trader long-presses its tab and chooses Delete
    Then the app asks to delete it, naming the list and its symbol count

  @MOB-WL-03 @e2e:watchlist-kite.yaml @unit:src/features/watchlist/watchlist.test.tsx
  Scenario: A row shows its price, its change and what is held
    Given holdings of 10 RELIANCE and a short position of 50 TCS
    Then RELIANCE's row shows a held marker of 10 and TCS's of -50
    And each price is in the colour of the day's change
    And a price change flashes for 400 ms, except under reduced motion
    When the trader presses a row
    Then the instrument sheet opens for that symbol

  @MOB-WL-03 @unit:src/features/watchlist/watchlist.test.tsx
  Scenario: A focus reads quotes once, then the feed carries them
    When the Watchlist tab is focused
    Then the app reads one multiquotes, holdings and positions, then nothing more on the live feed
    And a refocus within 60 s reads only multiquotes

  @MOB-WL-04 @e2e:watchlist-kite.yaml @unit:src/features/watchlist/watchlist.test.tsx
  Scenario: Sort A to Z is saved with the list
    When the trader opens the sort sheet and picks A to Z
    Then the rows are ordered by symbol
    And the sort is saved with the list

  @MOB-WL-04 @unit:src/features/watchlist/watchlist.test.tsx
  Scenario: A % change sort does not move rows under a finger
    Given the list is sorted by % change
    When a tick would reorder the rows
    Then the order waits for the next focus

  @MOB-WL-05 @e2e:watchlist-kite.yaml @unit:src/features/watchlist/watchlist.test.tsx
  Scenario: Groups in edit mode
    Given edit mode is on
    When the trader adds a group named Banks and moves HDFCBANK into it
    Then HDFCBANK shows under the Banks heading, after the ungrouped rows
    And deleting the group keeps its symbols in the list

  @MOB-WL-06 @unit:src/features/watchlist/watchlist.test.tsx
  Scenario: A left swipe removes a row, with Undo
    When the trader swipes a row left past the threshold
    Then the row is removed and saved, and a toast offers Undo
    When the trader taps Undo
    Then the row is back where it was, in its group
    But a short swipe removes nothing

  @MOB-WL-07 @e2e:watchlist-kite.yaml @unit:src/features/watchlist/indexStrip.test.tsx
  Scenario: The index strip
    Then the strip shows NIFTY and SENSEX with price and change by default
    When the trader adds INDIAVIX
    Then its chip shows and the choice is saved
    And the last chip cannot be removed
    When the trader taps the index toggle
    Then the strip collapses to a one-line ticker and stays collapsed after a restart
    And funds are read only after the strip is expanded, and not while the broker is logged out

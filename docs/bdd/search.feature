@area:search
Feature: Search
  One search to the server per settled query, filtered on the phone into category tabs and ranked,
  with a watchlist toggle on each row and recent searches before a query.

  Background:
    Given the phone is signed in
    And search is open

  @MOB-SR-01 @unit:src/features/search/search.test.tsx
  Scenario: Typing sends one search after a pause
    When the trader types "r", "re" and "rel" within 300 ms
    Then one search is sent, for REL
    And a single letter sends no search
    And the query is trimmed, upper-cased and cut to 40 characters

  @MOB-SR-02 @e2e:search-categories.yaml @unit:src/features/search/search.test.tsx @unit:src/features/search/categories.test.ts
  Scenario: The Futures tab shows only futures
    When the trader searches for a NIFTY futures contract month
    And opens the Futures tab
    Then the tab lists the future and not the options of that month
    And no exchange is sent to the server

  @MOB-SR-02 @unit:src/features/search/search.test.tsx @unit:src/features/search/rank.test.ts
  Scenario: Results are ranked and capped
    When the server answers a search
    Then the closest match comes first, NSE before BSE and the nearest expiry first
    And each tab lists at most 100 of the server's first 500 rows
    And a tab with none of the results says so
    And an index row carries a "Quote only" badge

  @MOB-SR-03 @e2e:search-categories.yaml @unit:src/features/search/search.test.tsx
  Scenario: The toggle adds to and removes from the watchlist
    When the trader taps the plus on a result row
    Then the symbol is added to the watchlist shown last and the row shows a tick
    When the trader taps the tick
    Then the symbol is removed again

  @MOB-SR-03 @unit:src/features/search/search.test.tsx
  Scenario: A full list
    Given the watchlist shown last holds 250 symbols
    Then the plus is disabled and the row says "This list is full"
    But a tick still removes

  @MOB-SR-04 @e2e:search-categories.yaml @unit:src/features/search/search.test.tsx @unit:src/features/chart/screen.test.tsx
  Scenario: A pick from a chart changes that chart in place
    Given RELIANCE's chart is open and ready
    When the trader taps the symbol in the chart's bar and picks INFY
    Then the chart shows INFY without a new page

  @MOB-SR-05 @unit:src/features/search/search.test.tsx
  Scenario: Recent searches
    Given the trader opened rows from earlier results
    When search opens with no query
    Then the last ten rows show, newest first, never twice
    And Clear forgets them

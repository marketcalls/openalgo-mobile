@area:chart
Feature: Chart
  The openalgo-charts widget fills the screen, with a thin line on top and one bar at the bottom.
  It opens on the latest candles at the phone's own zoom, builds live candles as OpenAlgo web's
  /trading does, and trades through the order ticket unless one-tap trading is turned on.

  Background:
    Given the phone is signed in with Trading on the live feed
    And one-tap trading is off

  @MOB-CH-01 @e2e:chart-analyzer.yaml @unit:src/features/chart/screen.test.tsx
  Scenario: The chart opens from the instrument sheet
    Given the server is in ANALYZE mode
    When the trader taps Chart on RELIANCE's sheet
    Then the chart becomes ready
    And the top line shows Back, the symbol, its price and change, the exchange and the ANALYZE plate

  @MOB-CH-01 @unit:src/features/chart/screen.test.tsx
  Scenario: A chart that does not load offers Reload
    When the chart page is not ready within 20 s, or reports an error, or its WebView is killed
    Then the chart shows its message with Reload
    And Reload mounts a new page

  @MOB-CH-02 @e2e:chart-controls.yaml @unit:src/features/chart/bar.test.tsx
  Scenario: The bar's seven controls
    When the chart is ready
    Then the bottom bar holds the symbol, the interval, Draw, Indicators, BUY, SELL and More, in that order
    And nothing in the bar scrolls sideways
    And before the page is ready Indicators is disabled and BUY and SELL are absent

  @MOB-CH-02 @unit:src/features/chart/bar.test.tsx @unit:src/features/chart/screen.test.tsx
  Scenario: An index has no BUY or SELL on its chart
    When the trader opens NIFTY's chart
    Then the bar has no BUY and no SELL

  @MOB-CH-03 @e2e:chart-controls.yaml @unit:src/features/chart/intervals.test.tsx
  Scenario: Intervals, ranges and favourites
    When the trader opens the interval sheet and picks 15 minutes
    Then the bar reads 15m
    When the trader stars 1 hour and then unstars it
    Then 1 hour is added to and removed from the favourites
    When the trader picks the 5D range
    Then the bar reads 5m

  @MOB-CH-03 @unit:src/features/chart/intervals.test.tsx @unit:src/dom/chart/customIntervals.test.ts
  Scenario: A custom interval
    When the trader adds a custom interval of 7 minutes
    Then it shows in the custom group with a remove button
    And the chart builds it from the server's own intervals as OpenAlgo web does

  @MOB-CH-04 @unit:src/dom/chart/chart.test.ts @unit:src/dom/chart/phoneView.test.ts
  Scenario: The chart opens on its latest candles
    Given a view was saved on the phone or on OpenAlgo web
    When the chart or a new interval opens
    Then it shows the latest candles at 8 px a candle with a 4-candle pad on the right
    And it is never fitted to the whole history

  @MOB-CH-04 @unit:src/dom/chart/chart.test.ts
  Scenario: Tap a candle, and come back to the latest
    When the trader taps a candle
    Then a line marks it and a card gives its time, open, high, low, close and volume
    When the trader scrolls back in time
    Then a round button at the bottom right brings back the latest candles at the same zoom

  @MOB-CH-05 @unit:src/dom/chart/lookback.test.ts
  Scenario Outline: The first load reaches back as far as the web's
    When a chart opens at <interval>
    Then its first load asks for <days> of history

    Examples:
      | interval   | days      |
      | 1 minute   | 7 days    |
      | 5 minutes  | 30 days   |
      | 15 minutes | 60 days   |
      | 1 hour     | 180 days  |
      | daily      | 3 years   |
      | weekly     | 5 years   |
      | monthly    | 10 years  |

  @MOB-CH-05 @unit:src/dom/chart/liveCandles.test.ts @unit:test/compat/chart.test.ts
  Scenario: Live candles are built and repaired as the web builds them
    When ticks arrive on the live feed
    Then each price lands on the candle of its own trade time, inside the exchange's session
    And each closed candle is checked against the server's history
    And candles missed while the feed was down are fetched once it is back

  @MOB-CH-06 @e2e:chart-controls.yaml @unit:src/features/chart/more.test.tsx
  Scenario: More holds the chart types and panels
    When the trader opens More, takes it to full height by its handle and picks Heikin Ashi
    Then the chart type changes and More marks Heikin Ashi
    And More offers Settings, Objects, Go to date, Bar replay and Market depth
    And the chart setup line is More's last row where chart sync applies

  @MOB-CH-07 @unit:src/features/chart/replay.test.tsx @unit:src/dom/chart/chart.test.ts
  Scenario: Bar replay
    When the trader starts Bar replay from More and taps a candle
    Then the chart plays back from that candle with the clock in India time
    And the speed can be set from ¼x to 30x
    And leaving replay gives the chart its live data back

  @MOB-CH-08 @MOB-SAFE-01 @e2e:chart-analyzer.yaml @unit:src/features/chart/intents.test.tsx
  Scenario: BUY from the bar opens a reviewed ticket
    Given the server is in ANALYZE mode
    When the trader taps BUY in the chart's bar
    Then the order ticket opens on LIMIT at the last price, with source chart
    When the trader reviews and places it
    Then the review shows ANALYZE and the order is placed
    And Done returns to the chart

  @MOB-CH-08 @e2e:chart-controls.yaml @unit:src/features/chart/intents.test.tsx @unit:src/market/chart/priceActions.test.ts
  Scenario Outline: The long-press price menu
    Given RELIANCE's last price is <ltp>
    When the trader long-presses the chart at 1,410.00
    Then the price menu is titled "RELIANCE @ 1,410.00" and offers <choices>

    Examples:
      | ltp            | choices                    |
      | below 1,410.00 | a SELL limit or a BUY stop |
      | above 1,410.00 | a BUY limit or a SELL stop |
      | not known yet  | the two limits             |

  @MOB-CH-08 @unit:src/features/chart/intents.test.tsx
  Scenario: An intent for another instrument opens nothing
    Given the chart page asks to trade an instrument other than the one on screen
    Then the app refuses it with a toast and opens nothing

  @MOB-CH-09 @unit:src/dom/chart/chart.test.ts
  Scenario: The chart page never holds the token
    When the chart page asks for history
    Then the request goes over the native bridge with a placeholder key
    And captures and exports say the page cannot save files

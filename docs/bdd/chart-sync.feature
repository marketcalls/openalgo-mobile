@area:chart-sync
Feature: Chart sync with OpenAlgo web
  A device signed in with Charts opens its charts with the setup made on OpenAlgo web /trading:
  studies, chart type and settings, interval favourites and drawings. OpenAlgo web is the single
  source of truth; the phone never writes back, and its view is always its own.

  Background:
    Given the server's discovery offers chart sync
    And the phone was signed in with Market data, Account, Trading and Charts

  @MOB-CS-01 @MOB-CS-04 @e2e:chart-sync-device.yaml @unit:src/features/chart/setupNote.test.tsx
  Scenario: The chart setup line says where the setup comes from
    When the trader opens RELIANCE's chart and taps More
    Then the last row reads "Chart setup comes from OpenAlgo web"
    When the trader taps it
    Then a sheet explains "Studies, drawings and chart settings come from OpenAlgo web each time the app opens. Changes made here last until the app is opened again."

  @MOB-CS-01 @unit:src/core/chartsync/controller.test.ts
  Scenario Outline: Where chart sync does not apply
    Given <condition>
    When the app opens
    Then it sends no chart sync request and keeps the phone's own chart

    Examples:
      | condition                                          |
      | the server's discovery has no chart sync block     |
      | the device was signed in without Charts            |
      | the chart sync endpoints no longer name this origin |

  @MOB-CS-02 @unit:src/core/chartsync/controller.test.ts
  Scenario Outline: When the setup is applied
    Given the app fetched the web's setup at its last cold start
    When the app returns after <time> in the background
    Then the app <does>

    Examples:
      | time  | does                                                        |
      | 119 s | makes one conditional read (If-None-Match) and applies nothing |
      | 120 s | applies the web's setup                                     |

  @MOB-CS-02 @MOB-CS-04 @unit:src/core/chartsync/controller.test.ts @unit:src/features/chart/setupNote.test.tsx
  Scenario: A change found with a chart on screen waits for a reopen
    Given a chart is on screen
    When a quick return finds a new revision on the web
    Then the copy is stored and not applied
    And the line says "Chart setup changed on OpenAlgo web. Reopen the chart to see it."

  @MOB-CS-03 @unit:src/features/chart/setupNote.test.tsx @unit:src/dom/chart/chart.test.ts
  Scenario: A change made on the phone is temporary
    When the trader adds a study on the phone
    Then the line shows "Changes made here last until the app is opened again" for 4 s
    And at the next app open the web's setup comes back

  @MOB-CS-04 @unit:src/features/chart/setupNote.test.tsx @unit:src/core/chartsync/controller.test.ts
  Scenario Outline: The line says why the setup is not there
    Given <state>
    Then the chart setup line reads "<line>"

    Examples:
      | state                                            | line                                                                                              |
      | the phone is offline and never fetched a copy    | Chart setup from OpenAlgo web will appear when OpenAlgo can be reached                            |
      | nothing was saved on the web                     | Open the chart on OpenAlgo web once to bring its setup here                                       |
      | the server refused read:charts                   | This device was not allowed to read charts. Sign it out and sign it in again with Charts ticked.  |
      | the setup's envelope is newer than this app      | Update the app to use your chart setup from OpenAlgo web                                          |

  @MOB-CS-05 @unit:src/core/chartsync/controller.customjs.test.ts @unit:src/features/chart/intents.test.tsx
  Scenario: A custom JavaScript indicator turns one-tap off on that chart
    Given the web's setup has a custom JavaScript indicator
    And one-tap trading is on
    When the trader opens that chart and taps BUY in the bar
    Then the order ticket opens and nothing is placed
    And the setup sheet lists the indicator as "(not supported on this phone yet)"

  @MOB-CS-01 @unit:src/core/chartsync/controller.test.ts
  Scenario: Chart sync never uses an API key
    When the app reads the chart setup
    Then the device token travels only in the Authorization header
    And no request carries an API key

  @MOB-CS-06 @unit:src/features/backup/backup.test.tsx @unit:src/core/chartsync/controller.test.ts
  Scenario: The phone's chart from before sync is kept for Backup
    Given the phone had its own chart records before its first sync
    When it first syncs
    Then those records are kept in a before-sync copy
    And Backup offers "Chart setup from before OpenAlgo web sync"

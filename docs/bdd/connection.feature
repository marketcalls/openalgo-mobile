@area:connection
Feature: Connection, live data and status
  While signed in and unlocked, the phone keeps one WebSocket to the server's live feed and falls
  back to polling only when the feed is out of reach. Badges and banners say how it is connected.

  Background:
    Given the phone is signed in with Market data, Account and Trading
    And the app is unlocked

  @MOB-CN-01 @unit:src/core/realtime/wsClient.test.ts @unit:test/compat/deviceSignIn.test.ts
  Scenario: The live feed authenticates with the device token and renews it in place
    When the app opens the live feed
    Then it authenticates with the access token and resends every subscription after auth_ok
    And a token renewed before expiry is sent on the open socket with no reconnect
    And a 4401 close reconnects with a renewed token

  @MOB-CN-01 @unit:src/core/services/services.test.ts
  Scenario: Locking stops the feed and unlocking resumes it
    Given the live feed is open
    When the app locks
    Then the feed stops
    When the trader unlocks the app
    Then the app checks the broker, restarts the feed and reads the books again

  @MOB-CN-02 @unit:src/core/realtime/wsClient.test.ts @unit:src/core/services/services.test.ts
  Scenario: Ten failed connections hand off to polling
    Given the live feed has never been live in this session
    When ten connections in a row fail while the phone is online and the server's REST answers
    Then the feed state becomes polling and the profile records it
    And in the foreground the app tries the live feed again every 10 minutes

  @MOB-CN-02 @unit:src/core/realtime/wsClient.test.ts
  Scenario: A feed that was live keeps reconnecting
    Given the live feed was live earlier in this session
    When it drops and keeps failing
    Then it reconnects after 1, 2, 4, 8 and 16 s and then every 30 s
    And it never hands off to polling

  @MOB-CN-03 @e2e:onboarding-polling.yaml @unit:src/core/realtime/polling.test.ts @unit:src/features/optionchain/optionchain.test.tsx @unit:src/features/portfolio/portfolio.test.tsx
  Scenario Outline: Polling rates
    Given the profile is in polling mode on a <network> address
    When <screen> is in front during market hours
    Then it is refreshed every <rate>

    Examples:
      | network      | screen            | rate |
      | home-network | a watchlist       | 2 s  |
      | public       | a watchlist       | 5 s  |
      | home-network | the option chain  | 5 s  |
      | public       | the option chain  | 10 s |
      | any          | positions         | 5 s  |
      | any          | funds             | 60 s |

  @MOB-CN-03 @unit:src/core/realtime/polling.test.ts
  Scenario: Polling slows down and stops when it should
    Given the profile is in polling mode
    When every polled symbol's market is closed
    Then quotes and depth are polled five times less often
    And a hidden screen or a background app polls nothing

  @MOB-CN-04 @unit:src/ui/StatusBadges.test.tsx
  Scenario Outline: The header badges say how the phone is connected
    Given <condition>
    Then the tabs header shows <badge>

    Examples:
      | condition                               | badge                              |
      | the profile uses http                   | Not encrypted                      |
      | the profile is in polling mode          | Polling                            |
      | the broker session is logged out        | Broker logged out                  |
      | the device was signed in without Trading | View only, before the mode plate  |
      | the server is in LIVE mode              | LIVE in the danger tone            |
      | the server is in ANALYZE mode           | ANALYZE in the accent colour       |

  @MOB-CN-05 @unit:src/core/services/services.test.ts @unit:src/market/components/components.test.tsx
  Scenario Outline: The shell banners
    Given <condition>
    Then the banner above the tabs <shows>

    Examples:
      | condition                         | shows                                                                       |
      | the profile is in polling mode    | says "Live feed unavailable: prices refresh every few seconds" with Setup help |
      | the broker is logged out          | offers "Log in to your broker", which opens the server's login page        |
      | Semi-Auto has been seen           | says "Orders need approval in the web Action Center"                        |
      | the connection is healthy         | is not there                                                                |

  @MOB-CN-06 @unit:src/core/services/services.test.ts @unit:src/features/watchlist/watchlist.test.tsx
  Scenario: Stale prices are dimmed
    Given the live feed has gone stale
    Then watchlist rows are dimmed
    But prices that polling keeps fresh while the socket reconnects are not dimmed

  @MOB-CN-07 @MOB-SAFE-13 @unit:src/core/http/scheduler.test.ts @unit:test/compat/budgets.test.ts
  Scenario: A rate-limited endpoint refuses an order at once
    Given the server answered an endpoint with HTTP 429
    When an order is sent to that endpoint within 2 s
    Then it is refused at once and nothing is sent

  @MOB-CN-05 @MOB-CN-07 @unit:src/core/services/services.test.ts @unit:src/core/http/scheduler.test.ts
  Scenario: An IP ban halts the app's traffic
    When the server answers with an IP ban
    Then the scheduler halts, the live feed stops and the ban banner offers Try again

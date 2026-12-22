@area:onboarding
Feature: Onboarding and device sign-in
  A trader connects the phone to their own OpenAlgo server and signs it in with a code they
  approve on OpenAlgo web. The phone never asks for, holds or sends the API key. Discovery,
  not the server's version, decides whether the phone can sign in.

  Background:
    Given a fresh install of OpenAlgo Mobile 0.6.0
    And an OpenAlgo server the phone can reach

  @MOB-ON-01 @e2e:onboarding-live.yaml @unit:src/features/onboarding/screens/screens.test.tsx
  Scenario: Before you start is shown once
    When the app opens for the first time
    Then it shows "Before you start" with the three lines about the server, the broker and advice
    When the trader taps "I understand"
    Then the server step opens
    And "Before you start" is not shown again on later launches

  @MOB-ON-02 @unit:src/core/config/urlRules.test.ts @unit:src/features/onboarding/screens/screens.test.tsx
  Scenario Outline: The server address is normalised or refused
    When the trader enters "<typed>" on the server step
    Then the app <result>
    And a refused address sends no request

    Examples:
      | typed                                    | result                                                                            |
      | a home-network IP address with no scheme | uses http and port 5000                                                           |
      | demo.openalgo.in                         | uses https://demo.openalgo.in                                                     |
      | http://demo.openalgo.in                  | says "This address needs https. http is allowed only on your home network."       |
      | an address with a user name and password | says "Leave the user name and password out of the address."                       |
      | https://demo.openalgo.in/dashboard?x=1   | drops the path and query and says it is using https://demo.openalgo.in            |
      | localhost in a release build             | refuses it: "localhost is this phone, not your PC. Use your PC's network address" |

  @MOB-ON-03 @e2e:onboarding-live.yaml @unit:src/features/onboarding/screens/screens.test.tsx
  Scenario: Home-network http needs the Not encrypted warning first
    Given the trader entered a home-network http address
    When they continue
    Then the app warns "Not encrypted: anyone on the same Wi-Fi can capture what the app sends, your sign-in included. Use this only on a network you trust."
    And nothing is sent until they tap "I understand"
    And an https address shows no warning

  @MOB-ON-04 @unit:src/features/onboarding/screens/screens.test.tsx
  Scenario: A home server that cannot be reached shows the .env fix
    Given the address is a home-network host that does not answer
    When the trader continues
    Then the app says "Can't reach this server. Check the address and that OpenAlgo is running."
    And it shows the FLASK_HOST_IP and WEBSOCKET_HOST lines to set to 0.0.0.0
    But a public host that does not answer shows no .env lines

  @MOB-ON-05 @unit:src/features/onboarding/flow.test.ts @unit:test/compat/onboarding.test.ts
  Scenario Outline: Discovery decides where onboarding goes
    Given the server answers the probe as <server>
    And its device sign-in discovery <discovery>
    When the trader continues from the server step
    Then the app opens <screen>

    Examples:
      | server                         | discovery                                  | screen                                            |
      | OpenAlgo 2.0.3.7               | says device sign-in is on                  | the device code screen                            |
      | OpenAlgo 2.0.3.6               | says device sign-in is on                  | the device code screen                            |
      | OpenAlgo 2.0.3.7               | says device sign-in is turned off          | the turned-off screen                             |
      | OpenAlgo 2.0.3.7               | is missing                                 | the turned-off screen, in its "did not answer" variant |
      | OpenAlgo 2.0.3.5               | is missing                                 | the update screen naming 2.0.3.5                  |
      | OpenAlgo Desktop 1.0.11        | is missing                                 | the Desktop not-yet screen                        |
      | OpenAlgo 2.0.3.7               | gives no usable answer                     | the server step again, with a Try again message   |

  @MOB-ON-06 @e2e:onboarding-live.yaml @unit:src/features/onboarding/screens/screens.test.tsx @unit:src/features/onboarding/components/DeviceCodePanel.look.test.tsx
  Scenario: The device screen shows a code to approve on the web
    Given discovery says device sign-in is on
    When the trader taps "Sign in with this device"
    Then the app shows a code in the form XXXX-XXXX from the letters BCDFGHJKLMNPQRSTVWXZ, on one line
    And a QR code of the approval page and "Open approval page" are in view without scrolling
    And a countdown says when the code expires
    And the scopes line says "Trading stays off unless you tick it on the approval page."

  @MOB-ON-07 @unit:src/features/onboarding/devicePoll.test.ts @unit:src/features/onboarding/screens/screens.test.tsx
  Scenario Outline: Waiting for approval handles every answer
    Given the device screen is waiting for approval
    When the server answers the poll with <answer>
    Then the app <does>

    Examples:
      | answer                  | does                                                                             |
      | slow_down               | waits 5 s longer before the next poll, never more than 60 s                      |
      | HTTP 429                | doubles the wait, never more than 60 s                                           |
      | access_denied           | says "Sign-in was denied on the OpenAlgo web." and offers Start again            |
      | expired_token           | says "The code expired before it was approved." and offers Get a new code        |
      | an IP ban               | stops polling with the ban message and does not retry                            |
      | no answer               | says "Can't reach the server. Still trying…" and keeps polling                   |

  @MOB-ON-08 @unit:src/features/onboarding/screens/screens.test.tsx @unit:src/features/onboarding/copy.test.ts
  Scenario: An approval without Market data or Account is revoked and never saved
    Given the trader approved the code with Account left out
    When the app checks the approval
    Then it revokes the sign-in at once
    And it says the phone needs Market data and Account to work
    And no profile or token is saved

  @MOB-ON-08 @MOB-SAFE-10 @unit:src/features/onboarding/screens/screens.test.tsx
  Scenario: An approval without Trading makes a view-only phone
    Given the trader approved Market data and Account but not Trading
    When the app checks the approval
    Then the sign-in is accepted
    And the feed step says "View only: Trading was not ticked. To trade here, sign out of this device and sign in again with Trading ticked."

  @MOB-ON-09 @e2e:onboarding-live.yaml @unit:src/features/onboarding/screens/screens.test.tsx
  Scenario: The live feed test passes and the profile saves live
    Given the code was approved with Market data, Account and Trading
    When the feed step tests the live feed
    Then it says "Live feed works."
    And after Save the watchlist shows a price within 10 s
    And the header shows no Polling badge and no View only badge

  @MOB-ON-09 @MOB-CN-02 @e2e:onboarding-polling.yaml @unit:src/features/onboarding/screens/screens.test.tsx
  Scenario: The live feed test fails and the profile saves in polling mode
    Given the server's live feed cannot be reached
    When the feed step tests the live feed
    Then it says "Live feed unavailable: prices refresh every few seconds"
    And the profile saves in polling mode
    And the header shows the Polling badge and prices still update

  @MOB-ON-09 @unit:src/features/onboarding/screens/screens.test.tsx
  Scenario: A live feed on another host asks before the token goes there
    Given discovery names a live feed on a different host than the server
    When the feed step is about to test it
    Then the app asks whether to send the sign-in to that host
    And Cancel sends nothing

  @MOB-ON-10 @e2e:device-off.yaml @unit:src/features/onboarding/screens/screens.test.tsx @unit:src/features/onboarding/copy.test.ts
  Scenario: Device sign-in turned off, then turned on with no restart
    Given device sign-in is turned off on the server
    When the trader continues from the server step
    Then the app shows "Device sign-in is turned off on this server"
    And "Open Device sign-in admin" and "Check again" are in view without scrolling
    And no "API key" text appears anywhere
    When an admin turns device sign-in on in OpenAlgo web
    And the trader taps "Check again"
    Then the device code screen shows a code

  @MOB-ON-11 @e2e:desktop-not-yet.yaml @unit:src/features/onboarding/screens/screens.test.tsx @unit:src/core/config/product.test.ts
  Scenario: OpenAlgo Desktop without device sign-in
    Given the server is OpenAlgo Desktop 1.0.11 with no device sign-in discovery
    When the trader continues from the server step
    Then the app shows "OpenAlgo Desktop does not offer device sign-in yet"
    And it offers "Open in browser" at the address as typed, Check again, Change address and Setup help
    And it never shows the update screen, 2.0.3.7 or "API key"

  @MOB-ON-12 @unit:src/features/onboarding/screens/screens.test.tsx @unit:test/compat/onboarding.test.ts
  Scenario: An older OpenAlgo web is asked to update
    Given the server is OpenAlgo 2.0.3.5 with no device sign-in discovery
    When the trader continues from the server step
    Then the app shows "Update OpenAlgo to 2.0.3.7 or later"
    And it names the server's version and the native and Docker update steps

  @MOB-ON-13 @e2e:device-signedout.yaml @unit:src/features/onboarding/screens/screens.test.tsx @unit:src/core/services/services.device.test.ts @unit:test/compat/deviceSignIn.test.ts
  Scenario: A sign-out on the web reaches the phone
    Given the phone is signed in and on the live feed
    When the device is signed out on OpenAlgo web's Connected devices page
    Then within 20 s the app shows "This device was signed out" with the reason
    And it says "Your watchlists and chart drawings are still on this phone."
    And the tokens are deleted
    When the trader taps "Sign in again"
    Then the device code screen shows a new code

  @MOB-ON-14 @unit:src/features/onboarding/screens/screens.test.tsx @unit:src/features/onboarding/copy.test.ts
  Scenario: Setup help explains each kind of install
    When the trader opens Setup help
    Then it shows how VPS, Docker, native, tunnel and OpenAlgo Desktop installs are reached
    And it shows the device sign-in steps: OpenAlgo 2.0.3.7, Admin, Device sign-in, the approval page and Connected devices

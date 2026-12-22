@area:account
Feature: Account
  Account shows the server, this device's sign-in, the mode and the broker, the settings (theme,
  app lock, update check, screenshot hiding), one-tap trading, diagnostics, backup, lost phone,
  help and the privacy policy. It has no API key row and no LIVE/ANALYZE switch.

  Background:
    Given the phone is signed in with Market data, Account and Trading
    And the Account tab is open

  @MOB-AC-01 @MOB-AC-02 @e2e:device-account.yaml @unit:src/features/account/account.test.tsx
  Scenario: This device and its permissions
    Then Account shows "This device", the device's name and "Permissions: Market data · Account · Trading"
    And the date it was signed in, as an IST day
    And no "API key" text appears anywhere

  @MOB-AC-03 @unit:src/features/account/account.test.tsx
  Scenario: A logged-out broker
    Given the broker session is logged out
    Then the broker line reads "Logged out" and offers "Log in to your broker"
    And the button opens the server's login page in the browser

  @MOB-AC-04 @unit:src/ui/ui.test.tsx @unit:src/features/account/account.test.tsx
  Scenario Outline: Theme
    When the trader picks <theme>
    Then the app uses <result>

    Examples:
      | theme  | result                                       |
      | System | the phone's scheme, falling back to dark     |
      | Dark   | the dark theme                               |
      | Light  | the light theme                              |

  @MOB-AC-05 @unit:src/core/credentials/lock.test.ts
  Scenario Outline: App lock after time in the background
    Given app lock is on with Lock after set to 5 min
    When the app comes back after <away> in the background
    Then it is <state>

    Examples:
      | away  | state                                          |
      | 299 s | still unlocked                                 |
      | 300 s | locked, with the tokens dropped from memory    |

  @MOB-AC-05 @unit:src/core/credentials/lock.test.ts
  Scenario: A clock set back while away locks
    Given app lock is on
    When the phone's clock is set back while the app is in the background
    Then the app locks

  @MOB-AC-05 @unit:src/core/credentials/lock.test.ts @unit:src/ui/LockOverlay.test.tsx @unit:src/features/account/screens/AccountScreen.look.test.tsx
  Scenario: A phone with no passcode
    Given the phone has no passcode or biometrics
    Then the app opens with no prompt
    And Account says "Set a device passcode to use app lock"

  @MOB-AC-06 @unit:src/core/platform/privacy.test.ts
  Scenario: Hide content on Android
    Given the phone runs Android
    And "Hide content in screenshots and recent apps" is off, as it is by default
    Then screenshots and the recent-apps preview show the app
    When the trader turns it on
    Then screenshots and the recent-apps preview are blocked

  @MOB-AC-07 @MOB-SAFE-09 @e2e:account-onetap.yaml @unit:src/features/account/account.test.tsx
  Scenario: One-tap trading's segment settings
    When the trader opens One-tap trading
    Then the F&O segment shows NRML and a quantity in lots
    And one-tap stays off until the trader turns it on
    And a quantity outside 1 to 9,999 is never kept

  @MOB-AC-08 @unit:src/features/account/account.test.tsx
  Scenario: Server settings moves the same profile
    When the trader enters a new address in Server settings and saves
    Then the app asks first, naming the new host
    And the server step and discovery run at the new address
    And the profile id, watchlists and sign-in are kept

  @MOB-AC-09 @unit:src/features/account/account.test.tsx @unit:src/features/account/diagnostics.test.ts
  Scenario: Diagnostics
    When the trader opens Diagnostics
    Then it shows a one-line verdict, then Copy diagnostics and Refresh
    And the server's features, the live feed setting, GTT support and this device's sign-in
    And the copied report carries no token

  @MOB-AC-10 @unit:src/features/account/account.test.tsx
  Scenario: Lost phone
    When the trader opens Lost phone
    Then it says "Sign it out on the OpenAlgo web"
    And "Open Connected devices" opens the server's devices page in the browser
    And "Copy device name" copies this phone's name
    And it says "No web access to hand? Changing your OpenAlgo password also signs out every device."

  @MOB-AC-11 @e2e:device-account.yaml @unit:src/features/account/account.test.tsx @unit:test/compat/deviceSignIn.test.ts
  Scenario: Sign out of this device
    When the trader signs out of this device and confirms
    Then the sign-in is revoked at the server, then the tokens are deleted on the phone
    And the app returns to the server step
    And the watchlists are kept unless "Also delete watchlists and saved data on this phone" was on

  @MOB-AC-11 @unit:src/features/account/account.test.tsx
  Scenario: Sign out when OpenAlgo cannot be reached
    Given the server does not answer the revoke
    When the trader signs out
    Then the app asks first and offers "Sign out on this phone"
    And it names the device to remove on the web's Connected devices page

  @MOB-AC-12 @unit:src/core/update/check.test.ts @unit:src/features/account/account.test.tsx
  Scenario Outline: The update check by build
    Given the <build> build
    Then <behaviour>

    Examples:
      | build  | behaviour                                                                                         |
      | GitHub | once a day it sends one anonymous GET for the latest release and shows "Version {x} is available" with View and Dismiss when newer |
      | GitHub | "Check for app updates" turned off sends nothing                                                  |
      | Play   | it never asks GitHub, and Account has no update switch                                            |

  @MOB-AC-13 @unit:src/features/account/account.test.tsx
  Scenario: Help & about answers a new trader's first questions
    When the trader opens Help & about
    Then it shows a contents list, then "Using the app" with its five questions and answers
    And then the setup help, and the Before you start lines under About

  @MOB-AC-13 @unit:src/features/account/account.test.tsx
  Scenario: Privacy policy
    When the trader taps Privacy policy
    Then https://openalgo.in/privacy opens in the browser

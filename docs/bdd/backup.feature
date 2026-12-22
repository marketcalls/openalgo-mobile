@area:backup
Feature: Backup and restore
  A backup holds the watchlists, chart drawings and strategies kept on the phone. It never holds
  the sign-in or the server address.

  Background:
    Given the phone is signed in
    And Back up and restore is open

  @MOB-BK-01 @unit:src/features/backup/backup.test.tsx
  Scenario: The screen says what a backup holds
    Then it says "A backup holds your watchlists, chart drawings and strategies. It never contains your sign-in or server address."

  @MOB-BK-01 @unit:src/features/backup/backup.test.tsx @unit:src/features/backup/format.test.ts
  Scenario: Create a backup
    When the trader taps Create a backup
    Then the share sheet offers a file named by the IST time
    And the file holds no key, no server address and no profile id

  @MOB-BK-01 @MOB-NFR-SEC-01 @unit:src/features/backup/format.test.ts
  Scenario Outline: A backup that would carry a credential is refused
    Given a chart record or list holds <secret>
    When the app builds a backup
    Then it refuses to build it

    Examples:
      | secret                          |
      | an api key field                |
      | a device token or code key      |
      | an oadr_ token                  |
      | a JWT-shaped string             |

  @MOB-BK-02 @unit:src/features/backup/backup.test.tsx @unit:src/features/backup/format.test.ts
  Scenario: Replace my watchlists
    Given the trader picked a backup file
    Then the file is summed up and the lists on the phone stay until a confirm
    When the trader picks Replace my watchlists and confirms
    Then the lists from the file take the place of the lists on the phone

  @MOB-BK-02 @unit:src/features/backup/backup.test.tsx @unit:src/features/backup/format.test.ts
  Scenario: Add to my watchlists
    When the trader picks Add to my watchlists
    Then the lists from the file are added, a clashing name is renamed, and no confirm is asked
    And the 50-list limit holds, with the count left out named

  @MOB-BK-02 @unit:src/features/backup/format.test.ts @unit:src/features/backup/backup.test.tsx
  Scenario Outline: Files that are not restored
    When the trader picks <file>
    Then the app <says>

    Examples:
      | file                         | says                                                    |
      | a schema 1 file              | it isn't an OpenAlgo Mobile backup file                 |
      | a file over 2 MB             | "This file is too large to be an OpenAlgo backup."      |

  @MOB-BK-02 @unit:src/features/backup/backup.test.tsx
  Scenario: Strategies and chart records on restore
    When a backup with strategies and chart drawings is restored
    Then strategies the phone lacks are added with new ids and duplicates are skipped
    And chart records replace the same records and keep the rest

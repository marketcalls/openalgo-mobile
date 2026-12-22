# Google Play: what is left, in order

The owner asked on 3 Dec 2026 "can we now publish openalgo mobile app in google console?" and
answered Claude's split of the work with "yes, start your part now". This folder is Claude's part
of the paperwork. The listing is published: the app has been live on Google Play since 4 Dec 2026
(0.4.0), and 0.5.1 since 8 Dec 2026.

The owner's decisions of 4 Dec 2026:

- **The Play build ships in 0.4.0, and 0.4.0's AAB is the first Play upload** ("Release both",
  "Yes, include it", and "today we will be uploading it to the play store console"). 0.4.0's APK
  on GitHub is still the GitHub build and still checks GitHub for updates.
- **The privacy policy is at https://openalgo.in/privacy.** The owner published the text there on
  4 Dec 2026, as the "OpenAlgo Mobile app" section of openalgo.in's privacy policy (the URL
  redirects to https://openalgo.in/privacy-policy#openalgo-mobile and opens without a login).
  `privacy-policy.md` is its source text and matches the published section, and the app's
  "Privacy policy" link opens that URL.
- **Keep home-network http** in the Play build. The Data safety answer to "Is all of the user data
  collected by your app encrypted in transit?" is No: OpenAlgo is self-hosted, and on a home
  network it is usually reached over plain http, with no certificate (`console-answers.md`
  section 6, "http and Google's User Data rule").

| File | What it is |
|---|---|
| `privacy-policy.md` | The public privacy policy, true to the code, as published on 4 Dec 2026; the contact email stays a placeholder |
| `console-answers.md` | Every App content answer with the code that makes it true, the store listing text and the graphics still needed |
| `signing.md` | The owner's steps to give Play the existing release key, and the upload key |

Every Google rule in these files is quoted from the Google page linked beside it, read on
3 Dec 2026. Where a page was silent, the file says so.

## The Play build

The Play build is the same app built with `OPENALGO_DISTRIBUTION=play` (`app.config.ts` puts it
in `extra.distribution`; `src/core/platform/distribution.ts` reads it). In it the app never asks
GitHub for a newer release, Account has no "Check for app updates" switch, and nothing tells
anyone to download or install an APK. CI's `android` job builds it as an AAB next to the APK,
signed with the same key, and uploads it as the `android-aab` artifact;
`scripts/release-check.mjs` checks an AAB as it checks an APK.

Both builds, from 0.4.0, have Account's "Privacy policy" row (it opens
https://openalgo.in/privacy in the browser) and keep all app data out of Android's cloud backup
and device-to-device transfer (`plugins/withNoBackup.js`: `dataExtractionRules` for Android 12 and
later, `fullBackupContent` for Android 11 and lower, with `allowBackup` false as before).

## Order of work

| Step | Who | What | State on 4 Dec 2026 |
|---|---|---|---|
| 1 | Claude | The Play build, the AAB in CI, the AAB release check | Done; merged into 0.4.0 (4 Dec 2026) |
| 2 | Claude | These documents, the design doc's decision rows, the README line | Done |
| 2a | Claude | The in-app privacy policy link; no app data in backups or device transfer | Done in 0.4.0 (4 Dec 2026) |
| 3 | Owner | A securities-law (SEBI) opinion on publishing this app, before submitting | Open |
| 4 | Owner | The demo server for reviewers (below) | Open: `demo.openalgo.in` answered 404 on `/.well-known/openalgo-device` at 14:09 IST, and `/auth/app-info` named 2.0.3.5 |
| 5 | Owner | Publish the privacy policy at https://openalgo.in/privacy; fill its placeholders | Done (4 Dec 2026): published, opens without a login, `privacy-policy.md` matches it. Open: check that its publisher, "the OpenAlgo project (openalgo.in)", is the developer name the Play listing shows |
| 6 | Owner | Create the app in Play Console; give Play the release key before the first upload (`signing.md` steps 1 to 3) | Open |
| 7 | Owner | App content forms from `console-answers.md` (Data safety's first answer is a decision, below) | Open: the policy page's general section says "Our commitment to zero data collection is permanent", and option A declares collection; reconcile the two first (open item 1) |
| 8 | Owner | Store listing text and graphics (`console-answers.md` section 13) | Open: no 512 px icon, no feature graphic, no screenshots yet |
| 9 | Owner | Upload the CI AAB to internal testing; check signing and updates on phones (`signing.md` steps 4 and 5) | Open: 0.4.0's AAB, to be uploaded 4 Dec 2026 |
| 10 | Owner | Production release, with the version chosen for Play | Open: 0.4.0 ships first (4 Dec 2026) |

The owner's Play account is an organization account (D-U-N-S) with another app already live. The
12-tester closed test is a rule for "personal developer accounts created after November 13, 2023"
([App testing requirements for new personal developer accounts](https://support.google.com/googleplay/android-developer/answer/14151465));
that page does not mention organization accounts.

### The demo server (step 4)

`demo.openalgo.in` on OpenAlgo 2.0.3.9 with device sign-in turned on, in Analyze mode, up at all
hours, with a web login reviewers use to approve the sign-in code. Google's rule: "Your sign-in
details must be accessible at all times, reusable, and valid regardless of user location"
([Requirements for providing sign in details for review](https://support.google.com/googleplay/android-developer/answer/15748846)).
That means, beyond the brief:

- the web login has no authenticator code or other second factor;
- the web login's account has an OpenAlgo API key (API Key page): without one the approval page
  keeps Approve off ("Create your API key on the API Key page first") and the reviewer is stuck;
- the broker session stays logged in at all hours (a daily broker logout leaves the reviewer on
  "Log in to your broker");
- **the web login is the server's own account: it can switch Analyze off on the web, open the API
  key page and change the broker.** The broker account behind the demo server must be unable to
  place a real order with real money;
- no country or IP blocking, and rate limits that let a reviewer through.

## Open items for the owner

1. **Data safety, first answer.** Google defines "collect" as "transmitting data from your app off
   a user's device", with no exception for a server the user runs. The app sends orders, symbol
   searches, watchlist symbols and tool inputs to the user's server, so "No data collected" is not
   supported by Google's text. Recommended: declare it (`console-answers.md` section 6, option A),
   as not shared under Google's user-initiated exception. The published policy page's general
   section (outside the app's section) says "Our commitment to zero data collection is
   permanent"; a reviewer may read that against a declaration of collection, so the owner
   reconciles the two before filling the form. The app's own section says what goes where and
   is true under option A.
2. **Done (4 Dec 2026): http on home networks stays** ("Keep home-network http"), with the Data
   safety answer No to "encrypted in transit", for self-hosted servers on a home network. What
   was weighed: Google's User Data policy: "Handle all personal and sensitive user
   data securely, including transmitting it using modern cryptography", and that data includes
   "financial and payment information"
   ([User Data](https://support.google.com/googleplay/android-developer/answer/10144311)). The
   Play build as built today sends orders and reads positions, holdings and funds over plain
   http when the user enters a home-network http address, so this risks rejection under User
   Data, not only an "Encrypted in transit: No" label. The choice was (a) a Play build that
   refuses http and ws (Play users without an https server would then need the GitHub APK),
   answering Yes, or (b) http allowed, answering No, knowingly. The owner chose (b)
   (`console-answers.md` section 6, "http and Google's User Data rule").
3. **Done (0.4.0): in-app privacy policy link.** Google requires "a privacy policy link or text
   within the app itself". Account's "Privacy policy" row, under "Help & about", opens
   https://openalgo.in/privacy in the browser, in both builds.
4. **Done (0.4.0): phone-to-phone transfer.** `allowBackup` is false, but Google's Auto Backup page
   says that for apps targeting Android 12 or higher, "On devices from some device
   manufacturers", it "doesn't disable device-to-device transfers for the app"
   ([Auto Backup for Apps](https://developer.android.com/identity/data/autobackup)).
   From 0.4.0 the app's `dataExtractionRules` exclude every storage domain from cloud backup and
   device transfer, and its `fullBackupContent` does the same for Android 11 and lower
   (`plugins/backupRules.js`). The privacy policy's Backups section says so.
5. **Hybrid signing on Android 17.** Google's page does not say whether an app that gives Play its
   own key also gets Play's hybrid signature, so whether GitHub and Play installs update each
   other on Android 17 and later is not known (`signing.md`, step 5 tests it).
6. **Upload key.** Google: the upload key and the app signing key "should be different". Create
   one, or accept the release key for both (`signing.md` step 3). CI's secrets are unchanged.
7. **Placeholders:** the contact email (`[OWNER: contact email address for privacy questions]` in
   the policy, `[CONTACT_EMAIL]` in the store listing), the demo server URL and web login in the
   App access text. No longer placeholders (4 Dec 2026): the privacy policy URL,
   https://openalgo.in/privacy, and, as published there, the developer name, the demo server
   address (demo.openalgo.in) and how long it keeps data (until it is reset). The published page
   gives a contact email in its own Contact section; the repo keeps the placeholder.
8. **Store listing:** the name ("OpenAlgo Mobile" proposed; the launcher label stays "OpenAlgo"),
   the five tags, the graphics.
9. **Securities law:** Google's Financial Services policy says "you must comply with state and
   local regulations for any region or country that your app targets"
   ([Financial Services](https://support.google.com/googleplay/android-developer/answer/9876821));
   its pages say nothing specific about stock trading apps. The owner's legal opinion decides
   what the listing and the app must disclose.

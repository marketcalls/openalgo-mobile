# Google Play: what is left, in order

The owner asked on 3 Dec 2026 "can we now publish openalgo mobile app in google console?" and
answered Claude's split of the work with "yes, start your part now". This folder is Claude's part
of the paperwork; the listing is not published, and nothing here has been entered in Play Console.

| File | What it is |
|---|---|
| `privacy-policy.md` | The public privacy policy, true to the code, with placeholders for the owner |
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

## Order of work

| Step | Who | What | State on 3 Dec 2026 |
|---|---|---|---|
| 1 | Claude, this branch | The Play build, the AAB in CI, the AAB release check | Done on `feat/play-store` (not merged) |
| 2 | Claude, this branch | These documents, the design doc's decision row, the README line | Done |
| 3 | Owner | A securities-law (SEBI) opinion on publishing this app, before submitting | Open |
| 4 | Owner | The demo server for reviewers (below) | Open: `demo.openalgo.in` answered 404 on `/.well-known/openalgo-device` at 14:09 IST, and `/auth/app-info` named 2.0.3.5 |
| 5 | Owner | Publish the privacy policy at a public https URL; fill its placeholders | Open |
| 6 | Owner | Create the app in Play Console; give Play the release key before the first upload (`signing.md` steps 1 to 3) | Open |
| 7 | Owner | App content forms from `console-answers.md` (Data safety's first answer is a decision, below) | Open |
| 8 | Owner | Store listing text and graphics (`console-answers.md` section 13) | Open: no 512 px icon, no feature graphic, no screenshots yet |
| 9 | Owner | Upload the CI AAB to internal testing; check signing and updates on phones (`signing.md` steps 4 and 5) | Open |
| 10 | Owner | Production release, with the version chosen for Play | Open: which version ships first is not decided |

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
   as not shared under Google's user-initiated exception.
2. **http on home networks.** Google's User Data policy: "Handle all personal and sensitive user
   data securely, including transmitting it using modern cryptography", and that data includes
   "financial and payment information"
   ([User Data](https://support.google.com/googleplay/android-developer/answer/10144311)). The
   Play build as built today sends orders and reads positions, holdings and funds over plain
   http when the user enters a home-network http address, so this risks rejection under User
   Data, not only an "Encrypted in transit: No" label. Choose before submitting: (a) a Play build
   that refuses http and ws (a code change, not made; Play users without an https server would
   then need the GitHub APK), then answer Yes; or (b) submit with http allowed, answering No,
   knowingly (`console-answers.md` section 6, "http and Google's User Data rule").
3. **In-app privacy policy link.** Google requires "a privacy policy link or text within the app
   itself"; the app has none. Add a Help & about row once the URL exists (a code change, not made).
4. **Phone-to-phone transfer.** `allowBackup` is false, but Google's Auto Backup page says that for
   apps targeting Android 12 or higher, "On devices from some device manufacturers", it "doesn't
   disable device-to-device transfers for the app"
   ([Auto Backup for Apps](https://developer.android.com/identity/data/autobackup)).
   The app sets no `dataExtractionRules`. Excluding its data from device transfers is a code
   change, not made; the privacy policy says so until it is.
5. **Hybrid signing on Android 17.** Google's page does not say whether an app that gives Play its
   own key also gets Play's hybrid signature, so whether GitHub and Play installs update each
   other on Android 17 and later is not known (`signing.md`, step 5 tests it).
6. **Upload key.** Google: the upload key and the app signing key "should be different". Create
   one, or accept the release key for both (`signing.md` step 3). CI's secrets are unchanged.
7. **Placeholders:** the developer name, contact email, demo server address and how long the
   demo server keeps data in the privacy policy, the privacy policy URL, the demo server URL and
   web login in the App access text.
8. **Store listing:** the name ("OpenAlgo Mobile" proposed; the launcher label stays "OpenAlgo"),
   the five tags, the graphics.
9. **Securities law:** Google's Financial Services policy says "you must comply with state and
   local regulations for any region or country that your app targets"
   ([Financial Services](https://support.google.com/googleplay/android-developer/answer/9876821));
   its pages say nothing specific about stock trading apps. The owner's legal opinion decides
   what the listing and the app must disclose.

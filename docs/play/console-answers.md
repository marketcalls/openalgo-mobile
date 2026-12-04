# Play Console answers for OpenAlgo Mobile

What to enter in Play Console for `in.openalgo.mobile`, the answer for each App content item, and
the code that makes it true. The code facts are from 0.3.0 (origin/main 0c1eddc) and from the
released 0.3.0 APK (`aapt2 dump permissions` and `dump badging`, build-tools 37.0.0), and from
0.4.0 for the privacy policy link and backups; the Play build differs from the GitHub one only
where `docs/play/README.md` says. 0.4.0's AAB is the first Play upload (owner, 4 Dec 2026). Each Google rule quoted here is
from the Google page linked beside it, read on 3 Dec 2026. Where a page did not say something,
this file says so instead of stating the rule from memory.

Placeholders the owner fills: `[DEMO_SERVER_URL]`, `[WEB_LOGIN_USERNAME]`,
`[WEB_LOGIN_PASSWORD]`, `[CONTACT_EMAIL]`. The privacy policy URL is decided:
https://openalgo.in/privacy (owner, 4 Dec 2026).

App content is in Play Console under Monitor and improve > Policy and programs > App content
(the path the Financial features, Health apps and Government pages give).

## 1. Privacy policy

- **Answer:** https://openalgo.in/privacy (owner, 4 Dec 2026). The owner published the text of
  `docs/play/privacy-policy.md` there on 4 Dec 2026, as the "OpenAlgo Mobile app" section of
  openalgo.in's privacy policy; the URL redirects to
  https://openalgo.in/privacy-policy#openalgo-mobile, which opens without a login (checked 4 Dec
  2026).
- **Google's rule** ([User Data](https://support.google.com/googleplay/android-developer/answer/10144311)):
  "All apps must post a privacy policy link in the designated field within Play Console" and "a
  privacy policy link or text within the app itself". It must give developer information and "a
  privacy point of contact or a mechanism to submit inquiries", the data the app "accesses,
  collects, uses, and shares", "Secure data handling procedures", "The developer's data retention
  and deletion policy", be labeled as a privacy policy, and "The entity (for example, developer,
  company) named in the app's Google Play store listing must appear in the privacy policy". It
  must be on "an active, publicly accessible and non-geofenced URL (no PDFs)".
  [Prepare your app for review](https://support.google.com/googleplay/android-developer/answer/9859455)
  adds a valid SSL certificate and no login.
- **Done (4 Dec 2026):** where it is hosted (the URL above), and the link in the app: from 0.4.0,
  Account's "Privacy policy" row, under "Help & about", opens it in the browser, in the Play build
  and the GitHub build alike (`PRIVACY_POLICY_URL` in `src/core/config/constants.ts`,
  `src/features/account/screens/AccountScreen.tsx`; `src/core/config/constants.test.ts` keeps it
  equal to the URL in these documents).
- **Open:** the published section names its publisher "the OpenAlgo project (openalgo.in)": check
  that this is the developer name the Play listing shows, as Google's rule above asks. The
  contact email stays a placeholder in `privacy-policy.md`; the published page gives one in its
  own Contact section.

## 2. Ads

- **Answer:** No, the app does not contain ads.
- **Code:** no ad SDK in `package.json`; the merged manifest has no
  `com.google.android.gms.permission.AD_ID`.
- **Google** ([Prepare your app for review](https://support.google.com/googleplay/android-developer/answer/9859455)):
  the Ads declaration covers ads shown through third-party SDKs as well as the app's own.

## 3. App access (Sign-in details)

- **Answer:** All or some functionality is restricted. One set of instructions ("You can add up
  to five sets of instructions",
  [Prepare your app for review](https://support.google.com/googleplay/android-developer/answer/9859455)),
  the text below with the placeholders filled.
- **Google's rules** ([Requirements for providing sign in details for review](https://support.google.com/googleplay/android-developer/answer/15748846)):
  "Your sign-in details must be accessible at all times, reusable, and valid regardless of user
  location." "Your sign-in details must be maintained at all times without any error." They must
  be in English. A 2-step code or one-time password needs special handling; a QR code or barcode
  needs a static URL. [Play Console Requirements](https://support.google.com/googleplay/android-developer/answer/10788890)
  3.3: "Provide an active demo account, login information, and all other resources needed for
  Google Play to review your app".

The sign-in is a device code approved on the server's web, so the reviewer needs the demo
server's address and a web login, not an app password. Route names are the app's
(`src/app/(onboarding)/`) and the server's (OpenAlgo 2.0.3.9 `frontend/src/App.tsx`:
`/device` is public, `/devices` is Connected devices).

Text for the "Any other instructions" field (about 1,600 characters; neither Google page above
states that field's limit. If Play Console refuses the length, drop the first paragraph and the
two lines after step 8, and keep the address, the web login and steps 1 to 8):

```
OpenAlgo Mobile connects to an OpenAlgo server that the user runs. For review, use our demo server. It runs in Analyze (sandbox) mode: orders go to a simulator, never to a real market.

Demo server address: [DEMO_SERVER_URL]
Web login (OpenAlgo web): username [WEB_LOGIN_USERNAME], password [WEB_LOGIN_PASSWORD]

1. Open the app. On "Before you start", tap "I understand".
2. In "Server address" enter [DEMO_SERVER_URL] and tap "Continue".
3. The app shows an 8-letter code (for example BCDF-GHJK) and "Open approval page". Tap "Open approval page". The demo server's page opens in the browser.
4. Log in with the web login above. The page "Sign in a device?" opens; if it does not, open [DEMO_SERVER_URL]/device and type the code the app shows.
5. Check that the page shows the same code. Under "What this device may do", tick Market data, Account, Trading and Charts (Trading is never ticked for you).
6. If the page shows "Confirm your password to approve", enter the same password and tap "Confirm password". Then tap "Approve".
7. Go back to the app. It says "Approved. Checking the sign-in", then shows the live feed step: tap "Test live feed", then "Save".
8. The app opens on the Watchlist. ANALYZE on the trading screens means sandbox orders. Orders, positions, the chart, the option chain and the Tools tab are all available.

From a computer instead: open [DEMO_SERVER_URL]/device in a browser, log in, and type the code the app shows (a browser on another network sees no code and must type it).
To sign the app out: Account > Sign out of this device, or [DEMO_SERVER_URL]/devices on the web.
```

What the owner must make true before submitting (the owner's part, `docs/play/README.md`):

- The demo server answers `/.well-known/openalgo-device` with device sign-in on. On 3 Dec 2026
  at 14:09 IST it answered 404, and `/auth/app-info` named version 2.0.3.5.
- The web login has no authenticator code (TOTP) and no other second factor; the approval page
  asks for an "Authenticator code" when the account has one (`DeviceApprove.tsx`).
- The web login's account has an OpenAlgo API key (the API Key page). Without one the approval
  page keeps Approve off and says "Create your API key on the API Key page first"
  (`DeviceApprove.tsx`, `has_api_key`), and the reviewer is stuck at step 6.
- The server stays up and its broker session stays logged in at all hours, or the reviewer sees
  "Log in to your broker" instead of prices (Google: "accessible at all times").
- **The web login is the server's own account, so it can switch the server from Analyze to LIVE
  on the web, see the API key page and change the broker.** The broker account behind the demo
  server must be one that cannot place a real order with real money.
- The server does not block by country or IP range ("valid regardless of user location"), and its
  rate limits and IP ban allow a reviewer.

## 4. Content rating

- **Google** ([Content Ratings](https://support.google.com/googleplay/android-developer/answer/9898843)):
  "All apps must have a content rating from the IARC to be on Google Play." "Misrepresentation of
  your app's content may result in removal or suspension." Steps
  ([Content rating requirements](https://support.google.com/googleplay/android-developer/answer/188189)):
  App content > Content rating > Start, an email for IARC, a category, the questionnaire,
  Submit.
- **Not on the fetched pages:** the category list and the questions themselves. Play Console
  shows them. The facts to answer them with:
  - Category: the one for apps that are not games and not social, news or reference apps
    (a utility or finance app).
  - No violence, sexual content, nudity, crude language, or drugs, alcohol or tobacco.
  - No gambling, real or simulated. The app trades securities through the user's own broker
    account; it has no betting, casino or prize mechanics.
  - Users cannot talk to or see each other: no chat, comments, profiles or user-generated
    content shared with others.
  - The app does not share the user's location and has no location permission.
  - No digital purchases: the app is free and sells nothing.
  - It is not a web browser: links open in the phone's own browser.

## 5. Target audience and content

- **Answer:** 18 and over only. Consider ticking "Restrict Minor Access".
- **Why:** the app needs a broker account and the user's own OpenAlgo server, places orders, and
  says "Trading in securities and derivatives can lose you money" (`DISCLOSURE_LINES`,
  `src/features/onboarding/copy.ts`).
- **Google** ([Manage target audience and app content settings](https://support.google.com/googleplay/android-developer/answer/9867159)):
  age groups include "Ages 18 and over"; with "18 and over" as the only target age group,
  "Restrict Minor Access" means users determined to be under 18 "will not be able to search for,
  download or purchase the app".

## 6. Data safety

Google's form ([Provide information for Google Play's Data safety section](https://support.google.com/googleplay/android-developer/answer/10787469)):
"Even developers with apps that do not collect any user data must complete this form." The
definition that decides it: "\"Collect\" means transmitting data from your app off a user's
device." For libraries and SDKs this holds "irrespective of whether data is transmitted to you or
a third-party server". The only Google text about data going to a destination the user chooses
is the Google Drive / Dropbox FAQ: no declaration when "your app never collects or accesses the
data in question".

**The disagreement to settle first.** The developer receives nothing, but the app does transmit
the user's orders, symbol searches and tool inputs off the phone, to the server the user enters,
and it reads the user's books back. Google's definition has no exception for a server the user
runs, and the Drive / Dropbox exception needs an app that never accesses the data, which this one
does. So **"No data collected" is not supported by Google's text** and is not the recommended
answer. It stays the owner's call (option B below); the privacy policy is true either way.

### Recommended (option A): declare collection

| Question | Answer | Code that makes it true |
|---|---|---|
| Does your app collect or share any of the required user data types? | Yes | `src/core/http/client.ts` (every request goes to the profile's origin), `src/market/orders/`, `src/features/search/api.ts` |
| Is all of the user data collected by your app encrypted in transit? | **No** (owner, 4 Dec 2026: "Keep home-network http") | http is allowed for home-network addresses: `classifyHost` in `src/core/config/urlRules.ts` (10/8, 172.16/12, 192.168/16, 169.254/16, 100.64/10, `.local`), and the manifest sets `usesCleartextTraffic="true"`. Why it stays: see "http and Google's User Data rule" below. |
| Do you provide a way for users to request that their data is deleted? | No | The developer holds no data, so there is no request to receive (Google's FAQ: the section is "a surface for you to share if you provide a mechanism to receive data deletion requests"). Phone data: Account > Sign out of this device, with "Also delete watchlists and saved data on this phone" (`src/features/account/signOut.ts`), or uninstall. Server data: the user's own server. |
| Account creation (if the form asks) | The app does not let users create an account | No sign-up anywhere in `src/`. The OpenAlgo account is created on the user's own server's web. See "Account deletion" below. |

Data types, each: collected, not shared, not processed ephemerally (the user's server keeps
orders and logs), required, purpose "App functionality". Google's purposes list: App
functionality, Analytics, Developer communications, Advertising or marketing, Fraud prevention,
security, and compliance, Personalization, Account management.

**Why "not shared".** Google: "'Sharing' refers to transferring user data collected from your app
to a third party", and "'Third party' means any organization other than the first party or its
service providers". The user's server is not the developer's, so a transfer to it would be
sharing, but for the exception "Transferring user data to a third party based on a specific
user-initiated action", "where the user reasonably expects the data to be shared". The app sends
data only to the server address the user typed in and signed in to on that server's own web
page (`src/core/http/client.ts`: every request goes to the profile's origin), so each transfer is
user-initiated and expected, and "not shared" holds. For a user whose server someone else runs,
it is that operator who receives the data, as the privacy policy says.

**Why "required".** Google: "If your app's primary functionality requires the data type, you
should declare that data as \"required.\"", and a type may be optional "only if all users" "can
either optionally provide information, opt-out, or opt-in to have the data collected". Watchlists,
search and orders are the app's primary functions, and no setting turns off what they send, so
every row is required. (A sign-in without Trading never sends an order, but that is a scope
choice on the server's page, not an opt-out every user has in the app.)

| Data type (Google's list) | Collected? | Required or optional | What the app sends to the user's server |
|---|---|---|---|
| Financial info > Purchase history ("Information about purchases or transactions a user has made.") | Yes | Required | Orders and GTT orders placed, modified or cancelled, positions closed (`src/market/orders/`, `src/market/gtt/`) |
| Financial info > Other financial info ("Any other financial information such as user salary or debts.") | Yes | Required | Margin requests for an order being prepared (`src/features/order/hooks/useMarginPreview.ts`, Strategy Builder through `src/dom/gateway/toolAllowlist.ts`), and tool inputs: portfolio and SIP backtest symbols, amounts and dates (`src/core/http/endpoints.ts` `portfolio/*`, `sip/backtest`) |
| App activity > In-app search history ("Information about what a user has searched for in your app.") | Yes | Required | Symbol searches (`src/features/search/api.ts`) |
| App activity > Other user-generated content ("Any other user-generated content not listed here, or in any other section.") | Yes | Required | The symbols in the user's own watchlists (`src/market/watchlists/store.ts`), sent in quote requests and live-feed subscriptions. The lists themselves (names, tabs, groups, order) stay on the phone. |

Not declared, and why (Google's FAQ: "You do not need to declare collection or sharing unless
data is actually collected and/or shared"; on IP addresses, "disclose your collection, use and
sharing of IP addresses based on their particular usage and practices"):

- Personal info: the app never handles a name, email or phone number. The OpenAlgo username and
  password are typed into the browser on the server's page, not into the app.
- Device or other IDs ("Identifiers that relate to an individual device, browser or app", for
  example IMEI, MAC address, advertising ID): the app sends the phone's model name as the
  device's label (`src/core/auth/deviceName.ts`), which is not an identifier; the device id is
  issued by the server. An owner who reads the model name as device information may declare it.
- Location: no location permission; the app does not use the IP address.
- App info and performance: no crash reporting or analytics; diagnostics leave the phone only by
  the user's own copy and paste (`src/features/account/screens/DiagnosticsScreen.tsx`). Play
  Console's Android vitals are Google's collection, not the app's: "Data is collected from users
  who have opted in to automatically share usage and diagnostics data"
  ([Android vitals](https://support.google.com/googleplay/android-developer/answer/9844486)).
  The privacy policy says the publisher receives those reports.
- The GitHub update check (`api.github.com`) is not in the Play build.

### Option B: no data collected

Answer No to the first question. Defensible only if Google reads "collect" as collection by the
developer. Risk: "Google Play reviews the information you provide as part of the app review
process", the page also speaks of the case "When Google becomes aware of a discrepancy between
your app behavior and your declaration", and the definition above names no exception for a server
the user runs.

### http and Google's User Data rule (decided 4 Dec 2026: keep home-network http)

[User Data](https://support.google.com/googleplay/android-developer/answer/10144311): "Handle all
personal and sensitive user data securely, including transmitting it using modern cryptography"
(the page's example is HTTPS), and personal and sensitive user data includes "financial and
payment information". The Play build as built today sends orders and reads positions, holdings
and funds over plain http when the user enters a home-network http address (`classifyHost`
above, `usesCleartextTraffic="true"`). So the Data safety "No" is not only a label: it describes
a transfer that this rule asks to be encrypted, and the review may reject the app or act on it
later under User Data. The owner chooses, before submitting:

- **(a) A Play build that refuses http and ws** (a code change, not made: `classifyHost` and the
  cleartext setting gated on `OPENALGO_DISTRIBUTION=play`; the GitHub APK keeps home-network
  http). Then the answer is Yes. The cost: a Play user whose server has no https certificate,
  such as a PC on a home network, cannot connect and must use the GitHub APK or put the server
  behind https. This is the choice that matches Google's text.
- **(b) Submit with http allowed**, answering No, knowing the rule above. The app's "Not
  encrypted" warning and the privacy policy's sentence about it stay.

**Decided: (b).** The owner, 4 Dec 2026: "Keep home-network http". OpenAlgo is self-hosted: it
runs on the user's own PC or server, and on a home network the phone usually reaches it at an
address such as `http://192.168.1.20:5000`, with no certificate. A Play build without http would
leave those users unable to connect. So the Play build keeps http for home-network addresses only
(internet addresses stay https only), with the "Not encrypted" warning, and the Data safety
answer above is No. The risk under User Data stated above stays.

### Account deletion

[Understanding Google Play's app account deletion requirements](https://support.google.com/googleplay/android-developer/answer/13327111):
"If your app allows users to create an account from within your app", it must let users request
deletion, in the app and through a web link; also when the app sends users to "an app account
creation flow outside of the app". OpenAlgo Mobile has no account creation and sends users to
none: it signs in to an account that already exists on the user's own server, at that server's
`/login`. The page does not address an app that only signs in to an account created elsewhere.
The device's sign-in can be ended in the app (Account > Sign out of this device, which revokes it
on the server) and on the web (Connected devices).

## 7. Financial features

- **Answer:** Trading and funds > **Stock trading and portfolio management**. Nothing else (not
  Financial advice: the app says "Nothing in the app is investment advice").
- **Google** ([Provide information for the Financial features declaration](https://support.google.com/googleplay/android-developer/answer/13849271)):
  "All developers that have an app published on Google Play must complete the Financial features
  declaration", including closed and open testing. The page lists that option under "Trading and
  funds"; its document requirements are for personal loan features only, and it has no India
  form for trading. [Policy announcement, 30 Oct 2025](https://support.google.com/googleplay/android-developer/answer/16550159):
  "you will not be able to make any updates to your app(s) until you complete this declaration".
- **Policy** ([Financial Services](https://support.google.com/googleplay/android-developer/answer/9876821)):
  "If your app contains or promotes financial products and services, you must comply with state
  and local regulations for any region or country that your app targets" and "include specific
  disclosures required by local law". The page has no text on securities or stock trading apps.
  **What Indian securities law asks of this app is for the owner's securities-law opinion, which
  comes before submitting (owner's part, 3 Dec 2026).**

## 8. Government apps

- **Answer:** No, the app is not developed by or for a government, and it does not communicate
  government information.
- **Google** ([Requirements for apps that communicate government information](https://support.google.com/googleplay/android-developer/answer/9514050)):
  "developers must complete the Government apps declaration on the App content page."

## 9. Health apps

- **Answer:** "My app doesn't provide any health features."
- **Google** ([Provide information for the Health apps declaration form](https://support.google.com/googleplay/android-developer/answer/14738291)):
  "All developers that have an app published on Google Play must complete the Health apps
  declaration."

## 10. News and magazine apps

- **Answer:** not in scope. The app is listed under Finance, does not call itself news, and shows
  the user's own server's market data, not articles.
- **Google** ([How to declare a news and magazine app](https://support.google.com/googleplay/android-developer/answer/16189314)):
  the policy applies to apps in the News and Magazine category, apps that describe themselves as
  news or magazines, or use that category's key attributes; "All in-scope apps that meet the
  criteria will be prompted to complete the declaration." If Play Console prompts anyway, answer
  that the app is not a news app.

## 11. Advertising ID

- **Answer:** No, the app does not use the advertising ID.
- **Code:** the merged manifest of 0.3.0 has no `com.google.android.gms.permission.AD_ID`
  (`aapt2 dump permissions`).
- **Google** ([Advertising ID](https://support.google.com/googleplay/android-developer/answer/6048248)):
  apps targeting Android 13 or higher declare that permission to use the ID. The fetched page
  does not describe the Play Console declaration itself.

## 12. Target API level and page size

- **Status:** 0.3.0 targets API 36 (`targetSdkVersion:'36'`, minSdk 24).
- **Google** ([Target API level requirements](https://support.google.com/googleplay/android-developer/answer/11926878)):
  "Starting August 31, 2026", "New apps and app updates must target Android 16 (API level 36) or
  higher to be submitted to Google Play." Met.
- **Google** ([16 KB page sizes](https://developer.android.com/guide/practices/page-sizes)):
  apps targeting Android 15 and higher "must support 16 KB memory page sizes on 64-bit devices
  on Google Play. Starting February 1, 2027, if your app updates don't support 16 KB memory page
  sizes, you won't be able to release these updates." The CI's AAB check covers it.

## 13. Store listing

[Create and set up your app](https://support.google.com/googleplay/android-developer/answer/9859152):
app name 30 characters, short description 80, full description 4,000; "A contact email
address is required"; "Repetitive or irrelevant keyword usage" can lead to suspension.
[Prepare and roll out a release](https://support.google.com/googleplay/android-developer/answer/9859348):
release notes "up to 500 Unicode characters per language".

- **App name** (15 of 30): `OpenAlgo Mobile`. The launcher label stays "OpenAlgo"
  (`app.config.ts` `name`). Open: the owner may prefer "OpenAlgo" alone, if no other listing of
  his uses it.
- **Category** ([Choose a category and tags](https://support.google.com/googleplay/android-developer/answer/9859673)):
  **Finance**, whose examples include "portfolio/trading". Up to five tags; the owner picks them
  in Play Console.
- **Contact details:** email `[CONTACT_EMAIL]` (required), website
  `https://github.com/marketcalls/openalgo-mobile` or the owner's site.
- **Short description** (74 of 80):

```
Watchlists, charts, option chain and orders from your own OpenAlgo server.
```

- **Full description** (3,014 of 4,000; plain text, no claims of rank):

```
OpenAlgo Mobile is the phone app for OpenAlgo, the open-source trading platform you run yourself. It connects to your own OpenAlgo server and brings its watchlists, charts, option chains, orders and portfolio to your phone.

You need your own OpenAlgo server to use this app. The app is not a broker and does not open accounts: orders go from the app to your OpenAlgo server, and from there to your own broker account. Nothing in the app is investment advice. Trading in securities and derivatives can lose you money.

Sign in with a code, not an API key
The app signs in with a short code that you approve on your OpenAlgo web. It never asks for, holds or sends your API key. On the approval page you choose what the phone may do: Market data, Account, Trading and Charts. Without Trading the phone is view only. Your OpenAlgo web's Connected devices page signs the phone out at any time.

What it does
- Watchlists: list tabs, search and add, sort, groups inside a list, and an index strip.
- Instrument sheet: BUY and SELL, chart, option chain, GTT, market depth and quote details.
- Chart: full-screen charts with standard indicators, drawings, intervals and chart types. Open orders and positions are drawn on the chart, and a long press starts an order at a price.
- Chart sync: the chart opens with the setup saved on your OpenAlgo web: studies and their settings, chart settings and drawings.
- Option chain with live prices and a Greeks view, and BUY or SELL from any strike.
- Orders, trades, positions, holdings and funds. Every order has a review step unless you turn on one-tap chart trading (off by default).
- GTT orders, single and OCO, where your broker supports them.
- 18 tools: Option Chain, Arbitrage, Strategy Builder, Strategy Portfolio, OI Tracker, OI Range, Max Pain, IV Smile, GEX Dashboard, Gamma Density, Strike Profile, Vol Surface, Option Greeks, Straddle Chart, Portfolio Backtester, SIP Backtester, Portfolio Analyzer and Sector Rotation.
- LIVE or ANALYZE (OpenAlgo's sandbox mode) shown on the trading screens.
- App lock with your fingerprint, face or phone PIN.
- Backup and restore of your watchlists, chart drawings and saved strategies to a file you keep.

What you need
- OpenAlgo 2.0.3.7 or later, with device sign-in turned on in OpenAlgo web under Admin, Device sign-in.
- An API key on your OpenAlgo account. Your server uses it; the phone never sees it.
- A server address the phone can reach: https from the internet, or http on your home network (the app then shows a "Not encrypted" warning).
Some features need a newer OpenAlgo or a broker that supports them; the app says when one is missing.

Privacy
The app talks only to the OpenAlgo server you enter. There are no ads, no analytics and no tracking, and the developer receives none of your data unless you sign in to our demo server. Privacy policy: https://openalgo.in/privacy

Open source
OpenAlgo Mobile is free software under the AGPL-3.0 licence. Source code: https://github.com/marketcalls/openalgo-mobile
```

- **Release notes** for the first Play release, 0.4.0 (owner, 4 Dec 2026) (240 of 500):

```
<en-US>
First release on Google Play. Sign in with a code you approve on your OpenAlgo web: watchlists, charts with chart sync, option chain, orders, GTT and 18 tools. Needs your own OpenAlgo server, 2.0.3.7 or later, with device sign-in turned on.
</en-US>
```

### Graphics still needed

[Add preview assets to showcase your app](https://support.google.com/googleplay/android-developer/answer/9866151):

- **App icon:** "32-bit PNG (with alpha)", "512px by 512px", "Maximum file size: 1024KB". Make it
  from the brand mark (`assets/brand/README.md`); `assets/images/icon.png` is 1024 px with no
  alpha, so it is not the upload as is.
- **Feature graphic:** "JPEG or 24-bit PNG (no alpha)", "1024px by 500px". None exists. No
  "Best", "#1" or "Top", no store badges, no device frames.
- **Phone screenshots:** 2 to 8, "JPEG or 24-bit PNG (no alpha)", 320 to 3,840 px, the long side
  at most 2.3 times the short; for recommendation formats, "at least four screenshots with
  minimum 1080px resolution", portrait 9:16 at least 1080 x 1920. They "must demonstrate the
  actual in-app or in-game experience". Suggested screens, all on the demo server in ANALYZE, with
  no real account data: Watchlist, Chart (with studies), Option Chain, Instrument sheet or order
  review, Positions, a tool (GEX Dashboard or Vol Surface), and the device sign-in code screen.

## Where each answer comes from

| Fact | Where |
|---|---|
| Hosts the app reaches: the profile's origin and live feed only | `src/core/http/client.ts`, `src/core/auth/wire.ts` (validated endpoints, `isOriginPath`), `src/core/realtime/handshake.ts` |
| GitHub update check (GitHub build only) | `src/core/update/check.ts`, `src/features/account/update.tsx`; gated by `src/core/platform/distribution.ts` from 0.4.0 |
| The privacy policy link (both builds) | `PRIVACY_POLICY_URL` in `src/core/config/constants.ts`, Account's "Privacy policy" row (`src/features/account/screens/AccountScreen.tsx`), from 0.4.0 |
| Pages in WebViews reach no network | `src/dom/web/csp.ts` (`connect-src 'none'`), `src/dom/web/network.ts`, `src/dom/web/request.ts` (only app paths are bridged), `src/dom/gateway/requests.ts` (only listed routes answered) |
| Links open in the system browser, https only | `src/dom/web/links.ts`, `src/dom/bridge/DomHost.tsx`, `src/core/auth/bindings.ts` |
| Hosts named in the bundled pages | `http(s)://` strings in the 0.3.0 APK's `assets/www.bundle`: documentation and licence URLs in library comments and error text, plus `https://openalgo.in` (the chart's "Chart by OpenAlgo" link); none is fetched, by the CSP above |
| NetInfo's default `clients3.google.com` check is not used on Android | `@react-native-community/netinfo` 12.0.1: `useNativeReachability: true` and the Android module always reports reachability from the system (`NET_CAPABILITY_VALIDATED`) |
| Tokens in the secure store | `src/core/auth/tokenStore.ts`, `src/core/credentials/bindings.ts` (expo-secure-store, Android Keystore) |
| Other storage | `src/core/config/bindings.ts` (AsyncStorage), `src/core/config/profile.ts`, `src/core/config/prefs.ts`, `src/core/config/storage.ts`, `src/market/master/sqlite.ts`, `src/core/chartsync/store.ts` |
| Logs in memory only, masked | `src/core/log/logger.ts`, `src/features/account/diagnostics.ts` |
| Backup content | `src/features/backup/format.ts`, `src/features/backup/io.ts` |
| Permissions | 0.3.0 APK: `INTERNET`, `USE_BIOMETRIC`, `USE_FINGERPRINT`, `VIBRATE`, `ACCESS_NETWORK_STATE`, `ACCESS_WIFI_STATE`, `DETECT_SCREEN_CAPTURE`, `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`, `BIND_GET_INSTALL_REFERRER_SERVICE` (from `com.android.installreferrer`, a dependency of expo-application, which `src/` never imports). `test/app.config.test.ts` pins the first seven. |
| Backups | `app.config.ts` `allowBackup: false` (in the APK's manifest); from 0.4.0, `plugins/withNoBackup.js` sets `android:dataExtractionRules` (Android 12+) and `android:fullBackupContent` (Android 11 and lower), whose rules (`plugins/backupRules.js`) exclude every storage domain from cloud backup and device-to-device transfer; `plugins/backupRules.test.js` reads the generated manifest and rules files |

<!--
The source text of the published policy. The owner published it on 4 Dec 2026 as the "OpenAlgo
Mobile app" section of openalgo.in's privacy policy: https://openalgo.in/privacy answers 307 to
https://openalgo.in/privacy-policy#openalgo-mobile, which answers 200 with no login (checked 4 Dec
2026). The text below the line matches that section as published, checked sentence by sentence on
4 Dec 2026, except the contact email: the published section points to the email under the page's
own Contact section, and this file keeps it as a placeholder for the owner. Change the published
section and this file together.
Google: an active, publicly accessible, non-geofenced URL, not a PDF, non-editable, clearly
labeled as a privacy policy, with a valid SSL certificate and no login
(https://support.google.com/googleplay/android-developer/answer/10144311 and
https://support.google.com/googleplay/android-developer/answer/9859455, both read 3 Dec 2026), and
"The entity (for example, developer, company) named in the app's Google Play store listing must
appear in the privacy policy": the published section names "the OpenAlgo project (openalgo.in)".
The app's Account screen opens https://openalgo.in/privacy ("Privacy policy",
`PRIVACY_POLICY_URL` in src/core/config/constants.ts), so the page must stay there.
"Google Play" below: Android vitals collects crash and ANR data "from users who have opted in to
automatically share usage and diagnostics data", broken down by device model, Android version and
country (https://support.google.com/googleplay/android-developer/answer/9844486, read 3 Dec 2026).
Every statement is checked against the code of 0.3.0 (origin/main 0c1eddc) and the released 0.3.0
APK, and the privacy policy link and the Backups section against 0.4.0; console-answers.md, "Where
each answer comes from", lists the files. Update this text whenever the app starts storing or
sending anything new.
-->

# OpenAlgo Mobile app

Effective 4 December 2026

This part of the policy covers the OpenAlgo Mobile app for Android (package `in.openalgo.mobile`),
published by the OpenAlgo project (openalgo.in), from Google Play and from GitHub Releases. In it,
"we" means that publisher, and "your server" means the OpenAlgo server whose address you enter in
the app, including its live feed address.

## In short

- OpenAlgo Mobile works only with an OpenAlgo server that you run or choose. The app sends your
  data to that server and to nowhere else.
- The app needs no server of ours, and it has no account with us and no analytics, advertising,
  crash-reporting or tracking code. We receive none of your data, with two exceptions described
  below: our demo server, if you sign in to it, and the statistics Google Play gives every
  publisher.
- What the app keeps is kept on your phone, in the app's own private storage. Your sign-in is
  kept in Android's secure storage. The app never asks for, holds or sends your OpenAlgo API key.

## What the app sends, and where

The app talks to your server only: its web address (for example `https://algo.example.com`, or
`http://192.168.1.20:5000` on a home network) and its live feed address, which the server names
or you enter. When the live feed is on a different host from the server, the app asks before it
sends your sign-in there.

What it sends to your server:

- **Sign-in.** To sign in, the app asks your server for a short code that you approve on your
  OpenAlgo web. With that request it sends this phone's name, which is the phone model as Android
  reports it (for example "Pixel 8"), so your server can list the phone on its Connected devices
  page, and the permissions it asks for. After you approve, your server gives the app sign-in
  tokens, which the app sends back to your server with each request and to renew or end the
  sign-in.
- **What you look at.** Requests for the data the screens show: quotes, market depth, charts and
  their history, option chains, symbol searches you type, your orders, trades, positions,
  holdings and funds, and the chart setup saved on your OpenAlgo web.
- **What you do.** The orders and GTT orders you place, modify or cancel, positions you close,
  and the inputs of the tools you run (for example the symbols, amounts and dates of a portfolio
  backtest).

Your server, and the broker account it is connected to, handle this data under their own terms.
We do not operate your server or your broker, and we cannot see what they hold. Like any web
server, your server and the networks in between see the phone's IP address.

Connections to a server on the internet must use https. The app allows plain http only for
private and local addresses (for example `192.168.x.x`, `10.x.x.x`, `100.64.x.x` as some VPNs
use, and `.local` names), so that an OpenAlgo server at home works, and then shows a "Not
encrypted" warning: anyone on the networks in between could read that traffic.

### Our demo server

We run one OpenAlgo server, demo.openalgo.in, for Google Play's review of the app and for
demonstrations. It runs in OpenAlgo's sandbox (Analyze) mode. If you sign in to it, it receives
what any server receives (above): this phone's name, the permissions asked for, your requests and
the sandbox orders you place, and the phone's IP address. We use that data only to run the demo
server, share it with no one, and delete it whenever the demo server is reset. Signing out of the
app ends the sign-in there.

### Google Play

If you install the app from Google Play, Google gives us, as it gives every publisher, install
statistics and, from people who chose to share usage and diagnostics data with Google, reports
of crashes and of the app not responding, with the phone model, Android version and country.
These come from Google, not from the app, under Google's privacy policy.

### The version from GitHub Releases

The Google Play version never contacts GitHub. The version published on GitHub Releases asks
GitHub (`api.github.com`) once a day whether a newer release exists. That request carries no
information about you or your server; GitHub sees the phone's IP address. It can be turned off
under Account, "Check for app updates". When it finds a newer release, its "View" button opens
the release page on github.com in your browser.

### Links you open

Some buttons open a page in your browser rather than in the app: your server's approval page
for the sign-in code, its login, Action Center, admin and home pages, this privacy policy, and
links on the chart and tool pages (for example the "Chart by OpenAlgo" link to openalgo.in). The
browser and that website's own policy apply to those pages. The app cannot read them.

The chart and tool pages inside the app run with no network access of their own: everything
they show comes through the app from your server.

## What the app keeps on your phone

Everything below lives in the app's private storage, which other apps cannot read.

| Where | What |
|---|---|
| Android secure storage (encrypted with a key in the Android Keystore) | Your sign-in tokens for your server. |
| The app's storage database | Your server's address and live feed address, its version and broker name; the sign-in record (this phone's name, the device id your server issued, the permissions granted, the sign-in addresses, when you signed in); your settings; your watchlists, chart drawings, chart settings and saved strategies; data from your server kept to load faster (recent candle history for the tools, what the server supports); in the GitHub version, the last update check. |
| A database file | The instrument lists from your server, used for search. |
| The app's files | A copy of the chart setup from your OpenAlgo web, and the chart's study code from your server (in the cache folder). |
| The app's cache folder | A backup file or a tool's export, written only when you choose to share it. |

The app does not keep your orders, positions, holdings or funds: it reads them from your server
each time.

### Logs and diagnostics

The app keeps a short log (the last 500 lines) in memory only, never in a file, with tokens, codes
and keys masked. It is gone when Android ends the app. Account, "Diagnostics" shows a report about
the connection and the last log lines, masked again; "Copy diagnostics" puts it on the clipboard
only when you tap it, and nothing is sent anywhere.

### Backups

Android's cloud backup is turned off for this app, so none of its data goes into your Google
backup. From version 0.4.0 the app's data is also left out of direct phone-to-phone transfers when
you move to a new phone.

The app's own backup (Account, "Back up and restore") writes a file only when you ask for it. The
file holds your watchlists, chart drawings, chart settings and saved strategies; it never
holds the sign-in or the server address. Android's share sheet then lets you choose where it goes
(for example Files, Google Drive or email); that destination's terms apply.

## Permissions

| Android permission | What the app uses it for |
|---|---|
| Internet (`INTERNET`) | Talking to your server. |
| Network state (`ACCESS_NETWORK_STATE`, `ACCESS_WIFI_STATE`) | Knowing whether the phone is online, so it retries when the network comes back. |
| Vibration (`VIBRATE`) | Light haptic feedback. |
| Biometrics (`USE_BIOMETRIC`, `USE_FINGERPRINT`) | The app lock. Android shows the fingerprint, face or PIN prompt; the app only learns whether it succeeded. |
| Screen capture detection (`DETECT_SCREEN_CAPTURE`) | Declared by the library that hides the app's content from screenshots and the recent-apps screen when you turn that on (Account, "Hide content in screenshots and recent apps"). The app does nothing when a screenshot is taken. |
| Install referrer service (`BIND_GET_INSTALL_REFERRER_SERVICE`) | Declared by a library the app includes. The app never asks where it was installed from. |
| `in.openalgo.mobile.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` | Internal to the app (added by Android's support library); it grants nothing to other apps. |

The app does not ask for location, camera, microphone, contacts, phone, SMS, notifications,
photos or shared storage, and it does not use the advertising ID.

## How long data is kept, and how to delete it

- **On your phone.** Until you remove it. Account, "Sign out of this device" deletes the sign-in
  on the phone and asks your server to end it; tick "Also delete watchlists and saved data on this
  phone" to delete your content as well. The server address and your settings stay, so you can
  sign in again. Clearing the app's storage in Android's settings, or uninstalling the app,
  deletes everything the app keeps.
- **On your server.** What your server keeps (for example its order logs and its list of signed-in
  devices) is up to whoever runs it. Your OpenAlgo web's Connected devices page signs this phone
  out at any time.
- **With us.** Unless you sign in to our demo server, the app sends us nothing, so we hold
  nothing of yours from it. Data on our demo server is kept as described under "Our demo server"
  above; to have it deleted sooner, write to us (Contact, below). Google Play's statistics and
  reports are kept by Google under its own policy.

## Security

- The sign-in tokens are kept in Android's secure storage, sent only to your server, and never put
  in a log, a backup file or the chart and tool pages.
- The chart and tool pages run with no network access of their own and can only ask the app for a
  fixed set of requests to your server.
- The app lock (on by default when the phone has a screen lock) asks for your fingerprint, face or
  PIN after the app has been in the background for the time you set.

## Children

OpenAlgo Mobile is meant for adults who hold a broker account and run OpenAlgo. It is not directed
to children.

## Changes and contact

When the app's handling of data changes, this section changes with a new effective date; the
history of the text is public in the app's source repository, github.com/marketcalls/openalgo-mobile,
where questions and reports can also be filed as issues. For privacy questions you can also write
to the email address under Contact, below. OpenAlgo Mobile is free software under the AGPL-3.0
licence.

<!--
"Contact, below" is the Contact section of openalgo.in's privacy policy page, outside this
section. This file keeps its email as a placeholder for the owner.
-->

Contact email: [OWNER: contact email address for privacy questions]

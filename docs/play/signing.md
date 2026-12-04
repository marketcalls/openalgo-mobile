# Play App Signing with the existing release key

The owner's steps to give Google Play the key that signs the GitHub APKs, and what the upload key
is. Claude never handles the key: everything here runs on the owner's machine, where the keystore
is. Google's rules are quoted from
[Use Play App Signing](https://support.google.com/googleplay/android-developer/answer/9842756)
unless another page is linked, all read on 3 Dec 2026.

## What exists today

- One release key since 0.1.0 (README, "Android release signing"): RSA 4096 bits, certificate
  `CN=OpenAlgo Mobile, O=OpenAlgo`, certificate SHA-256
  `FB:E5:0D:99:DA:AF:51:9C:A4:D6:68:60:98:A6:70:89:1D:3E:CE:51:2E:13:44:12:27:30:F3:B8:0E:10:63:55`
  (read from the released 0.3.0 APK with `apksigner verify --print-certs`; it is signed with the
  v2 scheme only, one signer).
- CI decodes the keystore from the repository secrets only inside the build step, signs the APK
  with it, and fails unless the certificate is that one (`RELEASE_CERT_SHA256` in
  `scripts/lib/release.mjs`). On this branch the same step also builds and signs the Play AAB with
  it.

## Google's two keys

- **App signing key:** "Google uses this key to sign the final APKs delivered to users' devices."
  "This key cannot be reset if you manage it yourself and lose it."
- **Upload key:** "You use this key to sign your app bundle before uploading it to the Play
  Console." "Google uses it to verify your identity." "If compromised or lost, Google can reset
  it for you."
- Key sizes: an upload key is RSA of 2048 bits or more; a key you provide for app signing is RSA
  2048 bits or more. The release key (RSA 4096) qualifies.
- New apps: "Your app will be automatically enrolled in quantum-ready, hybrid signing with
  Google-generated keys", and "By default, when you upload your app bundle, your app is
  automatically enrolled." Advanced developers can change this default before a release rolls out
  to open testing or production, under "Change key": "Use the same key as another app in this
  developer account." or "Provide a copy of your app signing key by following the instructions."
- [Prepare and roll out a release](https://support.google.com/googleplay/android-developer/answer/9859348):
  "Once you publish an app to an open track, its signing key is fixed."

## Recommended (not decided): Play signs with the existing release key

So that a Play install and a GitHub install carry the same certificate and can update each other.
Google's page, under distributing outside Google Play, gives this as one of two options:
"Generate the app signing key you want to use for all app stores and transfer a copy of it to
Google when you configure Play App Signing." (The other: let Google generate the key and download
a signed universal APK from Play Console for other stores.)

**What Google's page does not say.** "Devices running Android 17 or higher verify the app using"
APK signature scheme v3.2, with a hybrid key; Google "generates a new classical key for the hybrid
signature that differs from the classical key it uses for devices running Android versions lower
than 17", "resulting in your app using three distinct keys". The page does not say whether an app
whose developer provides the app signing key also gets the hybrid signature, or whether it can be
turned off. So on Android 17 and later it is not known from Google's text whether a GitHub APK
(v2, one RSA signer) installs over a Play install, or the reverse. Test it on the internal track
before relying on it (step 5).

## Steps (owner)

1. **Create the app** in Play Console (organization account) for `in.openalgo.mobile`. Do not
   upload a bundle yet: an upload enrolls the app in Google-generated keys by default.
2. **Give Play the release key.** On the Play app signing page (Google's path for existing apps:
   "Protected with Play > Play Store protection > Manage Play app signing"), choose "Change key",
   then "Provide a copy of your app signing key by following the instructions". Play Console
   shows the instructions; for existing apps Google's page says "Download the PEPK tool and follow
   the step-by-step instructions to encrypt and upload your existing app signing key". Run it on
   your own machine against `openalgo-release.jks`. The tool's output is the encrypted key for
   Google: it never goes into the repository, CI, a chat or anyone's hands. Afterwards the page
   must show the app signing certificate SHA-256 above; if it shows another, stop and do not
   upload.
3. **Decide the upload key.** Google: "For maximum security, your upload key and app signing key
   should be different." The page does not say that Play refuses an upload key equal to the app
   signing key; it recommends against it. Today CI signs the AAB with the release key, which after
   step 2 is the app signing key. Two ways:
   - **Separate upload key (Google's recommendation, and the one recommended here).** Create it on
     your machine, RSA 2048 bits or more, for example
     `keytool -genkeypair -v -storetype PKCS12 -keystore openalgo-upload.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000`,
     export its certificate as PEM
     (`keytool -export -rfc -keystore openalgo-upload.jks -alias upload -file openalgo-upload-cert.pem`),
     and register that certificate as the upload key on the Play app signing page, if Play
     Console offers that when you provide the app signing key. Google's page does not say it
     does: for new apps it says to create an upload key and, optionally, change the app signing
     key, but not how to register the upload key then. It describes only the reset path, which
     takes the same kind of PEM file ("Request upload key reset" in the upload key certificate
     section). Keep the `.jks` and its password like the release key, in two
     offline places. **Then stop
     here:** the CI secrets and the AAB's expected certificate change in a later commit, when you
     decide; until then the CI AAB is signed with the release key, not the upload key, so you sign
     the first uploads yourself or wait for that commit.
   - **The release key as the upload key too.** The CI AAB (`android-aab` artifact) can be
     uploaded as it is. The cost: a leaked upload key can be reset by Google, but here the leaked
     key would be the app signing key itself, which also signs every GitHub APK.
4. **Upload to internal testing** (Test and release > Testing > Internal testing, "Create new
   release"), the AAB from the CI run of the version chosen for Play.
5. **Check the result on phones.**
   - Android 16 or lower: install from the internal track, pull the installed APK
     (`adb shell pm path in.openalgo.mobile`, then `adb pull` that path) and run
     `apksigner verify --print-certs` on it: one signer, the certificate SHA-256 above. Then
     `adb install -r` a GitHub APK with a higher versionCode over it; it must install without
     uninstalling.
   - Android 17 or later (the hybrid signing question above): the same two checks. If the GitHub
     APK does not install over the Play install, the two channels cannot update each other there,
     and the GitHub release notes must say so before Play ships.
6. **Do not request Play's key upgrade** later without deciding again. Google: "you can request
   an annual key upgrade for all installs on Android 17 (API level 37) or higher"; it is optional,
   and requesting it would make Play installs on Android 17 and later differ from the GitHub
   APKs.

## Android developer verification

- [Android developer verification](https://developer.android.com/developer-verification):
  "Effective September 30, 2026", protections for "users who install apps from participating
  stores in Brazil, Indonesia, Singapore, and Thailand on certified devices running Android 8 (API
  level 26) or higher"; "Verification capability will be expanded globally for all apps on
  certified Android devices in 2027."
- [Google Play Console guide](https://developer.android.com/developer-verification/guides/google-play-console):
  "For new apps, when you create an app in the Google Play Console, Google Play automatically
  registers the package name and links it to your account." "If you have been using the name
  outside of Google Play, you can still use it on Google Play." For identity, "For most Play
  developers, no new action is required".
- [FAQ](https://developer.android.com/developer-verification/guides/faq): "developers with a Play
  Console account can use it as the single place to manage all their verification requirements,
  including for their apps distributed outside of Play"; "If you use Play App Signing, we have the
  necessary information to securely identify your ownership"; "The Android Developer Console lets
  you add and verify multiple signing keys for a single package"; "If you lose your signing key
  you won't be able to register your packages". On sideloading before 2027: "these new
  verification requirements won't apply to your app yet".
- **Owner check:** after step 2, Play Console's Android developer verification page lists
  `in.openalgo.mobile` as registered. With the release key given to Play, the GitHub APKs are
  signed by a key Play already holds. If Google generates the Play key instead, register the
  release key for the package too, so the GitHub APKs stay installable from 2027.

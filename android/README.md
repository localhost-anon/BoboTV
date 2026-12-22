# Bobo TV for Android

This app opens https://bobotv.pscloud.dev/index.html in Android System WebView.
Download the signed APK from the
[GitHub Releases page](https://github.com/localhost-anon/BoboTV/releases/latest).
It requires Android 8.0 or newer, an up-to-date WebView, and internet access.
The same APK runs on phones, tablets and Android TV / Google TV. On a TV it has a
Leanback launcher entry with a banner (`src/main/res/drawable-nodpi/banner.png`,
640×360), touch is not required, and the app opens the site with kind `atv`, so
the page uses the 1920 px TV layout and the device joins as "Android TV".
The app opens the site with a seed made from a one-way hash of this phone's
ANDROID_ID, so the phone keeps the same device ID after a reinstall. On first
start, join your family with a code (Parents → Devices → Add a device on a
device already in the family). Saved videos, progress and today's minutes are
stored on the server under this device ID and come back after a reinstall.

## Build on macOS

Install JDK 17, Android SDK platform 36 and Build Tools 35.0.0 and 36.0.0.
From this directory, with the Homebrew JDK and default SDK location, run

```sh
export JAVA_HOME=/opt/homebrew/opt/openjdk@17
export ANDROID_HOME="$HOME/Library/Android/sdk"
./gradlew assembleDebug lintDebug
"$ANDROID_HOME/build-tools/36.0.0/apksigner" verify --verbose build/outputs/apk/debug/BoboTV-debug.apk
```

The debug package is dev.pscloud.bobotv.debug. Keep the same debug signing key
for upgrades. This build is for private testing. Do not distribute it as a release.

## Release build

The release package is dev.pscloud.bobotv. Gradle reads the signing key only from
environment variables, so the repository holds no key or password:

| Variable | Value |
|---|---|
| `BOBOTV_KEYSTORE` | Path to the release keystore (PKCS12) |
| `BOBOTV_KEYSTORE_PASSWORD` | Keystore and key password |
| `BOBOTV_KEY_ALIAS` | Key alias (default `bobotv`) |

`./build-release.sh` builds, lints and verifies the signed APK. By default it uses
`~/.bobotv/bobotv-release.jks` and reads the password from the macOS Keychain item
`bobotv-android-release`. The output is `build/outputs/apk/release/BoboTV-release.apk`.

Back up the keystore and its password. Android installs an update only when it is
signed with the same key. Raise `versionCode` and `versionName` in `build.gradle`
for each release.

Signer certificate SHA-256 (the same for every release since 1.0.0):
`aa66f426291d18fb1965899db17d60b6d6b3a5691cd6daebf91720c384973b93`.
Check a download with `apksigner verify --print-certs BoboTV-release.apk`.

## Device checks before release

Last run on 2026-12-22 with the debug APK on a Samsung Galaxy S25 Ultra (Android 17) and,
for the tablet layout, WebKit at iPad sizes (820×1180 and 1180×820). All passed:

| Check | Result |
| --- | --- |
| Rotation | Portrait ↔ landscape keeps the page state with no reload; nothing overflows. |
| Tablet | Home and Parents fit both iPad orientations; all Parents tabs on one row. |
| Background | The Home button pauses the video; it waits for a tap on return. |
| Fullscreen | YouTube's button and the app hide the status and navigation bars; Back leaves fullscreen. |
| Back | Player, channel grid, channel picker and math gate close one level each; two Backs at Home exit. |
| Links and popups | The YouTube logo, `window.open` and a page change all stay in the app. |
| Offline | Offline with no cached page shows “Tap to retry”, which loads the feed once online. With a cached page the app shows the saved feed. |
| Limits | The budget shows “All done for now” with the grown-up button; bedtime shows “Time for bed” with none. |


Android TV, checked on 2026-12-23 with the debug APK 1.1.0 on the Google TV
emulator (Android 14, 1920×1080, WebView 113):

| Check | Result |
| --- | --- |
| Launcher | The app shows in the TV app row with its banner (`LEANBACK_LAUNCHER`). |
| Layout | The page is 1920 CSS px wide, so Home shows the 4-column TV layout with the top menu. |
| Join | Join a family with a code typed on the remote; the device lists as "Android TV" (kind `atv`). |
| Remote | Arrow keys move the ring; OK plays; Back closes the player, then two Backs at Home exit. |
| Hold OK | A 1-second hold opens the quick menu, and the held key does not press a menu item. |

To repeat the hold test with adb, run `adb shell settings put secure long_press_timeout 1000`
first: `input keyevent --longpress` holds for that time (400 ms by default, shorter than the
app's 550 ms hold). Set it back to 400 afterwards.

- On a phone and a tablet, check onboarding, touch scrolling, rotation and keyboard insets.
- Play an approved video. Check sound, fullscreen, exit from fullscreen, pause on backgrounding and resume.
- Check Back from the player, Browse and the math gate. At Home press Back twice within two seconds to exit.
- Check that external links and popups cannot open another site.
- Launch offline, reconnect, and tap retry. Confirm the feed loads.
- Check the budget and bedtime screens with isolated test settings.
- On an Android TV or the Google TV emulator, check the launcher banner, the TV layout, joining with the remote, OK, a 1-second hold of OK, and Back.

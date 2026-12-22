#!/usr/bin/env bash
# Build and verify the signed release APK.
# The keystore path defaults to ~/.bobotv/bobotv-release.jks. The password comes
# from BOBOTV_KEYSTORE_PASSWORD or, on macOS, from the login Keychain item
# "bobotv-android-release". Nothing secret is written to disk or printed.
set -euo pipefail
cd "$(dirname "$0")"
export BOBOTV_KEYSTORE="${BOBOTV_KEYSTORE:-$HOME/.bobotv/bobotv-release.jks}"
if [ -z "${BOBOTV_KEYSTORE_PASSWORD:-}" ]; then
  BOBOTV_KEYSTORE_PASSWORD="$(security find-generic-password -s bobotv-android-release -w)"
  export BOBOTV_KEYSTORE_PASSWORD
fi
[ -f "$BOBOTV_KEYSTORE" ] || { echo "Release keystore not found: $BOBOTV_KEYSTORE" >&2; exit 1; }
ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
./gradlew --quiet clean assembleRelease lintRelease
APK=build/outputs/apk/release/BoboTV-release.apk
"$ANDROID_HOME/build-tools/36.0.0/apksigner" verify --print-certs "$APK" | grep -E "Signer #1 certificate (DN|SHA-256)"
shasum -a 256 "$APK"

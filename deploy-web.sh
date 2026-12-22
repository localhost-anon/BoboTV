#!/usr/bin/env bash
# Stage the app into dist-web/ and deploy it to Vercel production.
# The TV's hosted app loads from the deployed URL, so this is how UI and logic
# changes reach the TV: relaunch the app, no re-signing needed.
#
# Environment:
#   BOBOTV_LEGACY_STORAGE_PREFIX  optional; copy saved browser data from an
#                                 older storage prefix once (see README).
#
# dist-web/.vercel (the Vercel project link) is kept between deploys.
# Usage: ./deploy-web.sh
set -euo pipefail
cd "$(dirname "$0")"


DIST="dist-web"
echo "Staging source -> $DIST/ ..."
mkdir -p "$DIST"
find "$DIST" -mindepth 1 -maxdepth 1 ! -name .vercel -exec rm -rf {} +
mkdir -p "$DIST/config"
cp index.html icon.png vercel.json "$DIST/"
cp -R css js api fonts "$DIST/"
cp config/channels.json config/suggested.json "$DIST/config/"

# Deploy-time client settings. JSON-encode the values so any character is safe.
node -e '
  const cfg = {
    legacyStoragePrefix: process.env.BOBOTV_LEGACY_STORAGE_PREFIX || ""
  };
  process.stdout.write("globalThis.BOBOTV_RUNTIME = " + JSON.stringify(cfg) + ";\n");
' > "$DIST/config/runtime.js"

echo "Deploying $DIST/ to Vercel production ..."
( cd "$DIST" && vercel deploy --prod --yes )
echo
echo "Done. The TV picks up changes the next time Bobo TV starts."

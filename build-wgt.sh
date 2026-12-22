#!/usr/bin/env bash
# Build the Bobo TV .wgt for a Samsung Tizen TV.
#
# The .wgt holds config.xml, icon.png and a small start page (tv/index.html).
# The start page reads the TV's fixed device id, then opens the https URL that
# serves the app (APP_URL in tv/index.html). Edit that URL to your own
# deployment before you build. Sign it with a Samsung certificate: the
# productinfo privilege needs one.
#
# This makes an UNSIGNED BoboTV.wgt. Sign and install it with Tizen Studio:
#   tizen package -t wgt -s <certificate-profile> -- BoboTV.wgt
#   tizen install -n BoboTV.wgt -t <device-name>
#
# Usage: ./build-wgt.sh
set -euo pipefail
cd "$(dirname "$0")"

OUT="BoboTV.wgt"
rm -f "$OUT"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
cp config.xml icon.png "$STAGE/"
cp tv/index.html "$STAGE/index.html"
( cd "$STAGE" && zip -q -X "$OUT" config.xml icon.png index.html )
cp "$STAGE/$OUT" "$OUT"
echo "Built $OUT (unsigned). It opens: $(sed -n 's/.*var APP_URL = "\([^"]*\)".*/\1/p' tv/index.html)"

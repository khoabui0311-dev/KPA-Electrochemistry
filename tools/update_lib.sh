#!/bin/sh
# Copy Library toolbox files into app/lib (unchanged) and record the commit.
# Usage: tools/update_lib.sh [library-commit] [one-file]   (default: main, all but the pinned one)
set -e
REF="${1:-main}"
URL="https://raw.githubusercontent.com/khoabui0311-dev/Library/$REF/toolbox"
FILES="kpa_instrument_io.mjs kpa_eis.mjs kpa_membrane.mjs kpa_plot_geometry.mjs kpa_curve_picking.mjs
  kpa_cv.mjs kpa_gcd.mjs kpa_echem_basic.mjs kpa_piezo.mjs kpa_pzsim.mjs"
# kpa_piezo_eis.mjs has its own commit ("pins" in library.lock.json) and is not copied here
cd "$(dirname "$0")/.."
# kpa_pzsim_analysis.mjs has its own commit ("pins" in library.lock.json): tools/update_lib.sh COMMIT kpa_pzsim_analysis.mjs
[ -n "$2" ] && FILES="$2"
for f in $FILES; do curl -fsSL "$URL/$f" -o "app/lib/$f"; echo "copied $f"; done
echo "Now set \"commit\" in library.lock.json to the Library commit you copied from, then: node tools/check_lib.mjs --write"

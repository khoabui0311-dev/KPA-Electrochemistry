#!/bin/sh
# Copy Library toolbox files into app/lib (unchanged) and record the commit.
# Usage: tools/update_lib.sh [library-commit]   (default: main)
set -e
REF="${1:-main}"
URL="https://raw.githubusercontent.com/khoabui0311-dev/Library/$REF/toolbox"
FILES="kpa_instrument_io.mjs kpa_eis.mjs kpa_membrane.mjs kpa_plot_geometry.mjs kpa_curve_picking.mjs"
cd "$(dirname "$0")/.."
for f in $FILES; do curl -fsSL "$URL/$f" -o "app/lib/$f"; echo "copied $f"; done
echo "Now set \"commit\" in library.lock.json to the Library commit you copied from."

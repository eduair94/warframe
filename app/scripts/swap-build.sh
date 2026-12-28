#!/usr/bin/env bash
# Puts the build made in .output-next in the place of the live one.
#
# `nuxt build` empties its output folder first. Built straight into .output, the
# running site answered 500 for every script the new version renames, until the
# restart. So the build goes to .output-next (NUXT_BUILD_OUTPUT, see
# nuxt.config.ts), and two renames right before the restart make it live. A build
# that failed leaves the live one untouched. .output-previous is the build that
# was live before this one, good or not.
set -euo pipefail
cd "${1:-$(dirname "$0")/..}"

if [ ! -f .output-next/server/index.mjs ] || [ -z "$(ls -A .output-next/public/_nuxt 2>/dev/null)" ]; then
  echo "No complete build in $PWD/.output-next: the live one stays" >&2
  exit 1
fi
rm -rf .output-previous
if [ -e .output ]; then mv .output .output-previous; fi
mv .output-next .output

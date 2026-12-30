#!/usr/bin/env bash
# Puts the build made in .output-next in the place of the live one.
#
# `nuxt build` empties its output folder first. Built straight into .output, the
# running site answered 500 for every script the new version renames, until the
# restart. So the build goes to .output-next (NUXT_BUILD_OUTPUT, see
# nuxt.config.ts), and two renames right before the restart make it live. A build
# that failed leaves the live one untouched. .output-previous is the build that
# was live before this one, good or not.
#
# The old server still runs between the swap and the end of the restart, and reads its
# scripts from this folder: they travel into the new build so it keeps finding them.
# The new server does not serve them (Nitro lists its public files when it builds); a
# tab that asks for one later reloads itself, see plugins/chunk-reload.client.ts.
# `.own-files` is what each build made: one version is carried, never two.
set -euo pipefail
cd "${1:-$(dirname "$0")/..}"

if [ ! -f .output-next/server/index.mjs ] || [ -z "$(ls -A .output-next/public/_nuxt 2>/dev/null)" ]; then
  echo "No complete build in $PWD/.output-next: the live one stays" >&2
  exit 1
fi
carry_scripts() {
  local old=.output/public/_nuxt new=.output-next/public/_nuxt
  (cd "$new" && find . -type f | LC_ALL=C sort) > .output-next/.own-files || return
  [ -d "$old" ] || return 0
  if [ -f .output/.own-files ]; then cat .output/.own-files; else (cd "$old" && find . -type f); fi |
    LC_ALL=C sort | LC_ALL=C comm -23 - .output-next/.own-files |
    tar -C "$old" -cf - -T - | tar -C "$new" -xf -
}
# Never a reason to stop a deploy: without them the restart is as it was before.
carry_scripts || echo "The scripts of the outgoing version were not carried over" >&2
rm -rf .output-previous
if [ -e .output ]; then mv .output .output-previous; fi
mv .output-next .output

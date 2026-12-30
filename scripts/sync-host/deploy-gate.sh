#!/usr/bin/env bash
# Forced command of the CI key that updates the warframe.market sync host (docs/runbook-outage.md, "The sync host").
# Installed there as /usr/local/sbin/warframe-sync-deploy-gate (root, 755). The key opens no shell; it accepts only:
#
#   ping                 answers "pong"
#   deploy <commit sha>  builds that commit, which must be on origin/main, and restarts the two long-running syncs
#
# The nightly one-shots take the new build at their next run. The tunnels are not touched. A build that fails, or a
# price sync that saves nothing with it, puts the previous commit back.
set -euo pipefail

DIR=${GATE_DIR:-/opt/warframe-sync}
LOCK=${GATE_LOCK:-/run/lock/warframe-sync-deploy.lock}
SAVES_WITHIN_S=${GATE_SAVES_WITHIN_S:-240}
SYNCS=warframe-offbox-sync-prices,warframe-offbox-sync-auctions

fail() { echo "warframe-sync-deploy-gate: $1" >&2; exit "${2:-1}"; }

request=${SSH_ORIGINAL_COMMAND:-}
if [ "$request" = ping ]; then echo pong; exit 0; fi
[[ $request =~ ^deploy\ ([0-9a-f]{40})$ ]] || fail "command not allowed" 126
sha=${BASH_REMATCH[1]}

exec 9>"$LOCK"
flock -n 9 || fail "another deploy is running" 3

cd "$DIR"
if [ -z "${WFM_SYNC_NODE:-}" ]; then
  # shellcheck disable=SC1090
  . "${NVM_DIR:-$HOME/.nvm}/nvm.sh"
  WFM_SYNC_NODE=$(nvm which 24)
fi
export WFM_SYNC_NODE
PATH=$(dirname "$WFM_SYNC_NODE"):$PATH

git fetch --quiet origin main
git merge-base --is-ancestor "$sha" origin/main || fail "$sha is not on main"
[ -z "$(git status --porcelain --untracked-files=no)" ] || fail "the checkout has changes made by hand"
before=$(git rev-parse HEAD)

# Called as `build ... || back`, where bash ignores -e: each step says what its failure does.
build() { # <commit>
  local lock
  lock=$(git rev-parse HEAD:package-lock.json)
  git reset --quiet --hard "$1" || return 1
  if [ ! -d node_modules ] || [ "$lock" != "$(git rev-parse HEAD:package-lock.json)" ]; then
    npm ci --no-audit --no-fund || return 1
  fi
  npm run build
}
restart() { pm2 startOrRestart ecosystem.sync.config.js --only "$SYNCS" --update-env && pm2 save; }
saves() { # a price saved by the new process, seen in its log
  local log from waited=0
  log=$(pm2 jlist | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).find(a=>a.name==="warframe-offbox-sync-prices").pm2_env.pm_out_log_path))')
  from=$1
  while [ "$waited" -lt "$SAVES_WITHIN_S" ]; do
    if tail -c "+$((from + 1))" "$log" | grep -qE 'last min: saved [1-9]'; then return 0; fi
    sleep 5
    waited=$((waited + 5))
  done
  tail -n 20 "$log" >&2
  return 1
}
log_size() { pm2 jlist | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(require("fs").statSync(JSON.parse(s).find(a=>a.name==="warframe-offbox-sync-prices").pm2_env.pm_out_log_path).size))'; }

back() {
  echo "warframe-sync-deploy-gate: $1; going back to ${before:0:7}" >&2
  build "$before"
  restart
  exit 1
}

build "$sha" || back "the build failed"
size=$(log_size)
restart || back "the restart failed"
saves "$size" || back "no price was saved in $SAVES_WITHIN_S s"
echo "sync host: ${before:0:7} -> ${sha:0:7}, prices are being saved"

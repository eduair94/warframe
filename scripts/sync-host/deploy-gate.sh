#!/usr/bin/env bash
# Forced command of the CI key that updates the warframe.market sync host (docs/runbook-outage.md, "The sync host").
# Installed there as /usr/local/sbin/warframe-sync-deploy-gate (root, 755). The key opens no shell; it accepts only:
#
#   ping                 answers "pong"
#   deploy <commit sha>  builds that commit, which must be on origin/main, and restarts the two long-running syncs
#   deploy-anyway <sha>  the same while warframe.market refuses us: for a commit that fixes the reason
#
# The nightly one-shots take the new build at their next run. The tunnels are not touched. A build that fails, or a
# price sync that saves nothing with it, puts the previous commit back. While warframe.market refuses us nothing is
# touched: a restart forgets the pause (services/WfmRateLimiter.ts) and asks again at full speed.
set -euo pipefail

DIR=${GATE_DIR:-/opt/warframe-sync}
LOCK=${GATE_LOCK:-/run/lock/warframe-sync-deploy.lock}
SAVES_WITHIN_S=${GATE_SAVES_WITHIN_S:-240}
PRICES=warframe-offbox-sync-prices
AUCTIONS=warframe-offbox-sync-auctions

fail() { echo "warframe-sync-deploy-gate: $1" >&2; exit "${2:-1}"; }

request=${SSH_ORIGINAL_COMMAND:-}
if [ "$request" = ping ]; then echo pong; exit 0; fi
[[ $request =~ ^deploy(-anyway)?\ ([0-9a-f]{40})$ ]] || fail "command not allowed" 126
anyway=${BASH_REMATCH[1]}
sha=${BASH_REMATCH[2]}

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

# What runs now and what is installed, written when they became true: a deploy that was cut leaves HEAD ahead of both.
RUNNING=.git/sync-running
INSTALLED=.git/sync-installed
[ -s "$RUNNING" ] || git rev-parse HEAD > "$RUNNING"
before=$(cat "$RUNNING")

# An app that is not registered (its last start failed) writes to pm2's default place.
read -r state log < <(pm2 jlist 9>&- | node -e '
  let s = ""
  process.stdin.on("data", d => { s += d }).on("end", () => {
    const app = JSON.parse(s).find(app => app.name === process.argv[1])
    console.log(app ? `${app.pm2_env.status} ${app.pm2_env.pm_out_log_path}` : `missing ${process.argv[2]}`)
  })' "$PRICES" "${PM2_HOME:-$HOME/.pm2}/logs/$PRICES-out.log")

if [ "$state" = online ] && [ "$(git rev-parse HEAD)" = "$before" ] && git diff --quiet "$before" "$sha" -- '*.ts' '*.json' 'ecosystem*.js' ':!app' ':!live.ts' ':!*.test.ts'; then
  echo "sync host: nothing of the syncs changed since ${before:0:7}"
  exit 0
fi

[ -f "$log" ] || : > "$log"
if [ -z "$anyway" ] && tail -n 40 "$log" | grep 'last min' | tail -n 1 | grep -q 'paused until'; then
  fail "warframe.market is refusing the syncs: not touched. Run it again when prices are saved" 4
fi

# The next three are called before `||`, where bash ignores -e: each step says what its failure does.
build() { # <commit>
  local lock
  git reset --quiet --hard "$1" || return 1
  lock=$(git rev-parse "$1:package-lock.json") || return 1
  if [ "$(cat "$INSTALLED" 2>/dev/null)" != "$lock" ]; then
    rm -f "$INSTALLED"
    npm ci --no-audit --no-fund || return 1
    echo "$lock" > "$INSTALLED"
  fi
  npm run build
}
stopped=
start() { # deleted first: pm2 would keep the settings of the other commit
  pm2 delete "$PRICES" "$AUCTIONS" 9>&- || true
  stopped=1
  size=$(stat -c %s "$log") || return 1
  pm2 start ecosystem.sync.config.js --only "$PRICES,$AUCTIONS" --update-env 9>&- || return 1
  pm2 save 9>&-
}
saves() { # the new process reports a price saved, or that it is being refused, which is not the build's fault
  local waited=0 news
  result="prices are being saved"
  while [ "$waited" -lt "$SAVES_WITHIN_S" ]; do
    # A log cut by its rotation starts again from zero.
    [ "$(stat -c %s "$log")" -ge "$size" ] || size=0
    news=$(tail -c "+$((size + 1))" "$log")
    if grep -qE 'last min: saved [1-9]' <<<"$news"; then return 0; fi
    if grep -q 'paused until' <<<"$news"; then result="warframe.market is still refusing us"; return 0; fi
    sleep 5
    waited=$((waited + 5))
  done
  tail -n 20 "$log" >&2
  return 1
}
back() {
  echo "warframe-sync-deploy-gate: $1; going back to ${before:0:7}" >&2
  build "$before" || fail "the previous commit does not build either: look at the host" 5
  # Until `start`, the old process was never stopped.
  if [ -n "$stopped" ]; then start || fail "the previous syncs do not start: look at the host" 5; fi
  exit 1
}

build "$sha" || back "the build failed"
start || back "the syncs do not start"
saves || back "no price was saved in $SAVES_WITHIN_S s"
echo "$sha" > "$RUNNING"
echo "sync host: ${before:0:7} -> ${sha:0:7}, $result"

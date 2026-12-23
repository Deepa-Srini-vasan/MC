#!/usr/bin/env bash
# Keeps the live store in step with the main branch on GitHub.  Run as root on the server.
#
#   bash scripts/setup/deploy-from-github.sh --install   once: connects /www/nutrifoodzee/src to GitHub and checks it every 2 minutes
#   bash scripts/setup/deploy-from-github.sh             deploy now, if main has something new
#   bash scripts/setup/deploy-from-github.sh --retry     try the newest version again after it failed
#   bash scripts/setup/deploy-from-github.sh --remove    stop automatic deploys (the store keeps running)
#
# For each new version: run the tests, back up the database, then server-install.sh builds it, starts it and checks it.
# If anything fails, the running version stays (or comes back) and this version isn't tried again until main changes.
# Settings (.env), uploads, backups and the other sites on this server are not touched.
#   Log: /www/nutrifoodzee/deploy.log     Pause: touch /www/nutrifoodzee/deploy.paused (delete the file to go on)
#
# Whoever can change main can run code on this server as root: protect the branch and use two-step login on GitHub.
set -euo pipefail

main() {
  APP=/www/nutrifoodzee
  SRC="$APP/src"
  REPO="${REPO:-https://github.com/Deepa-Srini-vasan/MC.git}"
  BRANCH=main
  UNIT=nutrifoodzee-deploy
  LOG="$APP/deploy.log"
  NODE_BIN="${NODE_BIN:-$(ls -d /www/server/nodejs/v22*/bin 2>/dev/null | sort -V | tail -1)}"
  export PATH="$NODE_BIN:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
  export HOME="${HOME:-/root}" GIT_TERMINAL_PROMPT=0

  [ "$(id -u)" = 0 ] || { echo "Run this as root" >&2; exit 1; }
  [ -f "$SRC/.env" ] || { echo "Run scripts/setup/server-install.sh first" >&2; exit 1; }

  case "${1:-}" in
    --install) connect; install_timer; exit 0 ;;
    --remove) systemctl disable --now "$UNIT.timer"; echo "Automatic deploys are off."; exit 0 ;;
    --retry) rm -f "$APP/deploy.failed" ;;
    "") ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac

  # One deploy at a time.
  exec 9>"$APP/deploy.lock"
  flock -n 9 || { echo "A deploy is already running."; exit 0; }
  [ ! -e "$APP/deploy.paused" ] || { echo "Paused: delete $APP/deploy.paused to go on."; exit 0; }
  [ -d "$SRC/.git" ] || { echo "Not connected to GitHub yet: run this with --install" >&2; exit 1; }

  cd "$SRC"
  git fetch -q origin "$BRANCH"
  NEW="$(git rev-parse "origin/$BRANCH")"
  [ "$NEW" != "$(cat "$APP/deploy.current" 2>/dev/null)" ] || exit 0
  [ "$NEW" != "$(cat "$APP/deploy.failed" 2>/dev/null)" ] || exit 0

  exec > >(tee -a "$LOG") 2>&1
  echo "[$(date -u '+%F %T') UTC] deploying $(git log -1 --format='%h %s' "$NEW")"
  TEST=""
  trap 'code=$?; [ -z "$TEST" ] || rm -rf "$TEST"; if [ $code != 0 ]; then echo "$NEW" > "$APP/deploy.failed"; echo "[$(date -u "+%F %T") UTC] FAILED: the previous version is still running"; fi' EXIT

  # Tests run in a separate copy, with a temporary database and none of the live settings.
  TEST="$(mktemp -d)"
  git archive "$NEW" | tar -x -C "$TEST"
  ( cd "$TEST"
    npm ci --no-audit --no-fund --loglevel=error
    export DATABASE_URL="file:$TEST/test.db"
    npx prisma generate >/dev/null
    npm test )

  git reset -q --hard "$NEW"
  git clean -fdq   # .env, uploads and node_modules are in .gitignore, so they stay
  BACKUP_DIR="$APP/backups" bash scripts/database/backup-db.sh
  bash scripts/setup/server-install.sh </dev/null

  echo "$NEW" > "$APP/deploy.current"
  rm -f "$APP/deploy.failed"
  echo "[$(date -u '+%F %T') UTC] live: $(git log -1 --format='%h %s')"
}

# Turns the code folder into a copy of the GitHub branch. The code as it was is kept next to it.
connect() {
  [ ! -d "$SRC/.git" ] || { echo "Already connected to GitHub."; return; }
  command -v git >/dev/null || { echo "git is not installed" >&2; exit 1; }
  OLD="$APP/src-before-github-$(date -u +%Y%m%d-%H%M%S).tgz"
  ( umask 077; tar -C "$SRC" --exclude=./node_modules --exclude=./.next -czf "$OLD" . )
  echo "Old code and settings saved in $OLD (only root can read it)."
  cd "$SRC"
  git init -q -b "$BRANCH"
  git remote add origin "$REPO"
  git fetch -q origin "$BRANCH"
}

install_timer() {
  cat > "/etc/systemd/system/$UNIT.service" <<UNITFILE
[Unit]
Description=Deploy the Nutri Foodzee store from GitHub
After=network-online.target

[Service]
Type=oneshot
ExecStart=/bin/bash $APP/deploy-from-github.sh
TimeoutStartSec=30min
Nice=10
UNITFILE
  cat > "/etc/systemd/system/$UNIT.timer" <<UNITFILE
[Unit]
Description=Check GitHub for a new version of the Nutri Foodzee store

[Timer]
OnBootSec=3min
OnUnitInactiveSec=2min

[Install]
WantedBy=timers.target
UNITFILE
  # A copy outside the code folder, so a broken version on GitHub can't stop later deploys.
  install -m 700 "${BASH_SOURCE[0]}" "$APP/deploy-from-github.sh"
  systemctl daemon-reload
  systemctl enable --now "$UNIT.timer"
  echo "Connected: new versions on $BRANCH go live by themselves. Log: $LOG"
}

main "$@"

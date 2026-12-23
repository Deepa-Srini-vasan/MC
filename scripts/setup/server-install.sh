#!/usr/bin/env bash
# Installs or updates the store on an aaPanel server (Nginx + MySQL + Node 22), next to other sites.  Run as root:
#   bash /www/nutrifoodzee/src/scripts/setup/server-install.sh
# First run: asks for the MySQL database (make it first in aaPanel → Databases) and the first admin's login.
# Later runs: build the new code and switch to it; settings, database, uploads and backups are kept.
# Touches only: /www/nutrifoodzee, the "nutrifoodzee" system user and service, /etc/cron.d/nutrifoodzee,
# and one extra file in this site's Nginx folder.
set -euo pipefail

DOMAIN="${DOMAIN:-nutrifoodzee.wsplcloud.com}"
APP=/www/nutrifoodzee
PORT="${PORT:-3100}"
NAME=nutrifoodzee
SRC="$APP/src"
NODE_BIN="${NODE_BIN:-$(ls -d /www/server/nodejs/v22*/bin 2>/dev/null | sort -V | tail -1)}"
SITE_CONF="/www/server/panel/vhost/nginx/$DOMAIN.conf"
NGINX_DIR="/www/server/panel/vhost/nginx/extension/$DOMAIN"
NGINX=/www/server/nginx/sbin/nginx

say() { printf '\n== %s\n' "$*"; }
die() { printf '\nSTOPPED: %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "run this as root"
[ -f "$SRC/package.json" ] || die "the code should be in $SRC"
[ -x "$NODE_BIN/node" ] || die "Node 22 not found: install it in aaPanel → Node"
[ -f "$SITE_CONF" ] || die "$DOMAIN isn't a site in aaPanel yet"
export PATH="$NODE_BIN:$PATH"
cd "$SRC"
umask 022

id "$NAME" >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin "$NAME"
mkdir -p "$APP/releases" "$APP/uploads" "$APP/backups"
chown "$NAME:$NAME" "$APP/uploads"; chmod 750 "$APP/uploads"; chmod 700 "$APP/backups"

if [ ! -f .env ]; then
  say "Database (from aaPanel → Databases)"
  read -rp "Database name: " DB_NAME
  read -rp "Database username: " DB_USER
  read -rsp "Database password (not shown as you paste): " DB_PASS; echo
  enc() { node -e 'process.stdin.resume();let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(encodeURIComponent(s).replace(/[!\x27()*]/g,c=>"%"+c.charCodeAt(0).toString(16))))'; }
  URL="mysql://$(printf %s "$DB_USER" | enc):$(printf %s "$DB_PASS" | enc)@127.0.0.1:3306/$(printf %s "$DB_NAME" | enc)?connection_limit=15"
  unset DB_PASS
  ( umask 077; cat > .env.new <<ENV
DATABASE_URL="$URL"
SITE_URL="https://$DOMAIN"
SESSION_SECRET="$(openssl rand -hex 32)"
TOTP_ENC_KEY="$(openssl rand -base64 32)"
CRON_SECRET="$(openssl rand -hex 32)"
STORE_STATE="Tamil Nadu"
UPLOAD_DIR="$APP/uploads"
BACKUP_DIR="$APP/backups"
TRUSTED_PROXY_HOPS="1"
TZ="Asia/Kolkata"
# Add the live keys below (names and notes in .env.example), then: systemctl restart $NAME
RAZORPAY_KEY_ID=""
RAZORPAY_KEY_SECRET=""
RAZORPAY_WEBHOOK_SECRET=""
MSG91_AUTH_KEY=""
MSG91_SENDER_ID=""
MSG91_OTP_TEMPLATE_ID=""
ENV
  )
  unset URL
  mv .env.new .env
  echo "Settings saved in $SRC/.env (only root can read it)."
fi
chmod 600 .env
set -a; . ./.env; set +a

say "Installing packages"
npm ci --no-audit --no-fund --loglevel=error
say "Preparing the database"
node scripts/database/make-mysql-schema.mjs
npx prisma generate --schema prisma/mysql/schema.prisma >/dev/null
# Stops by itself if a change would lose data.
npx prisma db push --skip-generate --schema prisma/mysql/schema.prisma || die "the database step failed. If the login was refused: rm $SRC/.env, then run this again"
npx tsx scripts/setup/load-catalogue.ts

ADMINS="$(npx tsx scripts/setup/load-catalogue.ts --count-admins)"
if [ "$ADMINS" = 0 ]; then
  say "First admin login"
  read -rp "Your 10-digit mobile number: " ADMIN_PHONE
  read -rp "Your name: " ADMIN_NAME
  read -rsp "Temporary password, 10+ characters (not shown; you change it at first sign-in): " ADMIN_PASSWORD; echo
  ADMIN_PASSWORD="$ADMIN_PASSWORD" npx tsx scripts/setup/create-admin.ts "$ADMIN_PHONE" "$ADMIN_NAME" || die "admin not created. Run this again"
  unset ADMIN_PASSWORD
fi

say "Building the site (a few minutes)"
NODE_ENV=production npx next build

say "Installing this version"
REL="$APP/releases/$(date -u +%Y%m%d-%H%M%S)"
mkdir -p "$REL"
cp -a .next/standalone/. "$REL/"
mkdir -p "$REL/.next/static"
cp -a .next/static/. "$REL/.next/static/"
cp -a public "$REL/"
rm -f "$REL/.env"            # settings come from the service, not from a copy the site's user could read
chown -R "root:$NAME" "$REL"; chmod -R g+rX,o-rwx "$REL"
mkdir -p "$REL/.next/cache"; chown -R "$NAME:$NAME" "$REL/.next/cache" "$REL/.next/server"
PREV=""; [ -e "$APP/current/server.js" ] && PREV="$(readlink -f "$APP/current")"
install -D -m 755 "$NODE_BIN/node" "$APP/bin/node.new"; mv -f "$APP/bin/node.new" "$APP/bin/node"; ln -sfn "$REL" "$APP/current"

cat > "/etc/systemd/system/$NAME.service" <<UNIT
[Unit]
Description=Nutri Foodzee store
After=network.target

[Service]
User=$NAME
Group=$NAME
WorkingDirectory=$APP/current
EnvironmentFile=$SRC/.env
Environment=NODE_ENV=production PORT=$PORT HOSTNAME=localhost NODE_OPTIONS=--dns-result-order=ipv4first
ExecStart=$APP/bin/node server.js
Restart=always
RestartSec=3
MemoryMax=2G
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ProtectHome=true

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable "$NAME" >/dev/null 2>&1
systemctl restart "$NAME"

healthy() { for _ in $(seq 30); do curl -fsS "http://127.0.0.1:$PORT/api/health" 2>/dev/null | grep -q '"kind":"mysql"' && return 0; sleep 1; done; return 1; }
if ! healthy; then
  journalctl -u "$NAME" -n 25 --no-pager || true
  if [ -n "$PREV" ] && [ -d "$PREV" ]; then ln -sfn "$PREV" "$APP/current"; systemctl restart "$NAME"; die "the new version didn't start, so the previous one is back"; fi
  systemctl stop "$NAME"; rm -f "$APP/current";   die "the store didn't start (log above). The domain was not changed"
fi

say "Connecting $DOMAIN"
mkdir -p "$NGINX_DIR"
CONF="$NGINX_DIR/nutrifoodzee-app.conf"
if [ ! -f "$CONF" ]; then
  cat > "$CONF" <<NGX
# Sends the site to the store (service "$NAME"). Delete this file and reload Nginx to undo.
client_max_body_size 20m;
location ^~ /.well-known/ { root /www/wwwroot/$DOMAIN; try_files \$uri =404; }
location ^~ / {
    if (\$scheme = http) { return 301 https://\$host\$request_uri; }
    proxy_pass http://127.0.0.1:$PORT;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-For \$remote_addr;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_set_header X-Forwarded-Host \$host;
    proxy_read_timeout 120s;
}
NGX
  if ! "$NGINX" -t; then rm -f "$CONF"; die "Nginx refused the new file, so it was removed. Other sites are not affected"; fi
  "$NGINX" -s reload
fi

say "Scheduled jobs and nightly backup"
( umask 077; { printf 'header = "x-cron-secret: %s"\n' "$CRON_SECRET"; } > "$APP/cron.curlrc" )
JOB="root curl -fsS -m 240 -o /dev/null -K $APP/cron.curlrc -X POST http://127.0.0.1:$PORT/api/cron"
cat > "/etc/cron.d/$NAME" <<CRON
# Nutri Foodzee store. Server clock is UTC (IST = UTC + 5:30).
PATH=$NODE_BIN:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
MAILTO=""
*/5 * * * * $JOB/campaigns
*/5 * * * * $JOB/payments
0 * * * * $JOB/subscriptions
10 * * * * $JOB/followups
20 */2 * * * $JOB/tracking
30 * * * * $JOB/stock-alerts
*/15 * * * * $JOB/gift-cards
0 21 * * * $JOB/loyalty-tiers
0 22 * * * $JOB/data-requests
45 20 * * * root cd $SRC && BACKUP_DIR=$APP/backups bash scripts/database/backup-db.sh >> $APP/backups/backup.log 2>&1
CRON
chmod 644 "/etc/cron.d/$NAME"

# Keep this version and the two before it.
ls -1d "$APP"/releases/*/ | sort | head -n -3 | xargs -r rm -rf

say "DONE: https://$DOMAIN   Admin: https://$DOMAIN/admin/login"

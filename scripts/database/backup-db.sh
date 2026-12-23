#!/usr/bin/env bash
# Database backup: makes a timestamped copy, keeps the last N days locally and (optionally)
# uploads it to the S3-compatible bucket.
#
#   DATABASE_URL=...  BACKUP_DIR=./backups  BACKUP_RETENTION_DAYS=14  BACKUP_UPLOAD=s3  bash scripts/database/backup-db.sh
#
# SQLite (file:...):     sqlite3 ".backup" (safe while the app is running) → .sqlite.gz
# PostgreSQL (postgres): pg_dump -Fc (custom format; restore with pg_restore)   → .dump
# MySQL (mysql):         mysqldump --single-transaction (safe while the app is running)     → .sql.gz
# Run it daily from cron, e.g.  15 2 * * *  cd /srv/millets && bash scripts/database/backup-db.sh >> backups/backup.log 2>&1
# Restore guide: DEPLOY.md → "Backups".
set -euo pipefail

cd "$(dirname "$0")/../.."
if [ -z "${DATABASE_URL:-}" ] && [ -f .env ]; then
  DATABASE_URL="$(grep -E '^DATABASE_URL=' .env | head -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//')"
fi
: "${DATABASE_URL:?DATABASE_URL is not set}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
DAYS="${BACKUP_RETENTION_DAYS:-14}"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR" || true
umask 077

case "$DATABASE_URL" in
  file:*)
    DB_PATH="${DATABASE_URL#file:}"
    # Prisma resolves relative SQLite paths from the prisma/ folder.
    case "$DB_PATH" in /*) ;; *) DB_PATH="prisma/${DB_PATH#./}" ;; esac
    [ -f "$DB_PATH" ] || { echo "SQLite file not found: $DB_PATH" >&2; exit 1; }
    OUT="$BACKUP_DIR/db-$STAMP.sqlite"
    sqlite3 "$DB_PATH" ".backup '$OUT'"
    gzip -9 "$OUT"
    OUT="$OUT.gz"
    ;;
  postgres://*|postgresql://*)
    OUT="$BACKUP_DIR/db-$STAMP.dump"
    # Prisma-only URL options (e.g. ?schema=public, connection_limit) confuse pg_dump; drop them.
    PG_URL="${DATABASE_URL%%\?*}"
    pg_dump --format=custom --no-owner --no-privileges --file="$OUT" "$PG_URL"
    ;;
  mysql://*)
    OUT="$BACKUP_DIR/db-$STAMP.sql"
    # The login goes in a private temporary file, so the password never shows in the process list.
    CNF="$(mktemp)"; trap 'rm -f "$CNF"' EXIT
    DB_NAME="$(DATABASE_URL="$DATABASE_URL" CNF="$CNF" node -e 'const u = new URL(process.env.DATABASE_URL), d = decodeURIComponent, q = (s) => JSON.stringify(d(s)); require("fs").writeFileSync(process.env.CNF, "[client]\nhost=" + u.hostname + "\nport=" + (u.port || 3306) + "\nuser=" + q(u.username) + "\npassword=" + q(u.password) + "\n"); process.stdout.write(d(u.pathname.slice(1)));')"
    [ -n "$DB_NAME" ] || { echo "No database name in DATABASE_URL" >&2; exit 1; }
    GTID=""; if mysqldump --help 2>/dev/null | grep -q set-gtid-purged; then GTID="--set-gtid-purged=OFF"; fi  # MySQL 8+: no server-wide permission needed
    mysqldump --defaults-extra-file="$CNF" --single-transaction $GTID --quick --no-tablespaces --hex-blob --default-character-set=utf8mb4 "$DB_NAME" > "$OUT" || { rm -f "$OUT"; echo "backup FAILED" >&2; exit 1; }
    gzip -9 "$OUT"
    OUT="$OUT.gz"
    ;;
  *)
    echo "Unsupported DATABASE_URL (expected file:, mysql:// or postgres://)" >&2
    exit 1
    ;;
esac
echo "backup written: $OUT ($(du -h "$OUT" | cut -f1))"

# Local retention.
find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'db-*.sqlite.gz' -o -name 'db-*.dump' -o -name 'db-*.sql.gz' \) -mtime +"$DAYS" -print -delete

if [ "${BACKUP_UPLOAD:-}" = "s3" ]; then
  npx --no-install tsx scripts/database/upload-backup.ts "$OUT" "$DAYS"
fi

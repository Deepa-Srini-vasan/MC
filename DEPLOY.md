# Deploying Nutri Foodzee

This guide takes the store from "runs on a laptop" to "live on the internet". Local development does not change: with no extra settings it still uses SQLite, keeps photos in `uploads/`, and only logs WhatsApp/SMS messages.

Production is switched on by environment variables (settings you give the server), not by editing code.

---

## 1. What you need

| Need | Why | Suggested |
|---|---|---|
| A Linux server or app host that runs Node.js 20 or 22 | Runs the website | A small VM (2 GB RAM) behind Nginx/Caddy, or Render / Railway / Fly.io |
| PostgreSQL 14 or newer, or MySQL 8.0.13 or newer (section 3a) | The database | Managed: Neon, Supabase, AWS RDS, DigitalOcean |
| A private file bucket | Customer photos, product photos, staff avatars | Cloudflare R2, AWS S3 (Mumbai `ap-south-1`) or DigitalOcean Spaces |
| Domain + HTTPS | `https://milletsclub.in` | Your DNS provider; Caddy or the host gives free HTTPS |
| Razorpay account (live keys) | Online payments | Razorpay Dashboard |
| Shiprocket account (API user) | Courier booking and tracking | Shiprocket panel → Settings → API |
| Meta WhatsApp Business (Cloud API) | Order updates on WhatsApp | Meta Business Manager |
| MSG91 account with DLT registration | Login codes by SMS | MSG91 + a DLT portal (Jio, Vi, Airtel…) |
| A scheduler | Runs the background jobs | System cron, GitHub Actions, or cron-job.org |
| Optional: Slack or Discord channel | Error alerts | Incoming webhook URL |

Only one copy of the app should run at first. The rate limits and a few safety counters live in the server's memory, so several copies each count separately (see "Risks").

---

## 2. Settings (environment variables)

Put these in the host's "Environment" screen or in a `.env` file next to the app. Never commit real values. `.env.example` lists all of them with comments.

**Required** = the site will not work properly in production without it.

### Core

| Variable | Required | What it does | Example |
|---|---|---|---|
| `DATABASE_URL` | Required | Database address. Production must be PostgreSQL or MySQL. | `postgresql://mc:•••@db.host:5432/millets?schema=public&connection_limit=10` |
| `SITE_URL` | Required | Public address, used in links in messages, sitemap and SEO tags. No trailing slash. | `https://milletsclub.in` |
| `SESSION_SECRET` | Required | Signs login cookies and OTP hashes. 32+ random characters. Changing it signs everyone out. | `openssl rand -base64 48` |
| `TOTP_ENC_KEY` | Required | Encrypts staff two-step login secrets. 32 random bytes, base64. Never change it after staff set up two-step login. | `openssl rand -base64 32` |
| `CRON_SECRET` | Required | Password the scheduler sends (`x-cron-secret` header) to run background jobs. | `openssl rand -hex 32` |
| `STORE_STATE` | Required | Your GST state. Same-state orders get CGST+SGST, others IGST. | `Tamil Nadu` |
| `NODE_ENV` | Set by `npm start` | Must be `production` on the live site (turns on HTTPS-only headers, rate limits, hides OTP codes). | `production` |

### Payments (Razorpay)

| Variable | Required | What it does | Example |
|---|---|---|---|
| `RAZORPAY_KEY_ID` | Required | Razorpay key id. Empty = built-in test payment screen (development only). | `rzp_live_xxxxx` |
| `RAZORPAY_KEY_SECRET` | Required | Razorpay key secret. | `••••` |
| `RAZORPAY_WEBHOOK_SECRET` | Required | Secret you type when creating the Razorpay webhook. | `••••` |

### Courier (Shiprocket)

| Variable | Required | What it does | Example |
|---|---|---|---|
| `SHIPROCKET_EMAIL` | Required | Shiprocket **API user** email (not your panel login). Empty = test courier. | `api@milletsclub.in` |
| `SHIPROCKET_PASSWORD` | Required | That API user's password. | `••••` |
| `SHIPROCKET_PICKUP_LOCATION` | Required | Pickup address nickname in Shiprocket. | `Primary` |
| `SHIPROCKET_WEBHOOK_TOKEN` | Required | Token for tracking pushes; enter the same value in Shiprocket's webhook form. | `openssl rand -hex 24` |
| `SHIPROCKET_COURIER_ID` | Optional | Always use this courier id instead of Shiprocket's pick. | `24` |
| `SHIPROCKET_BASE_URL` | Optional | API base URL. Leave empty. | |
| `SHIP_FROM_NAME`, `SHIP_FROM_PHONE`, `SHIP_FROM_EMAIL`, `SHIP_FROM_ADDRESS`, `SHIP_FROM_CITY`, `SHIP_FROM_STATE`, `SHIP_FROM_PINCODE` | Required | Warehouse / sender details printed on labels. | `MM Nutri Foodzee Pvt Ltd`, … |
| `SHIP_PARCEL_CM` | Optional | Default box size L×B×H in cm. | `20x15x10` |
| `TEST_COURIER_SPEED` | Optional | Test courier only. Ignored with Shiprocket. | `1` |

### File storage

| Variable | Required | What it does | Example |
|---|---|---|---|
| `STORAGE` | Required (`s3`) | `s3` = keep photos in a private bucket. Empty = the server's disk (lost on redeploy on most hosts). | `s3` |
| `S3_BUCKET` | With `s3` | Bucket name. Keep it **private**; the site serves photos itself. | `millets-media` |
| `S3_REGION` | With `s3` | AWS region; R2 uses `auto`; Spaces e.g. `blr1`. | `ap-south-1` |
| `S3_ENDPOINT` | R2/Spaces | Leave empty for AWS. | `https://<account>.r2.cloudflarestorage.com` |
| `S3_ACCESS_KEY_ID` | With `s3` | Access key limited to this bucket (read, write, delete, list). | |
| `S3_SECRET_ACCESS_KEY` | With `s3` | Its secret. | |
| `S3_PREFIX` | Optional | Folder in the bucket for photos. | `uploads/` |
| `UPLOAD_DIR` | Optional | Local folder for uploads and CSV-import files. | `/var/lib/millets/uploads` |

### Messaging

| Variable | Required | What it does | Example |
|---|---|---|---|
| `WHATSAPP_TOKEN` | Required for WhatsApp | Permanent token of a Meta **system user** with `whatsapp_business_messaging`. | `EAAG…` |
| `WHATSAPP_PHONE_NUMBER_ID` | Required for WhatsApp | The phone number id (not the phone number) from WhatsApp Manager → API setup. | `1234567890` |
| `WHATSAPP_API_VERSION` | Optional | Graph API version. | `v21.0` |
| `WHATSAPP_VERIFY_TOKEN` | Required for COD confirmation by reply | Any long random text; enter the same in Meta's webhook settings. | |
| `WHATSAPP_APP_SECRET` | Required for COD confirmation by reply | Meta App → Settings → Basic → App secret. Checks that webhook calls really come from Meta. | |
| `MSG91_AUTH_KEY` | **Required** (customers can't log in without it) | MSG91 auth key. | |
| `MSG91_SENDER_ID` | Required | Your 6-letter DLT sender id. | `MILLET` |
| `MSG91_OTP_TEMPLATE_ID` | Required | MSG91 template id for the login code. | |
| `MSG91_OTP_DLT_TEMPLATE_ID` | Optional | The DLT template id (for your records). | `1107…` |
| `MSG91_BROADCAST_TEMPLATE_ID`, `MSG91_BROADCAST_DLT_TEMPLATE_ID` | Optional | Only if you send SMS broadcasts. | |
| `RESEND_API_KEY` | Required for email | API key from resend.com. Without it, emails (order updates, welcome) are only recorded in Admin → Messages sent. | `re_…` |
| `EMAIL_FROM` | Required for email | Sender on a domain you verified in Resend (add its SPF/DKIM records at your DNS). | `Nutri Foodzee <hello@milletsclub.in>` |
| `EMAIL_REPLY_TO` | Optional | Where customer replies go. | `support@milletsclub.in` |
| `SALES_TEAM_EMAIL` | Optional | Gets the new B2B lead / quote / application alerts. | `sales@milletsclub.in` |
| `LOW_STOCK_ALERT_PHONES` | Optional | WhatsApp numbers for stock alerts (comma-separated). Empty = all admin/manager/warehouse staff. | `98XXXXXXXX` |
| `CAMPAIGN_SEND_GAP_MS` | Optional | Pause between broadcast messages. | `100` |

Email is not sent yet: sales-team emails (B2B leads, quotes) are only stored in Admin → Messages sent.

### Protection, monitoring, backups

| Variable | Required | What it does | Example |
|---|---|---|---|
| `ERROR_WEBHOOK_URL` | Recommended | Slack or Discord webhook. Errors are posted here (max 10 a minute). | `https://hooks.slack.com/services/…` |
| `RATE_LIMIT` | Optional | `off` turns off per-IP limits (e.g. when Cloudflare does it). | |
| `BACKUP_DIR` | Optional | Where backups are written. | `/var/backups/millets` |
| `BACKUP_RETENTION_DAYS` | Optional | Days of backups to keep (local and in the bucket). | `14` |
| `BACKUP_UPLOAD` | Recommended | `s3` = also copy each backup to the bucket. | `s3` |
| `BACKUP_S3_PREFIX` | Optional | Folder in the bucket for backups. | `backups/` |
| `ADMIN_PASSWORD` | Once | Only for `scripts/setup/create-admin.ts` (first admin). Don't leave it set. | |

---

## 3. First deploy, step by step

1. **Create the PostgreSQL database** and copy its connection string into `DATABASE_URL`. Add `connection_limit=10` (or what your plan allows) to the end of the URL.
2. **Set all Required settings** above. Generate secrets with:
   ```bash
   openssl rand -base64 48   # SESSION_SECRET
   openssl rand -base64 32   # TOTP_ENC_KEY
   openssl rand -hex 32      # CRON_SECRET
   ```
3. **Install and build** on the server (or in your host's build step):
   ```bash
   npm ci
   npm run build:pg          # makes prisma/schema.postgres.prisma, the PostgreSQL client, and the site
   ```
   `build:pg` is the production build. Plain `npm run build` builds for SQLite.
4. **Create the tables:**
   ```bash
   npm run db:pg:migrate     # prisma migrate deploy with the PostgreSQL schema
   ```
5. **Create the first admin** (do **not** run `npm run db:seed` in production; it loads sample products and a test admin):
   ```bash
   ADMIN_PASSWORD='a-long-temporary-password' npx tsx scripts/setup/create-admin.ts 98XXXXXXXX "Owner Name"
   ```
   Sign in at `https://<your-domain>/admin/login`, change the password, then turn on two-step login (Admin → My account) and require it for staff (Staff & roles).
6. **Start the site** with the standalone server that the build makes (`npm start` also works but prints a warning about this setting):
   ```bash
   cp -r public .next/standalone/ && cp -r .next/static .next/standalone/.next/
   PORT=3000 node .next/standalone/server.js
   ```
   Build on the same kind of machine you run on (Linux build for a Linux server), because the database engine file is platform-specific. Give the settings as real environment variables (systemd `EnvironmentFile`, Docker `--env-file`, or the host's settings screen).
   Put Nginx/Caddy (or your host's proxy) in front for HTTPS. It must set `X-Forwarded-For`; the app trusts the **last** entry, so use exactly one proxy.
7. **Check** `https://<your-domain>/api/health` shows `"ok": true`, `"kind": "postgresql"`, `"storage": "s3"` and the messaging modes you expect.
8. **Load the pincode directory** (optional but recommended): download India Post's "All India Pincode Directory" as CSV from data.gov.in (free, Government Open Data License – India), then run `npm run pincodes:import -- path/to/file.csv` with `DATABASE_URL` set. Address forms then fill in the city, state and area from the pincode; without it they only guess the state. Admin → Shipping & pincodes shows whether it's loaded. Re-run it when a new edition comes out (it replaces the old data).
9. **Set up the scheduled jobs, webhooks and templates** (sections 4–6), then work through the go-live checklist (section 9).

**Changing the database later:** edit `prisma/schema.prisma` as usual, run `npm run db:pg:generate`, then create a migration against a scratch PostgreSQL database:
`npx prisma migrate dev --schema prisma/schema.postgres.prisma --name <what-changed>`, commit the new folder in `prisma/migrations/`, and deploy (`npm run db:pg:migrate` applies it). `prisma/migrations/0001_init` is the starting point; `npm run db:pg:baseline` rebuilds it, which is only allowed **before** the first production migrate.

---

> **Updates from the admin:** on a Linux VPS, run the store under the update launcher instead of
> `node server.js`; the owner then installs new versions from Admin → Software updates, with automatic
> backup and rollback. Setup and the release steps: [docs/launch/software-updates.md](docs/launch/software-updates.md).

## 3a. MySQL on an aaPanel server (nutrifoodzee.wsplcloud.com)

1. aaPanel → Databases → Add DB: make a database and user (utf8mb4, access from localhost only).
2. Put the code in `/www/nutrifoodzee/src` (never inside the site's public folder).
3. As root: `bash /www/nutrifoodzee/src/scripts/setup/server-install.sh`. It asks for the database login and the first admin's
   login, then builds the site, starts it as the `nutrifoodzee` service, connects the domain, and sets up the jobs in section 4
   and a nightly backup in `/www/nutrifoodzee/backups`.

- **Update:** replace the code in `src` (keep `.env`) and run the same command. If the new version doesn't start, the old one comes back.
- **Live keys:** add them to `/www/nutrifoodzee/src/.env`, then `systemctl restart nutrifoodzee`. Logs: `journalctl -u nutrifoodzee -n 100`.
- **Hidden from search engines until launch:** delete `/www/server/panel/vhost/nginx/extension/nutrifoodzee.wsplcloud.com/nutrifoodzee-noindex.conf`, then `/www/server/nginx/sbin/nginx -t && /www/server/nginx/sbin/nginx -s reload`.
- **Schema:** edit `prisma/schema.prisma`, then `npm run db:mysql:generate`. `npm run build:mysql` is the MySQL build.
- **Restore a backup:** `zcat db-….sql.gz | mysql -u USER -p DATABASE`.

## 3b. Automatic deploys from GitHub (aaPanel server)

The live store at `/www/nutrifoodzee` follows the `main` branch. Merge a pull request and it goes live by itself in
about 10 minutes: the server runs the tests, backs up the database, builds, starts the new version and checks it. If any
step fails, the version that was running stays.

- Set up once, as root: `bash scripts/setup/deploy-from-github.sh --install`
- What happened: `/www/nutrifoodzee/deploy.log`
- Pause / go on: `touch /www/nutrifoodzee/deploy.paused` / `rm /www/nutrifoodzee/deploy.paused`
- Try a failed version again: `bash /www/nutrifoodzee/deploy-from-github.sh --retry`
- Never edit files in `/www/nutrifoodzee/src` on the server: the next deploy replaces them. Settings (`.env`) and uploads stay.
- Anyone who can change `main` can run code on the server, so protect the branch and use two-step login on GitHub.

## 4. Scheduled jobs (cron)

Each job is a `POST` with the header `x-cron-secret: <CRON_SECRET>`. All are safe to run more often than listed.

| Job | Schedule | What it does |
|---|---|---|
| `/api/cron/campaigns` | every 5 minutes | Starts scheduled broadcasts, sends the next batches, tracks orders from broadcasts. |
| `/api/cron/subscriptions` | every hour | Renews subscriptions, reminders, cancels unpaid orders, expires points, cart reminders, birthday points. |
| `/api/cron/followups` | every hour | Welcome messages for new accounts, review requests (after delivery), reorder reminders and affiliate commission updates. |
| `/api/cron/payments` | every 5 minutes | “Finish paying” reminders for unpaid online orders, then cancels unpaid orders after 30 minutes with an “order not placed” message. |
| `/api/cron/tracking` | every 1–2 hours | Pulls courier tracking: delivered, failed delivery, RTO. |
| `/api/cron/stock-alerts` | every hour (or daily) | Low-stock and near-expiry alerts to staff; back-in-stock messages to shoppers. |
| `/api/cron/loyalty-tiers` | nightly (e.g. 02:30 IST) | Recalculates loyalty tiers; congratulates upgrades. |
| `/api/cron/gift-cards` | every 15–60 minutes | Sends gift cards scheduled for a later date, expires unredeemed cards past their expiry, closes unpaid gift card purchases older than a day. |
| `/api/cron/data-requests` | daily (e.g. 03:30 IST) | Privacy: deletes (anonymises) accounts whose deletion waiting period is over; blocked ones go back to staff. |
| `scripts/database/backup-db.sh` | daily (e.g. 02:15 IST) | Database backup (section 7). Runs on the server, not over HTTP. |

Example crontab (server clock in UTC; IST = UTC + 5:30):
```cron
*/5 * * * *  curl -fsS -X POST -H "x-cron-secret: $CRON_SECRET" https://milletsclub.in/api/cron/campaigns
0 * * * *    curl -fsS -X POST -H "x-cron-secret: $CRON_SECRET" https://milletsclub.in/api/cron/subscriptions
10 * * * *   curl -fsS -X POST -H "x-cron-secret: $CRON_SECRET" https://milletsclub.in/api/cron/followups
*/5 * * * *  curl -fsS -X POST -H "x-cron-secret: $CRON_SECRET" https://milletsclub.in/api/cron/payments
20 */2 * * * curl -fsS -X POST -H "x-cron-secret: $CRON_SECRET" https://milletsclub.in/api/cron/tracking
30 * * * *   curl -fsS -X POST -H "x-cron-secret: $CRON_SECRET" https://milletsclub.in/api/cron/stock-alerts
*/15 * * * * curl -fsS -X POST -H "x-cron-secret: $CRON_SECRET" https://milletsclub.in/api/cron/gift-cards
0 21 * * *   curl -fsS -X POST -H "x-cron-secret: $CRON_SECRET" https://milletsclub.in/api/cron/loyalty-tiers
0 22 * * *   curl -fsS -X POST -H "x-cron-secret: $CRON_SECRET" https://milletsclub.in/api/cron/data-requests
45 20 * * *  cd /srv/millets && bash scripts/database/backup-db.sh >> /var/log/millets-backup.log 2>&1
```
A job that fails returns HTTP 500 and is reported to `ERROR_WEBHOOK_URL`.

---

## 5. Webhooks to set up

| Where | URL | Settings |
|---|---|---|
| Razorpay Dashboard → Settings → Webhooks | `https://<domain>/api/payments/razorpay/webhook` | Secret = `RAZORPAY_WEBHOOK_SECRET`. Events: `payment.captured`, `order.paid`, `refund.processed`, `settlement.processed`. |
| Shiprocket → Settings → API → Webhooks | `https://<domain>/api/shipping/webhook` | Token = `SHIPROCKET_WEBHOOK_TOKEN` (sent as `x-api-key`). Check the `TODO(verify)` notes in `src/lib/shipping/courier/shiprocket.ts` against Shiprocket's current docs. |

---

## 6. WhatsApp templates and SMS (DLT)

**WhatsApp.** Outside a 24-hour chat window, WhatsApp only delivers pre-approved templates. The list of messages the store sends, the template name each one uses, its category and suggested wording is in `src/lib/messaging/messageTemplates.ts`.

1. In Meta Business Manager, create a WhatsApp Business Account, add and verify your business phone number, and create a **system user** token with `whatsapp_business_messaging` permission (`WHATSAPP_TOKEN`). Copy the **phone number id** (`WHATSAPP_PHONE_NUMBER_ID`).
2. In WhatsApp Manager → Message templates, create each template from `messageTemplates.ts`: same **name**, language **English (en)**, the category shown (Utility or Marketing), and body variables `{{1}}`, `{{2}}` in the order listed in `params`. Meta often rejects templates that are mostly a variable; if that happens, write fuller wording with the variables in the middle, and update `params` to match.
   - **Login codes on WhatsApp** (the "Get code on WhatsApp" button): create `mc_login_otp` in the **Authentication** category with a **Copy code** button. The button only appears on the login page once `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID` are set. **Number changed** alerts use `mc_account_update` (Utility).
3. When approved, nothing else is needed: the names in the file are used as they are. If you approve a different name, change it in the file.
4. **Replies (COD confirmation).** Meta App → WhatsApp → Configuration → Webhook: callback URL `<SITE_URL>/api/whatsapp/webhook`, verify token = `WHATSAPP_VERIFY_TOKEN`, then subscribe to the **messages** field. A customer replying YES (or हाँ / ஆம்) to the COD confirmation message confirms the order; NO cancels it. Unconfirmed COD orders get one reminder and are then cancelled automatically (Admin → Settings, "COD reminder after" and "Cancel unconfirmed COD after"), by the `/api/cron/payments` job.
5. Anything without an approved template is **not sent** and shows as **FAILED** with the reason in Admin → Messages sent. Check that page after go-live.
6. Marketing messages (cart reminders, review requests, broadcasts, back in stock, birthday) need the customer's opt-in, which Meta requires. Each already carries the stop link.

**SMS (login codes).**
1. Register your business, a 6-letter **sender id** (header) and the OTP **content template** on a DLT portal (Jio, Vi, Airtel or BSNL). Suggested text: `{#var#} is your Nutri Foodzee login code. It expires in 5 minutes. - Nutri Foodzee`.
2. In MSG91, add the DLT template id and create the SMS template with variable `##var1##` for the code. Put its template id in `MSG91_OTP_TEMPLATE_ID`, and the sender id in `MSG91_SENDER_ID`.
3. Test by logging in on the live site with your own number. In production the code is never shown on screen or written to logs, and it is masked in Admin → Messages sent.

Every send waits at most 10 seconds and is retried twice (after 1 s and 3 s) when the provider is busy or unreachable.

---

## 7. Backups

`scripts/database/backup-db.sh` makes a timestamped backup and deletes local ones older than `BACKUP_RETENTION_DAYS` (default 14).

- **PostgreSQL:** `pg_dump -Fc` → `backups/db-YYYYMMDD-HHMMSS.dump` (needs the `postgresql-client` package with the same or newer major version as the server).
- **SQLite:** `sqlite3 .backup` (safe while the site runs), gzipped → `db-….sqlite.gz`.
- With `BACKUP_UPLOAD=s3` the file is also uploaded to `S3_BUCKET` under `backups/`, and bucket backups older than the retention period are deleted. Use a bucket that is not public. Better: a separate bucket with its own key.

Also turn on your managed database's own daily backups / point-in-time recovery if it offers them.

**Restore (test this once before go-live):**
```bash
# PostgreSQL, into an empty database
pg_restore --no-owner --clean --if-exists -d "postgresql://…/millets_restore" backups/db-20260101-024500.dump
# SQLite
gunzip -c backups/db-20260101-024500.sqlite.gz > prisma/restored.db
```
Photos are in the bucket; turn on bucket versioning if you want to protect them from deletion too.

---

## 8. Monitoring

- **Uptime:** point UptimeRobot / Better Stack at `https://<domain>/api/health` every 1–5 minutes. It returns 200 when the database answers and 503 when it doesn't. It shows only modes and the version, no secrets.
- **Errors:** set `ERROR_WEBHOOK_URL`. Server errors on any page or API, browser crashes caught by the error pages, and failed scheduled jobs are posted there (at most 10 a minute, each distinct error once per 5 minutes). Phone numbers and tokens are removed from the text.
- **Messages:** Admin → Messages sent → filter by status FAILED.
- **Logs:** the server log has `[notify]`, `[storage]` and `[error]` lines.

---

## 9. Go-live checklist

- [ ] Right before the first production migrate: `npm run db:pg:baseline`, so `prisma/migrations/0001_init` has every table in `schema.prisma` (its `CREATE TABLE` count equals the number of `model`s).
- [ ] `DATABASE_URL` is PostgreSQL; `npm run build:pg` and `npm run db:pg:migrate` ran without errors.
- [ ] `/api/health` shows `ok: true`, `postgresql`, `s3`, `meta-cloud-api` and `msg91`.
- [ ] `SITE_URL`, `SESSION_SECRET`, `TOTP_ENC_KEY`, `CRON_SECRET` set to real values (not the examples).
- [ ] First admin created with `scripts/setup/create-admin.ts`; password changed; two-step login on. The sample admin `9000000001` does **not** exist (or is switched off).
- [ ] Razorpay **live** keys and webhook set; one real ₹1–₹10 order paid and refunded.
- [ ] Shiprocket API user, pickup location and webhook set; one test shipment booked and cancelled.
- [ ] Login OTP SMS arrives on two networks (e.g. Jio and Airtel).
- [ ] WhatsApp templates approved; order-confirmed message received on your phone; Messages sent shows SENT.
- [ ] Product photo upload, review photo and return photo all upload and display (bucket in use).
- [ ] All scheduled jobs set up (section 4) and each returns `{"ok": true}` once.
- [ ] Daily backup runs, lands in the bucket, and a restore was tested.
- [ ] Uptime monitor and `ERROR_WEBHOOK_URL` set; a test alert arrived.
- [ ] Policies, legal details, GST/HSN, nutrition data reviewed (README → "Before going live").
- [ ] Browser console on home, product, checkout/pay and an admin page shows no "Content Security Policy" errors. If you add a new third-party service (chat widget, another analytics tool), add its domain in `src/middleware.ts`.
- [ ] Redirects from the old site's URLs added.

---

## 10. Things to know (risks and limits)

- **One server copy.** Rate limits (OTP, checkout, reviews…), staff sign-in limits and error-alert limits are kept in memory per copy. With two or more copies, each counts separately. For more copies, move them to Redis or use your host's / Cloudflare's rate-limit rules.
- **CSV import files** wait on the local disk (`UPLOAD_DIR/imports`) between preview and apply. With more than one server copy, or a host that wipes the disk between requests, preview and apply must hit the same machine.
- **Long import transaction.** Applying a CSV import runs in one database transaction for up to 3 minutes. PostgreSQL handles this, but if you use a connection pooler in *transaction* mode (PgBouncer, Supabase pooler on port 6543) make sure its timeouts allow it, or point `DATABASE_URL` at the direct connection.
- **Search is case-insensitive on both databases** (handled by `ci()` in `src/lib/core/db.ts`). Sorting by text can order upper/lower case differently on PostgreSQL than on SQLite.
- **Concurrency.** PostgreSQL lets orders run truly in parallel. Stock is taken with a guarded update, so it can't go below zero. Coupon and offer use limits and loyalty point balances are checked in application code and could be exceeded by a few in an exact-same-moment race.
- **Content-Security-Policy** allows inline scripts (Next.js needs them without per-request nonces), and product images from any `https` address.
- **Photos are buffered**, not streamed: each is at most 5 MB and read fully from the bucket before being sent.
- **Email** is not sent; sales-team notifications are only logged.
- **WhatsApp free-text replies** inside the 24-hour customer-service window are not supported; every message uses a template.

# Software updates (in-app updater)

The store owner installs new versions from **Admin → Store → Software updates**. Nobody has to log in to the
server. Only the program is replaced. The database contents, `.env` settings and keys, uploaded photos and
everything set in the admin stay as they are.

```
Developer                          Live server (Linux VPS)
─────────                          ───────────────────────
npm run release ──► .nfz file ──►  Admin: upload (or "Download" from the release list)
  (signed)                           │ launcher checks the signature and the package
                                     ▼
                                   Owner clicks Install (password + two-step code)
                                     │ 1 check again   2 unpack   3 back up database
                                     │ 4 "back in a minute" page   5 database changes
                                     │ 6 start new version + health check   7 switch over
                                     ▼
                                   Done in about 10 s, or automatic rollback
```

It needs a **Linux server you control** (a VPS such as DigitalOcean, Hostinger VPS, AWS Lightsail or EC2).
It can't work on Vercel, Render or Railway, because those rebuild from GitHub and don't let the app change itself.

---

## 1. One time: the release key (developer's computer)

```bash
npm run release:key
```

- **Private key:** `~/.nutrifoodzee/release-signing-key.pem`. Keep it secret and keep a backup offline
  (a USB stick or a password manager). Only packages signed with it are accepted. If it's lost, you can't
  make updates until the server is set up with a new key; if it leaks, anyone could make an update.
  Never put it in the project, GitHub, email or chat.
- **Public key:** `updater/release-public-key.pub`. Commit it; every release carries it.

## 2. One time: set up the server

Install on the server: Node.js 22, `tar`, `sqlite3` (SQLite) or the PostgreSQL client tools (`pg_dump`,
`pg_restore`), and Nginx or Caddy for HTTPS.

1. Make the first package **on a Linux machine of the same type as the server** (it can be the server itself;
   see section 3), then copy it to the server.
2. Create the store's home folder and unpack it:
   ```bash
   sudo mkdir -p /srv/nutrifoodzee && sudo chown $USER /srv/nutrifoodzee
   tar -xf nutrifoodzee-1.0.0-postgresql-linux-x64.nfz -C /tmp release.json payload.tgz && tar -xzf /tmp/payload.tgz -C /tmp updater
   node /tmp/updater/launcher.mjs setup nutrifoodzee-1.0.0-postgresql-linux-x64.nfz --home /srv/nutrifoodzee
   ```
   (`setup` checks the signature with the public key that came with the package, the first time only.)
3. Put the store's settings in `/srv/nutrifoodzee/shared/.env` (the same settings as DEPLOY.md section 2), then
   `chmod 600` it. Use `PORT=3000`. Uploaded files go to `shared/uploads` unless you use S3 storage.
   With SQLite, `DATABASE_URL="file:store.db"` puts the database in `shared/data/`.
4. Create the tables and the first admin:
   ```bash
   node /srv/nutrifoodzee/current/updater/launcher.mjs migrate --home /srv/nutrifoodzee
   ```
   Then create the owner account as in DEPLOY.md (`scripts/setup/create-admin.ts`).
5. Run it as a service, `/etc/systemd/system/nutrifoodzee.service`:
   ```ini
   [Unit]
   Description=Nutri Foodzee store
   After=network.target postgresql.service

   [Service]
   User=nutrifoodzee
   WorkingDirectory=/srv/nutrifoodzee
   ExecStart=/usr/bin/node /srv/nutrifoodzee/current/updater/launcher.mjs
   Restart=always
   RestartSec=5

   [Install]
   WantedBy=multi-user.target
   ```
   ```bash
   sudo systemctl daemon-reload && sudo systemctl enable --now nutrifoodzee
   ```
6. Point Nginx/Caddy at `127.0.0.1:3000` (DEPLOY.md has the HTTPS setup). For uploads, allow large bodies:
   in Nginx, `client_max_body_size 600m;` and `proxy_request_buffering off;` for `/api/admin/updates/upload`.
7. In the admin, turn on two-step login for the owner (My account). Install then asks for the code.

The folder looks like this:

```
/srv/nutrifoodzee
  current -> releases/1.4.0     the live version
  releases/                     live + the last two versions (older ones are removed)
  shared/.env                   settings and keys        ← never touched by updates
  shared/uploads/               photos and files          ← never touched by updates
  shared/data/                  SQLite database (if used) ← contents never replaced
  backups/                      database copy before each update (last 5 kept)
  updates/                      status, history and logs of updates
```

## 3. Every release (developer)

1. Raise `"version"` in `package.json` (for example 1.4.0) and commit.
2. On a Linux machine matching the server (the server itself, a Linux PC, or a Linux CI job):
   ```bash
   npm ci
   npm run release -- --version 1.4.0 --notes "New combo offers page. Faster checkout."
   ```
   Options: `--db sqlite` if the live store uses SQLite (PostgreSQL is the default), `--skip-build` to reuse
   the last build, `--notes-file notes.txt` for longer notes.
3. The package is written to `release-packages/` (not committed). Give it to the store owner, who uploads it
   in Admin → Software updates.

Database changes go in `prisma/migrations` as usual (PostgreSQL); the updater applies them during step 5.
Write changes that only add (new tables or columns, columns with defaults). A change that would delete data
fails, and the update rolls back.

### Optional: the automatic check

Put each release online, in any folder served over https (an S3 or Spaces bucket, or a small web host):

```bash
npm run release -- --version 1.4.0 --notes "…" --base-url https://updates.example.com/nutrifoodzee/
```

Upload both `nutrifoodzee-1.4.0-…nfz` and `latest.json` to that folder. In the admin, the owner enters the
address of `latest.json` once. The page then shows "Version 1.4.0 is available" and a **Download** button.
Installing is still the owner's choice. The download is checked the same way as an upload (signature,
checksum, database type, server type).

## 4. What the owner sees

- **Ready to install:** the version, the "what's new" notes, and the checks (signed with your key, newer than
  the live version, right database, right server type, whether it changes the database).
- **Install:** asks for the owner's password and two-step code, then shows each step live. Customers see a
  "We're making the store better, back in a minute" page for a few seconds, which refreshes by itself.
- **If anything fails:** the old version keeps running, the database is put back from the backup taken just
  before, and the page says which step failed, with details for the developer. The failed package is removed.
- **History:** every install and rollback, who did it, and how long it took.

Only the **Admin** role can see the page (Store → Software updates). Each upload and install is in the Activity log.

## 5. Good to know

- **Changes to the launcher itself** (`updater/launcher.mjs`) take effect at the next server restart
  (`sudo systemctl restart nutrifoodzee`, about 5 seconds of downtime). Say so in the release notes when it changes.
- **Rolling back to an older version** on purpose: make a new release with the old code and a higher number.
- **Changing the release key:** ship a release, signed with the old key, whose `updater/release-public-key.pub`
  is the new one; after it's installed, only the new key works.
- **Nothing is installed by itself:** packages are only installed when the owner clicks Install.
- Logs: `updates/logs/install-*.log` (each update) and `updates/logs/site.log` (the store's own output).

## Tested (on a Mac, SQLite)

The update path was tested end to end:

- **Install:** first setup v1.0.0, then v1.0.0 → v1.1.0 by upload (7 s, the pause page showed for about
  4 s), then v1.1.0 → v1.3.0 through the automatic check and one-click download.
- **Refused packages:**
  - a tampered package ("files don't match its signature");
  - a package signed with another key ("signature doesn't match");
  - a wrong password (nothing started).
- **Rollback:** a broken release that adds a table and then crashes on start rolled back automatically. The
  table was removed, all orders and products were unchanged, and the old version kept serving.

**Not tested yet:**

- PostgreSQL backup and restore (`pg_dump`/`pg_restore`);
- a real Linux server behind Nginx with systemd.

Do both before the first live update.

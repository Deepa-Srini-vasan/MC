# Scripts

Run every script from the project folder (`nutrifoodzee/`).

## `setup/` — first install and server setup
| Script | Run with | What it does |
|---|---|---|
| `check-install.mjs` | runs before `npm run dev`, `build`, `start` | Stops early with a clear message when the install is broken. |
| `create-admin.ts` | `npx tsx scripts/setup/create-admin.ts` | Creates the first staff (admin) account. |
| `make-vapid-keys.ts` | `npx tsx scripts/setup/make-vapid-keys.ts` | Makes the keys for push notifications. |

## `database/` — data, backups and one-off fixes
| Script | Run with | What it does |
|---|---|---|
| `backup-db.sh` | `npm run backup:db` | Backs up the database (and uploads it to S3 when set). Uses `upload-backup.ts`. |
| `make-postgres-schema.mjs` | `npm run db:pg:generate` | Makes the PostgreSQL schema from `prisma/schema.prisma`. |
| `import-pincodes.ts` | `npm run pincodes:import` | Imports the India Post pincode list. |
| `convert-uploads-to-webp.ts` | `npx tsx scripts/database/convert-uploads-to-webp.ts [--apply]` | Turns older JPG / PNG uploads into WebP and updates the database. |
| `seed-*.ts` | `npx tsx scripts/database/seed-<name>.ts` | Adds sample bundles, home sections, offers, recipes or translations. |
| `backfill-*.ts` | `npx tsx scripts/database/backfill-<name>.ts` | One-off fixes that fill in a new field for old records. |

## `art/` — making the site's pictures from `design/`
| Script | What it does |
|---|---|
| `make-app-icons.mjs` | Phone app icons and browser tab icons from the Nutri Foodzee logo. |
| `cut-footer.mjs`, `cut-hero-front.mjs` | Cut the footer and hero pictures from `design/source-art/`. |
| `make-hero-clip.sh` | Makes the home hero video from a still picture (needs ffmpeg). |
| `make-story-art.mjs` | Makes the home story pictures from the princess artwork. |

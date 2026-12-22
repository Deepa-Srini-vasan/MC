-- Categories can be switched off (hidden from the store) without deleting them.
-- IF NOT EXISTS: safe if the baseline (0001) is ever regenerated with this column already in it.
ALTER TABLE "Category" ADD COLUMN IF NOT EXISTS "isActive" BOOLEAN NOT NULL DEFAULT true;

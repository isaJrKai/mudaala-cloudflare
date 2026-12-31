-- Keep full normalized shop search phrases (not isolated words) and count
-- explicit contact taps separately from passive searches.
-- The migration is intentionally additive and safe to retry during release recovery.
BEGIN;

ALTER TABLE public."ShopSearchTermDaily"
  ALTER COLUMN "term" TYPE VARCHAR(120);

ALTER TABLE public."ShopSearchTermDaily"
  ADD COLUMN IF NOT EXISTS "contactClicks" INTEGER NOT NULL DEFAULT 0;

COMMIT;

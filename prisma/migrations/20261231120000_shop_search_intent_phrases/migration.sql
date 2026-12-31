-- Keep full normalized shop search phrases (not isolated words) and count
-- explicit contact taps separately from passive searches.
BEGIN;

ALTER TABLE public."ShopSearchTermDaily"
  ALTER COLUMN "term" TYPE VARCHAR(120);

ALTER TABLE public."ShopSearchTermDaily"
  ADD COLUMN "contactClicks" INTEGER NOT NULL DEFAULT 0;

COMMIT;

-- Phase 1 is additive and backward-compatible with the current Worker:
-- existing "id" values remain unchanged while their digests are backfilled.
-- A later phase, after the digest-aware Worker is deployed, can rotate raw IDs.
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

ALTER TABLE "Session" ADD COLUMN "tokenHash" TEXT;

-- pgcrypto may live in public (local installations) or extensions (Supabase).
DO $migration$
DECLARE
  crypto_schema TEXT;
BEGIN
  SELECT n.nspname
    INTO crypto_schema
    FROM pg_extension e
    JOIN pg_namespace n ON n.oid = e.extnamespace
   WHERE e.extname = 'pgcrypto';

  IF crypto_schema IS NULL THEN
    RAISE EXCEPTION 'pgcrypto is required to migrate session token digests';
  END IF;

  EXECUTE format(
    'UPDATE public."Session" SET "tokenHash" = encode(%I.digest(convert_to("id", ''UTF8''), ''sha256''), ''hex'')',
    crypto_schema
  );
END
$migration$;

-- Nullable unique values permit old Worker versions to create rows during
-- rollout. New code dual-writes the digest; a later phase will enforce NOT NULL.
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

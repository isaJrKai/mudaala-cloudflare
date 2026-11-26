-- Hash existing bearer credentials before replacing their raw primary-key values.
-- This preserves every unexpired browser session: the client still presents the
-- original token, while the server looks up its SHA-256 digest.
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

-- No table references Session.id; rotate it to an unrelated internal identifier.
UPDATE "Session"
SET "id" = gen_random_uuid()::text;

ALTER TABLE "Session" ALTER COLUMN "tokenHash" SET NOT NULL;
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

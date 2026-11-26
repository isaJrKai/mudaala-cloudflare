-- Hash existing bearer credentials before replacing their raw primary-key values.
-- This preserves every unexpired browser session: the client still presents the
-- original token, while the server looks up its SHA-256 digest.
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

ALTER TABLE "Session" ADD COLUMN "tokenHash" TEXT;

-- Supabase installs pgcrypto in the extensions schema. The search path also
-- supports local PostgreSQL environments where it may already be in public.
SET LOCAL search_path = public, extensions;

UPDATE "Session"
SET "tokenHash" = encode(digest(convert_to("id", 'UTF8'), 'sha256'), 'hex');

-- No table references Session.id; rotate it to an unrelated internal identifier.
UPDATE "Session"
SET "id" = gen_random_uuid()::text;

ALTER TABLE "Session" ALTER COLUMN "tokenHash" SET NOT NULL;
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

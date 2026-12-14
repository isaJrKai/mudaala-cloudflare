-- Temporary continuation record for Google-first account registration.
-- The raw completion token is held only in an HttpOnly browser cookie; Postgres
-- stores its SHA-256 digest. One active draft per Google subject prevents
-- concurrent signups from claiming the same external identity.
CREATE TABLE "GoogleSignupDraft" (
  "id" TEXT NOT NULL,
  "googleSub" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "displayName" TEXT,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GoogleSignupDraft_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "GoogleSignupDraft_googleSub_key"
  ON "GoogleSignupDraft"("googleSub");
CREATE UNIQUE INDEX "GoogleSignupDraft_tokenHash_key"
  ON "GoogleSignupDraft"("tokenHash");
CREATE INDEX "GoogleSignupDraft_expiresAt_idx"
  ON "GoogleSignupDraft"("expiresAt");

-- This is an authentication continuation secret, not a Supabase Data API
-- table. Only the restricted Mudaala Worker runtime may read or mutate it.
ALTER TABLE public."GoogleSignupDraft" ENABLE ROW LEVEL SECURITY;
CREATE POLICY deny_direct_api_clients ON public."GoogleSignupDraft"
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."GoogleSignupDraft" TO mudaala_runtime;
CREATE POLICY mudaala_runtime_access ON public."GoogleSignupDraft"
  FOR ALL TO mudaala_runtime USING (true) WITH CHECK (true);

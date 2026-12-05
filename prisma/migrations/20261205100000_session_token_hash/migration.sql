-- Phase 1 of session-token hashing: retain Session.id exactly as-is so
-- the previously deployed Worker remains able to resolve all sessions during
-- the rolling deployment/rollback window. New code dual-writes tokenHash.
ALTER TABLE "Session"
  ADD COLUMN "tokenHash" TEXT;

CREATE UNIQUE INDEX "Session_tokenHash_key"
  ON "Session"("tokenHash");

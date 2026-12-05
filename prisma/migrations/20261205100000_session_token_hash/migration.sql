-- Phase 1 of session-token hashing: retain Session.id exactly as-is so
-- the previous production Worker can still resolve all sessions during the
-- rolling deployment and rollback window. New code dual-writes tokenHash.
ALTER TABLE "Session"
  ADD COLUMN "tokenHash" TEXT;

CREATE UNIQUE INDEX "Session_tokenHash_key"
  ON "Session"("tokenHash");

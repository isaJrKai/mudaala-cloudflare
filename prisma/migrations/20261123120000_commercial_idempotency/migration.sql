-- Add retry fingerprints for merchant stock and sale mutations.
-- Nullable columns preserve existing records; unique nullable stock keys only
-- constrain operations that opt in to an idempotency key.
ALTER TABLE public."Sale"
  ADD COLUMN "requestFingerprint" TEXT;

ALTER TABLE public."StockMovement"
  ADD COLUMN "idempotencyKey" TEXT;

CREATE UNIQUE INDEX "StockMovement_idempotencyKey_key"
  ON public."StockMovement"("idempotencyKey");

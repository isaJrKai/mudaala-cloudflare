-- Shared supplier availability freshness and channel attribution.
-- Commercial idempotency keys already exist from the mainline 2026-11-23 migration.

ALTER TABLE public."SupplierCatalogueItem"
  ADD COLUMN "availableQuantity" DECIMAL(14,3),
  ADD COLUMN "availabilityConfirmedAt" TIMESTAMP(3),
  ADD COLUMN "availabilityExpiresAt" TIMESTAMP(3);

ALTER TABLE public."SupplierCatalogueItem"
  ADD CONSTRAINT "SupplierCatalogueItem_availableQuantity_nonnegative"
  CHECK ("availableQuantity" IS NULL OR "availableQuantity" >= 0);

ALTER TABLE public."StockMovement"
  ADD COLUMN "sourceChannel" TEXT NOT NULL DEFAULT 'APP';

ALTER TABLE public."StockMovement"
  ADD CONSTRAINT "StockMovement_sourceChannel_valid"
  CHECK ("sourceChannel" IN ('APP', 'TELEGRAM', 'WHATSAPP', 'PHONE', 'IN_PERSON', 'OTHER'));

ALTER TABLE public."Sale"
  DROP CONSTRAINT IF EXISTS "Sale_channel_valid";
ALTER TABLE public."Sale"
  ADD CONSTRAINT "Sale_channel_valid"
  CHECK ("channel" IN ('MUDAALA', 'WHATSAPP', 'TELEGRAM', 'PHONE', 'IN_PERSON', 'OTHER'));

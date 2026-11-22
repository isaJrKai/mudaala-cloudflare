-- Complete the buyer-side proof lifecycle and connect MVP rewards to the exact sale.
-- All changes are additive; historical seller-entered sales and reward rows remain intact.

ALTER TABLE "SaleConfirmation"
  ADD COLUMN "deliveryStatus" TEXT NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "deliveryAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "deliveredAt" TIMESTAMP(3),
  ADD COLUMN "outcomeReason" VARCHAR(600);

ALTER TABLE "SaleConfirmation"
  ADD CONSTRAINT "SaleConfirmation_deliveryStatus_check"
    CHECK ("deliveryStatus" IN ('PENDING', 'SENT', 'FAILED')),
  ADD CONSTRAINT "SaleConfirmation_deliveryAttempts_check"
    CHECK ("deliveryAttempts" >= 0);

CREATE INDEX "SaleConfirmation_deliveryStatus_expiresAt_idx"
  ON "SaleConfirmation"("deliveryStatus", "expiresAt");

ALTER TABLE "AffiliateConversion"
  ADD COLUMN "saleId" TEXT;

ALTER TABLE "AffiliateConversion"
  ADD CONSTRAINT "AffiliateConversion_saleId_fkey"
  FOREIGN KEY ("saleId") REFERENCES "Sale"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE UNIQUE INDEX "AffiliateConversion_saleId_key"
  ON "AffiliateConversion"("saleId");

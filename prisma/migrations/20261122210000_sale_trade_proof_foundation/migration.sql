-- Foundation for buyer-confirmed trades. Existing seller-entered sales remain
-- valid and default to UNATTRIBUTED; this migration performs no backfill.
ALTER TABLE "Sale"
  ADD COLUMN "enquiryId" TEXT,
  ADD COLUMN "attribution" TEXT NOT NULL DEFAULT 'UNATTRIBUTED',
  ADD COLUMN "buyerConfirmedAt" TIMESTAMP(3),
  ADD COLUMN "buyerConfirmationChannel" TEXT,
  ADD COLUMN "buyerKey" TEXT;

ALTER TABLE "Sale"
  ADD CONSTRAINT "Sale_enquiryId_fkey"
  FOREIGN KEY ("enquiryId") REFERENCES "Enquiry"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "Sale_enquiryId_idx" ON "Sale"("enquiryId");
CREATE INDEX "Sale_userId_buyerConfirmedAt_idx" ON "Sale"("userId", "buyerConfirmedAt");

ALTER TABLE "Sale"
  ADD CONSTRAINT "Sale_attribution_check"
  CHECK ("attribution" IN ('MUDAALA_ENQUIRY', 'WALK_IN', 'UNATTRIBUTED')),
  ADD CONSTRAINT "Sale_buyerConfirmationChannel_check"
  CHECK ("buyerConfirmationChannel" IS NULL OR "buyerConfirmationChannel" IN ('TELEGRAM', 'SMS', 'WEB')),
  ADD CONSTRAINT "Sale_buyerKey_check"
  CHECK ("buyerKey" IS NULL OR "buyerKey" ~ '^[a-f0-9]{64}$');

CREATE TABLE "SaleConfirmation" (
  "id" TEXT NOT NULL,
  "saleId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "channel" TEXT NOT NULL,
  "outcome" TEXT,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SaleConfirmation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SaleConfirmation_saleId_fkey"
    FOREIGN KEY ("saleId") REFERENCES "Sale"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SaleConfirmation_channel_check"
    CHECK ("channel" IN ('TELEGRAM', 'SMS', 'WEB')),
  CONSTRAINT "SaleConfirmation_outcome_check"
    CHECK ("outcome" IS NULL OR "outcome" IN ('CONFIRMED', 'DISPUTED', 'EXPIRED')),
  CONSTRAINT "SaleConfirmation_attempts_check"
    CHECK ("attempts" >= 0),
  CONSTRAINT "SaleConfirmation_tokenHash_check"
    CHECK ("tokenHash" ~ '^[a-f0-9]{64}$')
);

CREATE UNIQUE INDEX "SaleConfirmation_tokenHash_key" ON "SaleConfirmation"("tokenHash");
CREATE INDEX "SaleConfirmation_saleId_createdAt_idx" ON "SaleConfirmation"("saleId", "createdAt");
CREATE INDEX "SaleConfirmation_expiresAt_idx" ON "SaleConfirmation"("expiresAt");

-- New private tables must receive runtime access and direct Data API denial
-- in the same migration; a schema push alone does not establish this boundary.
ALTER TABLE public."SaleConfirmation" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."SaleConfirmation" FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."SaleConfirmation" TO mudaala_runtime;

CREATE POLICY deny_direct_api_clients ON public."SaleConfirmation"
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY mudaala_runtime_access ON public."SaleConfirmation"
  FOR ALL TO mudaala_runtime USING (true) WITH CHECK (true);

ALTER TABLE "WholesaleApplication"
  ADD COLUMN "programmeTitleSnapshot" TEXT NOT NULL DEFAULT 'Retailer programme',
  ADD COLUMN "requirementsSnapshot" JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN "acceptedTermsText" TEXT,
  ADD COLUMN "acceptedTermsAt" TIMESTAMP(3);

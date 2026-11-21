-- Mudaala wholesale retailer programmes and relationship-specific access.
-- Runtime ownership checks remain in the application API. Direct Supabase Data API
-- roles are denied; the Worker uses the restricted mudaala_runtime role.

CREATE TABLE "WholesaleProgramme" (
  "id" TEXT NOT NULL,
  "wholesalerId" TEXT NOT NULL,
  "title" TEXT NOT NULL DEFAULT 'Retailer partnership',
  "description" TEXT NOT NULL DEFAULT '',
  "serviceArea" TEXT,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "openingOrderMinimum" DECIMAL(14,2),
  "reorderOrderMinimum" DECIMAL(14,2),
  "currency" TEXT NOT NULL DEFAULT 'UGX',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WholesaleProgramme_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WholesaleProgramme_wholesalerId_fkey" FOREIGN KEY ("wholesalerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "WholesaleProgramme_status_check" CHECK ("status" IN ('DRAFT','ACTIVE','PAUSED')),
  CONSTRAINT "WholesaleProgramme_opening_minimum_check" CHECK ("openingOrderMinimum" IS NULL OR "openingOrderMinimum" >= 0),
  CONSTRAINT "WholesaleProgramme_reorder_minimum_check" CHECK ("reorderOrderMinimum" IS NULL OR "reorderOrderMinimum" >= 0),
  CONSTRAINT "WholesaleProgramme_currency_check" CHECK ("currency" = 'UGX')
);
CREATE UNIQUE INDEX "WholesaleProgramme_wholesalerId_key" ON "WholesaleProgramme"("wholesalerId");
CREATE INDEX "WholesaleProgramme_status_updatedAt_idx" ON "WholesaleProgramme"("status","updatedAt");

CREATE TABLE "WholesaleCriterion" (
  "id" TEXT NOT NULL,
  "programmeId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "importance" TEXT NOT NULL DEFAULT 'REQUIRED',
  "timing" TEXT NOT NULL DEFAULT 'APPLICATION',
  "evidenceType" TEXT NOT NULL DEFAULT 'TEXT',
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WholesaleCriterion_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WholesaleCriterion_programmeId_fkey" FOREIGN KEY ("programmeId") REFERENCES "WholesaleProgramme"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "WholesaleCriterion_importance_check" CHECK ("importance" IN ('REQUIRED','PREFERRED','ONGOING')),
  CONSTRAINT "WholesaleCriterion_timing_check" CHECK ("timing" IN ('APPLICATION','BEFORE_FIRST_ORDER','ONGOING')),
  CONSTRAINT "WholesaleCriterion_evidence_check" CHECK ("evidenceType" IN ('TEXT','ACKNOWLEDGEMENT'))
);
CREATE INDEX "WholesaleCriterion_programmeId_isActive_sortOrder_idx" ON "WholesaleCriterion"("programmeId","isActive","sortOrder");

CREATE TABLE "WholesaleProgrammeProduct" (
  "id" TEXT NOT NULL,
  "programmeId" TEXT NOT NULL,
  "listingId" TEXT NOT NULL,
  "wholesalePrice" DECIMAL(14,2) NOT NULL,
  "minimumQuantity" DECIMAL(14,3) NOT NULL DEFAULT 1,
  "packIncrement" DECIMAL(14,3) NOT NULL DEFAULT 1,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WholesaleProgrammeProduct_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WholesaleProgrammeProduct_programmeId_fkey" FOREIGN KEY ("programmeId") REFERENCES "WholesaleProgramme"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "WholesaleProgrammeProduct_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "WholesaleProgrammeProduct_price_check" CHECK ("wholesalePrice" >= 0),
  CONSTRAINT "WholesaleProgrammeProduct_minimum_check" CHECK ("minimumQuantity" > 0),
  CONSTRAINT "WholesaleProgrammeProduct_pack_increment_check" CHECK ("packIncrement" > 0)
);
CREATE UNIQUE INDEX "WholesaleProgrammeProduct_programmeId_listingId_key" ON "WholesaleProgrammeProduct"("programmeId","listingId");
CREATE INDEX "WholesaleProgrammeProduct_programmeId_isActive_idx" ON "WholesaleProgrammeProduct"("programmeId","isActive");
CREATE INDEX "WholesaleProgrammeProduct_listingId_idx" ON "WholesaleProgrammeProduct"("listingId");

CREATE TABLE "RetailerApplication" (
  "id" TEXT NOT NULL,
  "programmeId" TEXT NOT NULL,
  "retailerId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
  "businessNameSnapshot" TEXT NOT NULL,
  "businessPhoneSnapshot" TEXT NOT NULL,
  "businessAreaSnapshot" TEXT,
  "answers" JSONB NOT NULL,
  "informationRequest" TEXT,
  "decisionReason" TEXT,
  "reviewerNote" TEXT,
  "reapplyAt" TIMESTAMP(3),
  "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RetailerApplication_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RetailerApplication_programmeId_fkey" FOREIGN KEY ("programmeId") REFERENCES "WholesaleProgramme"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "RetailerApplication_retailerId_fkey" FOREIGN KEY ("retailerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "RetailerApplication_status_check" CHECK ("status" IN ('SUBMITTED','UNDER_REVIEW','NEEDS_INFORMATION','APPROVED','CONDITIONAL','DECLINED','WITHDRAWN'))
);
CREATE INDEX "RetailerApplication_programmeId_status_submittedAt_idx" ON "RetailerApplication"("programmeId","status","submittedAt");
CREATE INDEX "RetailerApplication_retailerId_status_updatedAt_idx" ON "RetailerApplication"("retailerId","status","updatedAt");
CREATE UNIQUE INDEX "RetailerApplication_one_pending_per_programme_retailer_key" ON "RetailerApplication"("programmeId","retailerId") WHERE "status" IN ('SUBMITTED','UNDER_REVIEW','NEEDS_INFORMATION');

CREATE TABLE "RetailerApplicationEvent" (
  "id" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "actorId" TEXT,
  "eventType" TEXT NOT NULL,
  "message" TEXT,
  "visibility" TEXT NOT NULL DEFAULT 'PUBLIC',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RetailerApplicationEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RetailerApplicationEvent_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "RetailerApplication"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "RetailerApplicationEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "RetailerApplicationEvent_visibility_check" CHECK ("visibility" IN ('PUBLIC','INTERNAL'))
);
CREATE INDEX "RetailerApplicationEvent_applicationId_createdAt_idx" ON "RetailerApplicationEvent"("applicationId","createdAt");
CREATE INDEX "RetailerApplicationEvent_actorId_createdAt_idx" ON "RetailerApplicationEvent"("actorId","createdAt");

CREATE TABLE "WholesalePartnership" (
  "id" TEXT NOT NULL,
  "programmeId" TEXT NOT NULL,
  "retailerId" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "allowedListingIds" JSONB NOT NULL,
  "openingOrderMinimum" DECIMAL(14,2),
  "reorderOrderMinimum" DECIMAL(14,2),
  "paymentMethod" TEXT NOT NULL DEFAULT 'PREPAID',
  "conditionText" TEXT,
  "termsSnapshot" JSONB,
  "acceptedTermsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WholesalePartnership_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WholesalePartnership_programmeId_fkey" FOREIGN KEY ("programmeId") REFERENCES "WholesaleProgramme"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "WholesalePartnership_retailerId_fkey" FOREIGN KEY ("retailerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "WholesalePartnership_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "RetailerApplication"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "WholesalePartnership_status_check" CHECK ("status" IN ('ACTIVE','CONDITIONAL','PAUSED','SUSPENDED','ENDED')),
  CONSTRAINT "WholesalePartnership_paymentMethod_check" CHECK ("paymentMethod" IN ('PREPAID')),
  CONSTRAINT "WholesalePartnership_opening_minimum_check" CHECK ("openingOrderMinimum" IS NULL OR "openingOrderMinimum" >= 0),
  CONSTRAINT "WholesalePartnership_reorder_minimum_check" CHECK ("reorderOrderMinimum" IS NULL OR "reorderOrderMinimum" >= 0)
);
CREATE UNIQUE INDEX "WholesalePartnership_applicationId_key" ON "WholesalePartnership"("applicationId");
CREATE UNIQUE INDEX "WholesalePartnership_programmeId_retailerId_key" ON "WholesalePartnership"("programmeId","retailerId");
CREATE INDEX "WholesalePartnership_retailerId_status_updatedAt_idx" ON "WholesalePartnership"("retailerId","status","updatedAt");
CREATE INDEX "WholesalePartnership_programmeId_status_updatedAt_idx" ON "WholesalePartnership"("programmeId","status","updatedAt");

-- Keep all new records behind the application boundary.
DO $$
DECLARE table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'WholesaleProgramme',
    'WholesaleCriterion',
    'WholesaleProgrammeProduct',
    'RetailerApplication',
    'RetailerApplicationEvent',
    'WholesalePartnership'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY deny_direct_api_clients ON public.%I FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)',
      table_name
    );
    EXECUTE format(
      'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO mudaala_runtime',
      table_name
    );
    EXECUTE format(
      'CREATE POLICY mudaala_runtime_access ON public.%I FOR ALL TO mudaala_runtime USING (true) WITH CHECK (true)',
      table_name
    );
  END LOOP;
END
$$;

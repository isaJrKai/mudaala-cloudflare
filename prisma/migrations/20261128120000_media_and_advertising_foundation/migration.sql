-- Mudaala Media + Advertising dormant foundation. No public upload or ad serving is enabled.
CREATE TABLE "MerchantMedia" (
 "id" TEXT NOT NULL, "ownerId" TEXT NOT NULL, "listingId" TEXT,
 "kind" TEXT NOT NULL, "scope" TEXT NOT NULL DEFAULT 'SHOP',
 "status" TEXT NOT NULL DEFAULT 'PROCESSING', "moderationStatus" TEXT NOT NULL DEFAULT 'PENDING',
 "visibility" TEXT NOT NULL DEFAULT 'SHOP_ONLY', "caption" VARCHAR(500), "altText" VARCHAR(300),
 "provider" TEXT NOT NULL, "providerAssetId" TEXT, "playbackId" TEXT, "canonicalUrl" TEXT, "thumbnailUrl" TEXT,
 "durationSeconds" INTEGER, "width" INTEGER, "height" INTEGER, "byteSize" BIGINT,
 "discoveryEligible" BOOLEAN NOT NULL DEFAULT false, "publishedAt" TIMESTAMP(3),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "MerchantMedia_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "MediaUploadIntent" (
 "id" TEXT NOT NULL, "ownerId" TEXT NOT NULL, "provider" TEXT NOT NULL, "providerUploadId" TEXT NOT NULL,
 "purpose" TEXT NOT NULL, "expectedKind" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'CREATED',
 "maxBytes" BIGINT NOT NULL, "maxDurationSeconds" INTEGER, "expiresAt" TIMESTAMP(3) NOT NULL,
 "completedAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "MediaUploadIntent_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "AdCampaign" (
 "id" TEXT NOT NULL, "advertiserId" TEXT NOT NULL, "name" VARCHAR(120) NOT NULL,
 "status" TEXT NOT NULL DEFAULT 'DRAFT', "objective" TEXT NOT NULL DEFAULT 'AWARENESS',
 "currency" TEXT NOT NULL DEFAULT 'UGX', "budgetMinorUnits" BIGINT, "startsAt" TIMESTAMP(3),
 "endsAt" TIMESTAMP(3), "targeting" JSONB, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "AdCampaign_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "AdCreative" (
 "id" TEXT NOT NULL, "campaignId" TEXT NOT NULL, "mediaId" TEXT, "placement" TEXT NOT NULL,
 "headline" VARCHAR(90), "body" VARCHAR(240), "destinationUrl" TEXT, "status" TEXT NOT NULL DEFAULT 'DRAFT',
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "AdCreative_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "AdDailyStat" (
 "id" TEXT NOT NULL, "campaignId" TEXT NOT NULL, "day" TEXT NOT NULL,
 "impressions" BIGINT NOT NULL DEFAULT 0, "clicks" BIGINT NOT NULL DEFAULT 0,
 "spendMinorUnits" BIGINT NOT NULL DEFAULT 0, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "AdDailyStat_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MerchantMedia_provider_providerAssetId_key" ON "MerchantMedia"("provider","providerAssetId");
CREATE INDEX "MerchantMedia_ownerId_status_createdAt_idx" ON "MerchantMedia"("ownerId","status","createdAt");
CREATE INDEX "MerchantMedia_ownerId_visibility_publishedAt_idx" ON "MerchantMedia"("ownerId","visibility","publishedAt");
CREATE INDEX "MerchantMedia_listingId_status_publishedAt_idx" ON "MerchantMedia"("listingId","status","publishedAt");
CREATE INDEX "MerchantMedia_status_moderationStatus_createdAt_idx" ON "MerchantMedia"("status","moderationStatus","createdAt");
CREATE UNIQUE INDEX "MediaUploadIntent_providerUploadId_key" ON "MediaUploadIntent"("providerUploadId");
CREATE INDEX "MediaUploadIntent_ownerId_status_createdAt_idx" ON "MediaUploadIntent"("ownerId","status","createdAt");
CREATE INDEX "MediaUploadIntent_status_expiresAt_idx" ON "MediaUploadIntent"("status","expiresAt");
CREATE INDEX "AdCampaign_advertiserId_status_createdAt_idx" ON "AdCampaign"("advertiserId","status","createdAt");
CREATE INDEX "AdCampaign_status_startsAt_endsAt_idx" ON "AdCampaign"("status","startsAt","endsAt");
CREATE INDEX "AdCreative_campaignId_status_idx" ON "AdCreative"("campaignId","status");
CREATE INDEX "AdCreative_placement_status_idx" ON "AdCreative"("placement","status");
CREATE INDEX "AdCreative_mediaId_idx" ON "AdCreative"("mediaId");
CREATE UNIQUE INDEX "AdDailyStat_campaignId_day_key" ON "AdDailyStat"("campaignId","day");
CREATE INDEX "AdDailyStat_day_idx" ON "AdDailyStat"("day");

ALTER TABLE "MerchantMedia" ADD CONSTRAINT "MerchantMedia_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MerchantMedia" ADD CONSTRAINT "MerchantMedia_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MediaUploadIntent" ADD CONSTRAINT "MediaUploadIntent_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AdCampaign" ADD CONSTRAINT "AdCampaign_advertiserId_fkey" FOREIGN KEY ("advertiserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AdCreative" ADD CONSTRAINT "AdCreative_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "AdCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AdCreative" ADD CONSTRAINT "AdCreative_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "MerchantMedia"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AdDailyStat" ADD CONSTRAINT "AdDailyStat_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "AdCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

DO $$
DECLARE table_name TEXT;
BEGIN
 FOREACH table_name IN ARRAY ARRAY['MerchantMedia','MediaUploadIntent','AdCampaign','AdCreative','AdDailyStat'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',table_name);
  EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM anon, authenticated',table_name);
  EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO mudaala_runtime',table_name);
  EXECUTE format('CREATE POLICY deny_direct_api_clients ON public.%I FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)',table_name);
  EXECUTE format('CREATE POLICY mudaala_runtime_access ON public.%I FOR ALL TO mudaala_runtime USING (true) WITH CHECK (true)',table_name);
 END LOOP;
END
$$;

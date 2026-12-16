-- Feed exposure is kept separately from detail-page views. The compound
-- primary key stores only daily listing/surface/position aggregates.
CREATE TABLE "ListingExposureDaily" (
  "listingId" TEXT NOT NULL,
  "day" TEXT NOT NULL,
  "surface" TEXT NOT NULL,
  "posBucket" INTEGER NOT NULL,
  "impressions" INTEGER NOT NULL DEFAULT 0,
  "opens" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "ListingExposureDaily_pkey" PRIMARY KEY ("listingId", "day", "surface", "posBucket")
);
CREATE INDEX "ListingExposureDaily_listingId_day_idx"
  ON "ListingExposureDaily"("listingId", "day");
CREATE INDEX "ListingExposureDaily_day_idx"
  ON "ListingExposureDaily"("day");

-- This aggregate is not a browser-facing Data API. Only the restricted
-- Mudaala runtime can read or update it; direct anon/authenticated access is denied.
ALTER TABLE public."ListingExposureDaily" ENABLE ROW LEVEL SECURITY;
CREATE POLICY deny_direct_api_clients ON public."ListingExposureDaily"
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."ListingExposureDaily" TO mudaala_runtime;
CREATE POLICY mudaala_runtime_access ON public."ListingExposureDaily"
  FOR ALL TO mudaala_runtime USING (true) WITH CHECK (true);

-- ListingDailyAnalytics remains reserved for detail views and explicit actions.
ALTER TABLE "Listing" ADD COLUMN "photoMetadata" TEXT NOT NULL DEFAULT '[]';

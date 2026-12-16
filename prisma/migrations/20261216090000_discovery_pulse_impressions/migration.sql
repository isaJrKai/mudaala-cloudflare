-- Separate feed exposure from product-detail views. This is an aggregate
-- counter on the existing owner/day analytics row; no viewer identifiers or
-- raw impression events are stored.
ALTER TABLE "ListingDailyAnalytics"
  ADD COLUMN "impressions" INTEGER NOT NULL DEFAULT 0;

-- Photo geometry and dominant colour are decorative metadata only. URLs are
-- validated against the listing's own photo array by the application layer.
ALTER TABLE "Listing"
  ADD COLUMN "photoMetadata" TEXT NOT NULL DEFAULT '[]';

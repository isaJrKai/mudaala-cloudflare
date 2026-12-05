-- Quantity-based wholesale prices. Existing Listing.price remains the retail/base price.
CREATE TABLE IF NOT EXISTS public."ListingPriceTier" (
  "id" TEXT PRIMARY KEY,
  "listingId" TEXT NOT NULL,
  "minQuantity" DECIMAL(14,3) NOT NULL,
  "maxQuantity" DECIMAL(14,3),
  "unitPrice" DECIMAL(14,2) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'UGX',
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ListingPriceTier_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES public."Listing"("id") ON DELETE CASCADE,
  CONSTRAINT "ListingPriceTier_minQuantity_check" CHECK ("minQuantity" > 0),
  CONSTRAINT "ListingPriceTier_maxQuantity_check" CHECK ("maxQuantity" IS NULL OR "maxQuantity" > "minQuantity"),
  CONSTRAINT "ListingPriceTier_unitPrice_check" CHECK ("unitPrice" >= 0),
  CONSTRAINT "ListingPriceTier_sortOrder_check" CHECK ("sortOrder" >= 0),
  CONSTRAINT "ListingPriceTier_listingId_minQuantity_key" UNIQUE ("listingId","minQuantity")
);
CREATE INDEX IF NOT EXISTS "ListingPriceTier_listingId_sortOrder_idx" ON public."ListingPriceTier"("listingId","sortOrder");

ALTER TABLE public."ListingPriceTier" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "mudaala_runtime_access" ON public."ListingPriceTier";
CREATE POLICY "mudaala_runtime_access" ON public."ListingPriceTier" FOR ALL TO mudaala_runtime USING (true) WITH CHECK (true);
REVOKE ALL ON TABLE public."ListingPriceTier" FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE public."ListingPriceTier" TO mudaala_runtime;
COMMENT ON TABLE public."ListingPriceTier" IS 'Merchant-defined wholesale unit prices by quantity band; not a payment or delivery commitment.';

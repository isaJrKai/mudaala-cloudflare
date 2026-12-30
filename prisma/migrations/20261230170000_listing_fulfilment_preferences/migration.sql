-- Seller-declared fulfilment choices for public product listings.
-- Existing products start with neither option enabled; the UI asks buyers to confirm.
ALTER TABLE "Listing"
  ADD COLUMN IF NOT EXISTS "collectionAvailable" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "sellerDeliveryAvailable" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "deliveryNotes" VARCHAR(500);

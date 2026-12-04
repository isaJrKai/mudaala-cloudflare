-- Monetary columns are whole UGX amounts. The preflight deliberately aborts
-- rather than silently rounding any unexpected fractional or out-of-range data.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "Listing"
    WHERE ("price" IS NOT NULL AND ("price" <> trunc("price") OR "price" < 0 OR "price" > 100000000))
       OR ("compareAtPrice" IS NOT NULL AND ("compareAtPrice" <> trunc("compareAtPrice") OR "compareAtPrice" < 0 OR "compareAtPrice" > 100000000))
  ) THEN
    RAISE EXCEPTION 'Listing money values must be whole UGX amounts within the supported range';
  END IF;

  IF EXISTS (
    SELECT 1 FROM "ListingVariant"
    WHERE "price" IS NOT NULL AND ("price" <> trunc("price") OR "price" <= 0 OR "price" > 100000000)
  ) THEN
    RAISE EXCEPTION 'ListingVariant.price must be a whole positive UGX amount within the supported range';
  END IF;

  IF EXISTS (
    SELECT 1 FROM "ShowroomItem"
    WHERE "price" IS NOT NULL AND ("price" <> trunc("price") OR "price" < 0 OR "price" > 100000000)
  ) THEN
    RAISE EXCEPTION 'ShowroomItem.price must be a whole UGX amount within the supported range';
  END IF;

  IF EXISTS (
    SELECT 1 FROM "PriceSnapshot"
    WHERE "medianPrice" <> trunc("medianPrice") OR "medianPrice" < 0 OR "medianPrice" > 100000000
  ) THEN
    RAISE EXCEPTION 'PriceSnapshot.medianPrice must be a whole UGX amount within the supported range';
  END IF;
END
$$;

ALTER TABLE "Listing"
  ALTER COLUMN "price" TYPE INTEGER USING "price"::INTEGER,
  ALTER COLUMN "compareAtPrice" TYPE INTEGER USING "compareAtPrice"::INTEGER;

ALTER TABLE "ListingVariant"
  ALTER COLUMN "price" TYPE INTEGER USING "price"::INTEGER;

ALTER TABLE "ShowroomItem"
  ALTER COLUMN "price" TYPE INTEGER USING "price"::INTEGER;

ALTER TABLE "PriceSnapshot"
  ALTER COLUMN "medianPrice" TYPE INTEGER USING "medianPrice"::INTEGER;

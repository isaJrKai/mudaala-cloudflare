-- PriceSnapshot.sampleSize previously counted listings. The updated
-- calculation counts independent sellers and stores a median of seller medians.
-- Historical rows are derived cache data, so clear them rather than mixing
-- incompatible sample definitions in a single seven-day trend.
DELETE FROM public."PriceSnapshot";

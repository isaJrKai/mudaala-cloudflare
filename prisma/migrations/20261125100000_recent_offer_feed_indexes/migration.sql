-- Supports the unfiltered Uganda recent-offers feed and its district-first
-- variant. Equality predicates lead; publishedAt/id match DESC keyset order.
CREATE INDEX "Listing_country_type_status_publishedAt_id_idx"
  ON "Listing" ("country", "type", "status", "publishedAt" DESC, "id" DESC);

CREATE INDEX "Listing_country_county_type_status_publishedAt_id_idx"
  ON "Listing" ("country", "county", "type", "status", "publishedAt" DESC, "id" DESC);

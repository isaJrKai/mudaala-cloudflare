-- Marketplace-wide search demand. Store daily word aggregates only; do not retain
-- buyer identity, IP address, session identifiers or raw search phrases.
CREATE TABLE "MarketplaceSearchTermDaily" (
  "id" TEXT NOT NULL,
  "day" TEXT NOT NULL,
  "term" VARCHAR(32) NOT NULL,
  "searches" INTEGER NOT NULL DEFAULT 0,
  "zeroResultSearches" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MarketplaceSearchTermDaily_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MarketplaceSearchTermDaily_day_format_check" CHECK ("day" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  CONSTRAINT "MarketplaceSearchTermDaily_term_check" CHECK (
    length("term") BETWEEN 2 AND 32 AND "term" = lower("term")
  ),
  CONSTRAINT "MarketplaceSearchTermDaily_counts_nonnegative_check" CHECK (
    "searches" >= 0 AND "zeroResultSearches" >= 0 AND "zeroResultSearches" <= "searches"
  )
);

CREATE UNIQUE INDEX "MarketplaceSearchTermDaily_day_term_key"
  ON public."MarketplaceSearchTermDaily"("day", "term");
CREATE INDEX "MarketplaceSearchTermDaily_day_searches_idx"
  ON public."MarketplaceSearchTermDaily"("day", "searches");
CREATE INDEX "MarketplaceSearchTermDaily_term_day_idx"
  ON public."MarketplaceSearchTermDaily"("term", "day");

ALTER TABLE public."MarketplaceSearchTermDaily" ENABLE ROW LEVEL SECURITY;
CREATE POLICY deny_direct_api_clients ON public."MarketplaceSearchTermDaily"
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."MarketplaceSearchTermDaily" TO mudaala_runtime;
CREATE POLICY mudaala_runtime_access ON public."MarketplaceSearchTermDaily"
  FOR ALL TO mudaala_runtime USING (true) WITH CHECK (true);

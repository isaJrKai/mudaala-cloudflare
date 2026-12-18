-- Anonymous, reconstructible public Browse decisions and append-only exposure links.
-- No buyer/session/device/IP identity, raw query text, or precise coordinates are stored.
CREATE TABLE "DiscoveryDecision" (
 "id" TEXT NOT NULL, "surface" TEXT NOT NULL, "strategy" TEXT NOT NULL, "policyVersion" TEXT NOT NULL,
 "context" JSONB NOT NULL, "candidateSnapshot" JSONB NOT NULL, "selectedListingIds" JSONB NOT NULL,
 "candidateCount" INTEGER NOT NULL, "matchedCount" INTEGER NOT NULL, "selectedCount" INTEGER NOT NULL,
 "page" INTEGER NOT NULL, "pageSize" INTEGER NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "DiscoveryDecision_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "DiscoveryDecision_surface_check" CHECK ("surface" = 'BROWSE'),
 CONSTRAINT "DiscoveryDecision_strategy_check" CHECK ("strategy" IN ('DISCOVERY_RANKED','TEXT_RELEVANCE_DIVERSIFIED','NEWEST_DATABASE_ORDER','NEAREST_DISTANCE_ORDER','PRICE_INTENT_ORDER','DATABASE_ORDER')),
 CONSTRAINT "DiscoveryDecision_context_object_check" CHECK (jsonb_typeof("context") = 'object'),
 CONSTRAINT "DiscoveryDecision_candidate_array_check" CHECK (jsonb_typeof("candidateSnapshot") = 'array' AND jsonb_array_length("candidateSnapshot") <= 500),
 CONSTRAINT "DiscoveryDecision_selected_array_check" CHECK (jsonb_typeof("selectedListingIds") = 'array'),
 CONSTRAINT "DiscoveryDecision_counts_check" CHECK ("candidateCount" BETWEEN 0 AND 1000 AND "matchedCount" >= 0 AND "selectedCount" BETWEEN 0 AND 100 AND "selectedCount" = jsonb_array_length("selectedListingIds")),
 CONSTRAINT "DiscoveryDecision_page_check" CHECK ("page" >= 1 AND "pageSize" BETWEEN 1 AND 100)
);
CREATE INDEX "DiscoveryDecision_createdAt_idx" ON "DiscoveryDecision"("createdAt");
CREATE INDEX "DiscoveryDecision_surface_strategy_createdAt_idx" ON "DiscoveryDecision"("surface","strategy","createdAt");
CREATE TABLE "DiscoveryDecisionExposure" (
 "id" TEXT NOT NULL, "decisionId" TEXT NOT NULL, "listingId" TEXT NOT NULL, "surface" TEXT NOT NULL,
 "posBucket" INTEGER NOT NULL, "kind" TEXT NOT NULL, "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "DiscoveryDecisionExposure_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "DiscoveryDecisionExposure_decisionId_fkey" FOREIGN KEY ("decisionId") REFERENCES "DiscoveryDecision"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "DiscoveryDecisionExposure_surface_check" CHECK ("surface" = 'browse'),
 CONSTRAINT "DiscoveryDecisionExposure_position_check" CHECK ("posBucket" BETWEEN 0 AND 3),
 CONSTRAINT "DiscoveryDecisionExposure_kind_check" CHECK ("kind" IN ('IMPRESSION','OPEN'))
);
CREATE UNIQUE INDEX "DiscoveryDecisionExposure_decisionId_listingId_kind_key" ON "DiscoveryDecisionExposure"("decisionId","listingId","kind");
CREATE INDEX "DiscoveryDecisionExposure_listingId_occurredAt_idx" ON "DiscoveryDecisionExposure"("listingId","occurredAt");
CREATE INDEX "DiscoveryDecisionExposure_decisionId_occurredAt_idx" ON "DiscoveryDecisionExposure"("decisionId","occurredAt");
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='mudaala_runtime') THEN RAISE EXCEPTION 'mudaala_runtime role must exist before discovery decision RLS is applied'; END IF; END $$;
ALTER TABLE public."DiscoveryDecision" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."DiscoveryDecision" FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public."DiscoveryDecision" TO mudaala_runtime;
CREATE POLICY deny_direct_api_clients ON public."DiscoveryDecision" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY discovery_runtime_select ON public."DiscoveryDecision" FOR SELECT TO mudaala_runtime USING (true);
CREATE POLICY discovery_runtime_insert ON public."DiscoveryDecision" FOR INSERT TO mudaala_runtime WITH CHECK (true);
CREATE POLICY discovery_runtime_delete ON public."DiscoveryDecision" FOR DELETE TO mudaala_runtime USING (true);
ALTER TABLE public."DiscoveryDecisionExposure" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."DiscoveryDecisionExposure" FROM PUBLIC, anon, authenticated;
GRANT INSERT ON TABLE public."DiscoveryDecisionExposure" TO mudaala_runtime;
CREATE POLICY deny_direct_api_clients ON public."DiscoveryDecisionExposure" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY discovery_exposure_runtime_insert ON public."DiscoveryDecisionExposure" FOR INSERT TO mudaala_runtime WITH CHECK (true);

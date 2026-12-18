-- Selling Now uses temporary offer records and short public comment rooms.
-- Each offer references an archived Listing snapshot so private enquiries can
-- continue through the existing Enquiry/EnquiryMessage inbox without creating
-- a second private conversation system.

CREATE TABLE "SellingNowOffer" (
  "id" TEXT NOT NULL,
  "sellerId" TEXT NOT NULL,
  "listingId" TEXT NOT NULL,
  "clientRequestId" UUID NOT NULL,
  "details" VARCHAR(140),
  "status" TEXT NOT NULL DEFAULT 'LIVE',
  "lastPushedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastHeartbeatAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "activeUntil" TIMESTAMP(3) NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "repostCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SellingNowOffer_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SellingNowOffer_sellerId_fkey"
    FOREIGN KEY ("sellerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SellingNowOffer_listingId_fkey"
    FOREIGN KEY ("listingId") REFERENCES "Listing"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "SellingNowOffer_listingId_key" ON "SellingNowOffer"("listingId");
CREATE UNIQUE INDEX "SellingNowOffer_sellerId_clientRequestId_key" ON "SellingNowOffer"("sellerId", "clientRequestId");
CREATE INDEX "SellingNowOffer_status_activeUntil_expiresAt_lastPushedAt_idx"
  ON "SellingNowOffer"("status", "activeUntil", "expiresAt", "lastPushedAt");
CREATE INDEX "SellingNowOffer_sellerId_status_activeUntil_idx"
  ON "SellingNowOffer"("sellerId", "status", "activeUntil");
CREATE INDEX "SellingNowOffer_expiresAt_idx" ON "SellingNowOffer"("expiresAt");

CREATE TABLE "SellingNowLike" (
  "id" TEXT NOT NULL,
  "offerId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SellingNowLike_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SellingNowLike_offerId_fkey"
    FOREIGN KEY ("offerId") REFERENCES "SellingNowOffer"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SellingNowLike_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "SellingNowLike_offerId_userId_key" ON "SellingNowLike"("offerId", "userId");
CREATE INDEX "SellingNowLike_userId_createdAt_idx" ON "SellingNowLike"("userId", "createdAt");

CREATE TABLE "SellingNowComment" (
  "id" TEXT NOT NULL,
  "offerId" TEXT NOT NULL,
  "authorUserId" TEXT NOT NULL,
  "clientMessageId" UUID NOT NULL,
  "body" VARCHAR(500) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SellingNowComment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SellingNowComment_offerId_fkey"
    FOREIGN KEY ("offerId") REFERENCES "SellingNowOffer"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SellingNowComment_authorUserId_fkey"
    FOREIGN KEY ("authorUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "SellingNowComment_authorUserId_clientMessageId_key"
  ON "SellingNowComment"("authorUserId", "clientMessageId");
CREATE INDEX "SellingNowComment_offerId_createdAt_id_idx"
  ON "SellingNowComment"("offerId", "createdAt", "id");

-- All three tables are server-owned. Do not expose the temporary commerce
-- stream, like graph or public comment data through Supabase's direct API roles.
ALTER TABLE public."SellingNowOffer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."SellingNowOffer" FORCE ROW LEVEL SECURITY;
ALTER TABLE public."PLACEHOLDER" FORCE ROW LEVEL SECURITY;
ALTER TABLE public."SellingNowLike" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."SellingNowLike" FORCE ROW LEVEL SECURITY;
ALTER TABLE public."PLACEHOLDER" FORCE ROW LEVEL SECURITY;
ALTER TABLE public."SellingNowComment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."SellingNowComment" FORCE ROW LEVEL SECURITY;
CREATE POLICY deny_direct_api_clients ON public."SellingNowOffer"
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY deny_direct_api_clients ON public."SellingNowLike"
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY deny_direct_api_clients ON public."SellingNowComment"
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."SellingNowOffer" TO mudaala_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."SellingNowLike" TO mudaala_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."SellingNowComment" TO mudaala_runtime;

CREATE POLICY mudaala_runtime_access ON public."SellingNowOffer"
  FOR ALL TO mudaala_runtime USING (true) WITH CHECK (true);
CREATE POLICY mudaala_runtime_access ON public."SellingNowLike"
  FOR ALL TO mudaala_runtime USING (true) WITH CHECK (true);
CREATE POLICY mudaala_runtime_access ON public."SellingNowComment"
  FOR ALL TO mudaala_runtime USING (true) WITH CHECK (true);

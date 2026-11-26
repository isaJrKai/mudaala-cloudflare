-- Unified Mudaala Conversations.
-- Product enquiries keep their Enquiry domain record and Telegram delivery queue;
-- shop questions and supplier applications use the same private conversation layer.
-- No MVP/affiliate participant is added to customer conversations.

CREATE TABLE public."Conversation" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "createdById" TEXT NOT NULL,
  "shopOwnerId" TEXT,
  "shopperId" TEXT,
  "enquiryId" TEXT,
  "retailerApplicationId" TEXT,
  "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Conversation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Conversation_context_check" CHECK (
    ("kind" = 'PRODUCT_ENQUIRY' AND "enquiryId" IS NOT NULL AND "retailerApplicationId" IS NULL AND "shopOwnerId" IS NULL AND "shopperId" IS NULL)
    OR
    ("kind" = 'SHOP' AND "enquiryId" IS NULL AND "retailerApplicationId" IS NULL AND "shopOwnerId" IS NOT NULL AND "shopperId" IS NOT NULL AND "shopOwnerId" <> "shopperId")
    OR
    ("kind" = 'WHOLESALE_APPLICATION' AND "enquiryId" IS NULL AND "retailerApplicationId" IS NOT NULL AND "shopOwnerId" IS NULL AND "shopperId" IS NULL)
  ),
  CONSTRAINT "Conversation_status_check" CHECK ("status" IN ('OPEN','RESOLVED','CLOSED','ARCHIVED'))
);

CREATE UNIQUE INDEX "Conversation_enquiryId_key" ON public."Conversation"("enquiryId");
CREATE UNIQUE INDEX "Conversation_retailerApplicationId_key" ON public."Conversation"("retailerApplicationId");
CREATE UNIQUE INDEX "Conversation_shopOwnerId_shopperId_key" ON public."Conversation"("shopOwnerId","shopperId");
CREATE INDEX "Conversation_createdById_lastMessageAt_idx" ON public."Conversation"("createdById","lastMessageAt");
CREATE INDEX "Conversation_shopOwnerId_lastMessageAt_idx" ON public."Conversation"("shopOwnerId","lastMessageAt");
CREATE INDEX "Conversation_shopperId_lastMessageAt_idx" ON public."Conversation"("shopperId","lastMessageAt");
CREATE INDEX "Conversation_lastMessageAt_idx" ON public."Conversation"("lastMessageAt");

ALTER TABLE public."Conversation"
  ADD CONSTRAINT "Conversation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public."User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "Conversation_shopOwnerId_fkey" FOREIGN KEY ("shopOwnerId") REFERENCES public."User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "Conversation_shopperId_fkey" FOREIGN KEY ("shopperId") REFERENCES public."User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "Conversation_enquiryId_fkey" FOREIGN KEY ("enquiryId") REFERENCES public."Enquiry"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "Conversation_retailerApplicationId_fkey" FOREIGN KEY ("retailerApplicationId") REFERENCES public."RetailerApplication"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE public."ConversationParticipant" (
  "id" TEXT NOT NULL,
  "conversationId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastReadAt" TIMESTAMP(3),
  "mutedAt" TIMESTAMP(3),
  "leftAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ConversationParticipant_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ConversationParticipant_role_check" CHECK ("role" IN ('MERCHANT','SHOPPER','WHOLESALER','RETAILER'))
);

CREATE UNIQUE INDEX "ConversationParticipant_conversationId_userId_key" ON public."ConversationParticipant"("conversationId","userId");
CREATE INDEX "ConversationParticipant_userId_leftAt_lastReadAt_idx" ON public."ConversationParticipant"("userId","leftAt","lastReadAt");
CREATE INDEX "ConversationParticipant_conversationId_joinedAt_idx" ON public."ConversationParticipant"("conversationId","joinedAt");

ALTER TABLE public."ConversationParticipant"
  ADD CONSTRAINT "ConversationParticipant_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES public."Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ConversationParticipant_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE public."ConversationMessage" (
  "id" TEXT NOT NULL,
  "conversationId" TEXT NOT NULL,
  "senderUserId" TEXT,
  "senderType" TEXT NOT NULL,
  "messageType" TEXT NOT NULL DEFAULT 'TEXT',
  "body" TEXT NOT NULL,
  "legacyEnquiryMessageId" TEXT,
  "legacyRetailerApplicationEventId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ConversationMessage_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ConversationMessage_senderType_check" CHECK ("senderType" IN ('MERCHANT','SHOPPER','WHOLESALER','RETAILER','SYSTEM')),
  CONSTRAINT "ConversationMessage_messageType_check" CHECK ("messageType" IN ('TEXT','SYSTEM'))
);

CREATE UNIQUE INDEX "ConversationMessage_legacyEnquiryMessageId_key" ON public."ConversationMessage"("legacyEnquiryMessageId");
CREATE UNIQUE INDEX "ConversationMessage_legacyRetailerApplicationEventId_key" ON public."ConversationMessage"("legacyRetailerApplicationEventId");
CREATE INDEX "ConversationMessage_conversationId_createdAt_idx" ON public."ConversationMessage"("conversationId","createdAt");
CREATE INDEX "ConversationMessage_senderUserId_createdAt_idx" ON public."ConversationMessage"("senderUserId","createdAt");

ALTER TABLE public."ConversationMessage"
  ADD CONSTRAINT "ConversationMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES public."Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ConversationMessage_senderUserId_fkey" FOREIGN KEY ("senderUserId") REFERENCES public."User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "ConversationMessage_legacyEnquiryMessageId_fkey" FOREIGN KEY ("legacyEnquiryMessageId") REFERENCES public."EnquiryMessage"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "ConversationMessage_legacyRetailerApplicationEventId_fkey" FOREIGN KEY ("legacyRetailerApplicationEventId") REFERENCES public."RetailerApplicationEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill all existing product enquiries. Telegram-only guests remain unnamed:
-- a merchant-only participant is created for their thread, and the raw Telegram
-- identifier/hash never enters participant or message identity fields.
INSERT INTO public."Conversation" (
  "id","kind","status","createdById","enquiryId","lastMessageAt","createdAt","updatedAt"
)
SELECT
  'cnv_enquiry_' || e."id",
  'PRODUCT_ENQUIRY',
  CASE
    WHEN e."status" = 'OPEN' THEN 'OPEN'
    WHEN e."status" = 'RESOLVED' THEN 'RESOLVED'
    ELSE 'CLOSED'
  END,
  COALESCE(e."shopperId", e."merchantId"),
  e."id",
  e."lastMessageAt",
  e."createdAt",
  e."updatedAt"
FROM public."Enquiry" e
ON CONFLICT ("enquiryId") DO NOTHING;

INSERT INTO public."ConversationParticipant" ("id","conversationId","userId","role","joinedAt")
SELECT 'cnvp_merchant_' || e."id", c."id", e."merchantId", 'MERCHANT', e."createdAt"
FROM public."Enquiry" e
JOIN public."Conversation" c ON c."enquiryId" = e."id"
ON CONFLICT ("conversationId","userId") DO NOTHING;

INSERT INTO public."ConversationParticipant" ("id","conversationId","userId","role","joinedAt")
SELECT 'cnvp_shopper_' || e."id", c."id", e."shopperId", 'SHOPPER', e."createdAt"
FROM public."Enquiry" e
JOIN public."Conversation" c ON c."enquiryId" = e."id"
WHERE e."shopperId" IS NOT NULL
ON CONFLICT ("conversationId","userId") DO NOTHING;

INSERT INTO public."ConversationMessage" (
  "id","conversationId","senderUserId","senderType","messageType","body","legacyEnquiryMessageId","createdAt"
)
SELECT
  'cnvm_enquiry_' || m."id",
  c."id",
  m."senderUserId",
  m."senderType",
  'TEXT',
  m."body",
  m."id",
  m."createdAt"
FROM public."EnquiryMessage" m
JOIN public."Conversation" c ON c."enquiryId" = m."enquiryId"
ON CONFLICT ("legacyEnquiryMessageId") DO NOTHING;

-- Existing retailer application activity is retained as system history only
-- for PUBLIC events. INTERNAL reviewer notes are deliberately excluded.
INSERT INTO public."Conversation" (
  "id","kind","status","createdById","retailerApplicationId","lastMessageAt","createdAt","updatedAt"
)
SELECT
  'cnv_application_' || a."id",
  'WHOLESALE_APPLICATION',
  CASE WHEN a."status" IN ('DECLINED','WITHDRAWN') THEN 'CLOSED' ELSE 'OPEN' END,
  a."retailerId",
  a."id",
  GREATEST(a."submittedAt", COALESCE((
    SELECT MAX(ev."createdAt") FROM public."RetailerApplicationEvent" ev
    WHERE ev."applicationId" = a."id" AND ev."visibility" = 'PUBLIC'
  ), a."submittedAt")),
  a."createdAt",
  a."updatedAt"
FROM public."RetailerApplication" a
ON CONFLICT ("retailerApplicationId") DO NOTHING;

INSERT INTO public."ConversationParticipant" ("id","conversationId","userId","role","joinedAt")
SELECT 'cnvp_retailer_' || a."id", c."id", a."retailerId", 'RETAILER', a."submittedAt"
FROM public."RetailerApplication" a
JOIN public."Conversation" c ON c."retailerApplicationId" = a."id"
ON CONFLICT ("conversationId","userId") DO NOTHING;

INSERT INTO public."ConversationParticipant" ("id","conversationId","userId","role","joinedAt")
SELECT 'cnvp_wholesaler_' || a."id", c."id", wp."wholesalerId", 'WHOLESALER', a."submittedAt"
FROM public."RetailerApplication" a
JOIN public."WholesaleProgramme" wp ON wp."id" = a."programmeId"
JOIN public."Conversation" c ON c."retailerApplicationId" = a."id"
ON CONFLICT ("conversationId","userId") DO NOTHING;

INSERT INTO public."ConversationMessage" (
  "id","conversationId","senderUserId","senderType","messageType","body","legacyRetailerApplicationEventId","createdAt"
)
SELECT
  'cnvm_application_event_' || ev."id",
  c."id",
  ev."actorId",
  'SYSTEM',
  'SYSTEM',
  COALESCE(NULLIF(ev."message",''), ev."eventType"),
  ev."id",
  ev."createdAt"
FROM public."RetailerApplicationEvent" ev
JOIN public."Conversation" c ON c."retailerApplicationId" = ev."applicationId"
WHERE ev."visibility" = 'PUBLIC'
ON CONFLICT ("id") DO NOTHING;

-- The worker is the only application database client. Direct Supabase Data API
-- roles must remain denied; runtime access is granted explicitly.
DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['Conversation','ConversationParticipant','ConversationMessage'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', table_name);
    EXECUTE format(
      'CREATE POLICY deny_direct_api_clients ON public.%I FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)',
      table_name
    );
    EXECUTE format(
      'CREATE POLICY mudaala_runtime_access ON public.%I FOR ALL TO mudaala_runtime USING (true) WITH CHECK (true)',
      table_name
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO mudaala_runtime', table_name);
  END LOOP;
END
$$;

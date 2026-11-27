-- Participant-owned inbox state; hiding a thread never deletes conversation or sale evidence.
ALTER TABLE "EnquiryMessage"
  ADD COLUMN "clientMessageId" UUID;

CREATE UNIQUE INDEX "EnquiryMessage_enquiryId_senderUserId_clientMessageId_key"
  ON "EnquiryMessage"("enquiryId", "senderUserId", "clientMessageId");

CREATE TABLE "EnquiryInboxState" (
  "id" TEXT NOT NULL,
  "enquiryId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "archivedAt" TIMESTAMP(3),
  "deletedAt" TIMESTAMP(3),
  "lastReadAt" TIMESTAMP(3),
  "forceUnreadAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "EnquiryInboxState_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WholesaleConversationInboxState" (
  "id" TEXT NOT NULL,
  "conversationId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "archivedAt" TIMESTAMP(3),
  "deletedAt" TIMESTAMP(3),
  "lastReadAt" TIMESTAMP(3),
  "forceUnreadAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WholesaleConversationInboxState_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EnquiryInboxState_enquiryId_userId_key"
  ON "EnquiryInboxState"("enquiryId", "userId");
CREATE INDEX "EnquiryInboxState_userId_archivedAt_deletedAt_idx"
  ON "EnquiryInboxState"("userId", "archivedAt", "deletedAt");
CREATE INDEX "EnquiryInboxState_userId_forceUnreadAt_lastReadAt_idx"
  ON "EnquiryInboxState"("userId", "forceUnreadAt", "lastReadAt");

CREATE UNIQUE INDEX "WholesaleConversationInboxState_conversationId_userId_key"
  ON "WholesaleConversationInboxState"("conversationId", "userId");
CREATE INDEX "WholesaleConversationInboxState_userId_archivedAt_deletedAt_idx"
  ON "WholesaleConversationInboxState"("userId", "archivedAt", "deletedAt");
CREATE INDEX "WholesaleConversationInboxState_userId_forceUnreadAt_lastReadAt_idx"
  ON "WholesaleConversationInboxState"("userId", "forceUnreadAt", "lastReadAt");

ALTER TABLE "EnquiryInboxState"
  ADD CONSTRAINT "EnquiryInboxState_enquiryId_fkey"
  FOREIGN KEY ("enquiryId") REFERENCES "Enquiry"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EnquiryInboxState"
  ADD CONSTRAINT "EnquiryInboxState_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "WholesaleConversationInboxState"
  ADD CONSTRAINT "WholesaleConversationInboxState_conversationId_fkey"
  FOREIGN KEY ("conversationId") REFERENCES "WholesaleConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WholesaleConversationInboxState"
  ADD CONSTRAINT "WholesaleConversationInboxState_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The Worker uses its restricted runtime role. Direct Supabase API roles remain denied.
DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['EnquiryInboxState', 'WholesaleConversationInboxState'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO mudaala_runtime', table_name);
    EXECUTE format(
      'CREATE POLICY deny_direct_api_clients ON public.%I FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)',
      table_name
    );
    EXECUTE format(
      'CREATE POLICY mudaala_runtime_access ON public.%I FOR ALL TO mudaala_runtime USING (true) WITH CHECK (true)',
      table_name
    );
  END LOOP;
END
$$;

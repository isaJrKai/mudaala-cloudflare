-- Additive commerce order/event foundation. Existing Sale rows remain untouched.
CREATE TABLE public."CommerceOrder" (
  "id" TEXT NOT NULL,
  "orderNumber" TEXT NOT NULL,
  "buyerId" TEXT,
  "sellerId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING_SELLER',
  "paymentStatus" TEXT NOT NULL DEFAULT 'UNPAID',
  "currency" TEXT NOT NULL DEFAULT 'UGX',
  "subtotal" DECIMAL(14,2) NOT NULL,
  "deliveryFee" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "total" DECIMAL(14,2) NOT NULL,
  "deliveryMethod" TEXT NOT NULL DEFAULT 'PICKUP',
  "deliveryAddress" JSONB,
  "deliveryEstimate" JSONB,
  "promisedReadyAt" TIMESTAMP(3),
  "promisedDeliveryAt" TIMESTAMP(3),
  "buyerNote" TEXT,
  "sellerNote" TEXT,
  "idempotencyKey" TEXT,
  "acceptedAt" TIMESTAMP(3),
  "paidAt" TIMESTAMP(3),
  "readyAt" TIMESTAMP(3),
  "dispatchedAt" TIMESTAMP(3),
  "deliveredAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CommerceOrder_pkey" PRIMARY KEY ("id")
);

CREATE TABLE public."CommerceOrderItem" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "listingId" TEXT,
  "variantId" TEXT,
  "businessProductId" TEXT,
  "productTitle" TEXT NOT NULL,
  "variantLabel" TEXT,
  "productSnapshot" JSONB,
  "photoUrl" TEXT,
  "unit" TEXT,
  "quantity" DECIMAL(14,3) NOT NULL,
  "unitPrice" DECIMAL(14,2) NOT NULL,
  "lineTotal" DECIMAL(14,2) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommerceOrderItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE public."CommerceOrderEvent" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "actorUserId" TEXT,
  "eventType" TEXT NOT NULL,
  "fromStatus" TEXT,
  "toStatus" TEXT,
  "details" JSONB,
  "idempotencyKey" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommerceOrderEvent_pkey" PRIMARY KEY ("id")
);

ALTER TABLE public."Notification"
  ADD COLUMN "pushTag" TEXT,
  ADD COLUMN "commerceOrderEventId" TEXT;

ALTER TABLE public."PushSubscription"
  ADD COLUMN "testPushAcceptedAt" TIMESTAMP(3),
  ADD COLUMN "testPushAcknowledgedAt" TIMESTAMP(3);
CREATE INDEX "PushSubscription_userId_testPushAcknowledgedAt_idx" ON public."PushSubscription"("userId", "testPushAcknowledgedAt");

CREATE UNIQUE INDEX "CommerceOrder_orderNumber_key" ON public."CommerceOrder"("orderNumber");
CREATE UNIQUE INDEX "CommerceOrder_buyerId_idempotencyKey_key" ON public."CommerceOrder"("buyerId", "idempotencyKey");
CREATE INDEX "CommerceOrder_buyerId_status_createdAt_idx" ON public."CommerceOrder"("buyerId", "status", "createdAt");
CREATE INDEX "CommerceOrder_sellerId_status_createdAt_idx" ON public."CommerceOrder"("sellerId", "status", "createdAt");
CREATE INDEX "CommerceOrder_status_createdAt_idx" ON public."CommerceOrder"("status", "createdAt");
CREATE INDEX "CommerceOrder_promisedDeliveryAt_status_idx" ON public."CommerceOrder"("promisedDeliveryAt", "status");
CREATE INDEX "CommerceOrderItem_orderId_idx" ON public."CommerceOrderItem"("orderId");
CREATE INDEX "CommerceOrderItem_listingId_idx" ON public."CommerceOrderItem"("listingId");
CREATE INDEX "CommerceOrderItem_variantId_idx" ON public."CommerceOrderItem"("variantId");
CREATE INDEX "CommerceOrderItem_businessProductId_idx" ON public."CommerceOrderItem"("businessProductId");
CREATE UNIQUE INDEX "CommerceOrderEvent_orderId_idempotencyKey_key" ON public."CommerceOrderEvent"("orderId", "idempotencyKey");
CREATE INDEX "CommerceOrderEvent_orderId_createdAt_idx" ON public."CommerceOrderEvent"("orderId", "createdAt");
CREATE INDEX "CommerceOrderEvent_eventType_createdAt_idx" ON public."CommerceOrderEvent"("eventType", "createdAt");
CREATE INDEX "CommerceOrderEvent_actorUserId_createdAt_idx" ON public."CommerceOrderEvent"("actorUserId", "createdAt");
CREATE INDEX "Notification_commerceOrderEventId_idx" ON public."Notification"("commerceOrderEventId");

ALTER TABLE public."CommerceOrder"
  ADD CONSTRAINT "CommerceOrder_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES public."User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "CommerceOrder_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES public."User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE public."CommerceOrderItem"
  ADD CONSTRAINT "CommerceOrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES public."CommerceOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "CommerceOrderItem_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES public."Listing"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "CommerceOrderItem_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES public."ListingVariant"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "CommerceOrderItem_businessProductId_fkey" FOREIGN KEY ("businessProductId") REFERENCES public."BusinessProduct"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE public."CommerceOrderEvent"
  ADD CONSTRAINT "CommerceOrderEvent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES public."CommerceOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE public."Notification"
  ADD CONSTRAINT "Notification_commerceOrderEventId_fkey" FOREIGN KEY ("commerceOrderEventId") REFERENCES public."CommerceOrderEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- New app-owned tables follow the restricted runtime role model.
DO $$
DECLARE table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['CommerceOrder', 'CommerceOrderItem'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', table_name);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO mudaala_runtime', table_name);
    EXECUTE format('CREATE POLICY deny_direct_api_clients ON public.%I FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)', table_name);
    EXECUTE format('CREATE POLICY mudaala_runtime_access ON public.%I FOR ALL TO mudaala_runtime USING (true) WITH CHECK (true)', table_name);
  END LOOP;
END
$$;

-- Event records are append-only, including at the database privilege and trigger layers.
ALTER TABLE public."CommerceOrderEvent" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."CommerceOrderEvent" FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public."CommerceOrderEvent" FROM mudaala_runtime;
GRANT SELECT, INSERT ON TABLE public."CommerceOrderEvent" TO mudaala_runtime;
CREATE POLICY deny_direct_api_clients ON public."CommerceOrderEvent"
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY commerce_order_events_runtime_select ON public."CommerceOrderEvent"
  FOR SELECT TO mudaala_runtime USING (true);
CREATE POLICY commerce_order_events_runtime_insert ON public."CommerceOrderEvent"
  FOR INSERT TO mudaala_runtime WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.prevent_commerce_order_event_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Commerce order events are append-only';
END;
$$;

CREATE TRIGGER "CommerceOrderEvent_append_only"
  BEFORE UPDATE OR DELETE ON public."CommerceOrderEvent"
  FOR EACH ROW EXECUTE FUNCTION public.prevent_commerce_order_event_mutation();

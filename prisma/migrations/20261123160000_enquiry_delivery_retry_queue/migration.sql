-- EnquiryMessage is also the durable Telegram delivery queue.
ALTER TABLE public."EnquiryMessage"
  ADD COLUMN "deliveryAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "nextDeliveryAt" TIMESTAMP(3),
  ADD COLUMN "deliveryLeaseUntil" TIMESTAMP(3),
  ADD COLUMN "deliveredAt" TIMESTAMP(3),
  ADD COLUMN "deliveryLastError" TEXT;

CREATE INDEX "EnquiryMessage_delivery_retry_idx"
  ON public."EnquiryMessage"("deliveryStatus","nextDeliveryAt","deliveryLeaseUntil");

-- Recover recent messages which were saved but whose Telegram transport failed
-- before this retry worker existed. Old failures are left untouched.
UPDATE public."EnquiryMessage"
SET "deliveryStatus" = 'PENDING', "nextDeliveryAt" = "createdAt"
WHERE "deliveryStatus" IN ('PENDING','FAILED')
  AND "createdAt" >= NOW() - INTERVAL '48 hours';

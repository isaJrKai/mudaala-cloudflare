-- Persist browser-push delivery outcomes separately from in-app notification creation.
ALTER TABLE public."Notification"
  ADD COLUMN "pushDeliveryStatus" TEXT NOT NULL DEFAULT 'NOT_ATTEMPTED',
  ADD COLUMN "pushDeliveryAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "pushLastAttemptAt" TIMESTAMP(3),
  ADD COLUMN "pushDeliveredAt" TIMESTAMP(3),
  ADD COLUMN "pushLastError" TEXT;

ALTER TABLE public."Notification"
  ADD CONSTRAINT "Notification_pushDeliveryStatus_check"
  CHECK ("pushDeliveryStatus" IN ('NOT_ATTEMPTED','DELIVERED','PARTIAL','FAILED','NO_SUBSCRIPTIONS'));

CREATE INDEX "Notification_growth_push_retry_idx"
  ON public."Notification"("category","pushDeliveryStatus","pushLastAttemptAt","createdAt");

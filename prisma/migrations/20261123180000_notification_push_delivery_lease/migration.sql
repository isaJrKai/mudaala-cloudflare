-- Prevent concurrent Growth Coach sweeps from delivering the same push twice.
ALTER TABLE public."Notification"
  ADD COLUMN "pushDeliveryLeaseUntil" TIMESTAMP(3);

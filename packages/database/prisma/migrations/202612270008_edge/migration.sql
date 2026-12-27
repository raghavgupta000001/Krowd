CREATE TABLE "EdgeReceipt" (
  "actorId" UUID NOT NULL,
  "requestId" UUID NOT NULL,
  "eventId" UUID NOT NULL,
  "deviceId" UUID NOT NULL,
  "gate" TEXT NOT NULL,
  "fingerprint" TEXT NOT NULL,
  "direction" "AttendanceStatus" NOT NULL,
  "capturedAt" TIMESTAMPTZ(3) NOT NULL,
  "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "result" TEXT NOT NULL,
  PRIMARY KEY ("actorId", "requestId")
);
CREATE INDEX "EdgeReceipt_eventId_receivedAt_idx" ON "EdgeReceipt"("eventId", "receivedAt");

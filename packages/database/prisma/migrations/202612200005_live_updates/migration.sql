-- Compact changes by event. A snapshot at revision N includes all earlier writes.
CREATE TABLE "LiveChange" (
    "eventId" UUID PRIMARY KEY REFERENCES "Event"("id") ON DELETE CASCADE,
    revision INTEGER NOT NULL DEFAULT 1,
    pending BOOLEAN NOT NULL DEFAULT TRUE,
    "changedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "LiveChange_pending_changedAt_idx" ON "LiveChange"(pending, "changedAt");

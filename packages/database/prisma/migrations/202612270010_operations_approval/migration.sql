CREATE TABLE "OperationsApproval" (
    "id" UUID PRIMARY KEY,
    "revision" SERIAL NOT NULL UNIQUE,
    "eventId" UUID NOT NULL REFERENCES "Event"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "actorId" UUID NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "approvedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "invited" INTEGER NOT NULL,
    "plan" JSONB NOT NULL
);
CREATE INDEX "OperationsApproval_eventId_revision_idx" ON "OperationsApproval"("eventId", "revision");

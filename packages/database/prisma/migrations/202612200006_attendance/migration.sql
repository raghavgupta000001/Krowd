BEGIN;
CREATE TABLE "AttendanceScan" (
  id SERIAL PRIMARY KEY,
  "eventId" UUID NOT NULL REFERENCES "Event"(id) ON UPDATE CASCADE,
  "registrationId" UUID NOT NULL REFERENCES "Registration"(id) ON UPDATE CASCADE,
  "actorId" UUID NOT NULL REFERENCES "User"(id) ON UPDATE CASCADE,
  direction "AttendanceStatus" NOT NULL CHECK (direction IN ('IN','OUT')),
  source TEXT NOT NULL CHECK (source IN ('LEGACY','PASS','ACCOUNT','MANUAL')),
  "requestId" UUID,
  "scannedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- Preserve genuine scan times from the existing audit trail, including repeat visits.
INSERT INTO "AttendanceScan" ("eventId","registrationId","actorId",direction,source,"scannedAt")
SELECT r."eventId", r.id, a."actorId", split_part(a.action,'.',2)::"AttendanceStatus",
       'LEGACY', a."createdAt" AT TIME ZONE 'UTC'
FROM "AuditLog" a
JOIN "Registration" r ON a.target = r."eventId"::text || '/' || r."userId"::text
WHERE a.action IN ('scan.IN','scan.OUT')
ORDER BY a."createdAt",a.id;
CREATE UNIQUE INDEX "AttendanceScan_actorId_requestId_key" ON "AttendanceScan" ("actorId","requestId");
CREATE INDEX "AttendanceScan_eventId_id_idx" ON "AttendanceScan" ("eventId",id);
CREATE INDEX "AttendanceScan_registrationId_id_idx" ON "AttendanceScan" ("registrationId",id);
COMMIT;

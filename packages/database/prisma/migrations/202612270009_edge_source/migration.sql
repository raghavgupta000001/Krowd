ALTER TABLE "AttendanceScan"
  DROP CONSTRAINT "AttendanceScan_source_check",
  ADD CONSTRAINT "AttendanceScan_source_check"
    CHECK (source IN ('LEGACY','PASS','ACCOUNT','MANUAL','EDGE'));

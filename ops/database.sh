#!/bin/sh
# Local Compose recovery. Never restore over "eigen" or touch another process's test schemas.
set -eu
umask 077
db() {
  docker compose exec -T db "$@"
}

case "${1:-}" in
  backup)
    # Read Compose interpolation so a cutover recorded in .env also changes backups.
    source_db=$(docker compose config --format json | node -e '
      const url = JSON.parse(require("node:fs").readFileSync(0)).services.api.environment.DATABASE_URL
      const database = new URL(url).pathname.slice(1)
      if (!/^[a-z][a-z0-9_]{0,62}$/.test(database)) process.exit(1)
      console.log(database)
    ')
    mkdir -p backups
    dir=$(mktemp -d "backups/$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")
    db pg_dump -U eigen -d "$source_db" -Fc --schema=public > "$dir/partial"
    db pg_restore --list < "$dir/partial" > /dev/null
    mv "$dir/partial" "$dir/eigen.dump"
    (cd "$dir" && sha256sum eigen.dump > SHA256SUMS)
    echo "$dir"
    exit
    ;;
  verify|restore)
    dir=${2:?Provide the backup directory}
    (cd "$dir" && test "$(sha256sum eigen.dump)" = "$(cat SHA256SUMS)") || {
      echo "Backup is incomplete or damaged" >&2
      exit 1
    }
    ;;
  *)
    echo "Usage: $0 backup | verify DIR | restore DIR" >&2
    exit 2
    ;;
esac

target=eigen_recovery_$(node -p "crypto.randomUUID().replaceAll('-', '')")
db createdb -U eigen -T template0 "$target"
# Install the cleanup trap only after creating a brand new database.
cleanup() {
  db dropdb -U eigen "$target"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
# The schema-scoped dump creates public. Remove the empty template copy first.
db psql -qX -v ON_ERROR_STOP=1 -U eigen -d "$target" -c "DROP SCHEMA public"
db pg_restore -U eigen -d "$target" --single-transaction --no-owner --no-privileges < "$dir/eigen.dump"
db psql -qX -v ON_ERROR_STOP=1 -U eigen -d "$target" >&2 <<'SQL'
BEGIN;
-- A restored session might have been revoked since the backup.
DELETE FROM "Session";
UPDATE "LiveChange" SET pending = true;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL)
  THEN RAISE EXCEPTION 'Unfinished migration'; END IF;
  IF EXISTS (
    SELECT e.id FROM "Event" e JOIN "Booking" b ON b."eventId" = e.id AND b.confirmed
    JOIN "Registration" r ON r."bookingId" = b.id GROUP BY e.id HAVING count(*) > e.capacity
  ) THEN RAISE EXCEPTION 'Event exceeds capacity'; END IF;
  IF EXISTS (
    SELECT 1 FROM "AttendanceScan" s JOIN "Registration" r ON r.id = s."registrationId"
    WHERE s."eventId" <> r."eventId"
  ) THEN RAISE EXCEPTION 'Scan belongs to a different event'; END IF;
END $$;
SELECT (SELECT count(*) FROM "Event") AS events,
       (SELECT count(*) FROM "Registration") AS registrations,
       (SELECT count(*) FROM "AttendanceScan") AS scans;
COMMIT;
SQL
if [ "$1" = restore ]; then
  trap - EXIT
  echo "$target"
else
  echo "Restore verified. Removing the temporary database."
fi

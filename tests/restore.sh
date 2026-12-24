#!/bin/sh
set -eu
db() {
  docker compose exec -T db "$@"
}
source_db=drill_$(node -p "crypto.randomUUID().replaceAll('-', '')")
db createdb -U krowd "$source_db"
cleanup() {
  db dropdb -U krowd "$source_db"
  case "${restored:-}" in krowd_recovery_*) db dropdb -U krowd "$restored" ;; esac
  case "${dir:-}" in backups/*-??????)
    rm -f "$dir/krowd.dump" "$dir/SHA256SUMS"
    rmdir "$dir"
  esac
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
(
  cd packages/database
  DATABASE_URL="postgresql://krowd:krowd_dev@127.0.0.1:55432/$source_db" ./node_modules/.bin/prisma migrate deploy >/dev/null
)
db psql -qX -v ON_ERROR_STOP=1 -U krowd -d "$source_db" < tests/demo.sql
db psql -qX -v ON_ERROR_STOP=1 -U krowd -d "$source_db" <<'SQL'
INSERT INTO "User" (id, "googleSub", email, name, "qrCodeIdentifier")
VALUES (gen_random_uuid(), 'test', 'student@example.test', 'Student', gen_random_uuid());
INSERT INTO "Session" (id, "userId", "expiresAt") SELECT gen_random_uuid(),id,now()+interval '1 day' FROM "User";
INSERT INTO "Booking" ("eventId",confirmed) SELECT id,true FROM "Event" LIMIT 1;
INSERT INTO "Registration" (id,"eventId","userId",status,"passId","bookingId")
SELECT gen_random_uuid(),b."eventId",u.id,'IN',gen_random_uuid(),b.id FROM "User" u CROSS JOIN "Booking" b;
INSERT INTO "AttendanceScan" ("eventId","registrationId","actorId",direction,source)
SELECT "eventId",id,"userId",'IN','PASS' FROM "Registration";
INSERT INTO "LiveChange" ("eventId",pending) SELECT "eventId",false FROM "Booking";
SQL
dir=$(KROWD_DATABASE="$source_db" ./ops/database.sh backup)
restored=$(./ops/database.sh restore "$dir")
check() {
  db psql -qXAt -v ON_ERROR_STOP=1 -U krowd -d "$1" -c '
    SELECT (SELECT count(*) FROM "Session"), (SELECT count(*) FROM "LiveChange" WHERE pending),
      (SELECT count(*) FROM "Registration" r JOIN "AttendanceScan" s ON s."registrationId"=r.id AND r.status=s.direction)'
}
test "$(check "$source_db")" = '1|0|1'
test "$(check "$restored")" = '0|1|1'
printf 'damaged' >> "$dir/krowd.dump"
if ./ops/database.sh verify "$dir" 2>/dev/null; then
  echo "Damaged backup was accepted" >&2
  exit 1
fi
echo "Verified attendance, revoked sessions, replay flags, source isolation and checksum rejection."

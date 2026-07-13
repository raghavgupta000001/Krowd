-- Synthetic campuses for the local Compose database only. No accounts or permissions.
BEGIN;
DO $$
DECLARE
  campus uuid;
  host uuid;
  demo record;
BEGIN
  FOR demo IN SELECT * FROM (VALUES
    ('demo-kota', 'IIIT Kota (demo)', '#2563eb', 'Coding Club', 'Code Sprint', 'Computer lab'),
    ('demo-lakeside', 'Lakeside College (demo)', '#047857', 'Quiz Society', 'Campus Quiz', 'Auditorium')
  ) AS examples(slug, name, color, club, event, venue) LOOP
    INSERT INTO "Organization" (id, slug, name, color)
      VALUES (gen_random_uuid(), demo.slug, demo.name, demo.color)
      ON CONFLICT (slug) DO NOTHING RETURNING id INTO campus;
    IF campus IS NULL THEN CONTINUE; END IF;
    INSERT INTO "Club" (id, name, "organizationId")
      VALUES (gen_random_uuid(), demo.club, campus) RETURNING id INTO host;
    INSERT INTO "Event" (id, title, "clubId", "startsAt", "endsAt", location, published)
      VALUES (gen_random_uuid(), demo.event, host, now()+interval '7 days', now()+interval '7 days 2 hours', demo.venue, true);
  END LOOP;
END $$;
COMMIT;

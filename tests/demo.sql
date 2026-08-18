-- Synthetic campuses only. Leave edited events and non-demo organizations alone.
BEGIN;
DO $$
DECLARE
  campus uuid;
  host uuid;
  demo record;
  start_time timestamptz;
BEGIN
  FOR demo IN SELECT * FROM (VALUES
    ('kota','IIIT Kota','#2563eb','Coding Club','Code Sprint','Computer lab','Tech',1,10,'Race through six programming challenges in ninety minutes. Bring a laptop and your preferred language. A live walkthrough follows the final round.'),
    ('kota','IIIT Kota','#2563eb','Coding Club','Relay Hackathon','Innovation lab','Tech',4,14,'Pair up with a teammate and build a working prototype in two hours. One pair gets a table. Other pairs can join the waitlist.'),
    ('kota','IIIT Kota','#2563eb','Coding Club','Portfolio Review','Room B','Tech',5,14,'Bring your latest project for a one-on-one review. One seat is available.'),
    ('lakeside','Lakeside College','#047857','Quiz Society','Campus Quiz','Auditorium','Quiz',6,16,'Test your knowledge of science, cinema and campus life. Three rounds lead to a buzzer finale.'),
    ('kota','IIIT Kota','#2563eb','Music Society','Amplified','Open Air Theatre','Music',5,19,'An open-air night of indie rock, guitar solos and original tracks. Three campus bands take the stage at sunset. Gates open at 6 PM.'),
    ('kota','IIIT Kota','#2563eb','Dance Crew','Rhythm Unbound','Main auditorium','Dance',2,18,'An evening of solo and group performances that bring contemporary choreography and classical dance together.'),
    ('lakeside','Lakeside College','#047857','Sports Council','Hoop Hustle','Basketball court','Sports',3,16,'Watch three-on-three basketball on the outdoor courts. Register for a courtside spot and cheer for your college.'),
    ('kota','IIIT Kota','#2563eb','Design Society','Block Print Lab','Studio 4','Art',7,11,'Learn to carve a repeat pattern and hand-print a cotton tote. All materials are provided.'),
    ('lakeside','Lakeside College','#047857','Gaming Club','After Hours Arcade','Media lab','Gaming',8,17,'Try student-made games and meet the developers. Test a prototype and help decide the audience favourite.')
  ) AS examples(slug, name, color, club, event, venue, category, days, hour_of_day, description) LOOP
    INSERT INTO "Organization" (id,slug,name,color)
      VALUES (gen_random_uuid(),'demo-'||demo.slug,demo.name||' (demo)',demo.color)
      ON CONFLICT (slug) DO NOTHING;
    SELECT id INTO campus FROM "Organization"
      WHERE slug='demo-'||demo.slug AND name=demo.name||' (demo)';
    IF campus IS NULL THEN CONTINUE; END IF;
    INSERT INTO "Club" (id,name,"organizationId") VALUES (gen_random_uuid(),demo.club,campus)
      ON CONFLICT ("organizationId",name) DO NOTHING;
    SELECT id INTO host FROM "Club" WHERE "organizationId"=campus AND name=demo.club;
    start_time := (date_trunc('day',now() AT TIME ZONE 'Asia/Kolkata') + make_interval(days=>demo.days,hours=>demo.hour_of_day)) AT TIME ZONE 'Asia/Kolkata';
    IF NOT EXISTS (SELECT 1 FROM "Event" WHERE "clubId"=host AND title=demo.event) THEN
      INSERT INTO "Event" (id,title,"clubId","startsAt","endsAt",location,published,category,description,capacity,"minTeamSize","maxTeamSize")
      VALUES (gen_random_uuid(),demo.event,host,start_time,start_time+interval '2 hours',demo.venue,true,demo.category,demo.description,
        CASE demo.event WHEN 'Relay Hackathon' THEN 2 WHEN 'Portfolio Review' THEN 1 END,
        CASE WHEN demo.event='Relay Hackathon' THEN 2 ELSE 1 END,
        CASE WHEN demo.event='Relay Hackathon' THEN 2 ELSE 1 END);
    ELSE
      UPDATE "Event" SET category=demo.category,description=demo.description
      WHERE "clubId"=host AND title=demo.event AND description='' AND category='Other';
    END IF;
  END LOOP;
END $$;
COMMIT;

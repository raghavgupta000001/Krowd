const { test } = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const request = require('supertest')
const { PrismaClient } = require('@krowd/database')
const { createApp } = require('../dist/app')
const { readConfig } = require('../dist/config')

test(
  'college permissions, invites and revocation with PostgreSQL',
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    const url = new URL(process.env.TEST_DATABASE_URL)
    const schema = 'test_' + randomUUID().replaceAll('-', '')
    url.searchParams.set('schema', schema)
    const config = readConfig({ DATABASE_URL: url.href, SUPER_ADMIN_SUB: 'owner' })
    const db = new PrismaClient({ datasourceUrl: url.href })
    t.after(async () => {
      await db.$executeRawUnsafe('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE')
      await db.$disconnect()
    })
    execFileSync('./node_modules/.bin/prisma', ['migrate', 'deploy'], {
      cwd: path.resolve(__dirname, '../../../packages/database'),
      env: { ...process.env, DATABASE_URL: url.href },
    })
    const google = {
      async verifyIdToken({ idToken, audience }) {
        assert.equal(audience, config.GOOGLE_CLIENT_ID)
        if (idToken === 'invalid') throw Error()
        return {
          getPayload: () => ({
            sub: idToken,
            email: idToken + '@example.org',
            email_verified: idToken !== 'unverified',
          }),
        }
      },
    }
    const app = await createApp(db, config, google, true)
    await app.init()
    t.after(() => app.close())
    const server = app.getHttpServer()
    const agent = () => request.agent(server).set('X-Krowd', 'web')
    const login = async (googleToken) => {
      const client = agent()
      const response = await client.post('/api/v2/auth/google').send({ googleToken }).expect(200)
      assert.ok(response.headers['set-cookie'].every((c) => c.includes('HttpOnly')))
      assert.equal(response.body.token, undefined)
      return client
    }
    const v = '/api/v2'
    const org = v + '/organizations'
    await request(server)
      .post(v + '/auth/google')
      .send({ googleToken: 'owner' })
      .expect(403)
    await agent()
      .get(v + '/me')
      .expect(401)
    for (const googleToken of ['invalid', 'unverified'])
      await agent()
        .post(v + '/auth/google')
        .send({ googleToken })
        .expect(401)
    const owner = await login('owner'),
      admin = await login('admin'),
      visitor = await login('guest'),
      staff = await login('staff')
    const adminId = (await admin.get(v + '/me').expect(200)).body.id
    await admin
      .patch(v + '/me')
      .send({ name: 'A', superAdmin: true })
      .expect(400)
    await visitor
      .patch(v + '/me')
      .send({ name: 'Guest', affiliation: 'Another college' })
      .expect(200)
    const create = async (slug) =>
      (await owner.post(org).send({ name: slug, slug, color: '#223344' }).expect(201)).body.id
    const a = await create('alpha'),
      b = await create('beta')
    await admin.post(org).send({}).expect(403)
    const invite = async (by, email, role, scopeId = a) =>
      (
        await by
          .post(org + '/' + a + '/invitations')
          .send({ email: email + '@example.org', role, scopeId })
          .expect(201)
      ).body.id
    const accept = (client, id) => client.post(v + '/invitations/' + id + '/accept')
    const grant = await invite(owner, 'admin', 'ORG_ADMIN')
    await accept(visitor, grant).expect(404)
    await accept(admin, grant).expect(201)
    await accept(admin, grant).expect(404)
    await admin.get(org + '/' + b + '/management').expect(403)
    await admin
      .patch(org + '/' + b)
      .send({ name: 'Reset', color: '#101010' })
      .expect(403)
    await admin.get(org + '/' + a + '/management').expect(200)
    await t.test('only the platform owner can inspect service counters', async () => {
      await agent()
        .get(v + '/operations')
        .expect(401)
      await admin.get(v + '/operations').expect(403)
      await visitor.get(v + '/operations').expect(403)
      const { body, headers } = await owner.get(v + '/operations').expect(200)
      assert.equal(headers['cache-control'], 'no-store')
      assert.equal(body.history.length, 5)
      assert.ok(body.history.some((m) => m.requests > 0))
      assert.equal(body.feed.enabled, false)
      assert.equal(body.pending, 0)
      assert.equal(body.oldestSeconds, 0)
      assert.ok(!JSON.stringify(body).includes('@example.org'))
    })
    const club = async (client, id) =>
      (
        await client
          .post(org + '/' + id + '/clubs')
          .send({ name: 'Coding' })
          .expect(201)
      ).body.id
    const ca = await club(admin, a),
      cb = await club(owner, b)
    await admin
      .post(org + '/' + a + '/invitations')
      .send({ email: 'staff@example.org', role: 'CLUB_ADMIN', scopeId: cb })
      .expect(404)
    await accept(staff, await invite(admin, 'staff', 'CLUB_ADMIN', ca)).expect(201)
    await staff.get(org + '/' + b + '/management').expect(403)
    const details = {
      title: 'Coding jam',
      location: 'Lab',
      startsAt: new Date(Date.now() + 60000),
      endsAt: new Date(Date.now() + 3600000),
    }
    await staff
      .post(v + '/clubs/' + cb + '/events')
      .send(details)
      .expect(403)
    const event = (
      await staff
        .post(v + '/clubs/' + ca + '/events')
        .send(details)
        .expect(201)
    ).body.id
    await t.test('planning reads the host calendar without saving or publishing', async () => {
      const route = v + '/clubs/' + ca + '/plan'
      const brief = {
        brief: 'A group sketch workshop',
        location: 'lab',
        startsAt: details.startsAt,
        minutes: 30,
        capacity: 31,
        teamSize: 3,
        useModel: true,
      }
      await agent().post(route).send(brief).expect(401)
      await visitor.post(route).send(brief).expect(403)
      await staff
        .post(v + '/clubs/' + cb + '/plan')
        .send(brief)
        .expect(403)
      for (const invalid of [
        { capacity: 2 },
        { startsAt: new Date(0) },
        { published: true },
        { minutes: 0 },
      ])
        await staff
          .post(route)
          .send({ ...brief, ...invalid })
          .expect(400)
      const before = await db.event.count()
      const { body } = await staff.post(route).send(brief).expect(200)
      assert.equal(body.writer, 'fallback')
      assert.deepEqual(body.venue, { status: 'overlap', alternative: details.endsAt.toISOString() })
      assert.equal(body.draft.published, undefined)
      assert.equal(body.draft.minTeamSize, 3)
      assert.ok(body.checklist.some((item) => item.includes('10 teams')))
      assert.equal(await db.event.count(), before)
      const other = await db.club.create({ data: { name: 'Other club', organizationId: a } })
      const hidden = await db.event.create({
        data: {
          ...details,
          title: 'Hidden draft',
          clubId: other.id,
          location: 'Hall',
          published: false,
        },
      })
      try {
        const check = async () =>
          (
            await staff
              .post(route)
              .send({ ...brief, location: 'Hall' })
              .expect(200)
          ).body.venue
        assert.equal((await check()).status, 'clear')
        await db.event.update({ where: { id: hidden.id }, data: { published: true } })
        assert.equal((await check()).status, 'overlap')
        await db.event.update({ where: { id: hidden.id }, data: { clubId: cb } })
        assert.equal((await check()).status, 'clear')
        await db.event.update({ where: { id: hidden.id }, data: { clubId: ca, published: false } })
        assert.equal((await check()).status, 'overlap')
      } finally {
        await db.event.delete({ where: { id: hidden.id } })
        await db.club.delete({ where: { id: other.id } })
      }
    })
    await accept(
      visitor,
      (
        await owner
          .post(org + '/' + b + '/invitations')
          .send({ email: 'guest@example.org', role: 'PARTICIPANT', scopeId: b })
          .expect(201)
      ).body.id,
    ).expect(201)
    await visitor.post(v + '/events/' + event + '/join').expect(201)
    await visitor.post(v + '/events/' + event + '/join').expect(409)
    const roster = '/api/v1/events/' + event
    await visitor.get(roster + '/attendees').expect(403)
    const volunteer = await login('volunteer')
    await accept(volunteer, await invite(staff, 'volunteer', 'VOLUNTEER', event)).expect(201)
    await volunteer
      .patch(v + '/events/' + event)
      .send(details)
      .expect(403)
    const organizer = await login('organizer')
    await accept(organizer, await invite(staff, 'organizer', 'ORGANIZER', event)).expect(201)
    await organizer
      .patch(v + '/events/' + event)
      .send(details)
      .expect(200)
    await organizer.get(org + '/' + a + '/management').expect(403)
    const mobile = await request(server)
      .post('/api/v1/users/login/google')
      .send({ googleToken: 'guest' })
      .expect(200)
    const { token, user } = mobile.body.data
    await request(server)
      .get(v + '/me')
      .set('Authorization', 'Bearer ' + token)
      .expect(200)
    const scan = () =>
      volunteer
        .post(roster + '/scan')
        .send({ qrCodeIdentifier: user.qrCodeIdentifier, scanType: 'IN' })
    assert.deepEqual((await Promise.all([scan(), scan()])).map((r) => r.status).sort(), [200, 400])
    const list = await volunteer.get(roster + '/attendees').expect(200)
    assert.equal(list.body.data.data[0].user.name, 'Guest')
    await t.test('public discovery, private drafts and registration windows', async (subtest) => {
      const catalog = v + '/catalog'
      const createPath = v + '/clubs/' + ca + '/events'
      const poster = await require('sharp')({
        create: { width: 64, height: 36, channels: 3, background: 'blue' },
      })
        .png()
        .toBuffer()
      const body = {
        ...details,
        title: 'Invitation only rehearsal',
        category: 'Music',
        description: 'Studio test',
        published: false,
        opensAt: new Date(Date.now() + 180000),
      }
      await staff
        .post(createPath)
        .field('event', JSON.stringify(body))
        .attach('poster', Buffer.from('not an image'), 'image.png')
        .expect(400)
      await staff
        .post(createPath)
        .send({ ...body, closesAt: details.startsAt })
        .expect(400)
      const draft = (
        await staff
          .post(createPath)
          .field('event', JSON.stringify(body))
          .attach('poster', poster, 'poster.png')
          .expect(201)
      ).body
      const url = v + '/events/' + draft.id
      const ask = async (question, extra = {}) =>
        (
          await agent()
            .post(v + '/assistant')
            .send({ question, ...extra })
            .expect(200)
        ).body
      const scoped = { eventId: draft.id }
      assert.deepEqual((await ask('Where is this event?', scoped)).sources, [])
      await agent()
        .post(v + '/assistant')
        .send({ question: 'a'.repeat(241) })
        .expect(400)
      await agent()
        .post(v + '/assistant')
        .send({ question: 'When?', url: 'bogus' })
        .expect(400)
      const browse = () =>
        request(server)
          .get(catalog)
          .query({ campus: a, club: ca, q: 'REHEARSAL', category: 'Music' })
          .expect(200)
      assert.equal((await browse()).body.total, 0)
      await request(server).get(url).expect(404)
      await request(server)
        .get(url + '/poster')
        .expect(404)
      await visitor.get(v + '/studio/' + draft.id + '/poster').expect(403)
      await staff
        .get(v + '/studio/' + draft.id + '/poster')
        .expect('Content-Type', /image\/webp/)
        .expect(200)
      await visitor.put(url + '/bookmark').expect(404)
      await visitor
        .post(url + '/transition')
        .send({ action: 'publish' })
        .expect(403)
      await staff
        .post(url + '/transition')
        .send({ action: 'publish' })
        .expect(201)
      assert.equal((await browse()).body.total, 1)
      const find = async (q, overrides = {}) =>
        (
          await request(server)
            .get(catalog)
            .query({ q, campus: a, ...overrides })
            .expect(200)
        ).body
      assert.equal((await find('concert rehear')).items[0].id, draft.id)
      assert.equal((await find('alpha rehearsal')).items[0].id, draft.id)
      assert.equal((await find('rehearsal', { campus: b })).total, 0)
      assert.equal((await find('rehearsal', { page: 2 })).items.length, 0)
      assert.equal((await find('hearsal')).items[0].id, draft.id)
      assert.equal((await find('rehearsal & !music | nowhere')).total, 0)
      await subtest.test(
        'answers cite only current public events and respect filters',
        async () => {
          const answer = await ask('Where is the rehearsal?', { campus: a })
          assert.equal(answer.mode, 'catalog')
          assert.equal(answer.sources.length, 1)
          const source = answer.sources[0]
          assert.deepEqual(Object.keys(source).sort(), [
            'campus',
            'facts',
            'id',
            'startsAt',
            'title',
          ])
          assert.equal(source.id, draft.id)
          assert.ok(source.facts[0].includes(body.location))
          assert.match(source.facts[1], /Registration opens/)
          for (const filter of [
            { campus: b },
            { category: 'Sports' },
            { until: new Date().toISOString() },
          ])
            assert.deepEqual((await ask('Show rehearsal', filter)).sources, [])
          assert.deepEqual((await ask('Attendee emails', scoped)).sources, [])
          assert.deepEqual((await ask('Show rehearsal events for pairs')).sources, [])
          assert.deepEqual((await ask('Rehearsal events open now')).sources, [])
        },
      )
      const publicView = (await request(server).get(url).expect(200)).body
      for (const field of ['registrations', 'staff', 'saves'])
        assert.equal(publicView[field], undefined)
      await request(server)
        .get(url + '/poster')
        .expect(200)
      await visitor.post(url + '/join').expect(404)
      await visitor.put(url + '/bookmark').expect(200)
      await visitor.put(url + '/bookmark').expect(200)
      assert.equal(
        (await visitor.get(v + '/me/events')).body.filter((e) => e.saves.length).length,
        1,
      )
      assert.equal((await admin.get(v + '/me/events')).body.length, 0)
      assert.equal((await visitor.get(v + '/studio')).body.events.length, 0)
      await visitor.delete(url + '/bookmark').expect(200)
      await staff
        .post(url + '/transition')
        .send({ action: 'archive' })
        .expect(409)
      await staff
        .post(url + '/transition')
        .send({ action: 'cancel' })
        .expect(201)
      await staff
        .post(url + '/transition')
        .send({ action: 'archive' })
        .expect(201)
      assert.equal((await browse()).body.total, 0)
      await visitor.post(url + '/join').expect(404)
      assert.deepEqual((await ask('Tell me about the rehearsal', scoped)).sources, [])
    })

    await require('./registration.cjs')(t, { staff, visitor, login, ca, details, user, db })

    await require('./attendance.cjs')(t, {
      event,
      visitor,
      volunteer,
      organizer,
      staff,
      db,
      ca,
      details,
      login,
    })

    await require('./forecast.cjs')(t, {
      db,
      agent,
      staff,
      admin,
      owner,
      visitor,
      volunteer,
      cb,
      a,
    })

    const pending = await invite(admin, 'guest', 'PARTICIPANT')
    await owner
      .post(org + '/' + a + '/revoke')
      .send({ scopeId: a, userId: adminId, role: 'ORG_ADMIN' })
      .expect(201)
    await admin.get(org + '/' + a + '/management').expect(403)
    await accept(visitor, pending).expect(403)
    const old = await visitor.post(v + '/auth/refresh').expect(204)
    const cookie = old.headers['set-cookie'].map((c) => c.split(';')[0]).join('; ')
    await visitor.post(v + '/auth/refresh').expect(204)
    await agent()
      .post(v + '/auth/refresh')
      .set('Cookie', cookie)
      .expect(401)
    await visitor.post(v + '/auth/logout-all').expect(204)
    await request(server)
      .get(v + '/me')
      .set('Authorization', 'Bearer ' + token)
      .expect(401)
    await agent()
      .get(v + '/me')
      .set('Cookie', cookie)
      .expect(401)
    await staff.post(v + '/auth/logout').expect(204)
    await staff.get(v + '/me').expect(401)
  },
)

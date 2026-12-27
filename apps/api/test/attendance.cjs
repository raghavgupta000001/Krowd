const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')

module.exports = async function attendance(
  t,
  { event, visitor, volunteer, organizer, staff, db, ca, details, login },
) {
  const path = '/api/v2/events/' + event
  const desk = path + '/attendance'
  const pass = (await visitor.get(path + '/registration').expect(200)).body.passId
  const read = async (client, query = '') => (await client.get(desk + query).expect(200)).body
  const entry = (await read(volunteer)).rows[0]
  const manual = (client, scanType) =>
    client.post(desk + '/manual').send({ registrationId: entry.id, scanType })
  await t.test('volunteers can scan assigned events but cannot export or override', async () => {
    await visitor.get(desk).expect(403)
    await visitor.get(desk + '/export').expect(403)
    await visitor
      .post(path + '/scan')
      .send({ qrCodeIdentifier: pass, scanType: 'OUT' })
      .expect(403)
    const list = await read(volunteer)
    assert.equal(list.canManage, false)
    assert.equal(list.recent[0].operator, undefined)
    assert.equal(list.recent[0].source, 'ACCOUNT')
    assert.equal(list.counts.IN, 1)
    assert.equal(JSON.stringify(list).includes(pass), false)
    assert.equal(
      (await volunteer.get('/api/v1/events/' + event + '/attendees')).body.data.canExport,
      false,
    )
    await volunteer.get(desk + '/export').expect(403)
    await manual(volunteer, 'OUT').expect(403)
    assert.ok((await read(organizer)).canManage)
    const other = await staff
      .post('/api/v2/clubs/' + ca + '/events')
      .send(details)
      .expect(201)
    await volunteer.get('/api/v2/events/' + other.body.id + '/attendance').expect(403)
    await staff
      .post('/api/v2/events/' + other.body.id + '/attendance/manual')
      .send({ registrationId: entry.id, scanType: 'IN' })
      .expect(403)
  })
  await t.test(
    'scan retries and re-entry preserve the visit history and current headcount',
    async () => {
      const key = randomUUID()
      const scan = (scanType) =>
        volunteer
          .post(path + '/scan')
          .set('Idempotency-Key', key)
          .send({ qrCodeIdentifier: pass, scanType })
      const [a, b] = await Promise.all([scan('OUT').expect(200), scan('OUT').expect(200)])
      assert.deepEqual(a.body, b.body)
      await scan('IN').expect(409)
      await manual(organizer, 'OUT').expect(400)
      await manual(organizer, 'IN').expect(200)
      await scan('OUT').expect(200)
      const report = await read(staff, '?q=guest&status=IN')
      assert.equal(report.total, 1)
      assert.equal(report.rows[0].status, 'IN')
      assert.equal(report.recent[0].source, 'MANUAL')
      assert.ok(report.recent[0].operator)
      assert.deepEqual(
        report.recent.map((r) => r.direction),
        ['IN', 'OUT', 'IN'],
      )
      assert.equal((await read(staff, '?status=OUT')).total, 0)
      await staff.get(desk + '?page=0').expect(400)
      assert.equal(await db.attendanceScan.count({ where: { eventId: event } }), 3)
      const csv = await organizer
        .get(desk + '/export')
        .expect('Content-Type', /text\/csv/)
        .expect(200)
      assert.match(csv.text, /"Guest","",IN,2,/)
      assert.ok(!csv.text.includes(pass))
    },
  )
  await t.test(
    'the attendance report excludes waitlisted students and escapes spreadsheet cells',
    async () => {
      const student = await login('csv')
      await student
        .patch('/api/v2/me')
        .send({ name: '=SUM(2,3) "Test"', affiliation: null })
        .expect(200)
      const id = (
        await staff
          .post('/api/v2/clubs/' + ca + '/events')
          .send({ ...details, capacity: 1 })
          .expect(201)
      ).body.id
      const url = '/api/v2/events/' + id
      await student.post(url + '/join').expect(201)
      await visitor.post(url + '/join').expect(201)
      const { body } = await staff.get(url + '/attendance').expect(200)
      assert.equal(body.total, 1)
      assert.equal(body.counts.REGISTERED, 1)
      const csv = await staff.get(url + '/attendance/export').expect(200)
      assert.ok(csv.text.includes('"\'=SUM(2,3) ""Test"""'))
      assert.ok(!csv.text.includes('Guest'))
      await staff
        .post(url + '/transition')
        .send({ action: 'cancel' })
        .expect(201)
      await staff
        .post(url + '/attendance/manual')
        .send({ registrationId: body.rows[0].id, scanType: 'IN' })
        .expect(409)
    },
  )
  await t.test(
    'offline receipts replay once, reject stale scans and scope gate totals',
    async () => {
      const { body: created } = await staff
        .post('/api/v2/clubs/' + ca + '/events')
        .send(details)
        .expect(201)
      const id = created.id
      const url = '/api/v2/events/' + id
      const edge = '/api/v1/events/' + id + '/edge'
      await visitor.post(url + '/join').expect(201)
      const { body: booking } = await visitor.get(url + '/registration').expect(200)
      await visitor.get(edge).expect(403)
      const { body: snapshot } = await staff.get(edge).expect(200)
      assert.equal(JSON.stringify(snapshot).includes(booking.passId), false)
      const { issued, until, permit } = snapshot
      const command = {
        issued,
        until,
        permit,
        code: booking.signedPass,
        deviceId: randomUUID(),
        gate: 'West',
        requestId: randomUUID(),
        direction: 'IN',
        version: 0,
        parent: null,
        capturedAt: new Date().toISOString(),
      }
      const send = (extra = {}) => staff.post(edge).send({ ...command, ...extra })
      await send({ code: command.code.replace(booking.passId, randomUUID()) }).expect(400)
      await send({ until: until + 1 }).expect(400)
      await send().expect(200, { result: 'ACCEPTED' })
      await send().expect(200, { result: 'ACCEPTED' })
      await send({ gate: 'Other' }).expect(409)
      await send({ requestId: randomUUID(), deviceId: randomUUID() }).expect(200, {
        result: 'CONFLICT',
      })
      const { body } = await staff.get(url + '/attendance').expect(200)
      assert.deepEqual(body.gates, [{ gate: 'West', entries: 1, exits: 0, rejected: 1 }])
      assert.equal(body.recent.length, 1)
      assert.equal(body.recent[0].source, 'EDGE')
      assert.equal((await read(volunteer)).gates, undefined)
      await staff
        .post(url + '/scan')
        .send({ qrCodeIdentifier: booking.signedPass, scanType: 'OUT' })
        .expect(200)
    },
  )
}

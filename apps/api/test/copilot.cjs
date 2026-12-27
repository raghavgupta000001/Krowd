const assert = require('node:assert/strict')

module.exports = async (
  t,
  { db, agent, admin, owner, visitor, volunteer, upcoming, outside, sample },
) => {
  await t.test(
    'Copilot rechecks scope, schedule, duties and approval before inviting',
    async () => {
      const id = upcoming.id
      const url = '/api/v2/events/' + id + '/copilot'
      const review = {
        gates: 2,
        perVolunteer: 8,
        useModel: true,
        question: 'What if a gate closes?',
        emails: [
          'Guest@example.org',
          'guest@example.org',
          'volunteer@example.org',
          'admin@example.org',
        ],
      }
      const userId = (await volunteer.get('/api/v2/me')).body.id
      await db.assignment.create({ data: { eventId: id, userId, role: 'VOLUNTEER' } })
      await agent().post(url).send(review).expect(401)
      for (const client of [visitor, volunteer]) {
        await client.get(url).expect(403)
        await client.post(url).send(review).expect(403)
      }
      await admin.post(url.replace(id, outside.id)).send(review).expect(403)
      for (const change of [
        { role: 'ORGANIZER' },
        { gates: 0 },
        { emails: ['bad'] },
        { emails: Array(51).fill('a@example.org') },
      ])
        await admin
          .post(url)
          .send({ ...review, ...change })
          .expect(400)
      const prepare = async () => (await admin.post(url).send(review).expect(200)).body
      const approve = (approval, client = admin) => client.post(url + '/approve').send({ approval })
      const first = await prepare()
      assert.equal(first.plan.source, 'fallback')
      assert.equal(first.plan.scenario, 'gateClosure')
      assert.equal(first.plan.venue.status, 'clear')
      assert.equal(first.plan.waiting, 1)
      assert.equal(first.plan.forecast.prediction.expected, 16)
      assert.equal(first.plan.required, 3)
      assert.equal(first.plan.shortage, 2)
      assert.equal(first.plan.duties[0].gate, 1)
      assert.deepEqual(first.recipients, ['guest@example.org'])
      assert.equal((await admin.get(url)).body.latest, null)
      await approve(first.approval, owner).expect(409)
      await approve('invalid').expect(409)
      await admin
        .post(url + '/approve')
        .send({ approval: first.approval, emails: [] })
        .expect(400)
      const clash = await sample(10, 'Tech', 0)
      await approve(first.approval).expect(409)
      assert.equal(await db.invitation.count({ where: { scopeId: id } }), 0)
      const next = await prepare()
      assert.equal(next.plan.venue.status, 'overlap')
      assert.equal(next.plan.venue.alternative, clash.endsAt.toISOString())
      const rival = await prepare()
      const saved = (await approve(next.approval).expect(200)).body
      const desk = url.replace('/copilot', '/attendance')
      const duty = (await volunteer.get(desk).expect(200)).body
      assert.equal(duty.assignedGate, 1)
      assert.equal(duty.plan, undefined)
      assert.equal((await admin.get(desk).expect(200)).body.assignedGate, undefined)
      assert.equal(saved.invited, 1)
      assert.equal(JSON.stringify(saved).includes('guest@example.org'), false)
      assert.deepEqual((await approve(next.approval).expect(200)).body, saved)
      assert.deepEqual((await admin.get(url)).body.latest, saved)
      await approve(rival.approval).expect(409)
      assert.equal(
        await db.auditLog.count({
          where: { action: 'copilot.approved', target: id + '/' + saved.id },
        }),
        1,
      )
      const invites = await db.invitation.findMany({ where: { scopeId: id } })
      assert.equal(invites.length, 1)
      assert.equal(invites[0].role, 'VOLUNTEER')
      assert.equal(await db.assignment.count({ where: { eventId: id } }), 1)
      const pending = await prepare()
      assert.deepEqual(pending.recipients, [])
      await visitor.post('/api/v2/invitations/' + invites[0].id + '/accept').expect(201)
      await approve(pending.approval).expect(409)
      assert.equal((await prepare()).plan.duties.length, 2)
      await db.event.update({ where: { id }, data: { location: 'Room changed' } })
      assert.equal((await volunteer.get(desk).expect(200)).body.assignedGate, undefined)
      assert.equal(await db.operationsApproval.count({ where: { eventId: id } }), 1)
    },
  )
}

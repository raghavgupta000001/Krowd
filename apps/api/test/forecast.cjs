const assert = require('node:assert/strict')
const fixture = require('../../../tests/turnout-fixture.cjs')

module.exports = async (t, { db, agent, staff, admin, owner, visitor, volunteer, cb, a }) => {
  await t.test(
    'forecast counts confirmed arrivals in one club and withholds sparse estimates',
    async (t) => {
      const club = await db.club.create({ data: { name: 'Forecast club', organizationId: a } })
      const { upcoming, populate, sample } = await fixture(db, club.id)
      const route = (id) => '/api/v2/events/' + id + '/forecast'
      const url = route(upcoming.id)
      await agent().get(url).expect(401)
      for (const client of [visitor, staff, volunteer]) await client.get(url).expect(403)
      const first = (await admin.get(url).expect(200)).body
      assert.equal(first.prediction, null)
      assert.equal(first.confirmed, 20)
      assert.equal(first.history, 0)
      await populate()
      const outside = await sample(11, 'Tech', 0, { clubId: cb })
      await admin.get(route(outside.id)).expect(403)
      await sample(-14, 'Tech', 20, { clubId: cb })
      await sample(-15, 'Tech', 20, { cancelledAt: new Date() })
      await sample(-16, 'Tech', 20, { published: false })
      const past = await sample(-17, 'Tech', 0)
      await admin.get(route(past.id)).expect(404)
      const { body } = await owner.get(url).expect(200)
      assert.equal(body.history, 12)
      assert.equal(body.prediction.method, 'neighbors')
      assert.equal(body.prediction.expected, 16)
      assert.equal(body.prediction.evaluation.count, 7)
      await require('./copilot.cjs')(t, {
        db,
        agent,
        admin,
        owner,
        visitor,
        volunteer,
        upcoming,
        outside,
        sample,
      })
      assert.ok(!JSON.stringify(body).includes('example.test'))
      await db.registration.updateMany({
        where: { eventId: upcoming.id, booking: { confirmed: true } },
        data: { status: 'OUT' },
      })
      const checked = (await admin.get(url).expect(200)).body
      assert.equal(checked.arrived, 20)
      assert.equal(checked.prediction.expected, 20)
      await db.registration.updateMany({
        where: {
          event: { clubId: club.id, endsAt: { lt: new Date() } },
          booking: { confirmed: true },
        },
        data: { status: 'OUT' },
      })
      const uniform = (await admin.get(url).expect(200)).body
      assert.equal(uniform.prediction.method, 'average')
      await db.event.update({ where: { id: upcoming.id }, data: { cancelledAt: new Date() } })
      await admin.get(url).expect(404)
    },
  )
}

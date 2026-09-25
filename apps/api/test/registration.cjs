const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')

module.exports = async function registrations(t, { staff, visitor, login, ca, details, user, db }) {
  const club = '/api/v2/clubs/' + ca + '/events'
  const create = async (rules) =>
    (
      await staff
        .post(club)
        .send({ ...details, ...rules })
        .expect(201)
    ).body.id
  const root = (id) => '/api/v2/events/' + id
  const mobile = (id) => '/api/v1/events/' + id
  const state = async (client, id) =>
    (await client.get(root(id) + '/registration').expect(200)).body
  const attendees = async (id) => (await staff.get(mobile(id) + '/attendees').expect(200)).body.data
  const scan = (id, qrCodeIdentifier, scanType = 'IN') =>
    staff.post(mobile(id) + '/scan').send({ qrCodeIdentifier, scanType })
  const accounts = async (prefix, n) =>
    Promise.all(Array.from({ length: n }, (_, i) => login(prefix + i)))
  const edit = (id, changes) => staff.patch(root(id)).send({ ...details, ...changes })
  await t.test('concurrent last seat, strict queue order and replayed cancellation', async () => {
    const id = await create({ capacity: 1 })
    const group = await accounts('seat', 12)
    const path = root(id)
    const join = (client) => client.post(path + '/join')
    const replies = await Promise.all(group.map((c) => join(c).expect(201)))
    assert.equal(replies.filter((r) => r.body.state === 'CONFIRMED').length, 1)
    const results = await Promise.all(group.map((c) => state(c, id)))
    const index = results.findIndex((r) => r.passId)
    const winner = group[index],
      first = group[results.findIndex((r) => r.queuePosition === 1)]
    const queue = results.filter((r) => !r.passId).map((r) => r.queuePosition)
    assert.deepEqual(
      queue.sort((a, b) => a - b),
      Array.from({ length: 11 }, (_, i) => i + 1),
    )
    assert.equal((await attendees(id)).data.length, 1)
    await join(visitor).expect(201)
    await scan(id, user.qrCodeIdentifier).expect(403)
    const key = randomUUID()
    const cancel = () =>
      winner
        .delete(path + '/registration')
        .set('Idempotency-Key', key)
        .expect(200)
    await Promise.all([cancel(), cancel()])
    assert.equal((await state(first, id)).state, 'CONFIRMED')
    assert.equal((await state(visitor, id)).queuePosition, 11)
    await scan(id, results[index].passId).expect(404)
    await join(winner).set('Idempotency-Key', key).expect(409)
    await join(winner).set('Idempotency-Key', 'bad').expect(400)
    await edit(id, { capacity: 12 }).expect(200)
    assert.equal((await attendees(id)).data.length, 12)
    await edit(id, { capacity: 11 }).expect(409)
    const pass = (await state(visitor, id)).passId
    assert.ok(pass)
    await scan(id, pass).expect(200)
    await scan(id, pass).expect(400)
    await scan(id, pass, 'OUT').expect(200)
    await visitor.delete(path + '/registration').expect(409)
    await staff
      .post(path + '/transition')
      .send({ action: 'cancel' })
      .expect(201)
    assert.equal((await state(visitor, id)).passId, null)
    await scan(id, pass).expect(409)
    const history = (await visitor.get('/api/v2/me/notices').expect(200)).body
    assert.match(history[0].message, /cancelled/)
    assert.equal(history.filter((n) => n.event.id === id).length, 3)
  })
  await t.test('registration retries are scoped to the same user and event', async () => {
    const id = await create({ capacity: 2 })
    const other = await create({ capacity: 2 })
    const key = randomUUID()
    const join = (client, event = id) =>
      client.post(root(event) + '/join').set('Idempotency-Key', key)
    await Promise.all([
      join(visitor).expect(201),
      join(visitor).expect(201),
      join(staff).expect(201),
    ])
    assert.equal((await attendees(id)).data.length, 2)
    assert.equal(await db.registrationNotice.count({ where: { eventId: id } }), 2)
    await join(visitor, other).expect(409)
    await scan(other, (await state(visitor, id)).passId).expect(404)
    await edit(id, { closesAt: new Date(Date.now() - 1000) }).expect(200)
    await visitor.delete(root(id) + '/registration').expect(404)
    await join(visitor).expect(201)
    assert.ok((await state(visitor, id)).passId)
  })
  await t.test('removing the capacity limit admits the full waitlist', async () => {
    const id = await create({ capacity: 1 })
    for (const c of await accounts('unlimited', 4)) await c.post(root(id) + '/join').expect(201)
    await edit(id, { capacity: null }).expect(200)
    assert.equal((await attendees(id)).data.length, 4)
  })
  await t.test('outbox survives a broker failure and a change during publication', async () => {
    const { flushChanges } = require('../dist/outbox')
    const id = await create({ capacity: 1 })
    const row = () => db.liveChange.findUniqueOrThrow({ where: { eventId: id } })
    await assert.rejects(
      flushChanges(db, async () => {
        throw Error('offline')
      }),
      /offline/,
    )
    assert.equal((await row()).pending, true)
    await flushChanges(db, async () => {
      await visitor.post(root(id) + '/join').expect(201)
      await visitor.post(root(id) + '/join').expect(409)
    })
    assert.equal((await row()).revision, 2)
    assert.equal((await row()).pending, true)
    await flushChanges(db, async (batch) => assert.deepEqual(batch, [{ eventId: id, revision: 2 }]))
    assert.equal((await row()).pending, false)
  })
  const rules = { minTeamSize: 2, maxTeamSize: 3, capacity: 4 }
  const act = (c, id, action, params = {}) => c.post(root(id) + '/team').send({ action, ...params })
  const start = async (c, id, name) =>
    (await act(c, id, 'create', { name }).expect(201)).body.teamId
  const link = async (c, id) => (await state(c, id)).team.invite
  await t.test('only the leader manages the roster and old invitations expire', async () => {
    await staff
      .post(club)
      .send({ ...details, ...rules, capacity: 2 })
      .expect(400)
    const id = await create(rules)
    const [leader, member, extra, spare] = await accounts('team', 4)
    await leader.post(root(id) + '/join').expect(409)
    const teamId = await start(leader, id, 'Red Foxes')
    const control = (c, a, params) => act(c, id, a, { teamId, ...params })
    await control(leader, 'submit').expect(409)
    await edit(id, { ...rules, maxTeamSize: 2 }).expect(409)
    const invite = await link(leader, id)
    await act(member, id, 'create', { name: ' red   FOXES ' }).expect(409)
    await control(leader, 'rotate').expect(201)
    await act(member, id, 'join', { invite }).expect(409)
    const join = async (c) => act(c, id, 'join', { invite: await link(leader, id) }).expect(201)
    await join(member)
    assert.equal(await link(member, id), null)
    await control(member, 'submit').expect(403)
    await control(member, 'cancel').expect(403)
    await control(leader, 'leave').expect(409)
    await control(member, 'leave').expect(201)
    await join(member)
    await join(extra)
    await act(spare, id, 'join', { invite: await link(leader, id) }).expect(409)
    const uid = async (c) => (await c.get('/api/v2/me')).body.id
    await control(leader, 'remove', { memberId: await uid(extra) }).expect(201)
    await control(leader, 'transfer', { memberId: await uid(member) }).expect(201)
    await control(leader, 'submit').expect(403)
    assert.equal((await attendees(id)).data.length, 0)
    await control(member, 'submit').expect(201)
    await control(leader, 'leave').expect(409)
    assert.equal(await link(member, id), null)
    const pass = (await state(member, id)).passId
    assert.ok(pass)
    assert.notEqual((await state(leader, id)).passId, pass)
    const rows = await attendees(id)
    assert.equal(rows.type, 'TEAM')
    assert.equal(rows.data[0].members.length, 2)
    assert.ok(!JSON.stringify(rows).includes(pass))
    await scan(id, pass).expect(200)
    await control(member, 'cancel').expect(409)
  })
  await t.test('a smaller team cannot jump the queue or split the team ahead', async () => {
    const id = await create(rules)
    const [a, b, c, d, e, f, g] = await accounts('fifo', 7)
    const submit = async (name, lead, ...members) => {
      const teamId = await start(lead, id, name)
      const invite = await link(lead, id)
      for (const m of members) await act(m, id, 'join', { invite }).expect(201)
      await act(lead, id, 'submit', { teamId }).expect(201)
      return teamId
    }
    const first = await submit('First', a, b)
    const second = await submit('Second', c, d, e)
    await submit('Third', f, g)
    assert.equal((await state(e, id)).queuePosition, 1)
    assert.equal((await state(g, id)).queuePosition, 2)
    assert.equal((await attendees(id)).data.length, 1)
    await act(a, id, 'cancel', { teamId: first }).expect(201)
    for (const m of [c, d, e]) assert.ok((await state(m, id)).passId)
    assert.equal((await state(f, id)).queuePosition, 1)
    await act(c, id, 'cancel', { teamId: second }).expect(201)
    assert.ok((await state(g, id)).passId)
    assert.equal((await attendees(id)).data[0].teamName, 'Third')
  })
}

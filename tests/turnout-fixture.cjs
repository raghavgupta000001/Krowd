// Synthetic outcomes for disposable test and demo schemas only.
module.exports = async function turnoutFixture(db, clubId) {
  const people = Array.from({ length: 21 }, (_, i) => ({
    name: 'Sample attendee ' + (i + 1),
    googleSub: 'turnout-' + i,
    email: 'turnout-' + i + '@example.test',
  }))
  const users = await db.user.createManyAndReturn({ data: people, select: { id: true } })
  const base = Date.now()
  async function sample(day, category, arrivals, overrides = {}) {
    const future = day > 0
    const event = await db.event.create({
      data: {
        title: future ? 'Prototype Lab' : 'Sample session ' + -day,
        category,
        clubId,
        description: 'Synthetic registrations for the turnout forecast demo.',
        location: 'Demo hall',
        published: true,
        capacity: 20,
        startsAt: new Date(base + day * 86400000),
        endsAt: new Date(base + day * 86400000 + 7200000),
        archivedAt: future ? null : new Date(base),
        ...overrides,
      },
    })
    const bookings = await db.booking.createManyAndReturn({
      data: users.map((_, i) => ({ eventId: event.id, confirmed: i < 20 })),
    })
    bookings.sort((a, b) => Number(b.confirmed) - Number(a.confirmed))
    await db.registration.createMany({
      data: users.map(({ id }, i) => ({
        eventId: event.id,
        userId: id,
        bookingId: bookings[i].id,
        status: i >= arrivals ? 'REGISTERED' : i % 2 === 0 ? 'IN' : 'OUT',
      })),
    })
    return event
  }
  const upcoming = await sample(10, 'Tech', 0)
  async function populate() {
    for (let i = 1; i <= 12; i++)
      await sample(-i, i % 2 ? 'Tech' : 'Quiz', i % 2 ? 16 + (i % 3) - 1 : 9 + (i % 3))
  }
  return { upcoming, populate, sample }
}

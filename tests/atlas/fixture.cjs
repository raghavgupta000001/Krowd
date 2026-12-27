// Executed inside an Atlas API pod. Only the disposable mobile sessions reach the generator.
const { randomUUID } = require('node:crypto')
const { PrismaClient } = require('./packages/database/dist')
const { Sessions } = require('./apps/api/dist/session')
const db = new PrismaClient()
const [, , action, id] = process.argv
const slug = 'atlas-' + id
const capacity = 100
async function run() {
  if (process.env.LIVE_SCOPE !== 'atlas') throw new Error('Atlas only')
  if (action === 'create') {
    const students = Array.from({ length: 400 }, (_, i) => ({
      id: randomUUID(),
      name: 'Atlas student ' + i,
      googleSub: slug + i,
      email: slug + i + '@example.test',
    }))
    const tokens = students.map(({ id }) => ({
      id: randomUUID(),
      userId: id,
      expiresAt: new Date(Date.now() + 600000),
    }))
    await db.$transaction(async (tx) => {
      await tx.event.create({
        data: {
          id,
          capacity,
          published: true,
          location: 'Lab',
          title: 'Atlas test ' + id,
          startsAt: new Date(Date.now() + 3600000),
          endsAt: new Date(Date.now() + 7200000),
          club: {
            create: { name: 'Lab', organization: { create: { slug, name: 'Atlas drill' } } },
          },
        },
      })
      await tx.user.createMany({ data: students })
      await tx.session.createMany({ data: tokens })
    })
    const sessions = new Sessions(db, process.env)
    console.log(
      JSON.stringify(
        tokens.map((t) => ({
          'Idempotency-Key': randomUUID(),
          Authorization: 'Bearer ' + sessions.mobileToken(t.id),
        })),
      ),
    )
  } else if (action === 'remove') {
    const { club } = await db.event.findFirstOrThrow({
      where: { id, club: { organization: { slug } } },
      include: { club: true },
    })
    const eventId = id
    const organizationId = club.organizationId
    const user = { googleSub: { startsWith: slug }, email: { endsWith: '@example.test' } }
    await db.$transaction(async (tx) => {
      await tx.registrationNotice.deleteMany({ where: { eventId } })
      await tx.registrationCommand.deleteMany({ where: { user } })
      await tx.booking.deleteMany({ where: { eventId } })
      await tx.auditLog.deleteMany({ where: { organizationId } })
      await tx.session.deleteMany({ where: { user } })
      await tx.user.deleteMany({ where: user })
      await tx.event.delete({ where: { id } })
      await tx.club.delete({ where: { id: club.id } })
      await tx.organization.delete({ where: { id: organizationId } })
    })
  }
}
run()
  .catch((e) => {
    console.error(e.message)
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())

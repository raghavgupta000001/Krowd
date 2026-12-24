import { markChanged } from './outbox'
import { BadRequestException, ConflictException } from '@nestjs/common'
import { PrismaClient, type Prisma } from '@krowd/database'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { parse } from './input'
import { audit, type Database } from './access'
import { accepting } from './event-input'

export type SeatRules = { capacity: number | null; minTeamSize: number; maxTeamSize: number }
type Enrollment = SeatRules & { id: string; clubId: string }

export function validateRules(rules: SeatRules) {
  const { capacity, minTeamSize: min, maxTeamSize: max } = rules
  if (min > max || (min === 1 && max !== 1))
    throw new BadRequestException('Teams need at least two members and a valid size range')
  if (capacity !== null && capacity < max)
    throw new BadRequestException('Capacity must fit at least one full team')
}

export async function lockEvent(tx: Database, id: string) {
  await tx.$queryRaw`SELECT id FROM "Event" WHERE id=${id}::uuid FOR UPDATE`
}

export async function notify(tx: Database, eventId: string, users: string[], message: string) {
  await tx.registrationNotice.createMany({
    data: users.map((userId) => ({ userId, eventId, message })),
  })
}

export function confirmedCount(tx: Database, eventId: string) {
  return tx.registration.count({ where: { eventId, booking: { confirmed: true } } })
}

// Only call while holding this event's row lock. Do not skip a larger party at the head.
export async function promote(tx: Database, event: Enrollment) {
  const free =
    event.capacity === null ? null : event.capacity - (await confirmedCount(tx, event.id))
  if (free === 0) return
  // Each booking needs at least one seat. Bound the candidate list before computing
  // the running headcount, then confirm the entire fitting prefix in one statement.
  await tx.$executeRaw`
    WITH waiting AS (
      SELECT id FROM "Booking"
      WHERE "eventId"=${event.id}::uuid AND NOT confirmed
      ORDER BY id LIMIT ${free}::bigint
    ), queue AS (
      SELECT w.id, SUM(COUNT(*)) OVER (ORDER BY w.id) AS seats
      FROM waiting w JOIN "Registration" r ON r."bookingId"=w.id
      GROUP BY w.id
    ), promoted AS (
      UPDATE "Booking" b SET confirmed=true FROM queue q
      WHERE b.id=q.id AND (${free}::bigint IS NULL OR q.seats<=${free}::bigint)
      RETURNING b.id
    )
    INSERT INTO "RegistrationNotice" ("eventId","userId",message)
    SELECT r."eventId",r."userId",'A seat opened up. Your registration is confirmed.'
    FROM promoted p JOIN "Registration" r ON r."bookingId"=p.id
  `
}

export async function allocate(tx: Database, event: Enrollment, users: string[], teamId?: string) {
  const eventId = event.id
  const waiting = () =>
    tx.booking.findFirst({ where: { eventId, confirmed: false }, select: { id: true } })
  let room =
    event.capacity === null ? Infinity : event.capacity - (await confirmedCount(tx, eventId))
  // Capacity may have changed while the registration window was temporarily closed.
  if (room >= event.minTeamSize && (await waiting())) {
    await promote(tx, event)
    room = (await waiting())
      ? 0
      : event.capacity === null
        ? Infinity
        : event.capacity - (await confirmedCount(tx, eventId))
  }
  const confirmed = room >= users.length
  const booking = await tx.booking.create({ data: { eventId, confirmed } })
  if (teamId) {
    const result = await tx.registration.updateMany({
      where: { eventId, teamId, bookingId: null },
      data: { bookingId: booking.id },
    })
    if (result.count !== users.length) throw new ConflictException('The roster changed')
  } else {
    await tx.registration.create({ data: { userId: users[0]!, eventId, bookingId: booking.id } })
  }
  await notify(
    tx,
    eventId,
    users,
    confirmed ? 'Registration confirmed. Your pass is ready.' : 'You joined the waitlist.',
  )
  return { state: confirmed ? 'CONFIRMED' : 'WAITLISTED' }
}

export async function command(
  db: PrismaClient,
  eventId: string,
  userId: string,
  key: string | undefined,
  action: string,
  body: unknown,
  run: (tx: Database, event: Enrollment) => Promise<Prisma.InputJsonObject>,
) {
  if (key !== undefined) parse(z.uuid(), key)
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([eventId, action, body]))
    .digest('hex')
  return db.$transaction(
    async (tx) => {
      await lockEvent(tx, eventId)
      if (key) {
        const previous = await tx.registrationCommand.findUnique({
          where: { userId_key: { userId, key } },
        })
        if (previous) {
          if (previous.fingerprint !== fingerprint)
            throw new ConflictException('Idempotency key already used for a different request')
          return previous.result
        }
      }
      const event = await tx.event.findFirstOrThrow({
        where: { id: eventId, ...accepting(new Date()) },
        include: { club: true },
      })
      const result = await run(tx, event)
      if (key) await tx.registrationCommand.create({ data: { userId, key, fingerprint, result } })
      await markChanged(tx, eventId)
      await tx.auditLog.create({ data: audit(userId, event.club.organizationId, action, eventId) })
      return result
    },
    { timeout: 15000 },
  )
}

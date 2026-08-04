import { BadRequestException, ConflictException } from '@nestjs/common'
import { PrismaClient, type Prisma } from '@eigen/database'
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
  let free =
    event.capacity === null ? Infinity : event.capacity - (await confirmedCount(tx, event.id))
  while (free > 0) {
    const next = await tx.booking.findFirst({
      where: { eventId: event.id, confirmed: false },
      orderBy: { id: 'asc' },
      include: { entries: { select: { userId: true } } },
    })
    if (!next || next.entries.length > free) return
    await tx.booking.update({ where: { id: next.id }, data: { confirmed: true } })
    await notify(
      tx,
      event.id,
      next.entries.map((e) => e.userId),
      'A seat opened up. Your registration is confirmed.',
    )
    free -= next.entries.length
  }
}

export async function allocate(tx: Database, event: Enrollment, users: string[], teamId?: string) {
  const eventId = event.id
  const confirmed =
    event.capacity === null ||
    ((await confirmedCount(tx, eventId)) + users.length <= event.capacity &&
      !(await tx.booking.findFirst({ where: { eventId, confirmed: false } })))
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
      await tx.auditLog.create({ data: audit(userId, event.club.organizationId, action, eventId) })
      return result
    },
    { timeout: 15000 },
  )
}

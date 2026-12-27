import type { OperationsPlan } from '@krowd/contracts'
import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  StreamableFile,
  UseGuards,
  NotFoundException,
} from '@nestjs/common'
import { PrismaClient, type Prisma } from '@krowd/database'
import { Readable } from 'node:stream'
import { z } from 'zod'
import { audit, eventStaff } from './access'
import { parse } from './input'
import { Current, Sessions, type Actor } from './session'

const search = z.strictObject({
  q: z.string().trim().max(100).optional(),
  status: z.enum(['REGISTERED', 'IN', 'OUT']).optional(),
  page: z.coerce.number().int().min(1).max(50000).default(1),
})
const participant = {
  id: true,
  status: true,
  user: { select: { name: true } },
  team: { select: { name: true } },
} as const

function cell(text: string) {
  // Spreadsheet readers may evaluate quoted formulas, including after whitespace.
  const safe = /^\s*[=+@-]/u.test(text) ? "'" + text : text
  return '"' + safe.replaceAll('"', '""') + '"'
}

async function* report(db: PrismaClient, eventId: string) {
  yield '\uFEFFName,Team,Status,Check-ins,Last movement (UTC)\r\n'
  let after: string | undefined
  for (;;) {
    const rows = await db.registration.findMany({
      where: { eventId, booking: { confirmed: true }, id: { gt: after } },
      take: 500,
      orderBy: { id: 'asc' },
      select: {
        ...participant,
        _count: { select: { scans: { where: { direction: 'IN' } } } },
        scans: { orderBy: { id: 'desc' }, take: 1, select: { scannedAt: true } },
      },
    })
    for (const r of rows) {
      yield (
        [
          cell(r.user.name),
          cell(r.team?.name ?? ''),
          r.status,
          r._count.scans,
          r.scans[0]?.scannedAt.toISOString() ?? '',
        ].join(',') + '\r\n'
      )
      after = r.id
    }
    if (rows.length < 500) break
  }
}

@Controller('api/v2/events/:id/attendance')
@UseGuards(Sessions)
export class Reports {
  constructor(private db: PrismaClient) {}

  @Get()
  async list(
    @Current() actor: Actor,
    @Param('id', ParseUUIDPipe) eventId: string,
    @Query() input: unknown,
  ) {
    const { q, status, page } = parse(search, input)
    const take = 25
    return this.db.$transaction(
      async (tx) => {
        const event = await eventStaff(tx, actor, eventId)
        if (!event.published) throw new NotFoundException()
        // Only surface the signed-in volunteer's duty for the current schedule.
        let assignedGate: number | undefined
        if (
          event.staff[0]?.role === 'VOLUNTEER' &&
          !event.cancelledAt &&
          !event.archivedAt &&
          event.endsAt > new Date()
        ) {
          const latest = await tx.operationsApproval.findFirst({
            where: { eventId },
            orderBy: { revision: 'desc' },
            select: { plan: true },
          })
          const plan = latest?.plan as OperationsPlan | undefined
          if (
            plan &&
            plan.event.startsAt === event.startsAt.toISOString() &&
            plan.event.endsAt === event.endsAt.toISOString() &&
            plan.event.location === event.location
          )
            assignedGate = plan.duties.find((d) => d.userId === actor.user.id)?.gate
        }
        const all = { eventId, booking: { confirmed: true } }
        const name = { contains: q, mode: 'insensitive' as const }
        const where: Prisma.RegistrationWhereInput = {
          ...all,
          status,
          ...(q ? { OR: [{ user: { name } }, { team: { name } }] } : {}),
        }
        const counts = await tx.registration.groupBy({ by: ['status'], where: all, _count: true })
        const total = await tx.registration.count({ where })
        const rows = await tx.registration.findMany({
          where,
          select: participant,
          orderBy: [{ user: { name: 'asc' } }, { id: 'asc' }],
          skip: (page - 1) * take,
          take,
        })
        const gates = event.canManage
          ? await tx.$queryRaw<
              { gate: string; entries: number; exits: number; rejected: number }[]
            >`
          SELECT gate,
            count(*) FILTER (WHERE result='ACCEPTED' AND direction='IN')::int AS entries,
            count(*) FILTER (WHERE result='ACCEPTED' AND direction='OUT')::int AS exits,
            count(*) FILTER (WHERE result<>'ACCEPTED')::int AS rejected
          FROM "EdgeReceipt" WHERE "eventId"=${eventId}::uuid
          GROUP BY gate ORDER BY count(*) DESC,gate LIMIT 50`
          : undefined
        const recent = await tx.attendanceScan.findMany({
          where: { eventId },
          orderBy: { id: 'desc' },
          take: 10,
          select: {
            id: true,
            source: true,
            direction: true,
            scannedAt: true,
            registration: { select: { user: { select: { name: true } } } },
            actor: { select: { name: true } },
          },
        })
        return {
          event: {
            title: event.title,
            location: event.location,
            startsAt: event.startsAt,
            endsAt: event.endsAt,
            closed: !!(event.cancelledAt || event.archivedAt || event.endsAt <= new Date()),
          },
          gates,
          assignedGate,
          canManage: event.canManage,
          total,
          pages: Math.ceil(total / take),
          counts: {
            REGISTERED: 0,
            IN: 0,
            OUT: 0,
            ...Object.fromEntries(counts.map((c) => [c.status, c._count])),
          },
          rows: rows.map((r) => ({
            id: r.id,
            name: r.user.name,
            team: r.team?.name,
            status: r.status,
          })),
          recent: recent.map(({ registration, actor: operator, ...s }) => ({
            ...s,
            name: registration.user.name,
            operator: event.canManage ? operator.name : undefined,
          })),
        }
      },
      { isolationLevel: 'RepeatableRead' },
    )
  }

  @Get('export')
  async download(@Current() actor: Actor, @Param('id', ParseUUIDPipe) eventId: string) {
    const event = await eventStaff(this.db, actor, eventId, true)
    if (!event.published) throw new NotFoundException()
    await this.db.auditLog.create({
      data: audit(actor.user.id, event.club.organizationId, 'attendance.export', eventId),
    })
    return new StreamableFile(Readable.from(report(this.db, eventId)), {
      type: 'text/csv; charset=utf-8',
      disposition: 'attachment; filename="attendance-' + eventId + '.csv"',
    })
  }
}

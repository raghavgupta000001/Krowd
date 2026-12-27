import { PassSigner } from './edge'
import {
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Put,
  Query,
  StreamableFile,
  UseGuards,
} from '@nestjs/common'
import { PrismaClient, type Prisma } from '@krowd/database'
import { z } from 'zod'
import { rankedEvents } from './search'
import { categories, discoverable } from './event-input'
import { parse } from './input'
import { Current, Sessions, type Actor } from './session'

const filters = z.strictObject({
  q: z.string().trim().max(100).optional(),
  category: z.enum(categories).optional(),
  campus: z.uuid().optional(),
  club: z.uuid().optional(),
  from: z.iso.datetime().optional(),
  until: z.iso.datetime().optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
})
const host = { select: { id: true, name: true, color: true, slug: true } }
const confirmed = { where: { booking: { confirmed: true } } }
const eventInfo = {
  _count: { select: { registrations: confirmed, bookings: { where: { confirmed: false } } } },
  club: { select: { id: true, name: true, organization: host } },
  poster: { select: { eventId: true } },
}
const orderBy: Prisma.EventOrderByWithRelationInput[] = [{ startsAt: 'asc' }, { id: 'asc' }]

export function studioScope({ user, superAdmin }: Pick<Actor, 'user' | 'superAdmin'>) {
  const mine = { userId: user.id }
  const manage: Prisma.ClubWhereInput = superAdmin
    ? {}
    : {
        OR: [
          { members: { some: mine } },
          { organization: { members: { some: { ...mine, role: 'ORG_ADMIN' } } } },
        ],
      }
  const visible: Prisma.EventWhereInput = superAdmin
    ? {}
    : { OR: [{ club: manage }, { staff: { some: { ...mine, role: 'ORGANIZER' } } }] }
  return { manage, visible }
}

@Controller('api/v2')
export class Catalog {
  constructor(
    private db: PrismaClient,
    private signer: PassSigner,
  ) {}

  @Get('campuses')
  campuses() {
    return this.db.organization.findMany({
      orderBy: { name: 'asc' },
      select: {
        ...host.select,
        clubs: { orderBy: { name: 'asc' }, select: { id: true, name: true } },
      },
    })
  }

  @Get('catalog')
  async catalog(@Query() query: unknown) {
    const { q, page, category, club, campus, from, until } = parse(filters, query)
    const take = 12
    const skip = (page - 1) * take
    if (q) {
      const ranked = await this.db.$transaction(
        async (tx) => {
          const { ids, total } = await rankedEvents(
            tx,
            q,
            { category, club, campus, from, until },
            take,
            skip,
          )
          if (!total) return null
          const rows = await tx.event.findMany({ where: { id: { in: ids } }, include: eventInfo })
          const indexed = new Map(rows.map((row) => [row.id, row]))
          return { items: ids.map((id) => indexed.get(id)!), total, pages: Math.ceil(total / take) }
        },
        { isolationLevel: 'RepeatableRead' },
      )
      if (ranked) return ranked
    }
    // Keep substring matches such as the middle of a venue name.
    const search = { contains: q, mode: 'insensitive' as const }
    const where: Prisma.EventWhereInput = {
      ...discoverable,
      category,
      clubId: club,
      club: { organizationId: campus },
      endsAt: { gt: new Date() },
      startsAt: { gte: from, lt: until },
      ...(q
        ? {
            OR: [
              { title: search },
              { description: search },
              { location: search },
              { club: { name: search } },
              { club: { organization: { name: search } } },
            ],
          }
        : {}),
    }
    const [items, total] = await this.db.$transaction([
      this.db.event.findMany({ where, include: eventInfo, orderBy, skip, take }),
      this.db.event.count({ where }),
    ])
    return { items, total, pages: Math.ceil(total / take) }
  }

  @Get('events/:id')
  details(@Param('id', ParseUUIDPipe) id: string) {
    return this.db.event.findFirstOrThrow({
      where: { id, published: true },
      include: { ...eventInfo, liveChange: { select: { revision: true } } },
    })
  }

  @Get('events/:id/poster')
  async poster(@Param('id', ParseUUIDPipe) eventId: string) {
    const row = await this.db.poster.findFirstOrThrow({
      where: { eventId, event: { published: true } },
    })
    return new StreamableFile(Buffer.from(row.bytes), { type: 'image/webp' })
  }

  @Get('events/:id/registration')
  @UseGuards(Sessions)
  registration(@Current() { user }: Actor, @Param('id', ParseUUIDPipe) eventId: string) {
    const userId = user.id
    return this.db.$transaction(
      async (tx) => {
        const event = await tx.event.findFirstOrThrow({
          where: { id: eventId, published: true },
          include: { _count: eventInfo._count },
        })
        const entry = await tx.registration.findUnique({
          where: { eventId_userId: { eventId, userId } },
          include: {
            booking: true,
            team: {
              include: {
                members: {
                  select: { userId: true, status: true, user: { select: { name: true } } },
                },
              },
            },
          },
        })
        const team = entry?.team
        const booking = entry?.booking
        const active = !event.cancelledAt && !event.archivedAt && event.endsAt > new Date()
        return {
          state: !entry
            ? 'NONE'
            : !booking
              ? 'FORMING'
              : booking.confirmed
                ? 'CONFIRMED'
                : 'WAITLISTED',
          remaining: event.capacity === null ? null : event.capacity - event._count.registrations,
          waiting: event._count.bookings,
          queuePosition:
            booking && !booking.confirmed
              ? await tx.booking.count({
                  where: { eventId, confirmed: false, id: { lte: booking.id } },
                })
              : null,
          signedPass:
            active && entry && booking?.confirmed ? this.signer.issue(eventId, entry.passId) : null,
          passId: active && booking?.confirmed ? entry?.passId : null,
          attendance: entry?.status,
          team: team
            ? {
                id: team.id,
                name: team.name,
                isLeader: team.leaderId === userId,
                invite: team.leaderId === userId ? team.invite : null,
                attended: team.members.some((m) => m.status !== 'REGISTERED'),
                members: team.members.map((m) => ({
                  id: m.userId,
                  name: m.user.name,
                  leader: m.userId === team.leaderId,
                })),
              }
            : null,
        }
      },
      { isolationLevel: 'RepeatableRead' },
    )
  }

  @Get('me/notices')
  @UseGuards(Sessions)
  notices(@Current() { user }: Actor) {
    return this.db.registrationNotice.findMany({
      where: { userId: user.id },
      orderBy: { id: 'desc' },
      take: 50,
      select: {
        id: true,
        message: true,
        createdAt: true,
        event: { select: { id: true, title: true } },
      },
    })
  }

  @Get('me/events')
  @UseGuards(Sessions)
  library(@Current() { user }: Actor) {
    const mine = { userId: user.id }
    return this.db.event.findMany({
      where: {
        published: true,
        OR: [{ registrations: { some: mine } }, { saves: { some: mine } }],
      },
      orderBy,
      include: {
        ...eventInfo,
        saves: { where: mine, select: { savedAt: true } },
        registrations: {
          where: mine,
          select: { status: true, booking: { select: { confirmed: true } } },
        },
      },
    })
  }

  @Put('events/:id/bookmark')
  @UseGuards(Sessions)
  async save(@Current() { user }: Actor, @Param('id', ParseUUIDPipe) eventId: string) {
    await this.db.event.findFirstOrThrow({ where: { ...discoverable, id: eventId } })
    const entry = { eventId, userId: user.id }
    await this.db.savedEvent.upsert({ where: { userId_eventId: entry }, create: entry, update: {} })
    return { saved: true }
  }

  @Delete('events/:id/bookmark')
  @UseGuards(Sessions)
  async unsave(@Current() { user }: Actor, @Param('id', ParseUUIDPipe) eventId: string) {
    await this.db.savedEvent.deleteMany({ where: { eventId, userId: user.id } })
    return { saved: false }
  }

  @Get('studio')
  @UseGuards(Sessions)
  async studio(@Current() { user, superAdmin }: Actor) {
    const { manage, visible } = studioScope({ user, superAdmin })
    const [clubs, events] = await this.db.$transaction([
      this.db.club.findMany({
        where: manage,
        include: { organization: host },
        orderBy: { name: 'asc' },
      }),
      this.db.event.findMany({
        where: visible,
        include: { ...eventInfo, _count: { select: { ...eventInfo._count.select, saves: true } } },
        orderBy,
      }),
    ])
    const counts = await this.db.registration.groupBy({
      by: ['eventId', 'status'],
      where: { eventId: { in: events.map((e) => e.id) } },
      _count: true,
    })
    const checkedIn = new Map(
      counts.filter((c) => c.status === 'IN').map((c) => [c.eventId, c._count]),
    )
    return { clubs, events: events.map((e) => ({ ...e, inside: checkedIn.get(e.id) ?? 0 })) }
  }
}

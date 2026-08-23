import { Admission } from './admission'
import { markChanged } from './outbox'
import {
  allocate,
  confirmedCount,
  command,
  lockEvent,
  notify,
  promote,
  validateRules,
} from './seats'
import {
  BadRequestException,
  Body,
  Headers,
  Delete,
  ConflictException,
  UploadedFile,
  UseInterceptors,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  StreamableFile,
  UseGuards,
} from '@nestjs/common'
import { PrismaClient } from '@eigen/database'
import { z } from 'zod'
import { audit, managesClub, requireAccess } from './access'
import { Current, Sessions, type Actor } from './session'
import { parse } from './input'

import { accepting, discoverable, PosterUpload, readEvent } from './event-input'

const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  hour: '2-digit',
  minute: '2-digit',
})

@Controller()
@UseGuards(Sessions)
export class Events {
  constructor(private db: PrismaClient) {}

  private async staff(actor: Actor, id: string, editing = false) {
    const event = await this.db.event.findUniqueOrThrow({
      where: { id },
      include: { club: true, staff: { where: { userId: actor.user.id } } },
    })
    const duty = event.staff[0]?.role
    requireAccess(
      duty === 'ORGANIZER' ||
        (!editing && duty === 'VOLUNTEER') ||
        (await managesClub(this.db, actor, event.club)),
    )
    return event
  }

  @Post('api/v2/clubs/:id/events')
  @UseInterceptors(PosterUpload)
  async publish(
    @Current() actor: Actor,
    @Param('id', ParseUUIDPipe) clubId: string,
    @Body() body: unknown,
    @UploadedFile() file?: { buffer: Buffer },
  ) {
    const club = await this.db.club.findUniqueOrThrow({ where: { id: clubId } })
    requireAccess(await managesClub(this.db, actor, club))
    const { data, poster } = await readEvent(body, file)
    validateRules({ capacity: null, minTeamSize: 1, maxTeamSize: 1, ...data })
    return this.db.$transaction(async (tx) => {
      const event = await tx.event.create({
        data: { published: true, ...data, clubId, poster: poster ? { create: poster } : undefined },
      })
      await markChanged(tx, event.id)
      await tx.auditLog.create({
        data: audit(
          actor.user.id,
          club.organizationId,
          event.published ? 'event.published' : 'event.drafted',
          event.id,
        ),
      })
      return event
    })
  }

  @Patch('api/v2/events/:id')
  @UseInterceptors(PosterUpload)
  async edit(
    @Current() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @UploadedFile() file?: { buffer: Buffer },
  ) {
    const { club, published } = await this.staff(actor, id, true)
    const { data, poster } = await readEvent(body, file)
    if (published && data.published === false)
      throw new ConflictException('Published events can only be cancelled')

    return this.db.$transaction(async (tx) => {
      await lockEvent(tx, id)
      const previous = await tx.event.findUniqueOrThrow({ where: { id } })
      const next = { ...previous, ...data }
      validateRules(next)
      if (
        (previous.minTeamSize !== next.minTeamSize || previous.maxTeamSize !== next.maxTeamSize) &&
        (await tx.registration.findFirst({ where: { eventId: id } }))
      )
        throw new ConflictException('Team size is fixed while participants are enrolled')
      if (next.capacity !== null && next.capacity < (await confirmedCount(tx, id)))
        throw new ConflictException('Capacity cannot be below confirmed attendance')
      const event = await tx.event.update({
        where: { id, published, cancelledAt: null, archivedAt: null, endsAt: { gt: new Date() } },
        data: {
          ...data,
          poster: poster ? { upsert: { create: poster, update: poster } } : undefined,
        },
      })
      if (
        event.published &&
        (await tx.event.findFirst({ where: { id, ...accepting(new Date()) } }))
      )
        await promote(tx, event)
      await markChanged(tx, id)
      await tx.auditLog.create({
        data: audit(
          actor.user.id,
          club.organizationId,
          !published && event.published ? 'event.published' : 'event.updated',
          id,
        ),
      })
      return event
    })
  }

  @Post('api/v2/events/:id/transition')
  async transition(
    @Current() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    const { club } = await this.staff(actor, id, true)
    const { action } = parse(
      z.strictObject({ action: z.enum(['publish', 'cancel', 'archive']) }),
      body,
    )
    const now = new Date()
    const scope = { id, archivedAt: null }
    const transition =
      action === 'archive'
        ? {
            where: {
              ...scope,
              OR: [{ endsAt: { lte: now } }, { cancelledAt: { not: null } }, { published: false }],
            },
            data: { archivedAt: now },
          }
        : {
            where: {
              ...scope,
              published: action === 'cancel',
              endsAt: { gt: now },
              cancelledAt: null,
            },
            data: action === 'publish' ? { published: true } : { cancelledAt: now },
          }
    return this.db.$transaction(async (tx) => {
      const result = await tx.event.updateMany({ where: transition.where, data: transition.data })
      if (!result.count) throw new ConflictException('Event cannot change to this state')
      if (action === 'cancel') {
        await tx.$executeRaw`INSERT INTO "RegistrationNotice" ("eventId","userId",message)
          SELECT "eventId","userId",'The organizer cancelled this event.' FROM "Registration" WHERE "eventId"=${id}::uuid`
      }
      await markChanged(tx, id)
      await tx.auditLog.create({
        data: audit(actor.user.id, club.organizationId, 'event.' + action, id),
      })
      return { id }
    })
  }

  @Get('api/v2/organizations/:org/events')
  async browse(@Current() { user }: Actor, @Param('org', ParseUUIDPipe) organizationId: string) {
    const events = await this.db.event.findMany({
      where: { ...discoverable, club: { organizationId }, endsAt: { gt: new Date() } },
      orderBy: { startsAt: 'asc' },
      include: {
        club: { select: { name: true } },
        registrations: {
          where: { userId: user.id, booking: { confirmed: true } },
          select: { status: true },
        },
      },
    })
    return events.map(({ registrations, ...e }) => ({ ...e, joined: registrations.length > 0 }))
  }

  @Post('api/v2/events/:id/join')
  @UseInterceptors(Admission)
  join(
    @Current() { user }: Actor,
    @Param('id', ParseUUIDPipe) eventId: string,
    @Headers('idempotency-key') key?: string,
  ) {
    return command(this.db, eventId, user.id, key, 'event.joined', null, async (tx, event) => {
      if (event.minTeamSize !== 1) throw new ConflictException('Join a team for this event')
      if (
        await tx.registration.findUnique({
          where: { eventId_userId: { eventId, userId: user.id } },
        })
      )
        throw new ConflictException('Already registered')
      return allocate(tx, event, [user.id])
    })
  }

  @Delete('api/v2/events/:id/registration')
  @UseInterceptors(Admission)
  cancel(
    @Current() { user }: Actor,
    @Param('id', ParseUUIDPipe) eventId: string,
    @Headers('idempotency-key') key?: string,
  ) {
    return command(
      this.db,
      eventId,
      user.id,
      key,
      'registration.cancelled',
      null,
      async (tx, event) => {
        const entry = await tx.registration.findUniqueOrThrow({
          where: { eventId_userId: { eventId, userId: user.id } },
        })
        if (entry.teamId || entry.bookingId === null)
          throw new ConflictException('Use the team controls')
        if (entry.status !== 'REGISTERED') throw new ConflictException('Already attended')
        await tx.booking.delete({ where: { id: entry.bookingId } })
        await notify(tx, eventId, [user.id], 'Registration cancelled.')
        await promote(tx, event)
        return { state: 'CANCELLED' }
      },
    )
  }

  @Get('api/v1/events/my-club-events')
  async roster(@Current() { user, superAdmin }: Actor) {
    const current = { userId: user.id }
    const events = await this.db.event.findMany({
      where: {
        ...discoverable,
        ...(superAdmin
          ? {}
          : {
              OR: [
                { staff: { some: current } },
                { club: { members: { some: current } } },
                {
                  club: { organization: { members: { some: { ...current, role: 'ORG_ADMIN' } } } },
                },
              ],
            }),
      },
      include: { club: true },
      orderBy: { startsAt: 'asc' },
    })
    return {
      data: events.map((e) => ({
        _id: e.id,
        title: e.title,
        clubName: e.club.name,
        date: e.startsAt,
        startTime: clock.format(e.startsAt),
        endTime: clock.format(e.endsAt),
        location: e.location,
        image: '',
        participationType: e.minTeamSize > 1 ? 'TEAM' : 'INDIVIDUAL',
      })),
    }
  }

  @Get('api/v2/studio/:id/poster')
  async preview(@Current() actor: Actor, @Param('id', ParseUUIDPipe) eventId: string) {
    await this.staff(actor, eventId, true)
    const image = await this.db.poster.findUniqueOrThrow({ where: { eventId } })
    return new StreamableFile(Buffer.from(image.bytes), { type: 'image/webp' })
  }

  @Get(['api/v1/events/:id/attendees', 'api/v2/studio/:id/attendees'])
  async attendees(@Current() actor: Actor, @Param('id', ParseUUIDPipe) eventId: string) {
    const event = await this.staff(actor, eventId)
    if (event.minTeamSize > 1) {
      const teams = await this.db.team.findMany({
        where: { eventId, members: { some: { booking: { confirmed: true } } } },
        include: {
          leader: { select: { name: true } },
          members: { select: { id: true, status: true, user: { select: { name: true } } } },
        },
      })
      return {
        data: {
          type: 'TEAM',
          data: teams.map((t) => ({
            _id: t.id,
            teamName: t.name,
            leaderName: t.leader.name,
            teamStatus: t.members.every((m) => m.status === 'IN')
              ? 'IN'
              : t.members.every((m) => m.status === 'OUT')
                ? 'OUT'
                : 'REGISTERED',
            members: t.members.map((m) => ({ _id: m.id, name: m.user.name, status: m.status })),
          })),
        },
      }
    }
    const entries = await this.db.registration.findMany({
      where: { eventId, booking: { confirmed: true } },
      include: { user: { select: { name: true } } },
    })
    return {
      data: {
        type: 'INDIVIDUAL',
        data: entries.map(({ id, user, status }) => ({ _id: id, user, status })),
      },
    }
  }

  @Post('api/v1/events/:id/scan')
  @HttpCode(200)
  async scan(
    @Current() actor: Actor,
    @Param('id', ParseUUIDPipe) eventId: string,
    @Body() body: unknown,
  ) {
    const { club, published, cancelledAt, archivedAt } = await this.staff(actor, eventId)
    if (!published || cancelledAt || archivedAt) throw new ConflictException('Inactive event')
    const { qrCodeIdentifier, scanType } = parse(
      z.strictObject({ qrCodeIdentifier: z.uuid(), scanType: z.enum(['IN', 'OUT']) }),
      body,
    )
    return this.db.$transaction(async (tx) => {
      await lockEvent(tx, eventId)
      if (
        !(await tx.event.findFirst({
          where: { id: eventId, ...discoverable, endsAt: { gt: new Date() } },
        }))
      )
        throw new ConflictException('Inactive event')
      const pass = await tx.registration.findFirst({
        where: { eventId, passId: qrCodeIdentifier },
        select: { user: { select: { id: true, name: true } } },
      })
      const student =
        pass?.user ?? (await tx.user.findUniqueOrThrow({ where: { qrCodeIdentifier } }))
      const where = { eventId, userId: student.id, booking: { confirmed: true } }
      requireAccess(!!(await tx.registration.findFirst({ where })))
      const updated = await tx.registration.updateMany({
        where: { ...where, status: scanType === 'IN' ? { in: ['REGISTERED', 'OUT'] } : 'IN' },
        data: { status: scanType },
      })
      if (!updated.count) throw new BadRequestException('Invalid or duplicate scan')
      await markChanged(tx, eventId)
      await tx.auditLog.create({
        data: audit(
          actor.user.id,
          club.organizationId,
          'scan.' + scanType,
          eventId + '/' + student.id,
        ),
      })
      return { message: student.name + ' marked ' + scanType }
    })
  }
}

import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common'
import { PrismaClient } from '@eigen/database'
import { z } from 'zod'
import { audit, managesClub, requireAccess } from './access'
import { Current, Sessions, type Actor } from './session'
import { parse } from './input'

const details = z
  .strictObject({
    title: z.string().trim().min(2).max(100),
    location: z.string().trim().min(1).max(150),
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
  })
  .refine((v) => Date.parse(v.startsAt) < Date.parse(v.endsAt), { path: ['endsAt'] })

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
  async publish(
    @Current() actor: Actor,
    @Param('id', ParseUUIDPipe) clubId: string,
    @Body() body: unknown,
  ) {
    const club = await this.db.club.findUniqueOrThrow({ where: { id: clubId } })
    requireAccess(await managesClub(this.db, actor, club))
    const data = parse(details, body)
    return this.db.$transaction(async (tx) => {
      const event = await tx.event.create({ data: { ...data, clubId, published: true } })
      await tx.auditLog.create({
        data: audit(actor.user.id, club.organizationId, 'event.published', event.id),
      })
      return event
    })
  }

  @Patch('api/v2/events/:id')
  async edit(
    @Current() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    const { club } = await this.staff(actor, id, true)
    const [event] = await this.db.$transaction([
      this.db.event.update({ where: { id }, data: parse(details, body) }),
      this.db.auditLog.create({
        data: audit(actor.user.id, club.organizationId, 'event.updated', id),
      }),
    ])
    return event
  }

  @Get('api/v2/organizations/:org/events')
  async browse(@Current() { user }: Actor, @Param('org', ParseUUIDPipe) organizationId: string) {
    const events = await this.db.event.findMany({
      where: { published: true, club: { organizationId }, endsAt: { gt: new Date() } },
      orderBy: { startsAt: 'asc' },
      include: {
        club: { select: { name: true } },
        registrations: { where: { userId: user.id }, select: { status: true } },
      },
    })
    return events.map(({ registrations, ...e }) => ({ ...e, joined: registrations.length > 0 }))
  }

  @Post('api/v2/events/:id/join')
  join(@Current() { user }: Actor, @Param('id', ParseUUIDPipe) eventId: string) {
    return this.db.$transaction(async (tx) => {
      const event = await tx.event.findFirstOrThrow({
        where: { id: eventId, published: true, endsAt: { gt: new Date() } },
        include: { club: true },
      })
      const entry = await tx.registration.create({ data: { userId: user.id, eventId } })
      await tx.auditLog.create({
        data: audit(user.id, event.club.organizationId, 'event.joined', eventId),
      })
      return entry
    })
  }

  @Get('api/v1/events/my-club-events')
  async roster(@Current() { user, superAdmin }: Actor) {
    const current = { userId: user.id }
    const events = await this.db.event.findMany({
      where: superAdmin
        ? {}
        : {
            OR: [
              { staff: { some: current } },
              { club: { members: { some: current } } },
              { club: { organization: { members: { some: { ...current, role: 'ORG_ADMIN' } } } } },
            ],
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
        participationType: 'INDIVIDUAL',
      })),
    }
  }

  @Get('api/v1/events/:id/attendees')
  async attendees(@Current() actor: Actor, @Param('id', ParseUUIDPipe) eventId: string) {
    await this.staff(actor, eventId)
    const entries = await this.db.registration.findMany({
      where: { eventId },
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
    const { club } = await this.staff(actor, eventId)
    const { qrCodeIdentifier, scanType } = parse(
      z.strictObject({ qrCodeIdentifier: z.uuid(), scanType: z.enum(['IN', 'OUT']) }),
      body,
    )
    const student = await this.db.user.findUniqueOrThrow({ where: { qrCodeIdentifier } })
    const where = { eventId, userId: student.id }
    return this.db.$transaction(async (tx) => {
      requireAccess(!!(await tx.registration.findFirst({ where })))
      const updated = await tx.registration.updateMany({
        where: { ...where, status: scanType === 'IN' ? { in: ['REGISTERED', 'OUT'] } : 'IN' },
        data: { status: scanType },
      })
      if (!updated.count) throw new BadRequestException('Invalid or duplicate scan')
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

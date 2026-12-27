import { PassSigner } from './edge'
import {
  ForbiddenException,
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common'
import { PrismaClient } from '@krowd/database'
import { z } from 'zod'
import { audit, eventStaff, type Database } from './access'
import { parse } from './input'
import { markChanged } from './outbox'
import { lockEvent } from './seats'
import { Current, Sessions, type Actor } from './session'

const direction = z.enum(['IN', 'OUT'])
const qr = z.strictObject({
  qrCodeIdentifier: z.union([z.uuid(), z.string().startsWith('K1.').max(200)]),
  scanType: direction,
})
const manual = z.strictObject({ registrationId: z.uuid(), scanType: direction })
type Scan = z.infer<typeof qr> | z.infer<typeof manual>

async function identify(tx: Database, eventId: string, input: Scan) {
  if ('registrationId' in input) return { match: { id: input.registrationId }, source: 'MANUAL' }
  const { qrCodeIdentifier } = input
  const pass = await tx.registration.findFirst({
    where: { eventId, passId: qrCodeIdentifier },
    select: { id: true },
  })
  if (pass) return { match: { id: pass.id }, source: 'PASS' }
  const account = await tx.user.findUniqueOrThrow({
    where: { qrCodeIdentifier },
    select: { id: true },
  })
  return { match: { userId: account.id }, source: 'ACCOUNT' }
}

@Controller()
@UseGuards(Sessions)
export class Attendance {
  constructor(
    private db: PrismaClient,
    private signer: PassSigner,
  ) {}

  @Post(['api/v1/events/:id/scan', 'api/v2/events/:id/scan'])
  @HttpCode(200)
  scan(
    @Current() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key?: string,
  ) {
    const input = parse(qr, body)
    if (input.qrCodeIdentifier.startsWith('K1.'))
      input.qrCodeIdentifier = this.signer.read(id, input.qrCodeIdentifier)
    return this.record(actor, id, input, key)
  }

  @Post('api/v2/events/:id/attendance/manual')
  @HttpCode(200)
  manual(
    @Current() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.record(actor, id, parse(manual, body), key)
  }

  private record(actor: Actor, eventId: string, input: Scan, key?: string) {
    const requestId = parse(z.uuid().optional(), key)
    const actorId = actor.user.id
    const direction = input.scanType
    return this.db.$transaction(async (tx) => {
      await lockEvent(tx, eventId)
      const event = await eventStaff(tx, actor, eventId, 'registrationId' in input)
      if (!event.published || event.cancelledAt || event.archivedAt || event.endsAt <= new Date())
        throw new ConflictException('Inactive event')
      const { match, source } = await identify(tx, eventId, input)
      const entry = await tx.registration.findFirst({
        where: { eventId, ...match, booking: { confirmed: true } },
        select: {
          id: true,
          userId: true,
          status: true,
          user: { select: { name: true } },
          team: { select: { name: true } },
        },
      })
      if (!entry) throw new ForbiddenException('No confirmed registration for this event')
      const result = (scannedAt: Date) => ({
        message: entry.user.name + ' marked ' + direction,
        name: entry.user.name,
        team: entry.team?.name ?? null,
        direction,
        scannedAt,
      })
      if (requestId) {
        const previous = await tx.attendanceScan.findUnique({
          where: { actorId_requestId: { actorId, requestId } },
        })
        if (previous) {
          if (
            previous.registrationId !== entry.id ||
            previous.direction !== direction ||
            previous.source !== source
          )
            throw new ConflictException('Scan key already used for a different request')
          return result(previous.scannedAt)
        }
      }
      if (direction === 'IN' && entry.status === 'IN')
        throw new BadRequestException('Already checked in')
      if (direction === 'OUT' && entry.status !== 'IN')
        throw new BadRequestException('Participant is not inside')
      await tx.registration.update({ where: { id: entry.id }, data: { status: direction } })
      const scan = await tx.attendanceScan.create({
        data: {
          eventId,
          registrationId: entry.id,
          actorId,
          direction,
          source,
          requestId,
          scannedAt: new Date(),
        },
      })
      await markChanged(tx, eventId)
      await tx.auditLog.create({
        data: audit(
          actorId,
          event.club.organizationId,
          (source === 'MANUAL' ? 'manual.' : 'scan.') + direction,
          eventId + '/' + entry.userId,
        ),
      })
      return result(scan.scannedAt)
    })
  }
}

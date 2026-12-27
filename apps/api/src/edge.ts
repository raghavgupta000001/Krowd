import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Inject,
  Injectable,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common'
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  verify,
} from 'node:crypto'
import { PrismaClient } from '@krowd/database'
import { z } from 'zod'
import type { Config } from './config'
import { parse } from './input'
import { Current, Sessions, type Actor } from './session'
import { eventStaff, audit } from './access'
import { markChanged } from './outbox'
import { lockEvent } from './seats'

const hash = (s: string) => createHash('sha256').update(s).digest('hex')
const hour = 3600000
const localKey = generateKeyPairSync('ed25519').privateKey

@Injectable()
export class PassSigner {
  private key
  readonly publicKey
  constructor(@Inject('CONFIG') config: Config) {
    this.key = config.EDGE_SIGNING_KEY
      ? createPrivateKey({
          key: Buffer.from(config.EDGE_SIGNING_KEY, 'base64'),
          type: 'pkcs8',
          format: 'der',
        })
      : localKey
    if (this.key.asymmetricKeyType !== 'ed25519') throw new Error('Expected an Ed25519 signing key')
    this.publicKey = createPublicKey(this.key)
  }
  sign(content: string) {
    return sign(null, Buffer.from(content), this.key).toString('base64url')
  }
  valid(content: string, signature: string) {
    return (
      /^[\w-]{86}$/.test(signature) &&
      verify(null, Buffer.from(content), this.publicKey, Buffer.from(signature, 'base64url'))
    )
  }
  issue(event: string, pass: string) {
    const payload = 'K1.' + event + '.' + pass
    return payload + '.' + this.sign(payload)
  }
  read(event: string, code: string) {
    const [kind, id, pass, sig, ...extra] = code.split('.')
    if (
      kind !== 'K1' ||
      id !== event ||
      !sig ||
      extra.length ||
      !z.uuid().safeParse(pass).success ||
      !this.valid('K1.' + id + '.' + pass, sig)
    )
      throw new BadRequestException('Invalid signed pass for this event')
    return pass!
  }
}

const upload = z.strictObject({
  requestId: z.uuid(),
  deviceId: z.uuid(),
  gate: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9 _-]{1,24}$/),
  code: z.string().max(200),
  direction: z.enum(['IN', 'OUT']),
  version: z.int().nonnegative(),
  parent: z.uuid().nullable(),
  capturedAt: z.iso.datetime(),
  issued: z.int().nonnegative(),
  until: z.int().positive(),
  permit: z.string().length(86),
})

@Controller('api/v1/events/:id/edge')
@UseGuards(Sessions)
export class Edge {
  constructor(
    private db: PrismaClient,
    private signer: PassSigner,
  ) {}

  @Get()
  snapshot(@Current() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.$transaction(
      async (tx) => {
        const e = await eventStaff(tx, actor, id)
        const issued = Date.now()
        const until = Math.min(issued + 12 * hour, e.endsAt.getTime())
        if (!e.published || e.cancelledAt || e.archivedAt || until <= issued)
          throw new ConflictException('Inactive event')
        const entries = await tx.registration.findMany({
          where: { eventId: id, booking: { confirmed: true } },
          select: { passId: true, status: true, _count: { select: { scans: true } } },
        })
        return {
          event: id,
          issued,
          until,
          title: e.title,
          permit: this.signer.sign(['edge', id, actor.user.id, issued, until].join('.')),
          publicKey: this.signer.publicKey.export({ format: 'jwk' }).x,
          entries: entries.map((r) => ({
            digest: hash(r.passId),
            status: r.status,
            version: r._count.scans,
          })),
        }
      },
      { isolationLevel: 'RepeatableRead' },
    )
  }

  @Post()
  @HttpCode(200)
  sync(
    @Current() actor: Actor,
    @Param('id', ParseUUIDPipe) eventId: string,
    @Body() body: unknown,
  ) {
    const input = parse(upload, body)
    const { deviceId, gate, requestId, direction, issued, until } = input
    const capturedAt = new Date(input.capturedAt)
    const fingerprint = hash(JSON.stringify(input))
    const actorId = actor.user.id
    return this.db.$transaction(async (tx) => {
      await lockEvent(tx, eventId)
      const event = await eventStaff(tx, actor, eventId)
      const previous = await tx.edgeReceipt.findUnique({
        where: { actorId_requestId: { actorId, requestId } },
      })
      if (previous) {
        if (previous.eventId !== eventId || previous.fingerprint !== fingerprint)
          throw new ConflictException('Scan ID reused')
        return { result: previous.result }
      }
      if (!this.signer.valid(['edge', eventId, actorId, issued, until].join('.'), input.permit))
        throw new BadRequestException('Invalid offline permit')
      const passId = this.signer.read(eventId, input.code)
      const receipt = async (result: string) => {
        await tx.edgeReceipt.create({
          data: {
            actorId,
            requestId,
            eventId,
            deviceId,
            gate,
            direction,
            capturedAt,
            result,
            fingerprint,
          },
        })
        await tx.auditLog.create({
          data: audit(
            actorId,
            event.club.organizationId,
            'edge.' + result,
            eventId + '/' + deviceId + '/' + requestId,
          ),
        })
        return { result }
      }
      const now = Date.now()
      if (
        !event.published ||
        event.cancelledAt ||
        event.archivedAt ||
        capturedAt >= event.endsAt ||
        capturedAt.getTime() < issued ||
        capturedAt.getTime() >= until ||
        capturedAt.getTime() > now + 60000 ||
        now > until + 24 * hour
      )
        return receipt('EXPIRED')
      const entry = await tx.registration.findFirst({
        where: { eventId, passId, booking: { confirmed: true } },
        select: {
          id: true,
          status: true,
          _count: { select: { scans: true } },
          scans: {
            orderBy: { id: 'desc' },
            take: 1,
            select: { requestId: true, actorId: true, source: true },
          },
        },
      })
      if (!entry) return receipt('REVOKED')
      const last = entry.scans[0]
      // A rejected offline IN must never let its dependent OUT undo another gate's entry.
      if (
        entry._count.scans !== input.version ||
        (direction === 'IN') === (entry.status === 'IN') ||
        (input.parent &&
          (last?.requestId !== input.parent || last.actorId !== actorId || last.source !== 'EDGE'))
      )
        return receipt('CONFLICT')
      await tx.registration.update({ where: { id: entry.id }, data: { status: direction } })
      await tx.attendanceScan.create({
        data: { eventId, registrationId: entry.id, actorId, direction, requestId, source: 'EDGE' },
      })
      await markChanged(tx, eventId)
      return receipt('ACCEPTED')
    })
  }
}

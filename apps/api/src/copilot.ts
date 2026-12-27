import {
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common'
import { createHash, randomUUID } from 'node:crypto'
import jwt from 'jsonwebtoken'
import { z } from 'zod'
import { scenarios, type OperationsPlan, type PlanReview } from '@krowd/contracts'
import { PrismaClient, type Prisma } from '@krowd/database'
import { audit, checkGrant, type Database } from './access'
import { brief, chooseScenario, type Evidence } from './briefing'
import type { Config } from './config'
import { forecastFor } from './forecast'
import { parse } from './input'
import { LocalAssistant } from './local-assistant'
import { lockEvent } from './seats'
import { Current, Sessions, type Actor } from './session'
import { checkVenue } from './venue'

const options = z.strictObject({
  gates: z.int().min(1).max(30),
  perVolunteer: z.int().min(1).max(500),
  emails: z.array(z.email().max(254).toLowerCase()).max(50),
})
const prompt = options.extend({
  question: z.string().trim().min(1).max(500),
  useModel: z.boolean().default(false),
})
const claims = z.object({
  jti: z.uuid(),
  settings: options,
  scenario: z.enum(scenarios),
  source: z.enum(['rules', 'local', 'fallback']),
  digest: z.string(),
})
type Settings = z.infer<typeof options>
const issuer = 'krowd-copilot'
const select = { id: true, plan: true, approvedAt: true, invited: true } as const

async function context(tx: Database, actor: Actor, id: string, settings: Settings) {
  const now = new Date()
  // The forecast checks club management and publication before any private data is read.
  const forecast = await forecastFor(tx, actor, id, now)
  const event = await tx.event.findUniqueOrThrow({
    where: { id },
    select: {
      club: { select: { id: true, organizationId: true } },
      title: true,
      location: true,
      startsAt: true,
      endsAt: true,
      capacity: true,
      staff: {
        orderBy: { userId: 'asc' },
        select: { role: true, user: { select: { id: true, name: true, email: true } } },
      },
      approvals: { orderBy: { revision: 'desc' }, take: 1, select: { id: true } },
    },
  })
  const { club, title, location, startsAt, endsAt, capacity } = event
  const venue = await checkVenue(
    tx,
    club,
    location,
    startsAt,
    endsAt.getTime() - startsAt.getTime(),
    id,
  )
  const waiting = await tx.registration.count({
    where: { eventId: id, booking: { confirmed: false } },
  })
  const invites = await tx.invitation.findMany({
    where: { scopeId: id, organizationId: club.organizationId, expiresAt: { gt: now } },
    select: { email: true, role: true },
  })
  const existing = new Set([
    actor.user.email,
    ...event.staff.map((s) => s.user.email),
    ...invites.map((i) => i.email),
  ])
  const emails = [...new Set(settings.emails)]
  const recipients = emails.filter((email) => !existing.has(email))
  const skipped = emails.filter((email) => existing.has(email))
  const { gates, perVolunteer } = settings
  const duties = event.staff
    .filter((s) => s.role === 'VOLUNTEER')
    .map(({ user }, index) => ({
      userId: user.id,
      name: user.name,
      gate: 1 + (index % gates),
    }))
  const facts: Evidence = {
    event: {
      title,
      location,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      capacity,
    },
    forecast,
    venue,
    waiting,
    gates,
    perVolunteer,
    duties,
    pending: invites.filter((i) => i.role === 'VOLUNTEER').length,
  }
  return {
    facts,
    recipients,
    skipped,
    organizationId: club.organizationId,
    previous: event.approvals[0]?.id,
  }
}

function digest(snapshot: Awaited<ReturnType<typeof context>>, plan: OperationsPlan) {
  return createHash('sha256')
    .update(JSON.stringify([snapshot, plan]))
    .digest('hex')
}

@Controller('api/v2/events/:id/copilot')
@UseGuards(Sessions)
export class Copilot {
  constructor(
    private db: PrismaClient,
    private local: LocalAssistant,
    @Inject('CONFIG') private config: Config,
  ) {}

  @Get()
  latest(@Current() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.$transaction(
      async (tx) => {
        const { club } = await tx.event.findUniqueOrThrow({ where: { id }, select: { club: true } })
        await checkGrant(tx, actor, club.organizationId, 'VOLUNTEER', id)
        return {
          latest: await tx.operationsApproval.findFirst({
            where: { eventId: id },
            orderBy: { revision: 'desc' },
            select,
          }),
        }
      },
      { isolationLevel: 'RepeatableRead' },
    )
  }

  @Post()
  @HttpCode(200)
  async preview(
    @Current() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ): Promise<PlanReview> {
    const { question, useModel, ...settings } = parse(prompt, body)
    const snapshot = await this.db.$transaction((tx) => context(tx, actor, id, settings), {
      isolationLevel: 'RepeatableRead',
    })
    const { facts, recipients, skipped } = snapshot
    // Never hold a transaction across inference. The model sees no roster or recipient list.
    const choice =
      useModel &&
      (await this.local.scenario(question, {
        confirmed: facts.forecast.confirmed,
        waiting: facts.waiting,
        gates: facts.gates,
        conflict: facts.venue.status === 'overlap',
      }))
    const plan = brief(
      facts,
      choice ? choice.scenario : chooseScenario(question),
      choice ? 'local' : useModel ? 'fallback' : 'rules',
    )
    const exp = Math.floor(Date.now() / 1000) + 600
    const approval = jwt.sign(
      {
        settings,
        scenario: plan.scenario,
        source: plan.source,
        digest: digest(snapshot, plan),
        exp,
      },
      this.config.JWT_SECRET,
      { algorithm: 'HS256', issuer, subject: actor.user.id, audience: id, jwtid: randomUUID() },
    )
    return { plan, recipients, skipped, approval, expiresAt: new Date(exp * 1000).toISOString() }
  }

  @Post('approve')
  @HttpCode(200)
  async approve(
    @Current() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    const { approval } = parse(z.strictObject({ approval: z.string().max(32000) }), body)
    let review: z.infer<typeof claims>
    try {
      review = claims.parse(
        jwt.verify(approval, this.config.JWT_SECRET, {
          algorithms: ['HS256'],
          issuer,
          subject: actor.user.id,
          audience: id,
        }),
      )
    } catch {
      throw new ConflictException('Invalid or expired review. Prepare a new plan.')
    }
    return this.db.$transaction(
      async (tx) => {
        await lockEvent(tx, id)
        const actorId = actor.user.id
        const { club } = await tx.event.findUniqueOrThrow({ where: { id }, select: { club: true } })
        const organizationId = club.organizationId
        await checkGrant(tx, actor, organizationId, 'VOLUNTEER', id)
        const previous = await tx.operationsApproval.findUnique({
          where: { id: review.jti },
          select,
        })
        if (previous) return previous
        const snapshot = await context(tx, actor, id, review.settings)
        const plan = brief(snapshot.facts, review.scenario, review.source)
        if (digest(snapshot, plan) !== review.digest)
          throw new ConflictException(
            'The event, staffing or plan changed. Prepare a new plan before approval.',
          )
        const { recipients } = snapshot
        const invitations = await issueVolunteers(tx, actorId, organizationId, id, recipients)
        const saved = await tx.operationsApproval.create({
          data: { id: review.jti, eventId: id, actorId, plan, invited: invitations.length },
          select,
        })
        await tx.auditLog.createMany({
          data: [
            audit(actorId, organizationId, 'copilot.approved', id + '/' + saved.id),
            ...invitations.map((invite) =>
              audit(actorId, organizationId, 'invite.sent', invite.id),
            ),
          ],
        })
        return saved
      },
      { isolationLevel: 'Serializable' },
    )
  }
}

async function issueVolunteers(
  tx: Prisma.TransactionClient,
  issuerId: string,
  organizationId: string,
  scopeId: string,
  recipients: string[],
) {
  if (!recipients.length) return []
  const now = new Date()
  await tx.invitation.deleteMany({
    where: { scopeId, organizationId, email: { in: recipients }, expiresAt: { lte: now } },
  })
  return tx.invitation.createManyAndReturn({
    data: recipients.map((email) => ({
      email,
      issuerId,
      organizationId,
      scopeId,
      role: 'VOLUNTEER' as const,
      expiresAt: new Date(now.getTime() + 7 * 86400000),
    })),
    select: { id: true },
  })
}

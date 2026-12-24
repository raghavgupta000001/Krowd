import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common'
import { PrismaClient, Role, Prisma } from '@krowd/database'
import { z } from 'zod'
import { audit, checkGrant, requireAccess } from './access'
import { Current, Sessions, type Actor } from './session'
import { parse } from './input'

const purpose = z.strictObject({ scopeId: z.uuid(), role: z.enum(Role) })
const invite = purpose.extend({ email: z.email().max(254).toLowerCase() })
const serializable = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }

@Controller('api/v2')
@UseGuards(Sessions)
export class Invitations {
  constructor(
    private db: PrismaClient,
    private sessions: Sessions,
  ) {}

  @Post('organizations/:org/invitations')
  issue(
    @Current() actor: Actor,
    @Param('org', ParseUUIDPipe) organizationId: string,
    @Body() body: unknown,
  ) {
    const data = parse(invite, body)
    return this.db.$transaction(async (tx) => {
      await checkGrant(tx, actor, organizationId, data.role, data.scopeId)
      await tx.invitation.deleteMany({
        where: { email: data.email, scopeId: data.scopeId, expiresAt: { lte: new Date() } },
      })
      const invitation = await tx.invitation.create({
        data: {
          ...data,
          organizationId,
          issuerId: actor.user.id,
          expiresAt: new Date(Date.now() + 7 * 86400000),
        },
      })
      await tx.auditLog.create({
        data: audit(actor.user.id, organizationId, 'invite.sent', invitation.id),
      })
      return invitation
    }, serializable)
  }

  @Get('invitations')
  async inbox(@Current() { user }: Actor) {
    const invites = await this.db.invitation.findMany({
      where: { email: user.email, expiresAt: { gt: new Date() } },
      include: { organization: { select: { name: true } } },
    })
    return Promise.all(
      invites.map(async ({ id, role, scopeId, organization }) => {
        let scope = organization.name
        if (role === 'CLUB_ADMIN')
          scope = (await this.db.club.findUniqueOrThrow({ where: { id: scopeId } })).name
        if (role === 'ORGANIZER' || role === 'VOLUNTEER')
          scope = (await this.db.event.findUniqueOrThrow({ where: { id: scopeId } })).title
        return { id, role, scope, organization: organization.name }
      }),
    )
  }

  @Post('invitations/:id/accept')
  accept(@Current() { user }: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.$transaction(async (tx) => {
      const invitation = await tx.invitation.findFirstOrThrow({
        where: { id, email: user.email, expiresAt: { gt: new Date() } },
        include: { issuer: true },
      })
      const { organizationId, role, scopeId, issuer } = invitation
      // A former admin's pending invites must not grant new privileges.
      await checkGrant(
        tx,
        { user: issuer, superAdmin: issuer.googleSub === this.sessions.config.SUPER_ADMIN_SUB },
        organizationId,
        role,
        scopeId,
      )
      await tx.invitation.delete({ where: { id } })
      const userId = user.id
      if (role === 'CLUB_ADMIN') {
        await tx.clubMembership.upsert({
          where: { clubId_userId: { clubId: scopeId, userId } },
          create: { clubId: scopeId, userId },
          update: {},
        })
      } else if (role === 'ORG_ADMIN' || role === 'PARTICIPANT') {
        await tx.organizationMembership.upsert({
          where: { organizationId_userId: { organizationId, userId } },
          create: { organizationId, userId, role },
          update: role === 'ORG_ADMIN' ? { role } : {},
        })
      } else {
        await tx.assignment.upsert({
          where: { eventId_userId: { eventId: scopeId, userId } },
          create: { eventId: scopeId, userId, role },
          update: { role },
        })
      }
      await tx.auditLog.create({
        data: audit(userId, organizationId, 'invite.accepted.' + role, scopeId),
      })
      return { organizationId }
    }, serializable)
  }

  @Delete('invitations/:id')
  cancel(@Current() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.$transaction(async (tx) => {
      const { organizationId, scopeId, email, role } = await tx.invitation.findUniqueOrThrow({
        where: { id },
      })
      if (actor.user.email !== email) await checkGrant(tx, actor, organizationId, role, scopeId)
      await tx.invitation.delete({ where: { id } })
      await tx.auditLog.create({
        data: audit(actor.user.id, organizationId, 'invite.cancelled', id),
      })
      return { id }
    }, serializable)
  }

  @Post('organizations/:org/revoke')
  revoke(
    @Current() actor: Actor,
    @Param('org', ParseUUIDPipe) organizationId: string,
    @Body() body: unknown,
  ) {
    const { role, scopeId, userId } = parse(purpose.extend({ userId: z.uuid() }), body)
    return this.db.$transaction(async (tx) => {
      await checkGrant(tx, actor, organizationId, role, scopeId)
      requireAccess(actor.superAdmin || userId !== actor.user.id)
      const removed =
        role === 'CLUB_ADMIN'
          ? await tx.clubMembership.deleteMany({ where: { clubId: scopeId, userId } })
          : role === 'ORG_ADMIN' || role === 'PARTICIPANT'
            ? await tx.organizationMembership.deleteMany({
                where: { organizationId, userId, role },
              })
            : await tx.assignment.deleteMany({ where: { eventId: scopeId, userId, role } })
      if (!removed.count) throw new ConflictException('Role has already changed')
      await tx.auditLog.create({
        data: audit(actor.user.id, organizationId, 'role.revoked.' + role, scopeId + '/' + userId),
      })
      return { userId }
    }, serializable)
  }
}

import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common'
import { PrismaClient } from '@eigen/database'
import { z } from 'zod'
import { audit, isAdmin, requireAccess } from './access'
import { parse } from './input'
import { Current, Sessions, type Actor } from './session'

const name = z.string().trim().min(2).max(80)
const branding = z.strictObject({ name, color: z.string().regex(/^#[0-9a-fA-F]{6}$/) })
const person = { select: { id: true, name: true, email: true } }

@Controller('api/v2/organizations')
@UseGuards(Sessions)
export class Organizations {
  constructor(private db: PrismaClient) {}

  @Get()
  async list(@Current() { user, superAdmin }: Actor) {
    const current = { userId: user.id }
    const organizations = await this.db.organization.findMany({
      orderBy: { name: 'asc' },
      include: {
        members: { where: current, select: { role: true } },
        clubs: {
          orderBy: { name: 'asc' },
          include: {
            members: { where: current, select: { userId: true } },
            events: {
              where: { staff: { some: current } },
              include: { staff: { where: current, select: { role: true } } },
            },
          },
        },
      },
    })
    return organizations.map(({ members, clubs, ...org }) => ({
      ...org,
      role: superAdmin ? 'SUPER_ADMIN' : (members[0]?.role ?? null),
      clubs: clubs.map(({ id, name, members, events }) => ({
        id,
        name,
        admin: members.length > 0,
        duties: events.map((e) => ({ id: e.id, title: e.title, role: e.staff[0]?.role })),
      })),
    }))
  }

  @Post()
  create(@Current() actor: Actor, @Body() body: unknown) {
    requireAccess(actor.superAdmin)
    const data = parse(
      branding.extend({
        slug: z
          .string()
          .min(2)
          .max(64)
          .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
      }),
      body,
    )
    return this.db.$transaction(async (tx) => {
      const org = await tx.organization.create({ data })
      await tx.auditLog.create({ data: audit(actor.user.id, org.id, 'college.created', org.id) })
      return org
    })
  }

  @Patch(':id')
  async edit(
    @Current() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    requireAccess(await isAdmin(this.db, actor, id))
    const data = parse(branding, body)
    const [org] = await this.db.$transaction([
      this.db.organization.update({ where: { id }, data }),
      this.db.auditLog.create({ data: audit(actor.user.id, id, 'college.updated', id) }),
    ])
    return org
  }

  @Post(':id/clubs')
  async club(
    @Current() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    requireAccess(await isAdmin(this.db, actor, id))
    const data = parse(z.strictObject({ name }), body)
    return this.db.$transaction(async (tx) => {
      const club = await tx.club.create({ data: { ...data, organizationId: id } })
      await tx.auditLog.create({ data: audit(actor.user.id, id, 'club.created', club.id) })
      return club
    })
  }

  @Get(':id/management')
  async management(@Current() actor: Actor, @Param('id', ParseUUIDPipe) organizationId: string) {
    const admin = await isAdmin(this.db, actor, organizationId)
    const clubs = await this.db.club.findMany({
      where: { organizationId, ...(admin ? {} : { members: { some: { userId: actor.user.id } } }) },
      select: {
        id: true,
        name: true,
        members: { select: { user: person } },
        events: {
          select: { id: true, title: true, staff: { select: { user: person, role: true } } },
        },
      },
    })
    requireAccess(admin || clubs.length > 0)
    const [members, logs, invitations] = await Promise.all([
      admin
        ? this.db.organizationMembership.findMany({
            where: { organizationId },
            select: { role: true, user: person },
          })
        : [],
      admin
        ? this.db.auditLog.findMany({
            where: { organizationId },
            orderBy: { createdAt: 'desc' },
            take: 30,
            select: {
              id: true,
              actor: { select: { name: true } },
              action: true,
              target: true,
              createdAt: true,
            },
          })
        : [],
      this.db.invitation.findMany({
        where: {
          organizationId,
          expiresAt: { gt: new Date() },
          ...(admin ? {} : { scopeId: { in: clubs.flatMap((c) => c.events.map((e) => e.id)) } }),
        },
      }),
    ])
    return { clubs, members, logs, invitations }
  }
}

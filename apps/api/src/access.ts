import { ForbiddenException, NotFoundException } from '@nestjs/common'
import { type Prisma, type Role } from '@krowd/database'
import type { Actor } from './session'

export type Principal = Pick<Actor, 'superAdmin'> & { user: { id: string } }
export type Database = Prisma.TransactionClient

export function requireAccess(allowed: boolean) {
  if (!allowed) throw new ForbiddenException('This action requires access to this workspace')
}

export function audit(actorId: string, organizationId: string, action: string, target: string) {
  return { actorId, organizationId, action, target }
}

export async function isAdmin(db: Database, actor: Principal, organizationId: string) {
  if (actor.superAdmin) return true
  const member = await db.organizationMembership.findUnique({
    where: { organizationId_userId: { organizationId, userId: actor.user.id } },
  })
  return member?.role === 'ORG_ADMIN'
}

export async function managesClub(
  db: Database,
  actor: Principal,
  club: { id: string; organizationId: string },
) {
  return (
    (await isAdmin(db, actor, club.organizationId)) ||
    !!(await db.clubMembership.findUnique({
      where: { clubId_userId: { clubId: club.id, userId: actor.user.id } },
    }))
  )
}

// Look up the actual parent even for platform admins. An ID from a different
// college must never authorize a write under the college in the URL.
export async function checkGrant(
  db: Database,
  actor: Principal,
  organizationId: string,
  role: Role,
  scopeId: string,
) {
  if (role === 'VOLUNTEER' || role === 'ORGANIZER') {
    const event = await db.event.findFirst({
      where: { id: scopeId, club: { organizationId } },
      include: { club: true },
    })
    if (!event) throw new NotFoundException('Event not found')
    requireAccess(await managesClub(db, actor, event.club))
    return event.title
  }
  requireAccess(await isAdmin(db, actor, organizationId))
  if (role === 'CLUB_ADMIN') {
    const club = await db.club.findFirst({ where: { id: scopeId, organizationId } })
    if (!club) throw new NotFoundException('Club not found')
    return club.name
  }
  requireAccess(scopeId === organizationId)
  return (await db.organization.findUniqueOrThrow({ where: { id: organizationId } })).name
}

export async function eventStaff(db: Database, actor: Principal, id: string, editing = false) {
  const event = await db.event.findUniqueOrThrow({
    where: { id },
    include: { club: true, staff: { where: { userId: actor.user.id } } },
  })
  const duty = event.staff[0]?.role
  const canManage = duty === 'ORGANIZER' || (await managesClub(db, actor, event.club))
  requireAccess(canManage || (!editing && duty === 'VOLUNTEER'))
  return { ...event, canManage }
}

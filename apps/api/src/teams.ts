import { Admission } from './admission'
import {
  Body,
  ConflictException,
  Controller,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common'
import { PrismaClient } from '@krowd/database'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { requireAccess } from './access'
import { parse } from './input'
import { allocate, command, notify, promote } from './seats'
import { Current, Sessions, type Actor } from './session'

const actions = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('create'), name: z.string().trim().min(2).max(60) }),
  z.strictObject({ action: z.literal('join'), invite: z.uuid() }),
  z.strictObject({ action: z.enum(['transfer', 'remove']), memberId: z.uuid(), teamId: z.uuid() }),
  z.strictObject({ action: z.enum(['leave', 'submit', 'cancel', 'rotate']), teamId: z.uuid() }),
])

@Controller('api/v2/events/:id/team')
@UseGuards(Sessions)
export class Teams {
  constructor(private db: PrismaClient) {}

  @Post()
  @UseInterceptors(Admission)
  change(
    @Current() { user }: Actor,
    @Param('id', ParseUUIDPipe) eventId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key?: string,
  ) {
    const input = parse(actions, body)
    const { action } = input
    const userId = user.id
    return command(this.db, eventId, userId, key, 'team.' + action, input, async (tx, event) => {
      if (event.minTeamSize < 2) throw new ConflictException('This event is individual')
      const membership = { eventId, userId }
      const entry = await tx.registration.findUnique({ where: { eventId_userId: membership } })
      if (input.action === 'create' || input.action === 'join') {
        if (entry) throw new ConflictException('You already have a team for this event')
        if (input.action === 'create') {
          const name = input.name.replace(/\s+/g, ' ')
          const team = await tx.team.create({
            data: {
              name,
              normalized: name.normalize('NFKC').toLowerCase(),
              leaderId: userId,
              eventId,
              members: { create: membership },
            },
          })
          return { teamId: team.id }
        }
        const team = await tx.team.findFirst({
          where: { eventId, invite: input.invite },
          include: { _count: { select: { members: true } } },
        })
        if (!team)
          throw new ConflictException('This invitation has expired. Ask the leader for a new link.')
        if (team._count.members >= event.maxTeamSize)
          throw new ConflictException('This team is full')
        await tx.registration.create({ data: { ...membership, teamId: team.id } })
        await notify(tx, eventId, [team.leaderId], user.name + ' joined ' + team.name + '.')
        return { teamId: team.id }
      }
      if (!entry?.teamId || entry.teamId !== input.teamId)
        throw new ConflictException('Your team has changed')
      const teamId = entry.teamId
      const team = await tx.team.findUniqueOrThrow({
        where: { id: teamId },
        include: { members: true },
      })
      const leader = team.leaderId === userId
      const ids = team.members.map((m) => m.userId)
      if (action !== 'leave') requireAccess(leader)
      if (action === 'cancel') {
        if (team.members.some((m) => m.status !== 'REGISTERED'))
          throw new ConflictException('A member already attended')
        if (entry.bookingId) await tx.booking.delete({ where: { id: entry.bookingId } })
        await tx.team.delete({ where: { id: teamId } })
        await notify(tx, eventId, ids, team.name + ' was disbanded by its leader.')
        if (entry.bookingId) await promote(tx, event)
        return { state: 'CANCELLED' }
      }
      if (entry.bookingId) throw new ConflictException('Submitted rosters are locked')
      if (action === 'leave' && leader)
        throw new ConflictException('Transfer leadership or disband the team')
      if (action === 'submit') {
        if (ids.length < event.minTeamSize || ids.length > event.maxTeamSize)
          throw new ConflictException('Team size is outside the permitted range')
        await tx.team.update({ where: { id: teamId }, data: { invite: null } })
        return allocate(tx, event, ids, teamId)
      }
      const target = 'memberId' in input ? input.memberId : userId
      if (action !== 'rotate' && (target === team.leaderId || !ids.includes(target)))
        throw new ConflictException('Select a current teammate')
      if (action === 'leave' || action === 'remove') {
        await tx.registration.delete({ where: { eventId_userId: { eventId, userId: target } } })
        await notify(tx, eventId, [target], 'You left ' + team.name + '.')
      }
      // Rotating on removal prevents the same link from immediately restoring access.
      await tx.team.update({
        where: { id: teamId },
        data: { leaderId: action === 'transfer' ? target : undefined, invite: randomUUID() },
      })
      return { teamId }
    })
  }
}

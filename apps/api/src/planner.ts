import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common'
import { PrismaClient } from '@krowd/database'
import type { EventPlan } from '@krowd/contracts'
import { z } from 'zod'
import { managesClub, requireAccess } from './access'
import { parse } from './input'
import { LocalAssistant } from './local-assistant'
import { validateRules } from './seats'
import { Current, Sessions, type Actor } from './session'
import { checkVenue } from './venue'

const request = z.strictObject({
  brief: z.string().trim().min(8).max(800),
  location: z.string().trim().min(1).max(150),
  startsAt: z.iso.datetime(),
  minutes: z.int().min(15).max(1440),
  capacity: z.int().min(1).max(1000000),
  teamSize: z.int().min(1).max(100).default(1),
  useModel: z.boolean().default(false),
})

@Controller('api/v2/clubs')
@UseGuards(Sessions)
export class Planner {
  constructor(
    private db: PrismaClient,
    private model: LocalAssistant,
  ) {}
  @Post(':id/plan')
  @HttpCode(200)
  async plan(
    @Current() actor: Actor,
    @Param('id', ParseUUIDPipe) clubId: string,
    @Body() body: unknown,
  ): Promise<EventPlan> {
    const club = await this.db.club.findUniqueOrThrow({ where: { id: clubId } })
    requireAccess(await managesClub(this.db, actor, club))
    const { brief, location, startsAt, minutes, capacity, teamSize, useModel } = parse(
      request,
      body,
    )
    const start = new Date(startsAt)
    if (start.getTime() <= Date.now()) throw new BadRequestException('Choose a future start time')
    const rules = { capacity, minTeamSize: teamSize, maxTeamSize: teamSize }
    validateRules(rules)
    const copy = useModel ? await this.model.draft(brief) : undefined
    if (useModel) requireAccess(await managesClub(this.db, actor, club))
    const duration = minutes * 60000
    const venue = await checkVenue(this.db, club, location, start, duration)
    const checklist = [
      venue.status === 'clear'
        ? 'Confirm the room with the venue coordinator.'
        : 'Check the venue or change the start time before publishing.',
    ]
    if (copy)
      checklist.push(
        'Compare AI wording with your brief. Verify eligibility, timing and any promises before publishing.',
      )
    if (teamSize > 1) {
      const extra = capacity % teamSize
      checklist.push(
        `Plan for ${Math.floor(capacity / teamSize)} teams of ${teamSize}.` +
          (extra ? ` ${extra} spare ${extra === 1 ? 'seat' : 'seats'} left over.` : ''),
      )
    }
    if (capacity >= 100)
      checklist.push('Assign volunteers to separate check-in lanes and test the QR scanners.')
    checklist.push('Check the listing and choose a registration deadline in the editor.')
    return {
      writer: copy ? 'local' : useModel ? 'fallback' : 'brief',
      venue,
      checklist,
      draft: {
        clubId,
        location,
        startsAt,
        endsAt: new Date(start.getTime() + duration).toISOString(),
        ...rules,
        ...(copy ?? {
          title: brief.replace(/\s+/g, ' ').slice(0, 100),
          category: 'Other',
          description: brief,
        }),
      },
    }
  }
}

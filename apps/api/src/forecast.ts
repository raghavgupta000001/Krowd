import { Controller, Get, Param, ParseUUIDPipe, UseGuards } from '@nestjs/common'
import type { TurnoutForecast } from '@krowd/contracts'
import { PrismaClient } from '@krowd/database'
import { managesClub, requireAccess, type Database, type Principal } from './access'
import { Current, Sessions, type Actor } from './session'
import { discoverable } from './event-input'
import {
  backtest,
  clubMean,
  estimate,
  minimumConfirmed,
  minimumHistory,
  type Observation,
} from './turnout'

// Bound the number of event rosters aggregated. A registration counts once,
// including people who checked out or scanned multiple times.
async function observations(tx: Database, clubId: string, now: Date) {
  return tx.$queryRaw<Observation[]>`
    WITH past AS (
      SELECT id,category,"minTeamSize","startsAt","endsAt"
      FROM "Event"
      WHERE "clubId"=${clubId}::uuid AND published AND "cancelledAt" IS NULL
        AND "endsAt"<=${now}
      ORDER BY "endsAt" DESC,id LIMIT 100
    )
    SELECT p.category, p."minTeamSize">1 AS teams,p."startsAt",p."endsAt",
      count(*)::int AS confirmed, count(*) FILTER (WHERE r.status IN ('IN','OUT'))::int AS arrived
    FROM past p JOIN "Booking" b ON b."eventId"=p.id AND b.confirmed
    JOIN "Registration" r ON r."bookingId"=b.id AND r."eventId"=p.id
    GROUP BY p.id,p.category,p."minTeamSize",p."startsAt",p."endsAt"
    HAVING count(*)>=${minimumConfirmed} AND bool_or(r.status IN ('IN','OUT'))
    ORDER BY p."endsAt" DESC,p.id`
}

@Controller('api/v2/events')
@UseGuards(Sessions)
export class Forecasts {
  constructor(private db: PrismaClient) {}
  @Get(':id/forecast')
  forecast(
    @Current() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<TurnoutForecast> {
    return this.db.$transaction((tx) => forecastFor(tx, actor, id, new Date()), {
      isolationLevel: 'RepeatableRead',
    })
  }
}

// Allow the operations plan and its approval to use one consistent database snapshot.
export async function forecastFor(
  tx: Database,
  actor: Principal,
  id: string,
  now: Date,
): Promise<TurnoutForecast> {
  const event = await tx.event.findFirstOrThrow({
    where: { id, ...discoverable, startsAt: { gt: now } },
    select: { club: true, category: true, minTeamSize: true, startsAt: true, endsAt: true },
  })
  requireAccess(await managesClub(tx, actor, event.club))
  const counts = await tx.registration.groupBy({
    by: ['status'],
    where: { eventId: id, booking: { confirmed: true } },
    _count: true,
  })
  const confirmed = counts.reduce((total, c) => total + c._count, 0)
  const arrived = confirmed - (counts.find((c) => c.status === 'REGISTERED')?._count ?? 0)
  const history = await observations(tx, event.club.id, now)
  const result: TurnoutForecast = {
    confirmed,
    arrived,
    history: history.length,
    minimumConfirmed,
    minimumHistory,
    prediction: null,
  }
  const rate = estimate({ ...event, confirmed, teams: event.minTeamSize > 1 }, history)
  if (rate === null) return result
  const evaluation = backtest(history)
  const useMean = evaluation !== null && evaluation.average <= evaluation.neighbors
  const expected = Math.round((useMean ? clubMean(history) : rate) * confirmed)
  result.prediction = {
    expected: Math.min(confirmed, Math.max(arrived, expected)),
    method: useMean ? 'average' : 'neighbors',
    evaluation,
  }
  return result
}

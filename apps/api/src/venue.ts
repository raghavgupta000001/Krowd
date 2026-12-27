import type { Database } from './access'

type Slot = { startsAt: Date; endsAt: Date }
const week = 7 * 86400000

// Half-open intervals allow adjacent events. Never suggest an unchecked time.
export function nextSlot(start: Date, duration: number, calendar: Slot[]) {
  const limit = start.getTime() + week
  let cursor = start.getTime()
  for (const event of [...calendar].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())) {
    if (event.startsAt.getTime() >= cursor + duration) break
    cursor = Math.max(cursor, event.endsAt.getTime())
    if (cursor + duration > limit) return null
  }
  return new Date(cursor)
}

export async function checkVenue(
  db: Database,
  club: { id: string; organizationId: string },
  location: string,
  start: Date,
  duration: number,
  excludeId: string | null = null,
) {
  const calendar = await db.$queryRaw<Slot[]>`
    SELECT e."startsAt", e."endsAt"
    FROM "Event" e JOIN "Club" c ON c.id=e."clubId"
    WHERE c."organizationId"=${club.organizationId}::uuid
      AND e.id IS DISTINCT FROM ${excludeId}::uuid
      AND (e.published OR c.id=${club.id}::uuid)
      AND e."cancelledAt" IS NULL AND e."archivedAt" IS NULL
      AND lower(trim(e.location))=lower(trim(${location}))
      AND e."endsAt" > ${start} AND e."startsAt" < ${new Date(start.getTime() + week)}
    ORDER BY e."startsAt" LIMIT 501`
  if (calendar.length > 500) return { status: 'unchecked' as const }
  const next = nextSlot(start, duration, calendar)
  return next?.getTime() === start.getTime()
    ? { status: 'clear' as const }
    : { status: 'overlap' as const, alternative: next?.toISOString() ?? null }
}

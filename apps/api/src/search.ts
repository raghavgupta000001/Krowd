import { Prisma } from '@krowd/database'
import type { Database } from './access'

// Also search the category when the student uses a related activity name.
const related = new Map<string, string>()
for (const [category, terms] of Object.entries({
  music: 'concert concerts gigs gig band bands singing singer musical',
  tech: 'hackathon hackathons code coding programming software technology',
  gaming: 'esports gaming videogames',
  quiz: 'quizzes trivia quizzing',
  art: 'painting drawing crafts creative illustration',
  sports: 'sport athletics athletic',
  dance: 'dancing choreography',
})) {
  for (const word of terms.split(' ')) related.set(word, category)
}

export function expression(text: string) {
  // Only letters and numbers become lexemes. Operators never come from user input.
  const tokens = new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu))
  return [...tokens]
    .slice(0, 16)
    .map((word) => {
      const alias = related.get(word)
      const prefix = word.length > 2 ? ':*' : ''
      const term = word + prefix
      return alias ? '(' + term + ' | ' + alias + ')' : term
    })
    .join(' & ')
}

export type Scope = {
  campus?: string
  club?: string
  category?: string
  eventId?: string
  from?: string
  until?: string
  size?: number
  teams?: boolean
  open?: boolean
}

// Return IDs only. The caller loads the public fields in the same repeatable-read snapshot.
export async function rankedEvents(
  db: Database,
  text: string,
  scope: Scope,
  take: number,
  skip = 0,
) {
  const words = expression(text)
  if (text && !words) return { ids: [], total: 0 }
  const { campus, club, category, eventId, from, until, size, teams, open } = scope
  const conditions = [
    Prisma.sql`e.published AND e."cancelledAt" IS NULL AND e."archivedAt" IS NULL AND e."endsAt" > now()`,
  ]
  if (campus) conditions.push(Prisma.sql`o.id = ${campus}::uuid`)
  if (club) conditions.push(Prisma.sql`c.id = ${club}::uuid`)
  if (category) conditions.push(Prisma.sql`e.category = ${category}`)
  if (eventId) conditions.push(Prisma.sql`e.id = ${eventId}::uuid`)
  if (from) conditions.push(Prisma.sql`e."startsAt" >= ${from}::timestamptz`)
  if (until) conditions.push(Prisma.sql`e."startsAt" < ${until}::timestamptz`)
  if (size) conditions.push(Prisma.sql`${size} BETWEEN e."minTeamSize" AND e."maxTeamSize"`)
  if (teams) conditions.push(Prisma.sql`e."minTeamSize" > 1`)
  if (open)
    conditions.push(Prisma.sql`
    (e."opensAt" IS NULL OR e."opensAt" <= now()) AND
    (e."closesAt" IS NULL OR e."closesAt" > now())`)

  const fields = Prisma.sql`to_tsvector('simple', e.title || ' ' || e.category || ' ' || e.location || ' ' || e.description)`
  const hosts = Prisma.sql`to_tsvector('simple', c.name || ' ' || o.name)`
  const query = Prisma.sql`to_tsquery('simple', ${words})`
  let score = Prisma.sql`0`
  if (words) {
    conditions.push(Prisma.sql`(${fields} @@ ${query} OR (${fields} || ${hosts}) @@ ${query})`)
    score = Prisma.sql`
      (lower(e.title) = lower(${text}))::int * 10 +
      (strpos(lower(e.title), lower(${text})) > 0)::int * 3 +
      ts_rank(to_tsvector('simple', e.title), ${query}) * 2 +
      ts_rank(${fields} || ${hosts}, ${query})`
  }
  const [row] = await db.$queryRaw<{ ids: string[]; total: number }[]>(Prisma.sql`
    WITH matches AS (
      SELECT e.id, e."startsAt", ${score} AS score
      FROM "Event" e JOIN "Club" c ON c.id = e."clubId"
      JOIN "Organization" o ON o.id = c."organizationId"
      WHERE ${Prisma.join(conditions, ' AND ')}
    )
    SELECT ARRAY(SELECT id FROM matches ORDER BY score DESC, "startsAt", id LIMIT ${take} OFFSET ${skip}) AS ids,
      (SELECT count(*)::int FROM matches) AS total`)
  return row!
}

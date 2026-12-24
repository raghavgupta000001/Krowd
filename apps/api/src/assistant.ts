import { Body, Controller, HttpCode, Post } from '@nestjs/common'
import { PrismaClient, type Prisma } from '@krowd/database'
import type { Answer } from '@krowd/contracts'
import { z } from 'zod'
import { categories, discoverable } from './event-input'
import { parse } from './input'
import { LocalAssistant } from './local-assistant'
import { interpret } from './questions'
import { rankedEvents } from './search'

const input = z.strictObject({
  preference: z.string().trim().max(100).optional(),
  useModel: z.boolean().default(false),
  question: z.string().trim().min(2).max(240),
  eventId: z.uuid().optional(),
  campus: z.uuid().optional(),
  category: z.enum(categories).optional(),
  from: z.iso.datetime().optional(),
  until: z.iso.datetime().optional(),
  offset: z.int().min(-720).max(840).default(330),
})

// Keep user records, tokens, assignments, passes and unpublished content out of retrieval.
const fields = {
  id: true,
  title: true,
  startsAt: true,
  endsAt: true,
  description: true,
  location: true,
  category: true,
  opensAt: true,
  closesAt: true,
  capacity: true,
  minTeamSize: true,
  maxTeamSize: true,
  club: { select: { name: true, organization: { select: { name: true } } } },
  _count: {
    select: {
      registrations: { where: { booking: { confirmed: true } } },
      bookings: { where: { confirmed: false } },
    },
  },
} as const
type Event = Prisma.EventGetPayload<{ select: typeof fields }>

function evidence(event: Event, offset: number, now: number) {
  const time = (date: Date) =>
    new Date(date.getTime() + offset * 60000).toLocaleString('en-IN', {
      timeZone: 'UTC',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    })
  const { minTeamSize: min, maxTeamSize: max, opensAt, closesAt, endsAt, capacity } = event
  const seats = capacity === null ? null : Math.max(0, capacity - event._count.registrations)
  const waiting = event._count.bookings > 0 || (seats !== null && seats < min)
  const deadline = closesAt ?? endsAt
  const registration =
    opensAt && opensAt.getTime() > now
      ? 'Registration opens ' + time(opensAt) + '.'
      : deadline.getTime() <= now
        ? 'Registration has closed.'
        : (waiting
            ? 'Waitlist only.'
            : seats === null
              ? 'Registration is open.'
              : seats + (seats === 1 ? ' seat remains.' : ' seats remain.')) +
          ' Registration closes ' +
          time(deadline) +
          '.'
  const description = event.description.trim()
  return {
    overview: description
      ? description.length > 260
        ? description.slice(0, 257) + '…'
        : description
      : event.category + ' event hosted by ' + event.club.name + '.',
    registration,
    team:
      max === 1
        ? 'Register individually.'
        : 'Register in teams of ' + (min === max ? min : min + '–' + max) + '.',
    schedule: 'Starts ' + time(event.startsAt) + ' and ends ' + time(endsAt) + '.',
    venue: 'Venue is ' + event.location + '.',
    host: 'Hosted by ' + event.club.name + ' at ' + event.club.organization.name + '.',
  }
}

const empty = (message: string): Answer => ({ mode: 'catalog', message, sources: [] })

@Controller('api/v2/assistant')
export class Assistant {
  constructor(
    private db: PrismaClient,
    private model: LocalAssistant,
  ) {}

  @Post()
  @HttpCode(200)
  async ask(@Body() body: unknown): Promise<Answer> {
    const { question, offset, useModel, preference, ...scope } = parse(input, body)
    const intent = interpret(question, scope, offset)
    if (intent.refusal !== undefined) return empty(intent.refusal)
    const retrieve = () =>
      this.db.$transaction(
        async (tx) => {
          const { ids } = await rankedEvents(tx, intent.text, intent.filters, 3)
          if (!ids.length) return []
          const events = await tx.event.findMany({
            where: { id: { in: ids }, ...discoverable, endsAt: { gt: new Date() } },
            select: fields,
          })
          return events.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
        },
        { isolationLevel: 'RepeatableRead' },
      )
    const candidates = await retrieve()
    if (!candidates.length)
      return empty('No matching public events right now. Try a different topic or date.')
    // Model inference never holds a database transaction or receives internal IDs.
    const picks = useModel
      ? await this.model.compose(
          preference ? question + ' I prefer ' + preference : question,
          candidates.map((event) => ({
            title: event.title,
            campus: event.club.organization.name,
            facts: evidence(event, offset, Date.now()),
          })),
        )
      : undefined
    const selected =
      picks ??
      candidates.slice(0, 3).map((_, i) => ({
        source: i + 1,
        lead: intent.focus,
        detail: intent.focus === 'registration' ? ('team' as const) : ('registration' as const),
      }))
    // A host may close the event or a last seat may sell while the model is running.
    const current = useModel && this.model.enabled ? await retrieve() : candidates
    const sources: Answer['sources'] = []
    for (const pick of selected) {
      const event = current.find((e) => e.id === candidates[pick.source - 1]?.id)
      if (!event) continue
      const facts = evidence(event, offset, Date.now())
      const lead = intent.focus === 'overview' ? pick.lead : intent.focus
      const detail =
        pick.detail !== lead ? pick.detail : lead === 'registration' ? 'team' : 'registration'
      sources.push({
        id: event.id,
        title: event.title,
        campus: event.club.organization.name,
        startsAt: event.startsAt.toISOString(),
        facts: [facts[lead], facts[detail]],
      })
    }
    if (!sources.length)
      return empty('These listings changed while I was checking. Please ask again.')
    return {
      canRefine: this.model.enabled,
      mode: picks ? 'local' : 'catalog',
      message: picks
        ? 'Here’s my pick from the public listings.'
        : sources.length === 1
          ? 'Here’s what the event listing says.'
          : 'Here are some matching events.',
      sources,
    }
  }
}

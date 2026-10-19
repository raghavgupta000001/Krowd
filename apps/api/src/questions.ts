import type { Scope } from './search'

const filler = new Set(
  (
    'a about activities activity all am an and any are around as at be best by campus can college could do does event events ' +
    'find for from give happening have i in is it join like list looking me my of on or please recommend show some suggest tell ' +
    'that the there these this those to upcoming attend need go friend someone live learn try something participate taking part should pick want what whats which with would you your ' +
    'where when how many venue location time date start starts end ends close schedule held will take place ' +
    'organizer host hosts hosting who runs registration register registrations sign up signup open closes deadline ' +
    'seat seats available left remaining still waitlist now today tomorrow weekend team teams size people members students ' +
    'person players solo alone individual individually pair pairs two duo duos group groups'
  ).split(' '),
)

export function interpret(question: string, scope: Scope, offset: number, now = Date.now()) {
  const numbers = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
  const q = question
    .toLowerCase()
    .replace(
      /\b((?:team|group)s? of )(one|two|three|four|five|six|seven|eight|nine|ten)\b/g,
      (_, prefix: string, word: string) => prefix + (numbers.indexOf(word) + 1),
    )
    .replace(/['’]s\b/g, '')
  if (
    /\b(passwords?|emails?|phone|roster|attendees?|participants?|private|tokens?|passes|qr|bookings?|my registration|my status|ignore|instructions?|system prompt)\b/.test(
      q,
    )
  )
    return {
      refusal:
        'I can only look up public event details. Check My events for your own registrations and passes.',
    }
  if (/\b(fees?|costs?|price|pay|refunds?|free)\b/.test(q))
    return {
      refusal: 'The catalog has no verified price information. Please ask the event organizer.',
    }

  const filters = { ...scope }
  const number =
    q.match(/\b(?:teams?|groups?) of (\d+)\b/) ??
    q.match(/\b(\d+)[ -](?:members?|people|players?|students?|person)\b/)
  if (number) filters.size = Number(number[1])
  else if (/\b(pair|pairs|two|duo|duos|with (?:a |my )?friend)\b/.test(q)) filters.size = 2
  else if (/\b(solo|alone|individual|individually)\b/.test(q)) filters.size = 1
  else if (!scope.eventId && /\b(teams|groups|team events?|group events?)\b/.test(q))
    filters.teams = true
  if (number && (!filters.size || filters.size > 100))
    return { refusal: 'Team sizes can range from 1 to 100 people.' }
  if (scope.eventId) delete filters.size
  if (
    !scope.eventId &&
    /\b(open now|still open|open registration|open for registration|can i join now)\b/.test(q)
  )
    filters.open = true
  const day = q.match(/\b(today|tomorrow|weekend)\b/)?.[0]
  if (day) {
    // Offset is minutes east of UTC. Match local start dates, just like Discover.
    const local = new Date(now + offset * 60000)
    const start = local.setUTCHours(0, 0, 0, 0) - offset * 60000
    const weekday = local.getUTCDay()
    const shift = day === 'weekend' ? (weekday === 0 ? 0 : 6 - weekday) : Number(day === 'tomorrow')
    const duration = day === 'weekend' && weekday !== 0 ? 2 : 1
    filters.from = new Date(
      Math.max(start + shift * 86400000, scope.from ? Date.parse(scope.from) : 0),
    ).toISOString()
    filters.until = new Date(
      Math.min(
        start + (shift + duration) * 86400000,
        scope.until ? Date.parse(scope.until) : Infinity,
      ),
    ).toISOString()
  }
  const terms = (q.match(/[\p{L}\p{N}]+/gu) ?? []).filter(
    (word) => !filler.has(word) && word !== number?.[1],
  )
  const focus = /\b(regist\w*|open|deadline|closes?|seats?|waitlist|available|sign up)\b/.test(q)
    ? 'registration'
    : /\b(teams?|groups?|members?|solo|alone|pairs?|duos?|people|friend)\b/.test(q)
      ? 'team'
      : /\b(where|venue|location)\b/.test(q)
        ? 'venue'
        : /\b(when|time|date|schedule|starts?|ends?)\b/.test(q)
          ? 'schedule'
          : /\b(host\w*|who|organizer)\b/.test(q)
            ? 'host'
            : 'overview'
  if (
    !terms.length &&
    !scope.eventId &&
    !day &&
    !filters.size &&
    !filters.teams &&
    !filters.open &&
    focus === 'overview' &&
    !/\b(events?|activities|upcoming|happening)\b/.test(q)
  )
    return { refusal: 'Try a topic, college or event name.' }
  return { filters, text: scope.eventId ? '' : terms.join(' '), focus } as const
}

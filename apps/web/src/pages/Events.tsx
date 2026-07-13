import { useEffect, useState } from 'react'
import { api, message, roleName, type CampusEvent, type College, type Change } from '@/lib/api'
import { Button } from '@/components/ui/button'

export default function Events({ college, change }: { college: College; change: Change }) {
  const [events, setEvents] = useState<CampusEvent[]>()
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    api<CampusEvent[]>('/organizations/' + college.id + '/events')
      .then((rows) => {
        if (active) setEvents(rows)
      })
      .catch((err) => setError(message(err)))
    return () => {
      active = false
    }
  }, [college])
  return (
    <section className="stack">
      <div className="panel border-l-8" style={{ borderLeftColor: college.color }}>
        <p className="eyebrow">{roleName(college.role ?? 'Visitor')}</p>
        <h1>{college.name}</h1>
        <div className="flex flex-wrap gap-3">
          {college.clubs.map((c) => (
            <span key={c.id} className="rounded-full bg-slate-100 px-3 py-1 text-sm">
              {c.name}
              {c.admin ? ' · Club admin' : ''}
            </span>
          ))}
        </div>
        {college.clubs
          .flatMap((c) => c.duties)
          .map((d) => (
            <p key={d.id} className="mt-3">
              {d.title} · {roleName(d.role)}
            </p>
          ))}
      </div>
      <h2>Upcoming events</h2>
      {error ? (
        <p role="alert">{error}</p>
      ) : !events ? (
        <p>Loading events…</p>
      ) : !events.length ? (
        <p>No upcoming events at this college.</p>
      ) : (
        events.map((event) => (
          <article
            className="panel flex flex-wrap items-center justify-between gap-5"
            key={event.id}
          >
            <div>
              <p className="eyebrow">{event.club.name}</p>
              <h2>{event.title}</h2>
              <p>
                {new Date(event.startsAt).toLocaleString()} · {event.location}
              </p>
            </div>
            <Button disabled={event.joined} onClick={() => change('/events/' + event.id + '/join')}>
              {event.joined ? 'Registered' : 'Join event'}
            </Button>
          </article>
        ))
      )}
    </section>
  )
}

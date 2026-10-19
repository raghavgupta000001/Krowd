import { availability, countdown, useLive } from '@/lib/live'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowUpRight, CalendarDays, MapPin } from 'lucide-react'
import AskEigen from './AskEigen'
import Enrollment from './Enrollment'
import { Artwork, Grid, Save } from './Events'
import {
  formatGroup,
  seats,
  hasWaitlist,
  date,
  time,
  phase,
  when,
  useResource,
  type Personal,
  type Directory,
  type Listing,
  type Results,
  type Reader,
} from '@/lib/catalog'

function Loading({ error }: { error?: string }) {
  return error ? (
    <p role="alert">
      {error} ·{' '}
      <Link className="underline" to="/">
        Discover events
      </Link>
    </p>
  ) : (
    <p role="status" className="py-10">
      Loading…
    </p>
  )
}

export function Detail({ reader }: { reader: Reader }) {
  const { id } = useParams()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const [revision, reload] = useState(0)
  const path = '/events/' + id
  const feed = useLive(path)
  const { data: initial, error } = useResource<Listing>(path, revision + feed.revision)
  if (!initial) return <Loading error={error} />
  const event = availability(initial, feed.snapshot)
  const mine = reader.library?.find((e) => e.id === event.id)
  const status = phase(event)
  const deadline = event.closesAt ?? event.endsAt
  const open =
    ['Live', 'Open'].includes(status) &&
    Date.parse(deadline) > now &&
    (!event.opensAt || Date.parse(event.opensAt) <= now)
  const club = event.club
  return (
    <article className="stack py-8">
      <Link className="flex items-center gap-2 font-bold text-sm" to="/">
        <ArrowLeft size={16} />
        Discover events
      </Link>
      <div className="detail-art">
        <Artwork event={event} />
      </div>
      <div className="grid gap-6 md:grid-cols-[1.8fr_1fr]">
        <div className="stack content-start wrap-anywhere">
          <p className="eyebrow">
            {event.category} · {status}
          </p>
          <h1 className="page-title">{event.title}</h1>
          <p>
            Hosted by{' '}
            <Link className="underline" to={'/clubs/' + club.id}>
              {club.name}
            </Link>{' '}
            at{' '}
            <Link className="underline" to={'/campuses/' + club.organization.id}>
              {club.organization.name}
            </Link>
          </p>
          <p className="whitespace-pre-line leading-7 text-slate-700">{event.description}</p>
          {!event.cancelledAt && !event.archivedAt && Date.parse(event.endsAt) > now && (
            <AskEigen key={event.id} scope={{ eventId: event.id }} />
          )}
        </div>
        <aside className="panel stack text-sm self-start">
          <div className="flex gap-3 items-start">
            <CalendarDays size={19} />
            <div>
              <strong>{when(event.startsAt)}</strong>
              <p>
                Until{' '}
                {date(event.startsAt) === date(event.endsAt)
                  ? time(event.endsAt)
                  : when(event.endsAt)}
              </p>
            </div>
          </div>
          <p className="flex gap-3">
            <MapPin size={19} />
            {event.location}
          </p>
          {open && <p>Registration closes {when(deadline)}</p>}
          {event.opensAt &&
            Date.parse(event.opensAt) > now &&
            !event.cancelledAt &&
            !event.archivedAt && (
              <div className="rounded-xl bg-[#122624] p-4 text-white">
                <p>Registration opens {when(event.opensAt)}</p>
                <p className="font-bold text-3xl tabular-nums text-[#c8ff60] mt-2">
                  {countdown(Date.parse(event.opensAt) - now)}
                </p>
              </div>
            )}
          {event.capacity &&
            !event.cancelledAt &&
            !event.archivedAt &&
            now < Date.parse(event.endsAt) && (
              <div>
                <div className="flex justify-between gap-2 text-xs font-bold">
                  <span>
                    {event._count.registrations} / {event.capacity} confirmed
                  </span>
                  <span>{feed.live ? 'Live updates' : 'Periodic updates'}</span>
                </div>
                <progress
                  aria-label="Seats filled"
                  className="w-full h-2 accent-emerald-600"
                  max={event.capacity}
                  value={event._count.registrations}
                />
              </div>
            )}
          <div className="flex items-center justify-between gap-2">
            <strong>
              {formatGroup(event)} · {event.capacity ? seats(event.capacity) : 'Unlimited seats'}
            </strong>
            {((!event.cancelledAt && !event.archivedAt) || !!mine?.saves.length) && (
              <Save reader={reader} event={event} />
            )}
          </div>
          {!open && <strong>{status === 'Live' ? 'Registration closed' : status}</strong>}
          {reader.library ? (
            <Enrollment
              reload={() => reload((n) => n + 1)}
              sync={
                mine?.registrations.length
                  ? (event.minTeamSize > 1 ? (event.liveChange?.revision ?? 0) : feed.queueChange) +
                    feed.revision
                  : 0
              }
              key={event.id}
              event={event}
              open={open}
              change={reader.change}
            />
          ) : (
            open && (
              <>
                {hasWaitlist(event) ? <p>Waitlist open</p> : null}
                <Link
                  className="primary text-center"
                  to="/login"
                  state={{ back: '/events/' + event.id + window.location.hash }}
                >
                  Sign in to join
                </Link>
              </>
            )
          )}
        </aside>
      </div>
    </article>
  )
}

function Hosted({ reader, scope }: { reader: Reader; scope: string }) {
  const [params, set] = useSearchParams()
  const page = Number(params.get('page') || 1)
  const { data, error } = useResource<Results>('/catalog?' + scope + '&page=' + page)
  if (!data) return <Loading error={error} />
  if (!data.items.length) return <p>No upcoming events here yet.</p>
  return (
    <>
      <Grid reader={reader} items={data.items} />
      {data.pages > 1 && (
        <div className="pagination">
          <button disabled={page <= 1} onClick={() => set({ page: String(page - 1) })}>
            Previous
          </button>
          {page} / {data.pages}
          <button disabled={page >= data.pages} onClick={() => set({ page: String(page + 1) })}>
            Next
          </button>
        </div>
      )}
    </>
  )
}

export function Campuses({ reader }: { reader: Reader }) {
  const { campus, club } = useParams()
  const { data, error } = useResource<Directory>('/campuses')
  if (!data) return <Loading error={error} />
  if (!campus && !club)
    return (
      <section className="stack py-9">
        <h1 className="page-title">Colleges</h1>
        {!data.length && <p>No colleges yet.</p>}
        <div className="event-grid">
          {data.map((c) => (
            <Link
              className="panel"
              key={c.id}
              style={{ borderLeftColor: c.color }}
              to={'/campuses/' + c.id}
            >
              <ArrowUpRight className="float-right" />
              <h2 className="font-bold text-xl mb-2">{c.name}</h2>
              {c.clubs.length} clubs
            </Link>
          ))}
        </div>
      </section>
    )
  const org = data.find((c) => c.id === campus || c.clubs.some((k) => k.id === club))
  if (!org) return <Loading error="Host not found" />
  const group = org.clubs.find((c) => c.id === club)
  return (
    <section className="stack py-9">
      <Link
        to={club ? '/campuses/' + org.id : '/campuses'}
        className="flex items-center gap-2 text-sm font-bold"
      >
        <ArrowLeft size={16} />
        {club ? org.name : 'Colleges'}
      </Link>
      <header className="panel stack" style={{ borderLeftColor: org.color }}>
        <p className="eyebrow">{club ? 'Club' : 'College'}</p>
        <h1 className="page-title">{group?.name ?? org.name}</h1>
        {!club && (
          <div className="flex flex-wrap gap-2">
            {org.clubs.map((c) => (
              <Link key={c.id} className="secondary" to={'/clubs/' + c.id}>
                {c.name} ↗
              </Link>
            ))}
          </div>
        )}
      </header>
      <h2 className="text-xl font-bold">Upcoming events</h2>
      <Hosted scope={club ? 'club=' + club : 'campus=' + org.id} reader={reader} />
    </section>
  )
}

type Notice = {
  id: number
  event: { id: string; title: string }
  message: string
  createdAt: string
}
function History() {
  const { data, error } = useResource<Notice[]>('/me/notices')
  if (!data) return <Loading error={error} />
  if (!data.length) return null
  return (
    <section className="panel">
      <h2 className="font-bold text-xl">Recent activity</h2>
      <ol className="divide-y mt-2">
        {data.map((n) => (
          <li key={n.id} className="py-3">
            <div className="flex flex-wrap justify-between gap-2">
              <Link className="font-bold underline" to={'/events/' + n.event.id}>
                {n.event.title}
              </Link>
              <time className="text-sm" dateTime={n.createdAt}>
                {when(n.createdAt)}
              </time>
            </div>
            <p className="mt-1 text-sm">{n.message}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}

export function Library({ reader, saved = false }: { reader: Reader; saved?: boolean }) {
  const [past, setPast] = useState(false)
  // Another participant can change a team or free up seats while this tab is open.
  const { data: library, error } = useResource<Personal[]>('/me/events', reader.library)
  if (!library) return <Loading error={error} />
  const items = library.filter((e) =>
    saved
      ? e.saves.length
      : e.registrations.length &&
        ['Completed', 'Cancelled', 'Archived'].includes(phase(e)) === past,
  )
  return (
    <section className="stack py-8">
      <h1 className="page-title">{saved ? 'Saved events' : 'My events'}</h1>
      {!saved && (
        <div className="chips">
          <button aria-pressed={!past} onClick={() => setPast(false)}>
            Upcoming
          </button>
          <button aria-pressed={past} onClick={() => setPast(true)}>
            Past & cancelled
          </button>
        </div>
      )}
      {items.length ? (
        <Grid items={items} reader={{ ...reader, library }} />
      ) : (
        <section className="panel">
          Nothing here yet.{' '}
          <Link className="underline" to="/">
            Explore events
          </Link>
        </section>
      )}
      {!saved && <History />}
    </section>
  )
}

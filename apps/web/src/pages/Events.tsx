import AskEigen from './AskEigen'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowRight,
  Bookmark,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Search,
  Sparkles,
  SlidersHorizontal,
} from 'lucide-react'
import {
  categories,
  formatGroup,
  seats,
  hasWaitlist,
  phase,
  useResource,
  when,
  type Directory,
  type Listing,
  type Reader,
  type Results,
} from '@/lib/catalog'
import concert from '../art/concert.webp'
import campus from '../art/campus.webp'
import './events.css'

export function Artwork({ event }: { event: Listing }) {
  const tile = ['Tech', 'Dance', 'Sports', 'Quiz', 'Art', 'Gaming'].indexOf(event.category)
  if (event.poster || event.category === 'Music') {
    return (
      <img
        className="cover"
        src={event.poster ? '/api/v2/events/' + event.id + '/poster' : concert}
        alt=""
      />
    )
  }
  if (tile < 0) return <div className="cover pattern" />
  return (
    <div
      className="cover"
      style={{
        backgroundImage: 'url(' + campus + ')',
        backgroundSize: '202% 303%',
        backgroundPosition: (tile % 2 ? '100%' : '0%') + ' ' + Math.floor(tile / 2) * 50 + '%',
      }}
    />
  )
}

export function Save({ event, reader }: { event: Listing; reader: Reader }) {
  const navigate = useNavigate()
  const saved = !!reader.library?.find((e) => e.id === event.id)?.saves.length
  return (
    <button
      type="button"
      className="save"
      aria-pressed={saved}
      aria-label={(saved ? 'Unsave ' : 'Save ') + event.title}
      onClick={() => {
        if (!reader.library) {
          navigate('/login', { state: { back: '/events/' + event.id } })
          return
        }
        void reader.change('/events/' + event.id + '/bookmark', undefined, saved ? 'DELETE' : 'PUT')
      }}
    >
      <Bookmark size={18} fill={saved ? 'currentColor' : 'none'} />
    </button>
  )
}

export function Grid({ items, reader }: { items: Listing[]; reader: Reader }) {
  return (
    <div className="event-grid">
      {items.map((event) => {
        const status = phase(event)
        const joined = reader.library?.find((e) => e.id === event.id)?.registrations[0]
        return (
          <article className="event-card" key={event.id}>
            <Link to={'/events/' + event.id}>
              <div className="picture">
                <Artwork event={event} />
                <span>
                  {event.category}
                  {event.minTeamSize > 1 && ' · ' + formatGroup(event)}
                </span>
              </div>
              <div className="event-info">
                <p className="schedule">{when(event.startsAt)}</p>
                <h3>{event.title}</h3>
                <p>
                  <MapPin size={15} />
                  {event.location} · {event.club.organization.name}
                </p>
                {status !== 'Open' && <b>{status}</b>}{' '}
                {joined && !event.cancelledAt ? (
                  <b>
                    {!joined.booking
                      ? 'Forming team'
                      : joined.booking.confirmed
                        ? 'Confirmed'
                        : 'Waitlisted'}
                  </b>
                ) : (
                  status === 'Open' &&
                  event.capacity && (
                    <b>
                      {hasWaitlist(event)
                        ? 'Waitlist'
                        : seats(event.capacity - event._count.registrations) + ' left'}
                    </b>
                  )
                )}
              </div>
            </Link>
            {((!event.cancelledAt && !event.archivedAt) ||
              reader.library?.some((e) => e.id === event.id && e.saves.length)) && (
              <Save event={event} reader={reader} />
            )}
          </article>
        )
      })}
    </div>
  )
}

function Spotlight({ items, reader }: { items: Listing[]; reader: Reader }) {
  const [index, setIndex] = useState(0)
  const event = items[index % items.length]
  if (!event) return null
  return (
    <section className="spotlight" aria-label="Featured events">
      <Artwork event={event} />
      <div className="spot-content" aria-live="polite">
        <div className="kicker">
          <Sparkles size={15} />
          Featured event
        </div>
        <h1>{event.title}</h1>
        <div className="hero-meta">
          <span>
            <CalendarDays />
            {when(event.startsAt)}
          </span>
          <span>
            <MapPin />
            {event.club.organization.name}
          </span>
        </div>
        <div className="hero-actions">
          <Link to={'/events/' + event.id}>
            View event <ArrowRight size={18} />
          </Link>
          {((!event.cancelledAt && !event.archivedAt) ||
            reader.library?.some((e) => e.id === event.id && e.saves.length)) && (
            <Save event={event} reader={reader} />
          )}
        </div>
      </div>
      {items.length > 1 && (
        <div className="carousel">
          <span>
            {index + 1} / {items.length}
          </span>
          <button
            aria-label="Previous featured event"
            onClick={() => setIndex((index + items.length - 1) % items.length)}
          >
            <ChevronLeft />
          </button>
          <button
            aria-label="Next featured event"
            onClick={() => setIndex((index + 1) % items.length)}
          >
            <ChevronRight />
          </button>
        </div>
      )}
    </section>
  )
}

export default function Events({ reader }: { reader: Reader }) {
  const [params, set] = useSearchParams()
  const { data: directory } = useResource<Directory>('/campuses')
  const [pending, update] = useState<{ source: string; text: string }>()
  const [show, setShow] = useState(params.has('campus') || params.has('day'))
  const query = params.get('q') ?? ''
  const search = pending?.source === query ? pending.text : query
  useEffect(() => {
    const timeout = setTimeout(() => {
      if (search.trim() === query || !pending) return
      const next = new URLSearchParams(params)
      next.delete('page')
      if (search.trim()) next.set('q', search.trim())
      else next.delete('q')
      set(next, { replace: true })
      update(undefined)
    }, 250)
    return () => clearTimeout(timeout)
  }, [search, query, params, set, pending])
  const updateFilter = (name: string, value: string) => {
    const next = new URLSearchParams(params)
    if (name !== 'page') next.delete('page')
    if (value) next.set(name, value)
    else next.delete(name)
    set(next)
  }
  const filters = new URLSearchParams()
  for (const key of ['category', 'campus', 'page', 'q'])
    if (params.get(key)) filters.set(key, params.get(key)!)
  const day = params.get('day')
  if (day && Number.isFinite(Date.parse(day))) {
    const from = new Date(day + 'T00:00')
    if (Number.isFinite(from.getTime())) {
      filters.set('from', from.toISOString())
      from.setDate(from.getDate() + 1)
      filters.set('until', from.toISOString())
    }
  }
  const scope = Object.fromEntries([...filters].filter(([name]) => name !== 'page' && name !== 'q'))
  const { data, error } = useResource<Results>('/catalog?' + filters.toString())
  const page = Number(params.get('page') ?? 1)
  const clear = () => {
    update(undefined)
    set({})
  }
  const items = data?.items ?? []
  const feature = [...items]
    .sort((a, b) => Number(b.category === 'Music') - Number(a.category === 'Music'))
    .slice(0, 3)
  return (
    <>
      {!filters.size && <Spotlight items={feature} reader={reader} />}
      <section className="discover">
        <div className="browse-head">
          <h2>Explore events</h2>
          <label className="search-box">
            <Search size={18} />
            <input
              id="event-search"
              type="search"
              aria-label="Search events"
              placeholder="Search events, clubs, colleges..."
              value={search}
              maxLength={100}
              onChange={(e) => update({ source: query, text: e.target.value })}
            />
            <kbd>Ctrl K</kbd>
          </label>
        </div>
        <div className="filter-bar">
          <div className="chips">
            {['All', ...categories].map((c) => (
              <button
                key={c}
                aria-pressed={(params.get('category') || 'All') === c}
                onClick={() => updateFilter('category', c === 'All' ? '' : c)}
              >
                {c}
              </button>
            ))}
          </div>
          <button className="filter-btn" aria-expanded={show} onClick={() => setShow(!show)}>
            <SlidersHorizontal size={16} />
            Filters{params.has('campus') || day ? ' •' : ''}
          </button>
        </div>
        {show && (
          <div className="advanced">
            <label>
              College
              <select
                value={params.get('campus') || ''}
                onChange={(e) => updateFilter('campus', e.target.value)}
              >
                <option value="">All colleges</option>
                {directory?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Start date
              <input
                type="date"
                value={day || ''}
                onChange={(e) => updateFilter('day', e.target.value)}
              />
            </label>
            <button onClick={clear}>Reset</button>
          </div>
        )}
        <AskEigen key={JSON.stringify([scope, query])} scope={scope} initial={query} />
        {error ? (
          <p role="alert">{error}</p>
        ) : !data ? (
          <p role="status">Loading events…</p>
        ) : !items.length ? (
          <div className="panel">
            No events found.{' '}
            <button className="underline" onClick={clear}>
              Clear filters
            </button>
          </div>
        ) : (
          <Grid items={items} reader={reader} />
        )}
        {data && data.pages > 1 && (
          <div className="pagination">
            <button disabled={page === 1} onClick={() => updateFilter('page', String(page - 1))}>
              Previous
            </button>
            {page} / {data.pages}
            <button
              disabled={page >= data.pages}
              onClick={() => updateFilter('page', String(page + 1))}
            >
              Next
            </button>
          </div>
        )}
      </section>
    </>
  )
}

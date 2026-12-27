import Copilot from './Copilot'
import Forecast from './Forecast'
import type { EventPlan } from '@krowd/contracts'
import Planner from './Planner'
import { useLive } from '@/lib/live'
import { useState, useEffect, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { type Change } from '@/lib/api'
import {
  formatGroup,
  categories,
  phase,
  useResource,
  when,
  type Listing,
  type Host,
} from '@/lib/catalog'

type Managed = Listing & { inside: number; _count: { saves: number } }
type StudioData = { events: Managed[]; clubs: Host[] }
type Attendee = { _id: string; user: { name: string }; status: string; team?: string }
type RosterData =
  | { type: 'INDIVIDUAL'; data: Attendee[] }
  | {
      type: 'TEAM'
      data: { teamName: string; members: { _id: string; name: string; status: string }[] }[]
    }

function local(iso?: string | null) {
  if (!iso) return ''
  const time = new Date(iso)
  return new Date(time.getTime() - time.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
function Editor({
  event,
  draft,
  clubs,
  close,
  change,
}: {
  event?: Managed
  draft?: EventPlan['draft']
  clubs: Host[]
  close: () => void
  change: Change
}) {
  const initial = event ?? (draft && { ...draft, opensAt: null, closesAt: null })
  const [teams, setTeams] = useState((initial?.minTeamSize ?? 1) > 1)
  const [step, setStep] = useState(1)
  const [problem, setProblem] = useState('')
  const [review, setReview] = useState({
    title: '',
    description: '',
    location: '',
    minTeamSize: 1,
    maxTeamSize: 1,
    capacity: null as number | null,
    startsAt: '',
    endsAt: '',
  })
  const [poster, setPoster] = useState('')
  useEffect(
    () => () => {
      if (poster) URL.revokeObjectURL(poster)
    },
    [poster],
  )
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setProblem('')
    if (step === 1) {
      setStep(2)
      return
    }
    const raw = new FormData(e.currentTarget)
    const field = (name: string) => String(raw.get(name) ?? '').trim()
    const instant = (name: string) => (field(name) ? new Date(field(name)).toISOString() : null)
    const startsAt = instant('startsAt')!
    const endsAt = instant('endsAt')!
    const opensAt = instant('opensAt')
    const closesAt = instant('closesAt')
    if (endsAt <= startsAt || Date.parse(endsAt) <= Date.now())
      return setProblem('Choose an end time after the start and in the future.')
    if ((opensAt && opensAt >= (closesAt ?? endsAt)) || (closesAt && closesAt > endsAt))
      return setProblem(
        'Registration must open before it closes and close by the end of the event.',
      )
    const minTeamSize = teams ? Number(field('minTeamSize')) : 1
    const maxTeamSize = teams ? Number(field('maxTeamSize')) : 1
    const capacity = Number(field('capacity')) || null
    if (minTeamSize > maxTeamSize) return setProblem('Minimum team size exceeds the maximum.')
    if (capacity && capacity < maxTeamSize)
      return setProblem('Capacity must fit the largest allowed team.')
    const details = {
      minTeamSize,
      maxTeamSize,
      capacity,
      title: field('title'),
      category: field('category'),
      description: field('description'),
      location: field('location'),
      startsAt,
      endsAt,
      opensAt,
      closesAt,
    }
    if (step === 2) {
      setReview(details)
      setStep(3)
      return
    }
    const publish =
      !draft && (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'publish'
    const form = new FormData()
    form.append('event', JSON.stringify({ ...details, published: event?.published || publish }))
    const file = raw.get('poster')
    if (file instanceof File && file.size) form.append('poster', file)
    if (
      await change(
        event ? '/events/' + event.id : '/clubs/' + field('clubId') + '/events',
        form,
        event ? 'PATCH' : 'POST',
      )
    )
      close()
  }
  const picture = poster || (event?.poster ? '/api/v2/studio/' + event.id + '/poster' : '')
  return (
    <form onSubmit={submit} className="panel stack max-w-2xl mx-auto">
      <p className="eyebrow">Event studio · Step {step} of 3</p>
      <h1>{['Event details', 'Schedule', 'Review event'][step - 1]}</h1>
      {draft && (
        <p className="text-sm">
          Review the suggested details. The venue check only covers the original plan. Save a
          private draft here and publish it later from Studio.
        </p>
      )}
      <div className={step === 1 ? 'stack' : 'hidden'}>
        {event ? (
          <p>
            {event.club.name} · {event.club.organization.name}
          </p>
        ) : (
          <label>
            Host club
            <select name="clubId" defaultValue={draft?.clubId} required>
              {clubs.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.organization.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Title
          <input
            name="title"
            defaultValue={initial?.title}
            required
            minLength={2}
            maxLength={100}
          />
        </label>
        <label>
          Category
          <select name="category" defaultValue={initial?.category}>
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          About the event
          <textarea
            name="description"
            className="block w-full border border-slate-300 p-3 rounded-xl"
            rows={5}
            maxLength={5000}
            defaultValue={initial?.description}
          />
        </label>
        <label>
          Cover image · JPEG, PNG or WebP, up to 5 MB
          <input
            name="poster"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file && file.size > 5242880) {
                e.target.value = ''
                setProblem('Choose a smaller file.')
                setPoster('')
                return
              }
              setProblem('')
              setPoster(file ? URL.createObjectURL(file) : '')
            }}
          />
        </label>
      </div>
      <div className={step === 2 ? 'stack' : 'hidden'}>
        <label>
          Venue
          <input
            name="location"
            required={step === 2}
            maxLength={150}
            defaultValue={initial?.location}
          />
        </label>
        <p className="text-sm">
          Times use {Intl.DateTimeFormat().resolvedOptions().timeZone}. Leave registration times
          blank to accept entries from publication until the end.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          {(['startsAt', 'endsAt', 'opensAt', 'closesAt'] as const).map((key, i) => (
            <label key={key}>
              {['Starts', 'Ends', 'Registration opens', 'Registration closes'][i]}
              <input
                type="datetime-local"
                name={key}
                required={step === 2 && i < 2}
                defaultValue={local(initial?.[key])}
              />
            </label>
          ))}
        </div>
        <label>
          Registration format
          <select
            value={teams ? 'team' : 'individual'}
            onChange={(e) => setTeams(e.target.value === 'team')}
          >
            <option value="individual">Individual</option>
            <option value="team">Team</option>
          </select>
        </label>
        {teams && (
          <div className="grid gap-4 sm:grid-cols-2">
            <label>
              Minimum team size
              <input
                type="number"
                name="minTeamSize"
                required
                min={2}
                max={100}
                defaultValue={Math.max(2, initial?.minTeamSize ?? 2)}
              />
            </label>
            <label>
              Maximum team size
              <input
                type="number"
                name="maxTeamSize"
                required
                min={2}
                max={100}
                defaultValue={initial && initial.maxTeamSize > 1 ? initial.maxTeamSize : 4}
              />
            </label>
          </div>
        )}
        <label>
          Participant capacity
          <input
            name="capacity"
            type="number"
            min={1}
            max={1000000}
            placeholder="Unlimited"
            defaultValue={initial?.capacity ?? ''}
          />
        </label>
        <p className="text-sm">
          For a flash opening, set a participant capacity and a registration opening time. Each
          person uses one seat. When seats run out, entries join a waitlist in submission order.{' '}
          {teams && 'Teams are admitted together. Team sizes lock once a team forms.'}
        </p>
      </div>
      {picture && step !== 2 && (
        <img
          src={picture}
          className="w-full rounded-xl max-h-64 object-cover"
          alt="Event cover preview"
        />
      )}
      {step === 3 && (
        <div className="stack wrap-anywhere">
          <h2>{review.title}</h2>
          <p>
            {when(review.startsAt)} – {when(review.endsAt)}
          </p>
          <strong>{review.location}</strong>
          <p>
            {formatGroup(review)} ·{' '}
            {review.capacity ? review.capacity + ' seats' : 'Unlimited seats'}
          </p>
          <p className="whitespace-pre-wrap">{review.description}</p>
        </div>
      )}
      {problem && <p role="alert">{problem}</p>}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setProblem('')
            if (step === 1) close()
            else setStep(step - 1)
          }}
        >
          {step === 1 ? 'Discard' : 'Back'}
        </Button>
        {step !== 3 ? (
          <Button>Continue</Button>
        ) : (
          <>
            {!event?.published && (
              <Button variant="outline" value="draft">
                Save draft
              </Button>
            )}
            {!draft && (
              <Button value="publish">{event?.published ? 'Save changes' : 'Publish event'}</Button>
            )}
          </>
        )}
      </div>
    </form>
  )
}

function Roster({ event }: { event: Managed }) {
  const { data, error } = useResource<{ data: RosterData }>(
    '/studio/' + event.id + '/attendees',
    event,
  )
  const [term, set] = useState('')
  const attendees: Attendee[] | undefined =
    data?.data.type === 'TEAM'
      ? data.data.data.flatMap((t) =>
          t.members.map((m) => ({ ...m, user: { name: m.name }, team: t.teamName })),
        )
      : data?.data.data
  const rows = attendees?.filter((a) =>
    [a.user.name, a.team].join(' ').toLowerCase().includes(term.toLowerCase()),
  )
  return (
    <section className="stack border-t pt-4">
      <label>
        Find a participant or team
        <input type="search" value={term} onChange={(e) => set(e.target.value)} />
      </label>
      {error ? (
        <p role="alert">{error}</p>
      ) : !rows ? (
        <p>Loading…</p>
      ) : !rows.length ? (
        <p>No participants found.</p>
      ) : (
        rows.map((r) => (
          <p className="flex justify-between gap-4" key={r._id}>
            {r.user.name}
            {r.team && ' · ' + r.team}
            <strong>{r.status}</strong>
          </p>
        ))
      )}
    </section>
  )
}

export default function Studio({ change }: { change: Change }) {
  const [revision, refresh] = useState(0)
  const feed = useLive('/studio', revision)
  const { data, error } = useResource<StudioData>('/studio', revision + feed.revision)
  const [edit, set] = useState<Managed | 'new' | 'plan' | 'copilot' | EventPlan['draft']>()
  const [open, toggle] = useState('')
  if (error) return <p role="alert">{error}</p>
  if (!data) return <p>Loading studio…</p>
  const { clubs, events } = data
  const capped = events.filter(
    (e) => e.capacity && e.published && !e.cancelledAt && !e.archivedAt && phase(e) !== 'Completed',
  )
  const ranked = events
    .filter((e) => e._count.registrations > 0 && !e.cancelledAt)
    .sort((a, b) => b._count.registrations - a._count.registrations)
    .slice(0, 5)
  const close = () => {
    set(undefined)
    refresh(revision + 1)
  }
  const upcoming = events.filter(
    (e) =>
      e.published &&
      !e.cancelledAt &&
      !e.archivedAt &&
      !['Live', 'Completed'].includes(phase(e)) &&
      clubs.some((c) => c.id === e.clubId),
  )
  if (edit === 'copilot')
    return (
      <Copilot
        events={upcoming}
        close={close}
        move={(id, startsAt) => {
          const event = upcoming.find((e) => e.id === id)
          if (!event) return
          const endsAt = new Date(
            Date.parse(startsAt) + Date.parse(event.endsAt) - Date.parse(event.startsAt),
          ).toISOString()
          set({ ...event, startsAt, endsAt })
        }}
      />
    )
  if (edit === 'plan') return <Planner clubs={clubs} review={set} close={close} />
  if (edit)
    return (
      <Editor
        event={edit !== 'new' && 'id' in edit ? edit : undefined}
        draft={edit !== 'new' && !('id' in edit) ? edit : undefined}
        clubs={clubs}
        change={change}
        close={close}
      />
    )
  const transition = async (event: Managed, action: string) => {
    if (!confirm(action + ' “' + event.title + '”?')) return
    if (await change('/events/' + event.id + '/transition', { action: action.toLowerCase() }))
      close()
  }
  return (
    <div className="stack">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1>Event studio</h1>
        {clubs.length > 0 && (
          <div className="flex gap-2 flex-wrap">
            {upcoming.length > 0 && (
              <Button variant="outline" onClick={() => set('copilot')}>
                Krowd Copilot
              </Button>
            )}
            <Button variant="outline" onClick={() => set('plan')}>
              Plan an event
            </Button>
            <Button onClick={() => set('new')}>Create event</Button>
          </div>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {Object.entries({
          Events: events.length,
          Registrations: events.reduce((sum, e) => sum + e._count.registrations, 0),
          'Inside now': events
            .filter((e) => phase(e) === 'Live')
            .reduce((sum, e) => sum + e.inside, 0),
        }).map(([label, value]) => (
          <div className="panel" key={label}>
            <p className="eyebrow">{label}</p>
            <strong className="text-4xl">{value}</strong>
          </div>
        ))}
      </div>
      <Forecast events={upcoming} />
      {capped.length > 0 && (
        <section className="rounded-2xl text-white bg-[#102c29] p-5 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-bold">Registration monitor</h2>
            <span className="inline-flex items-center gap-2 text-sm">
              <span
                className={'rounded-full size-2 ' + (feed.live ? 'bg-[#c8ff60]' : 'bg-amber-300')}
              />
              {feed.live ? 'Live updates' : 'Periodic updates'}
            </span>
          </div>
          <div className="mt-4 divide-y divide-white/15">
            {capped.map((e) => {
              const count = e._count.registrations
              const full = count >= e.capacity!
              return (
                <div key={e.id} className="py-4">
                  <div className="flex flex-wrap gap-x-3 gap-y-1 justify-between">
                    <a className="font-bold wrap-anywhere hover:underline" href={'#event-' + e.id}>
                      {e.title}
                    </a>
                    <span className="tabular-nums text-sm">
                      {count} / {e.capacity} seats
                    </span>
                  </div>
                  <div className="rounded-full bg-white/15 my-2 h-2">
                    <div
                      className="rounded-full h-2 bg-[#c8ff60] transition-all"
                      style={{ width: (100 * count) / e.capacity! + '%' }}
                    />
                  </div>
                  <div className="flex flex-wrap justify-between gap-2 text-xs text-white/80">
                    <span>
                      {e.club.name} · {e.club.organization.name}
                    </span>
                    <span>
                      {full ? 'Full' : phase(e)} · {e._count.bookings}{' '}
                      {e.minTeamSize > 1 ? 'teams waiting' : 'waiting'}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      )}
      {!capped.length && ranked.length > 0 && (
        <figure className="panel stack">
          <figcaption className="font-bold">Top events by registrations</figcaption>
          {ranked.map((event) => (
            <div key={event.id}>
              <div className="flex justify-between gap-4 text-sm">
                <span>
                  {event.title} · {event.club.name}
                </span>
                <b>{event._count.registrations}</b>
              </div>
              <div aria-hidden="true" className="mt-1 rounded-full bg-slate-200">
                <div
                  className="rounded-full h-2"
                  style={{
                    backgroundColor: event.club.organization.color,
                    width:
                      (100 * event._count.registrations) / ranked[0]!._count.registrations + '%',
                  }}
                />
              </div>
            </div>
          ))}
        </figure>
      )}
      {!clubs.length && !events.length && (
        <p>
          Add a club in{' '}
          <Link to="/manage" className="underline">
            Manage
          </Link>{' '}
          to start publishing.
        </p>
      )}
      {events.map((event) => {
        const state = phase(event)
        const active = !event.archivedAt && !event.cancelledAt && state !== 'Completed'
        return (
          <article id={'event-' + event.id} key={event.id} className="panel stack">
            <div>
              <p className="eyebrow">
                {state} · {event.club.name} · {event.club.organization.name}
              </p>
              <h2>{event.title}</h2>
              <p>
                {when(event.startsAt)} · {event.location}
              </p>
              <p className="mt-2 text-sm">
                {formatGroup(event)} · {event._count.registrations}
                {event.capacity && ' / ' + event.capacity} confirmed · {event._count.bookings}{' '}
                {event.minTeamSize > 1 ? 'teams' : 'people'} waiting · {event._count.saves} saved ·{' '}
                {event.inside} marked in
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {active && <Button onClick={() => set(event)}>Edit</Button>}
              {event.published && (
                <Button asChild>
                  <Link to={'/attendance/' + event.id}>
                    {active ? 'Check-in' : 'Attendance report'}
                  </Link>
                </Button>
              )}
              {event.published && (
                <Button variant="outline" onClick={() => toggle(open === event.id ? '' : event.id)}>
                  {open === event.id ? 'Hide participants' : 'Participants'}
                </Button>
              )}
              {active && !event.published && (
                <Button onClick={() => transition(event, 'Publish')}>Publish</Button>
              )}
              {!event.archivedAt && (
                <Button
                  variant="outline"
                  onClick={() =>
                    transition(event, active && event.published ? 'Cancel' : 'Archive')
                  }
                >
                  {active && event.published ? 'Cancel event' : 'Archive'}
                </Button>
              )}
              {event.published && (
                <Button variant="outline" asChild>
                  <Link to={'/events/' + event.id}>View event</Link>
                </Button>
              )}
            </div>
            {open === event.id && <Roster event={event} />}
          </article>
        )
      })}
    </div>
  )
}

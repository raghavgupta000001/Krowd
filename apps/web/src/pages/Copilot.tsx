import { volunteerColumn } from '@/lib/volunteers'
import { useState, type FormEvent } from 'react'
import { ArrowLeft, Sparkles, ClipboardCheck } from 'lucide-react'
import type { ApprovedPlan, OperationsPlan, PlanReview } from '@krowd/contracts'
import { Button } from '@/components/ui/button'
import { api, message } from '@/lib/api'
import { type Listing, useResource, when } from '@/lib/catalog'

const topics = {
  staffing: 'Gate staffing',
  gateClosure: 'One gate closed',
  offline: 'Offline entry',
  fullHouse: 'Full capacity',
  schedule: 'Venue and timing',
}

function Summary({ plan }: { plan: OperationsPlan }) {
  const { forecast, venue, event, source } = plan
  return (
    <div className="stack text-sm">
      <div className="rounded-2xl bg-[#102c29] text-white p-5">
        <p className="text-[#c8ff60] text-xs font-bold uppercase tracking-wider">
          {source === 'local'
            ? 'Local AI · Qwen'
            : source === 'fallback'
              ? 'AI unavailable · Rules'
              : 'Rules'}{' '}
          · {topics[plan.scenario]}
        </p>
        <p className="mt-3 font-semibold text-lg">{plan.briefing}</p>
        <dl className="mt-4 pt-4 border-t border-white/25 grid grid-cols-2 gap-4">
          {Object.entries({
            Confirmed: forecast.confirmed,
            'Expected arrivals': forecast.prediction?.expected ?? '—',
            'On waitlist': plan.waiting,
            'Volunteers needed': plan.required,
          }).map(([key, value]) => (
            <div key={key}>
              <dt className="text-white/80">{key}</dt>
              <dd className="text-2xl font-bold">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="text-xs mt-3 text-white/80">
          {forecast.prediction
            ? 'Estimate from ' + forecast.history + ' past club events.'
            : 'Too little attendance history or too few registrations for an estimate.'}{' '}
          Staff for all confirmed passes.
        </p>
      </div>
      <div>
        <h3 className="font-bold">
          {event.location} · {when(event.startsAt)}
        </h3>
        <p>
          {venue.status === 'clear'
            ? 'No overlap on the visible calendar.'
            : venue.status === 'unchecked'
              ? 'Check availability manually.'
              : 'Venue conflict. Confirm a different time or room.'}
        </p>
        {venue.status === 'overlap' && venue.alternative && (
          <p>Next calendar opening · {when(venue.alternative)}</p>
        )}
      </div>
      <div>
        <h3 className="font-bold">Gate duties</h3>
        <p>
          {plan.gates} {plan.gates === 1 ? 'gate' : 'gates'} · {plan.perVolunteer}{' '}
          {plan.perVolunteer === 1 ? 'guest' : 'guests'} per volunteer
        </p>
        <p>
          {plan.duties.length} assigned · {plan.pending} pending at review · {plan.shortage} short
        </p>
        {plan.duties.length > 0 && (
          <ul className="mt-2 divide-y divide-slate-400/30">
            {plan.duties.map((d) => (
              <li key={d.userId} className="flex justify-between gap-3 py-2">
                <span>{d.name}</span>
                <strong className="shrink-0">Gate {d.gate}</strong>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <h3 className="font-bold mb-2">Organizer checklist</h3>
        <ol className="list-decimal pl-5 space-y-2">
          {plan.checklist.map((task) => (
            <li key={task}>{task}</li>
          ))}
        </ol>
      </div>
    </div>
  )
}

function Workspace({ event, move }: { event: Listing; move: (start: string) => void }) {
  const path = '/events/' + event.id + '/copilot'
  const { data, error } = useResource<{ latest: ApprovedPlan | null }>(path)
  const [saved, save] = useState<ApprovedPlan>()
  const [review, show] = useState<PlanReview>()
  const [busy, setBusy] = useState('')
  const [problem, warn] = useState('')
  const [question, ask] = useState('Find potential problems and prepare a staffing plan.')
  const [emails, recipients] = useState('')
  const latest = saved ?? data?.latest
  function reset() {
    show(undefined)
    warn('')
  }
  async function importFile(file: File) {
    reset()
    setBusy('Checking the email column…')
    try {
      if (file.size > 16000) throw new Error()
      recipients(volunteerColumn(await file.text()))
    } catch {
      warn(
        'Use a one-column CSV with 1–50 email addresses, up to 16 KB. The previous list is unchanged.',
      )
    } finally {
      setBusy('')
    }
  }
  async function prepare(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const values = new FormData(e.currentTarget)
    reset()
    setBusy('Checking the roster, venue and turnout…')
    try {
      show(
        await api<PlanReview>(path, 'POST', {
          question,
          gates: Number(values.get('gates')),
          perVolunteer: Number(values.get('perVolunteer')),
          useModel: values.get('model') === 'local',
          emails: emails.split(/[\s,;]+/).filter(Boolean),
        }),
      )
    } catch (err) {
      warn(message(err))
    } finally {
      setBusy('')
    }
  }
  async function approve() {
    if (!review || busy) return
    warn('')
    setBusy('Saving the reviewed plan…')
    try {
      save(await api<ApprovedPlan>(path + '/approve', 'POST', { approval: review.approval }))
      show(undefined)
      recipients('')
    } catch (err) {
      warn(message(err))
    } finally {
      setBusy('')
    }
  }
  const venue = review?.plan.venue
  const alternative = venue?.status === 'overlap' ? venue.alternative : null
  return (
    <div className="grid gap-5 items-start lg:grid-cols-2">
      <form className="panel stack" onSubmit={prepare} onChange={reset}>
        <fieldset className="stack" disabled={!!busy}>
          <legend className="font-bold text-lg mb-4">What should we plan for?</legend>
          <label>
            Organizer question
            <textarea
              className="block rounded-xl border border-slate-300 mt-1 p-3 w-full font-normal"
              rows={3}
              required
              maxLength={500}
              value={question}
              onChange={(e) => ask(e.target.value)}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            {[
              'What if one gate closes?',
              'What if Wi-Fi fails?',
              'Plan for full capacity',
              'Check for a venue clash',
            ].map((q) => (
              <button
                key={q}
                type="button"
                className="text-xs rounded-full border border-slate-400 px-3 py-2 hover:underline"
                onClick={() => {
                  reset()
                  ask(q)
                }}
              >
                {q}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label>
              Open gates
              <input name="gates" type="number" min={1} max={30} required defaultValue={2} />
            </label>
            <label>
              Guests per volunteer
              <input
                name="perVolunteer"
                type="number"
                min={1}
                max={500}
                required
                defaultValue={50}
              />
            </label>
          </div>
          <p className="text-xs">
            Set your own staffing assumptions. Each gate needs at least one volunteer.
          </p>
          <label>
            Volunteer emails · optional
            <textarea
              rows={3}
              className="block rounded-xl border border-slate-300 mt-1 p-3 w-full font-normal"
              placeholder="One address per line, up to 50"
              value={emails}
              onChange={(e) => recipients(e.target.value)}
            />
          </label>
          <label>
            Replace addresses from CSV · one email column
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void importFile(file)
              }}
            />
          </label>
          <label>
            Scenario selection
            <select name="model">
              <option value="rules">Built-in rules</option>
              <option value="local">Local AI · Qwen</option>
            </select>
          </label>
          <p className="text-xs">
            Qwen gets the question and a few event totals. Keep private details out of the question.
            Rules take over if Qwen is unavailable.
          </p>
          <Button type="submit">Prepare plan</Button>
        </fieldset>
        <p className="text-xs">Preparing a plan makes no changes.</p>
        {busy && <p role="status">{busy}</p>}
        {problem && <p role="alert">{problem}</p>}
      </form>
      <section className="panel stack" aria-label="Operations plan" aria-live="polite">
        {review ? (
          <>
            <h2>Review your plan</h2>
            <Summary plan={review.plan} />
            {alternative && (
              <Button variant="outline" disabled={!!busy} onClick={() => move(alternative)}>
                Review new time in editor
              </Button>
            )}
            <div className="stack border-t pt-4 text-sm">
              <strong>Before approval</strong>
              <p>
                Save this plan and show each assigned volunteer their gate at check-in. The event
                schedule stays unchanged.
              </p>
              {review.recipients.length > 0 && (
                <p>
                  Create in-app volunteer invitations for {review.recipients.join(', ')}. Invitees
                  must accept before they can be assigned.
                </p>
              )}
              {review.skipped.length > 0 && (
                <p>
                  Skipped your own address, existing staff or pending invitations ·{' '}
                  {review.skipped.join(', ')}
                </p>
              )}
              <p>
                Review expires {when(review.expiresAt)}. Refresh the plan after staffing changes.
              </p>
              <Button disabled={!!busy} onClick={approve}>
                {review.recipients.length
                  ? 'Approve and invite ' + review.recipients.length
                  : 'Approve plan'}
              </Button>
              <Button variant="outline" disabled={!!busy} onClick={reset}>
                Discard review
              </Button>
            </div>
          </>
        ) : latest ? (
          <>
            <h2>Approved plan</h2>
            <p className="text-sm">
              Saved {when(latest.approvedAt)} · {latest.invited}{' '}
              {latest.invited === 1 ? 'invitation' : 'invitations'} created. This is a snapshot.
              Prepare a new plan if conditions change.
            </p>
            <Summary plan={latest.plan} />
          </>
        ) : error ? (
          <p role="alert">{error}</p>
        ) : !data ? (
          <p>Loading plan…</p>
        ) : (
          <>
            <ClipboardCheck size={32} aria-hidden />
            <h2>Plan the day</h2>
            <p>
              Prepare a plan to check turnout, venue overlaps and gate coverage for {event.title}.
            </p>
            <p className="text-sm">
              {event._count.registrations} confirmed · {event.location} · {when(event.startsAt)}
            </p>
          </>
        )}
      </section>
    </div>
  )
}

export default function Copilot({
  events,
  close,
  move,
}: {
  events: Listing[]
  close: () => void
  move: (id: string, start: string) => void
}) {
  const [id, select] = useState(events[0]?.id)
  const event = events.find((e) => e.id === id)
  return (
    <div className="stack">
      <button
        className="flex items-center gap-2 text-sm font-bold justify-self-start"
        onClick={close}
      >
        <ArrowLeft size={16} /> Event studio
      </button>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="inline-flex items-center gap-2">
          <Sparkles /> Krowd Copilot
        </h1>
        <label>
          Upcoming event
          <select value={event?.id ?? ''} onChange={(e) => select(e.target.value)}>
            {!event && <option value="">Choose an event</option>}
            {events.map((e) => (
              <option key={e.id} value={e.id}>
                {e.title} · {e.club.name} · {when(e.startsAt)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {event ? (
        <Workspace key={event.id} event={event} move={(start) => move(event.id, start)} />
      ) : (
        <p>Select a published upcoming event to prepare a plan.</p>
      )}
    </div>
  )
}

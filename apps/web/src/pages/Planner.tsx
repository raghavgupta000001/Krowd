import { useState, type FormEvent } from 'react'
import { CalendarClock, Sparkles } from 'lucide-react'
import type { EventPlan } from '@krowd/contracts'
import { Button } from '@/components/ui/button'
import { api, message } from '@/lib/api'
import { when, type Host } from '@/lib/catalog'

type Draft = EventPlan['draft']

function Preview({ plan, review }: { plan: EventPlan; review: (draft: Draft) => void }) {
  const { draft, writer, venue } = plan
  const alternative = venue.status === 'overlap' ? venue.alternative : null
  function move(start: string) {
    const duration = Date.parse(draft.endsAt) - Date.parse(draft.startsAt)
    review({
      ...draft,
      startsAt: start,
      endsAt: new Date(Date.parse(start) + duration).toISOString(),
    })
  }
  return (
    <section className="stack min-w-0" aria-label="Plan preview">
      <div>
        <p className="eyebrow">
          {writer === 'local'
            ? 'Local AI · Qwen'
            : writer === 'fallback'
              ? 'Local AI unavailable · Using your brief'
              : 'From your brief'}
        </p>
        <h2>{draft.title}</h2>
        <p>{draft.description}</p>
      </div>
      <div className="rounded-xl bg-[#102c29] text-white p-4 stack text-sm">
        <div className="flex items-center gap-2 font-bold text-[#c8ff60]">
          <CalendarClock size={18} />
          {venue.status === 'clear'
            ? 'No overlap found'
            : venue.status === 'unchecked'
              ? 'Check the calendar manually'
              : 'Venue conflict'}
        </div>
        <p>
          {draft.location} · {when(draft.startsAt)} – {when(draft.endsAt)}
        </p>
        {alternative && <p>Next available start in Krowd · {when(alternative)}</p>}
        {venue.status === 'overlap' && !alternative && (
          <p>No free slot found in the next seven days.</p>
        )}
        <p className="text-xs text-white/75">
          Checked public campus listings and this club’s drafts by venue name. No room has been
          reserved.
        </p>
      </div>
      <ul className="list-disc pl-5 text-sm space-y-2">
        {plan.checklist.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        {alternative && <Button onClick={() => move(alternative)}>Use next slot</Button>}
        <Button variant={alternative ? 'outline' : 'default'} onClick={() => review(draft)}>
          {venue.status === 'clear' ? 'Review draft' : 'Edit original plan'}
        </Button>
      </div>
    </section>
  )
}

export default function Planner({
  clubs,
  review,
  close,
}: {
  clubs: Host[]
  review: (draft: Draft) => void
  close: () => void
}) {
  const [plan, setPlan] = useState<EventPlan>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function generate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fields = new FormData(e.currentTarget)
    const useModel = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'model'
    setBusy(true)
    setPlan(undefined)
    setError('')
    try {
      const result = await api<EventPlan>('/clubs/' + fields.get('clubId') + '/plan', 'POST', {
        brief: fields.get('brief'),
        location: fields.get('location'),
        startsAt: new Date(String(fields.get('startsAt'))).toISOString(),
        minutes: Number(fields.get('minutes')),
        capacity: Number(fields.get('capacity')),
        teamSize: Number(fields.get('teamSize')),
        useModel,
      })
      setPlan(result)
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="panel stack">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h1>Event planner</h1>
        <Button variant="outline" onClick={close}>
          Back to Studio
        </Button>
      </div>
      <div className="grid gap-7 lg:grid-cols-2">
        <form
          onSubmit={generate}
          onChange={() => {
            setPlan(undefined)
            setError('')
          }}
        >
          <fieldset disabled={busy} className="stack">
            <label>
              Host club
              <select name="clubId" required>
                {clubs.map((c) => (
                  <option value={c.id} key={c.id}>
                    {c.name} · {c.organization.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Event brief
              <textarea
                name="brief"
                className="block w-full mt-1 border border-slate-300 p-3 rounded-xl font-normal"
                rows={3}
                minLength={8}
                maxLength={800}
                required
                placeholder="A beginner hackathon where pairs build a prototype and present a demo."
              />
            </label>
            <label>
              Venue
              <input name="location" required maxLength={150} placeholder="Innovation lab" />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label>
                Starts · {Intl.DateTimeFormat().resolvedOptions().timeZone}
                <input type="datetime-local" required name="startsAt" />
              </label>
              <label>
                Duration in minutes
                <input
                  type="number"
                  min={15}
                  max={1440}
                  required
                  defaultValue={120}
                  name="minutes"
                />
              </label>
              <label>
                Participant capacity
                <input
                  type="number"
                  min={1}
                  max={1000000}
                  required
                  defaultValue={50}
                  name="capacity"
                />
              </label>
              <label>
                People per team · 1 for solo
                <input type="number" min={1} max={100} required defaultValue={1} name="teamSize" />
              </label>
            </div>
            <p className="text-sm">
              Local AI receives only your brief. Leave out personal details. You’ll review the plan
              before saving a draft.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button value="brief" variant="outline">
                Check plan
              </Button>
              <Button value="model">
                <Sparkles size={16} className="mr-2" />
                Plan with local AI
              </Button>
            </div>
          </fieldset>
          {error && <p role="alert">{error}</p>}
        </form>
        {plan ? (
          <Preview plan={plan} review={review} />
        ) : (
          <div className="bg-[#102c29] text-white rounded-2xl p-6 stack self-start" role="status">
            <CalendarClock size={30} className="text-[#c8ff60]" />
            <h2>{busy ? 'Preparing your plan…' : 'Before you publish'}</h2>
            <p>
              Check the campus calendar for venue conflicts, see how many teams fit and prepare a
              listing for review.
            </p>
            <p className="text-sm text-white/75">
              Choose Check plan to keep your wording, or let local AI suggest a title, category and
              description.
            </p>
          </div>
        )}
      </div>
    </section>
  )
}

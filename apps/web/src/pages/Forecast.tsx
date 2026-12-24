import { useState } from 'react'
import { ChartNoAxesCombined, RefreshCw } from 'lucide-react'
import type { TurnoutForecast } from '@krowd/contracts'
import { Button } from '@/components/ui/button'
import { useResource, when, type Listing } from '@/lib/catalog'

function Estimate({ event }: { event: Listing }) {
  const { data, error } = useResource<TurnoutForecast>('/events/' + event.id + '/forecast')
  if (error) return <p role="alert">{error}</p>
  if (!data) return <p role="status">Checking past attendance…</p>
  const { history, confirmed, arrived, minimumConfirmed, minimumHistory, prediction } = data
  const stale = event._count.registrations !== confirmed
  return (
    <div className="stack text-sm" aria-live="polite">
      {stale && <strong>Registration totals changed. Refresh the estimate.</strong>}
      {!prediction ? (
        <div className="stack">
          <p>Waiting for enough check-ins and registrations to estimate turnout.</p>
          <ul className="list-disc pl-5">
            <li>
              {confirmed} confirmed for this event · minimum {minimumConfirmed}
            </li>
            <li>
              {history} qualifying past club events · minimum {minimumHistory}
            </li>
          </ul>
          <p>
            Each past event needs at least {minimumConfirmed} confirmed people and one recorded
            arrival.
          </p>
        </div>
      ) : (
        <>
          <div className="grid gap-5 md:grid-cols-2">
            <div className="rounded-xl bg-[#102c29] p-5 text-white">
              <p className="text-[#c8ff60] font-semibold">Expected arrivals</p>
              <div className="my-3">
                <strong className="text-4xl tabular-nums">{prediction.expected}</strong> of{' '}
                {confirmed} confirmed
              </div>
              <div aria-hidden className="h-2 rounded-full bg-white/20 overflow-hidden">
                <div
                  className="h-full bg-[#c8ff60]"
                  style={{ width: (100 * prediction.expected) / confirmed + '%' }}
                />
              </div>
              <p className="mt-3">
                {arrived} already arrived · {confirmed - prediction.expected} estimated absences
              </p>
            </div>
            <div className="stack gap-2">
              <strong>
                {prediction.method === 'neighbors' ? 'Five similar events' : 'Club average'} ·{' '}
                {history} past events
              </strong>
              {prediction.evaluation ? (
                <>
                  <p>
                    Average turnout error over {prediction.evaluation.count} past events, in
                    percentage points. Lower is better.
                  </p>
                  <dl className="grid grid-cols-[1fr_auto] gap-2 tabular-nums">
                    <dt>Similar events</dt>
                    <dd>{prediction.evaluation.neighbors.toFixed(1)}</dd>
                    <dt>Club average</dt>
                    <dd>{prediction.evaluation.average.toFixed(1)}</dd>
                  </dl>
                </>
              ) : (
                <p>
                  Preliminary estimate. We need three past events with enough earlier history to
                  compare methods.
                </p>
              )}
            </div>
          </div>
          <p>
            Estimates use the current confirmed roster. Events without recorded arrivals are
            excluded, which can raise the estimate. Keep a place for every confirmed participant.
          </p>
          <details>
            <summary className="font-semibold cursor-pointer">How the estimate works</summary>
            <p className="mt-2">
              Krowd compares category, team format, duration and confirmed headcount within this
              club. It uses the club average when its historical error is equal or lower. Past
              errors use final rosters. Future registrations and the waitlist are excluded.
            </p>
          </details>
        </>
      )}
    </div>
  )
}

export default function Forecast({ events }: { events: Listing[] }) {
  const [id, select] = useState('')
  const [revision, refresh] = useState(0)
  const selected = events.find((event) => event.id === id)
  if (!events.length) return null
  return (
    <section className="panel stack" aria-label="Attendance forecast">
      <div className="flex gap-2 items-center">
        <ChartNoAxesCombined size={22} />
        <h2>Attendance forecast</h2>
      </div>
      <div className="flex items-end flex-wrap gap-3">
        <label className="flex-1 basis-56">
          Upcoming event
          <select value={selected?.id ?? ''} onChange={(e) => select(e.target.value)}>
            <option value="">Choose an event to estimate turnout</option>
            {events.map((event) => (
              <option key={event.id} value={event.id}>
                {event.title} · {when(event.startsAt)} · {event.club.name} ·{' '}
                {event.club.organization.name}
              </option>
            ))}
          </select>
        </label>
        {selected && (
          <Button variant="outline" onClick={() => refresh((n) => n + 1)}>
            <RefreshCw size={15} className="mr-2" />
            Refresh estimate
          </Button>
        )}
      </div>
      {selected && <Estimate key={id + revision} event={selected} />}
    </section>
  )
}

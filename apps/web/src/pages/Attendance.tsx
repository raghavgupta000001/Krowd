import PassReader from './PassReader'
import { useState, useEffect } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Download, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useResource, when } from '@/lib/catalog'
import { api, message } from '@/lib/api'
import { useLive } from '@/lib/live'

type Duty = {
  _id: string
  title: string
  clubName: string
  location: string
  date: string
  endsAt: string
}
type Direction = 'IN' | 'OUT'
type Person = { id: string; name: string; team?: string; status: Direction | 'REGISTERED' }
type Report = {
  event: { title: string; location: string; startsAt: string; endsAt: string; closed: boolean }
  assignedGate?: number
  gates?: { gate: string; entries: number; exits: number; rejected: number }[]
  canManage: boolean
  total: number
  pages: number
  counts: Record<Person['status'], number>
  rows: Person[]
  recent: {
    id: number
    name: string
    direction: Direction
    scannedAt: string
    operator?: string
    source: string
  }[]
}
const labels = { IN: 'Inside', OUT: 'Checked out', REGISTERED: 'Not arrived' }

export function Duties() {
  const now = useClock()
  const { data, error } = useResource<{ data: Duty[] }>('/attendance')
  if (!data) return <p role={error ? 'alert' : 'status'}>{error ?? 'Loading duties…'}</p>
  return (
    <section className="stack">
      <h1>Check-in</h1>
      {!data.data.length && <p>You have no assigned events.</p>}
      {data.data.map((d) => (
        <Link
          key={d._id}
          to={'/attendance/' + d._id}
          className="panel flex items-center justify-between gap-4"
        >
          <div>
            <p className="eyebrow">
              {d.clubName} · {Date.parse(d.endsAt) < now ? 'Report' : 'Check-in'}
            </p>
            <h2>{d.title}</h2>
            <p>
              {when(d.date)} · {d.location}
            </p>
          </div>
          <ArrowRight className="shrink-0" />
        </Link>
      ))}
    </section>
  )
}

export function Attendance() {
  const { id } = useParams()
  return <Desk key={id} id={id!} />
}

function Desk({ id }: { id: string }) {
  const now = useClock()
  const path = '/events/' + id
  const feed = useLive(path)
  const [page, go] = useState(1)
  const [q, search] = useState('')
  const [filter, select] = useState('')
  const [revision, refresh] = useState(0)
  const [busy, setBusy] = useState(false)
  const [feedback, show] = useState<{ ok: boolean; text: string }>()
  const params = new URLSearchParams({
    page: String(page),
    q,
    ...(filter ? { status: filter } : {}),
  })
  const { data, error } = useResource<Report>(
    path + '/attendance?' + params,
    revision + feed.revision + (feed.snapshot?.revision ?? 0),
  )
  const reload = () => refresh((r) => r + 1)
  const record = async (
    scanType: Direction,
    entry: { registrationId: string } | { qrCodeIdentifier: string },
  ) => {
    if (busy) return
    setBusy(true)
    show(undefined)
    try {
      const r = await api<{ name: string; team: string | null; scannedAt: string }>(
        path + ('registrationId' in entry ? '/attendance/manual' : '/scan'),
        'POST',
        { ...entry, scanType },
      )
      show({
        ok: true,
        text:
          r.name +
          (r.team ? ' · ' + r.team : '') +
          (scanType === 'IN' ? ' checked in' : ' checked out') +
          ' · ' +
          when(r.scannedAt),
      })
    } catch (e) {
      show({ ok: false, text: message(e) })
    } finally {
      setBusy(false)
      reload()
    }
  }
  const closed = data?.event.closed || (!!data && Date.parse(data.event.endsAt) <= now)
  const counts = data?.counts
  return (
    <section className="stack">
      <div className="flex justify-between flex-wrap gap-3">
        <Link to="/attendance" className="flex items-center gap-2 text-sm font-bold">
          <ArrowLeft size={16} />
          All duties
        </Link>
        <div className="flex gap-3 items-center">
          <span className="text-sm">{feed.live ? 'Live updates' : 'Periodic updates'}</span>
          <Button variant="outline" onClick={reload} aria-label="Refresh attendance">
            <RefreshCw size={16} />
          </Button>
        </div>
      </div>
      {feedback && (
        <p
          role={feedback.ok ? 'status' : 'alert'}
          className={
            feedback.ok ? 'bg-emerald-100 text-emerald-950 rounded-xl p-4 font-semibold' : ''
          }
        >
          {feedback.text}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {data && counts && (
        <>
          <div className="bg-[#102c29] rounded-2xl p-5 sm:p-7 text-white wrap-anywhere">
            <p className="text-sm text-[#c8ff60]">
              {when(data.event.startsAt)} · {data.event.location}
            </p>
            <h1>{data.event.title}</h1>
            {data.assignedGate && (
              <p className="mb-4 text-[#c8ff60] font-bold">Your duty · Gate {data.assignedGate}</p>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 border-t border-white/20 pt-4">
              {Object.entries({
                Confirmed: counts.REGISTERED + counts.IN + counts.OUT,
                Arrived: counts.IN + counts.OUT,
                'Inside now': counts.IN,
                'Not arrived': counts.REGISTERED,
              }).map(([title, value]) => (
                <div key={title}>
                  <p className="text-xs">{title}</p>
                  <strong className="text-3xl tabular-nums">{value}</strong>
                </div>
              ))}
            </div>
          </div>
          {data.gates && data.gates.length > 0 && (
            <section className="panel stack">
              <p className="eyebrow">Krowd Pulse · Offline gates</p>
              <h2>Synced scans by gate</h2>
              <p className="text-sm text-slate-600">
                Up to 50 busiest gates. Counts include repeat visits. Pending scans stay on each
                phone until it reconnects.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-right tabular-nums">
                  <thead>
                    <tr>
                      <th className="text-left">Gate</th>
                      <th>Entries</th>
                      <th>Exits</th>
                      <th>Rejected</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.gates.map((g) => (
                      <tr key={g.gate} className="border-t">
                        <th scope="row" className="py-2 text-left">
                          {g.gate}
                        </th>
                        <td>{g.entries}</td>
                        <td>{g.exits}</td>
                        <td className={g.rejected ? 'font-bold text-red-700' : ''}>{g.rejected}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {data.gates.some((g) => g.rejected > 0) && (
                <p role="alert">
                  Review rejected scans with gate staff before adjusting the roster.
                </p>
              )}
            </section>
          )}
          {!closed && <PassReader busy={busy} submit={record} />}
          {closed && <p>Check-in is closed. The attendance report is available below.</p>}
        </>
      )}
      <div className="grid md:grid-cols-[1.6fr_1fr] gap-5 items-start">
        <section className="panel stack">
          <div className="flex flex-wrap justify-between gap-2">
            <h2>Participants</h2>
            {data?.canManage && (
              <Button asChild variant="outline">
                <a href={'/api/v2' + path + '/attendance/export'} download>
                  <Download size={16} />
                  Export CSV
                </a>
              </Button>
            )}
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <label>
              Search by name or team
              <input
                type="search"
                maxLength={100}
                value={q}
                onChange={(e) => {
                  search(e.target.value)
                  go(1)
                }}
              />
            </label>
            <label>
              Attendance
              <select
                value={filter}
                onChange={(e) => {
                  select(e.target.value)
                  go(1)
                }}
              >
                <option value="">All participants</option>
                {Object.entries(labels).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {!data && !error && <p>Loading roster…</p>}
          {data && (
            <>
              <p className="eyebrow">{data.total} matches</p>
              <ul className="divide-y">
                {data.rows.map((r) => {
                  const next = r.status === 'IN' ? 'OUT' : 'IN'
                  const label = next === 'IN' ? 'Check in' : 'Check out'
                  return (
                    <li
                      key={r.id}
                      className="flex items-center justify-between gap-3 py-3 flex-wrap"
                    >
                      <div>
                        <strong>{r.name}</strong>
                        <p className="text-sm">
                          {r.team && r.team + ' · '}
                          {labels[r.status]}
                        </p>
                      </div>
                      {data.canManage && !closed && (
                        <Button
                          variant="outline"
                          disabled={busy}
                          onClick={() => {
                            if (
                              confirm(
                                label +
                                  ' ' +
                                  r.name +
                                  ' manually? This will be recorded under your name.',
                              )
                            )
                              void record(next, { registrationId: r.id })
                          }}
                        >
                          {label}
                        </Button>
                      )}
                    </li>
                  )
                })}
              </ul>
              {(data.pages > 1 || page > 1) && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" disabled={page === 1} onClick={() => go(page - 1)}>
                    Previous
                  </Button>
                  Page {page}
                  <Button
                    variant="outline"
                    disabled={page >= data.pages}
                    onClick={() => go(page + 1)}
                  >
                    Next
                  </Button>
                </div>
              )}
            </>
          )}
        </section>
        <section className="panel stack">
          <h2>Recent activity</h2>
          {data && !data.recent.length && <p>No scans yet.</p>}
          {data?.recent.map((s) => (
            <div key={s.id} className="text-sm">
              <strong>{s.name}</strong> · {s.direction === 'IN' ? 'Entered' : 'Exited'}
              <p>
                {when(s.scannedAt)} ·{' '}
                {s.source === 'MANUAL' ? 'Manual' : s.source === 'EDGE' ? 'Edge sync' : 'QR'}
                {s.operator && ' · ' + s.operator}
              </p>
            </div>
          ))}
        </section>
      </div>
    </section>
  )
}

function useClock() {
  const [now, set] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => set(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return now
}

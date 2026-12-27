import { QRCodeSVG } from 'qrcode.react'
import { when, phase, seats } from '@/lib/catalog'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useResource, type Listing } from '@/lib/catalog'
import type { Change } from '@/lib/api'

type Team = {
  id: string
  name: string
  invite: string | null
  isLeader: boolean
  attended: boolean
  members: { id: string; name: string; leader: boolean }[]
}
type Registration = {
  state: 'NONE' | 'FORMING' | 'WAITLISTED' | 'CONFIRMED'
  remaining: number | null
  waiting: number
  queuePosition: number | null
  team: Team | null
  attendance?: string
  signedPass?: string | null
  passId: string | null
}
type TeamAction = (action: string, details?: Record<string, string>) => Promise<void>

function Invitation({ invite, change }: { invite: string; change: TeamAction }) {
  const [label, set] = useState('Copy link')
  const link = window.location.origin + window.location.pathname + '#invite=' + invite
  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      set('Link copied')
    } catch {
      set('Select and copy above')
    }
  }
  return (
    <div className="stack">
      <label>
        Private invitation link
        <input
          className="w-full rounded-lg border p-2 mt-2"
          readOnly
          value={link}
          onFocus={(e) => e.target.select()}
        />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button className="secondary" onClick={copy}>
          {label}
        </button>
        <button className="underline" onClick={() => change('rotate')}>
          Replace link
        </button>
      </div>
    </div>
  )
}

function Members({ team, edit, change }: { team: Team; edit: boolean; change: TeamAction }) {
  return (
    <section className="stack">
      <h3 className="text-lg font-bold">
        {team.name} · {team.members.length}
      </h3>
      <ul className="divide-y">
        {team.members.map((m) => (
          <li key={m.id} className="py-2">
            {m.name} {m.leader && <strong> · Leader</strong>}
            {edit && team.isLeader && !m.leader && (
              <div className="flex flex-wrap gap-3 text-xs underline mt-2">
                <button
                  onClick={() =>
                    confirm('Make ' + m.name + ' the new leader?') &&
                    change('transfer', { memberId: m.id })
                  }
                >
                  Make leader
                </button>
                <button
                  onClick={() =>
                    confirm('Remove ' + m.name + ' from the team?') &&
                    change('remove', { memberId: m.id })
                  }
                >
                  Remove
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {edit && team.invite && <Invitation key={team.invite} invite={team.invite} change={change} />}
      {edit && !team.isLeader && (
        <button
          className="secondary"
          onClick={() => confirm('Leave this team?') && change('leave')}
        >
          Leave team
        </button>
      )}
    </section>
  )
}

export default function Enrollment({
  sync,
  reload,
  event,
  open,
  change,
}: {
  sync: number
  reload: () => void
  event: Listing
  open: boolean
  change: Change
}) {
  const [requesting, setRequesting] = useState(false)
  const [revision, refresh] = useState(0)
  const { hash, pathname } = useLocation()
  const navigate = useNavigate()
  const invite = new URLSearchParams(hash.slice(1)).get('invite')
  const path = '/events/' + event.id
  const [position, setPosition] = useState(0)
  useEffect(() => {
    const update = (e: Event) => {
      const detail = (e as CustomEvent).detail
      if (detail.path.startsWith(path + '/')) setPosition(detail.position)
    }
    window.addEventListener('krowd-queue', update)
    return () => window.removeEventListener('krowd-queue', update)
  }, [path])
  const { data, error } = useResource<Registration>(
    path + '/registration?revision=' + revision,
    sync,
  )
  if (!data)
    return error ? (
      <p role="alert">
        {error}{' '}
        <button
          className="underline"
          onClick={() => {
            reload()
            refresh(revision + 1)
          }}
        >
          Retry
        </button>
      </p>
    ) : (
      <p>Checking registration…</p>
    )
  const { state, team } = data
  const remaining = event.capacity === null ? null : event.capacity - event._count.registrations
  const waiting = event._count.bookings
  const forming = state === 'FORMING'
  const queued =
    waiting > 0 || (remaining !== null && remaining < (team?.members.length ?? event.minTeamSize))
  const run = async (route: string, body?: unknown, method = 'POST') => {
    setPosition(0)
    setRequesting(true)
    const ok = await change(path + '/' + route, body, method)
    setRequesting(false)
    if (ok && invite) navigate(pathname, { replace: true })
    reload()
    refresh((n) => n + 1)
  }
  const act: TeamAction = (action, details) => run('team', { action, teamId: team?.id, ...details })
  const active = !['Archived', 'Cancelled', 'Completed'].includes(phase(event))
  return (
    <section className="stack border-t pt-4">
      {requesting && (
        <p role="status" className="font-semibold">
          {position
            ? 'Waiting room · Position ' +
              position +
              ' · We’ll retry automatically. A seat is not guaranteed.'
            : 'Processing your request… Keep this tab open.'}
        </p>
      )}
      <div className="flex justify-between flex-wrap gap-2">
        <strong>{remaining === null ? 'Unlimited capacity' : seats(remaining) + ' left'}</strong>
        <button
          className="underline"
          onClick={() => {
            reload()
            refresh(revision + 1)
          }}
        >
          Refresh status
        </button>
      </div>
      {open && waiting > 0 && (
        <p>
          {waiting}{' '}
          {event.minTeamSize > 1
            ? waiting === 1
              ? 'team'
              : 'teams'
            : waiting === 1
              ? 'person'
              : 'people'}{' '}
          waiting · First come, first served
        </p>
      )}
      {open &&
        state === 'NONE' &&
        (event.minTeamSize === 1 ? (
          <button className="primary" onClick={() => run('join')}>
            {queued ? 'Join waitlist' : 'Join event'}
          </button>
        ) : invite ? (
          <div className="stack">
            <p>You have a team invitation. Joining will share your name with the team.</p>
            <button className="primary" onClick={() => act('join', { invite })}>
              Join team
            </button>
            <button className="underline" onClick={() => navigate(pathname, { replace: true })}>
              Dismiss invitation
            </button>
          </div>
        ) : (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              void act('create', { name: String(new FormData(e.currentTarget).get('name')) })
            }}
          >
            <p>Open a teammate’s invitation link or create your own team.</p>
            <label>
              Team name
              <input
                className="w-full mt-2 border rounded-lg p-3"
                required
                name="name"
                minLength={2}
                maxLength={60}
              />
            </label>
            <button className="primary">Create team</button>
          </form>
        ))}
      {active && state !== 'NONE' && (
        <div className="rounded-xl bg-slate-100 text-slate-900 p-4" role="status">
          {forming ? (
            <p>
              <strong>Forming team</strong> · No seats reserved
            </p>
          ) : state === 'WAITLISTED' ? (
            <p>
              <strong>Waitlist position #{data.queuePosition}</strong>
              {open && ' · You’ll move up automatically when space opens.'}
            </p>
          ) : (
            <strong>Registration confirmed</strong>
          )}
        </div>
      )}
      {active && data.passId && (
        <details className="rounded-xl border p-3 text-center">
          <summary className="cursor-pointer font-bold">My QR pass</summary>
          <div className="ticket">
            <h3 className="font-bold mt-3">{event.title}</h3>
            <p>
              {when(event.startsAt)} · {event.location}
            </p>
            <QRCodeSVG
              title="Personal check-in pass"
              className="mx-auto max-w-full h-auto my-2"
              value={data.signedPass ?? data.passId}
              size={220}
              marginSize={4}
              level="M"
            />
            <strong>
              {data.attendance === 'IN'
                ? 'Checked in'
                : data.attendance === 'OUT'
                  ? 'Checked out'
                  : 'Ready for check-in'}
            </strong>
            <p className="text-xs mt-1">Show this pass at the entrance. Keep it private.</p>
            <details className="my-3 print:hidden">
              <summary className="cursor-pointer">Show pass code</summary>
              <code className="select-all break-all">{data.passId}</code>
            </details>
            <button className="underline mt-2 print:hidden" onClick={() => window.print()}>
              Print pass
            </button>
          </div>
        </details>
      )}
      {team && <Members team={team} edit={open && forming} change={act} />}
      {open && forming && team?.isLeader && (
        <>
          <p>
            Submit once everyone has joined. This locks the roster. Your whole team will be accepted
            or waitlisted together.
          </p>
          <button
            className="primary disabled:opacity-50"
            disabled={team.members.length < event.minTeamSize}
            onClick={() => act('submit')}
          >
            {queued ? 'Submit to waitlist' : 'Submit team'}
          </button>
        </>
      )}
      {open &&
        state !== 'NONE' &&
        data.attendance === 'REGISTERED' &&
        (!team || (team.isLeader && !team.attended)) && (
          <button
            className="underline text-red-600"
            onClick={() => {
              if (
                confirm(
                  team
                    ? 'Disband the team and release all places?'
                    : 'Cancel your registration and release your place?',
                )
              )
                void (team ? act('cancel') : run('registration', undefined, 'DELETE'))
            }}
          >
            {team ? 'Disband team' : 'Cancel registration'}
          </button>
        )}
    </section>
  )
}

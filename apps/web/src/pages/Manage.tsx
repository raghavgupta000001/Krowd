import { useState, useEffect, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { api, message, roleName, type Change, type College, type Profile } from '@/lib/api'

type Person = { id: string; name: string; email: string }
type Grant = { user: Person; role: string }
type Details = {
  members: Grant[]
  clubs: {
    id: string
    name: string
    members: { user: Person }[]
    events: { id: string; title: string; staff: Grant[] }[]
  }[]
  invitations: { id: string; email: string; role: string; scopeId: string }[]
  logs: { id: string; actor: { name: string }; action: string; createdAt: string; target: string }[]
}
type Props = { college?: College; change: Change; profile: Profile }

function fields(e: FormEvent<HTMLFormElement>) {
  e.preventDefault()
  return Object.fromEntries(new FormData(e.currentTarget))
}

function Branding({ college, change }: Pick<Props, 'college' | 'change'>) {
  return (
    <form
      className="panel stack"
      onSubmit={(e) => {
        const body = fields(e)
        void (college
          ? change('/organizations/' + college.id, body, 'PATCH')
          : change('/organizations', body))
      }}
    >
      <h2>{college ? 'College details' : 'Add a college'}</h2>
      <label>
        College name
        <input name="name" required minLength={2} maxLength={80} defaultValue={college?.name} />
      </label>
      {!college && (
        <label>
          URL slug
          <input
            name="slug"
            placeholder="iiit-kota"
            required
            minLength={2}
            maxLength={64}
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
          />
        </label>
      )}
      <label>
        Campus color
        <input type="color" name="color" defaultValue={college?.color ?? '#4338ca'} />
      </label>
      <Button>{college ? 'Save college' : 'Create college'}</Button>
    </form>
  )
}

export default function Manage({ college, change, profile }: Props) {
  const [info, setInfo] = useState<Details>()
  const [problem, setProblem] = useState('')
  const [scope, setScope] = useState('')
  const base = '/organizations/' + college?.id
  const admin = profile.superAdmin || college?.role === 'ORG_ADMIN'
  useEffect(() => {
    if (!college) return
    let active = true
    api<Details>(base + '/management')
      .then((data) => {
        if (active) {
          setInfo(data)
          setProblem('')
        }
      })
      .catch((err) => {
        if (active) setProblem(message(err))
      })
    return () => {
      active = false
    }
  }, [base, college])
  if (!college) return profile.superAdmin ? <Branding change={change} /> : null
  if (problem) return <p role="alert">{problem}</p>
  if (!info) return <p>Loading management tools…</p>
  const targets = [
    ...(admin
      ? [
          {
            id: college.id,
            label: college.name,
            roles: ['PARTICIPANT', 'ORG_ADMIN'],
            grants: info.members,
          },
        ]
      : []),
    ...info.clubs.flatMap((c) => [
      ...(admin
        ? [
            {
              id: c.id,
              label: c.name,
              roles: ['CLUB_ADMIN'],
              grants: c.members.map((m) => ({ ...m, role: 'CLUB_ADMIN' })),
            },
          ]
        : []),
      ...c.events.map((event) => ({
        id: event.id,
        label: c.name + ' / ' + event.title,
        roles: ['VOLUNTEER', 'ORGANIZER'],
        grants: event.staff,
      })),
    ]),
  ]
  const target = targets.find((t) => t.id === scope) ?? targets[0]
  const lookup = new Map(targets.map((t) => [t.id, t.label]))
  return (
    <div className="stack">
      <h1>Manage {college.name}</h1>
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="stack">
          {admin && <Branding college={college} change={change} />}
          {admin && (
            <form
              className="stack panel"
              onSubmit={async (e) => {
                const form = e.currentTarget
                if (await change(base + '/clubs', fields(e))) form.reset()
              }}
            >
              <label>
                New club
                <input name="name" placeholder="Coding club" minLength={2} required />
              </label>
              <Button>Add club</Button>
            </form>
          )}
          {info.clubs.length > 0 && (
            <form
              className="stack panel"
              onSubmit={async (e) => {
                const form = e.currentTarget
                const { clubId, startsAt, endsAt, ...rest } = fields(e)
                if (
                  await change('/clubs/' + clubId + '/events', {
                    ...rest,
                    startsAt: new Date(String(startsAt)).toISOString(),
                    endsAt: new Date(String(endsAt)).toISOString(),
                  })
                )
                  form.reset()
              }}
            >
              <h2>Publish a public event</h2>
              <label>
                Host club
                <select name="clubId">
                  {info.clubs.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Title
                <input name="title" required minLength={2} />
              </label>
              <label>
                Venue
                <input name="location" required />
              </label>
              <label>
                Starts (local time)
                <input name="startsAt" type="datetime-local" required />
              </label>
              <label>
                Ends (local time)
                <input name="endsAt" type="datetime-local" required />
              </label>
              <Button>Publish event</Button>
            </form>
          )}
          {profile.superAdmin && (
            <details>
              <summary className="cursor-pointer font-semibold">Add another college</summary>
              <Branding change={change} />
            </details>
          )}
        </section>
        <section className="stack">
          {target ? (
            <form
              className="stack panel"
              onSubmit={async (e) => {
                const form = e.currentTarget
                if (await change(base + '/invitations', { ...fields(e), scopeId: target.id }))
                  form.reset()
              }}
            >
              <h2>Invite a member</h2>
              <label>
                College, club or event
                <select value={target.id} onChange={(e) => setScope(e.target.value)}>
                  {targets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Role
                <select key={target.id} name="role">
                  {target.roles.map((role) => (
                    <option key={role} value={role}>
                      {roleName(role)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Google account
                <input type="email" required name="email" />
              </label>
              <p className="text-sm">
                Invitations appear in Eigen for seven days. No email is sent.
              </p>
              <Button>Send invitation</Button>
            </form>
          ) : (
            <p>Publish an event to invite organizers and volunteers.</p>
          )}
          <section className="panel stack">
            <h2>Pending invitations</h2>
            {!info.invitations.length && <p>No outstanding invitations.</p>}
            {info.invitations.map((i) => (
              <div key={i.id}>
                <p>
                  {i.email} · {lookup.get(i.scopeId)} · {roleName(i.role)}
                </p>
                <Button
                  variant="outline"
                  onClick={() => change('/invitations/' + i.id, undefined, 'DELETE')}
                >
                  Cancel invitation
                </Button>
              </div>
            ))}
          </section>
          <section className="panel stack">
            <h2>Active roles</h2>
            {!targets.some((t) => t.grants.length) && <p>No assigned roles.</p>}
            {targets.flatMap((t) =>
              t.grants.map(({ user, role }) => (
                <div key={t.id + user.id}>
                  <p>
                    {user.name} · {roleName(role)} at {t.label}
                  </p>
                  <p className="text-sm mb-2">{user.email}</p>
                  {user.id !== profile.id && (
                    <Button
                      variant="outline"
                      onClick={() => {
                        if (confirm('Remove this role from ' + user.email + '?'))
                          void change(base + '/revoke', { scopeId: t.id, userId: user.id, role })
                      }}
                    >
                      Remove role
                    </Button>
                  )}
                </div>
              )),
            )}
          </section>
          {admin && (
            <details className="panel">
              <summary className="cursor-pointer font-semibold">Activity log</summary>
              {info.logs.map((log) => (
                <div className="mt-3 text-sm" key={log.id}>
                  <strong>{log.actor.name}</strong> · {log.action}
                  <p>{new Date(log.createdAt).toLocaleString()}</p>
                  <small>{log.target}</small>
                </div>
              ))}
            </details>
          )}
        </section>
      </div>
    </div>
  )
}

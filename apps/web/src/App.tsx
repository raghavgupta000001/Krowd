import Manage from './pages/Manage'
import { useEffect, useState } from 'react'
import { BrowserRouter, Link, NavLink, Route, Routes, useNavigate } from 'react-router-dom'
import {
  api,
  ApiError,
  message,
  roleName,
  type Profile,
  type College,
  type Invitation,
  type Change,
} from '@/lib/api'
import { Button } from '@/components/ui/button'
import DashboardPreview from './pages/DashboardPreview'
import Register from './pages/Register'
import Events from './pages/Events'
import './App.css'

type Workspace = { profile: Profile; colleges: College[]; inbox: Invitation[] }
async function workspace(): Promise<Workspace> {
  const profile = await api<Profile>('/me')
  const [colleges, inbox] = await Promise.all([
    api<College[]>('/organizations'),
    api<Invitation[]>('/invitations'),
  ])
  return { profile, colleges, inbox }
}

function Portal() {
  const navigate = useNavigate()
  const [data, setData] = useState<Workspace | null>()
  const [selected, select] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  useEffect(() => {
    let active = true
    const end = () => {
      setData(null)
      select('')
      setNotice('')
    }
    window.addEventListener('session-ended', end)
    workspace()
      .then((value) => {
        if (active) setData(value)
      })
      .catch((err) => {
        if (active) {
          end()
          if (!(err instanceof ApiError && err.status === 401)) setError(message(err))
        }
      })
    return () => {
      active = false
      window.removeEventListener('session-ended', end)
    }
  }, [])

  const change: Change = async (path, body, method = 'POST') => {
    setError('')
    setNotice('')
    setBusy(true)
    try {
      const result = await api<{ organizationId?: string; id?: string } | undefined>(
        path,
        method,
        body,
      )
      if (path.startsWith('/auth/logout')) {
        setData(null)
        select('')
        navigate('/')
        return true
      }
      setData(await workspace())
      if (path === '/auth/google') navigate('/dashboard')
      else if (path.endsWith('/accept')) {
        select(result?.organizationId ?? '')
        navigate('/dashboard')
      } else if (path === '/organizations') {
        select(result?.id ?? '')
        navigate('/manage')
      } else
        setNotice(
          path.endsWith('/invitations') ? 'Invitation added to their Eigen inbox.' : 'Saved',
        )
      return true
    } catch (err) {
      setError(message(err))
      return false
    } finally {
      setBusy(false)
    }
  }
  if (data === undefined)
    return (
      <p role="status" className="p-10">
        Opening Eigen…
      </p>
    )
  if (!data) return <Register change={change} error={error} busy={busy} />
  const { profile, colleges, inbox } = data
  const college =
    colleges.find((c) => c.id === selected) ?? colleges.find((c) => c.role) ?? colleges[0]
  const manage =
    profile.superAdmin || college?.role === 'ORG_ADMIN' || college?.clubs.some((c) => c.admin)
  const switchCampus = (id: string) => {
    select(id)
    setNotice('')
    setError('')
    navigate('/dashboard')
  }
  return (
    <div className="portal">
      <header className="border-b border-black/10 bg-white">
        <div className="shell flex flex-wrap items-center gap-5 py-5">
          <Link to="/dashboard" className="wordmark">
            Eigen<span>.</span>
          </Link>
          <nav
            className="flex flex-wrap gap-5 text-sm font-semibold"
            onClick={() => {
              setNotice('')
              setError('')
            }}
          >
            <NavLink to="/dashboard">Events</NavLink>
            <NavLink to="/invites">Invitations ({inbox.length})</NavLink>
            <NavLink to="/profile">Profile</NavLink>
            {manage && <NavLink to="/manage">Manage</NavLink>}
          </nav>
          <Button
            className="ml-auto"
            variant="outline"
            disabled={busy}
            onClick={() => change('/auth/logout')}
          >
            Sign out
          </Button>
        </div>
      </header>
      <main className="shell py-9">
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="eyebrow">Signed in as</p>
            <strong>{profile.name}</strong>
          </div>
          {college && (
            <label className="flex items-center gap-3">
              <span
                className="size-3 shrink-0 rounded-full"
                style={{ backgroundColor: college.color }}
              />
              <select
                aria-label="College"
                value={college.id}
                onChange={(e) => switchCampus(e.target.value)}
              >
                {colleges.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        {notice && (
          <p role="status" className="mb-4 text-emerald-800">
            {notice}
          </p>
        )}
        <fieldset disabled={busy} className="min-w-0">
          <Routes>
            {manage && (
              <Route
                path="/manage"
                element={
                  <Manage key={college?.id} profile={profile} college={college} change={change} />
                }
              />
            )}
            <Route
              path="/profile"
              element={
                <section className="panel max-w-xl">
                  <h1>Your profile</h1>
                  <p className="mb-5 text-slate-600">{profile.email}</p>
                  <form
                    className="stack"
                    onSubmit={(e) => {
                      e.preventDefault()
                      void change('/me', Object.fromEntries(new FormData(e.currentTarget)), 'PATCH')
                    }}
                  >
                    <label>
                      Name
                      <input required maxLength={80} name="name" defaultValue={profile.name} />
                    </label>
                    <label>
                      College (optional)
                      <input
                        maxLength={120}
                        name="affiliation"
                        defaultValue={profile.affiliation ?? ''}
                      />
                    </label>
                    <p className="text-sm text-slate-600">
                      Your college is for display. Invitations control staff access.
                    </p>
                    <Button>Save profile</Button>
                    <Button
                      variant="outline"
                      type="button"
                      onClick={() => change('/auth/logout-all')}
                    >
                      Sign out everywhere
                    </Button>
                  </form>
                </section>
              }
            />
            <Route
              path="/invites"
              element={
                <section className="stack">
                  <h1>Invitations</h1>
                  {!inbox.length && <p>No pending invitations for {profile.email}.</p>}
                  {inbox.map((i) => (
                    <article className="panel" key={i.id}>
                      <p className="eyebrow">{i.organization}</p>
                      <h2>
                        {i.scope} · {roleName(i.role)}
                      </h2>
                      <div className="flex gap-2">
                        <Button onClick={() => change('/invitations/' + i.id + '/accept')}>
                          Accept
                        </Button>
                        <Button
                          variant="outline"
                          onClick={() => change('/invitations/' + i.id, undefined, 'DELETE')}
                        >
                          Decline
                        </Button>
                      </div>
                    </article>
                  ))}
                </section>
              }
            />
            <Route
              path="*"
              element={
                college ? (
                  <Events key={college.id} college={college} change={change} />
                ) : (
                  <p>No colleges have been added yet.</p>
                )
              }
            />
          </Routes>
        </fieldset>
      </main>
    </div>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        {import.meta.env.DEV && <Route path="/preview" element={<DashboardPreview />} />}
        <Route path="*" element={<Portal />} />
      </Routes>
    </BrowserRouter>
  )
}

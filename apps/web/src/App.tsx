import Operations from './pages/Operations'
import { Duties, Attendance } from './pages/Attendance'
import Studio from './pages/Studio'
import { Detail, Library, Campuses } from './pages/Directory'
import './App.css'
import Header from './pages/Header'
import type { Personal } from './lib/catalog'
import Manage from './pages/Manage'
import { useEffect, useState } from 'react'
import { BrowserRouter, Route, Routes, useNavigate, useLocation } from 'react-router-dom'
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

type Workspace = { profile: Profile; colleges: College[]; inbox: Invitation[]; library: Personal[] }
async function workspace(): Promise<Workspace> {
  const profile = await api<Profile>('/me')
  const [colleges, inbox, library] = await Promise.all([
    api<College[]>('/organizations'),
    api<Invitation[]>('/invitations'),
    api<Personal[]>('/me/events'),
  ])
  return { profile, colleges, inbox, library }
}

function Portal() {
  const navigate = useNavigate()
  const { pathname, state } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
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
      if (data && /\/(bookmark|join|team|registration)$/.test(path)) {
        const library = await api<Personal[]>('/me/events')
        setData({ ...data, library })
        return true
      }
      setData(await workspace())
      if (path === '/auth/google') navigate(state?.back || (pathname === '/login' ? '/' : pathname))
      else if (path.endsWith('/accept')) {
        select(result?.organizationId ?? '')
        navigate('/')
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
  const colleges = data?.colleges ?? []
  const managedColleges = colleges.filter(
    (c) => data?.profile.superAdmin || c.role === 'ORG_ADMIN' || c.clubs.some((k) => k.admin),
  )
  const college = managedColleges.find((c) => c.id === selected) ?? managedColleges[0]
  const manage = !!data?.profile.superAdmin || managedColleges.length > 0
  const studio =
    manage ||
    colleges.some((c) => c.clubs.some((k) => k.duties.some((d) => d.role === 'ORGANIZER')))
  const checkIn =
    studio ||
    colleges.some((c) => c.clubs.some((k) => k.duties.some((d) => d.role === 'VOLUNTEER')))
  const reader = { library: data?.library, change }
  const publicPage =
    (!!data && ['/saved', '/my-events'].includes(pathname)) ||
    pathname === '/' ||
    pathname === '/dashboard' ||
    /^\/(events|clubs|campuses)(\/|$)/.test(pathname)
  if (!data && !publicPage) return <Register change={change} error={error} busy={busy} />
  const authenticated = () => {
    if (!data) return null
    const { profile, inbox } = data
    const switchCampus = (id: string) => {
      select(id)
      setNotice('')
      setError('')
      navigate('/manage')
    }
    return (
      <div className="portal">
        <main className="shell py-9">
          <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
            {pathname === '/manage' && college && (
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
                  {managedColleges.map((c) => (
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
              {checkIn && <Route path="/attendance" element={<Duties />} />}
              {checkIn && <Route path="/attendance/:id" element={<Attendance />} />}
              {profile.superAdmin && <Route path="/operations" element={<Operations />} />}
              {studio && <Route path="/studio" element={<Studio change={change} />} />}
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
                        void change(
                          '/me',
                          Object.fromEntries(new FormData(e.currentTarget)),
                          'PATCH',
                        )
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
              <Route path="*" element={<Events reader={reader} />} />
            </Routes>
          </fieldset>
        </main>
      </div>
    )
  }
  return (
    <>
      <Header
        profile={data?.profile}
        count={data?.inbox.length ?? 0}
        change={change}
        manage={manage}
        checkIn={checkIn}
        studio={studio}
      />
      {publicPage ? (
        <main className="shell">
          {error && <p role="alert">{error}</p>}
          <fieldset className="min-w-0" disabled={busy}>
            <Routes>
              <Route path="/events/:id" element={<Detail reader={reader} />} />
              <Route path="/campuses" element={<Campuses reader={reader} />} />
              <Route path="/campuses/:campus" element={<Campuses reader={reader} />} />
              <Route path="/clubs/:club" element={<Campuses reader={reader} />} />
              <Route path="/saved" element={<Library reader={reader} saved />} />
              <Route path="/my-events" element={<Library reader={reader} />} />
              <Route path="*" element={<Events reader={reader} />} />
            </Routes>
          </fieldset>
        </main>
      ) : (
        authenticated()
      )}
    </>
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

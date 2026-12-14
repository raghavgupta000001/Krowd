import { useState, useEffect } from 'react'
import { GoogleOAuthProvider, GoogleLogin } from '@react-oauth/google'
import { Link } from 'react-router-dom'
import { api, message, type Change } from '@/lib/api'

export default function Register({
  change,
  error,
  busy,
}: {
  change: Change
  error: string
  busy: boolean
}) {
  const [id, setId] = useState('')
  const [problem, setProblem] = useState('')
  useEffect(() => {
    api<{ clientId: string }>('/auth/config')
      .then((r) => setId(r.clientId))
      .catch((err) => setProblem(message(err)))
  }, [])
  return (
    <main className="signin">
      <section className="flex min-h-[65vh] flex-col justify-between gap-12 p-8 sm:p-14">
        <Link to="/" className="wordmark">
          Krowd<span>.</span>
        </Link>
        <div className="mx-auto w-full max-w-sm">
          <p className="eyebrow">Campus events</p>
          <h1 className="mt-4 text-5xl font-semibold tracking-tight">Welcome to Krowd.</h1>
          <p className="mb-8 mt-5 leading-7 text-slate-600">
            Find events across colleges, join a club’s organizing team and manage your invitations.
          </p>
          {id && !busy && (
            <GoogleOAuthProvider
              clientId={id}
              onScriptLoadError={() =>
                setProblem('Google sign-in could not load. Check your connection and reload.')
              }
            >
              <GoogleLogin
                onSuccess={({ credential }) => {
                  setProblem('')
                  void change('/auth/google', { googleToken: credential })
                }}
                onError={() => setProblem('Sign-in was interrupted. Try again.')}
                text="continue_with"
                size="large"
              />
            </GoogleOAuthProvider>
          )}
          {busy && <p role="status">Signing in…</p>}
          {(error || problem) && <p role="alert">{error || problem}</p>}
          <p className="mt-5 text-sm text-slate-500">Use any verified Google account.</p>
        </div>
        <div className="flex gap-5 text-sm font-medium">
          {import.meta.env.DEV && <Link to="/preview">Preview dashboard ↗</Link>}
          <Link to="/">Explore events ↗</Link>
        </div>
      </section>
      <aside className="art" aria-hidden="true">
        <svg viewBox="0 0 640 640" className="w-full">
          <g transform="translate(320 320)">
            {Array.from({ length: 32 }, (_, i) => (
              <ellipse
                key={i}
                rx="126"
                ry="264"
                transform={`rotate(${i * 5.625}) translate(0 42)`}
                fill="none"
                stroke="#c8ff60"
                strokeWidth="2"
              />
            ))}
            <circle r="81" fill="#c8ff60" />
            {[0, 60, 120].map((a) => (
              <rect
                key={a}
                transform={`rotate(${a})`}
                x="-9"
                y="-46"
                width="18"
                height="92"
                fill="#142a2c"
              />
            ))}
          </g>
        </svg>
      </aside>
    </main>
  )
}

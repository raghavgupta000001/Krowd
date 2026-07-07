import { BrowserRouter, Link, Route, Routes } from 'react-router-dom'
import { useEffect, useState } from 'react'
import type { Readiness } from '@eigen/contracts'
import { Button } from '@/components/ui/button'
import DashboardPreview from './pages/DashboardPreview'
import Register from './pages/Register'
import './App.css'

function Home() {
  const [status, setStatus] = useState<Readiness['status'] | 'checking'>('checking')

  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/v2/ready', { signal: controller.signal })
      .then(async (res) => {
        const result: Readiness = await res.json()
        setStatus(res.ok && result.status === 'ready' ? 'ready' : 'unavailable')
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus('unavailable')
      })
    return () => controller.abort()
  }, [])

  return (
    <main className="min-h-screen bg-slate-50 px-5 py-12 text-slate-950">
      <div className="mx-auto max-w-3xl">
        <header className="flex items-center justify-between">
          <strong className="text-2xl tracking-tight">Eigen</strong>
          <span role="status" className="text-sm text-slate-600">
            {status === 'checking'
              ? 'Checking services…'
              : status === 'ready'
                ? 'API and database online'
                : 'Services unavailable'}
          </span>
        </header>
        <section className="mt-20 border-t border-slate-200 pt-8">
          <p className="text-sm font-semibold text-indigo-700">Developer preview</p>
          <h1 className="my-5 text-5xl font-semibold tracking-tight">Campus events</h1>
          <p className="max-w-md text-lg text-slate-600">
            Registration is still in development. Explore the API and check the connection to
            PostgreSQL.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            {import.meta.env.DEV && (
              <Button asChild>
                <Link to="/preview">Preview dashboard</Link>
              </Button>
            )}
            <Button asChild variant="outline">
              <a href="/api/docs">API documentation</a>
            </Button>
            {import.meta.env.DEV && import.meta.env.VITE_LEGACY_API_URL && (
              <Button asChild variant="outline">
                <Link to="/login">Legacy sign-in</Link>
              </Button>
            )}
          </div>
        </section>
      </div>
    </main>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        {import.meta.env.DEV && <Route path="/preview" element={<DashboardPreview />} />}
        {import.meta.env.DEV && import.meta.env.VITE_LEGACY_API_URL && (
          <Route path="/login" element={<Register />} />
        )}
        <Route path="*" element={<Home />} />
      </Routes>
    </BrowserRouter>
  )
}

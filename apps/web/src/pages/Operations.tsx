import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import type { Operations as Sample } from '@krowd/contracts'
import { useResource } from '@/lib/catalog'
import { Button } from '@/components/ui/button'

const clock = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })

function Snapshot({ sample }: { sample: Sample }) {
  const { feed, history, alerts } = sample
  const state = (up: boolean) => (!feed.enabled ? 'Disabled' : up ? 'Connected' : 'Unavailable')
  const sum = (key: 'requests' | 'slow' | 'limited' | 'failures' | 'aborted') =>
    history.reduce((n, row) => n + row[key], 0)
  const requests = sum('requests')
  const seconds = Math.max(
    1,
    Math.min(sample.uptimeSeconds, 240 + new Date(sample.sampledAt).getSeconds()),
  )
  const peak = Math.max(1, ...history.map((row) => row.requests))
  return (
    <>
      {alerts.length > 0 && (
        <ul role="alert">
          {alerts.map((alert) => (
            <li key={alert}>{alert}</li>
          ))}
        </ul>
      )}
      <section className="rounded-2xl bg-[#102c29] px-6 py-5 text-white">
        <div className="flex flex-wrap justify-between items-center gap-2">
          <h2>
            {alerts.length
              ? 'Needs attention'
              : feed.live
                ? 'Live updates connected'
                : 'Periodic updates'}
          </h2>
          <span className="text-sm">Checked {new Date(sample.sampledAt).toLocaleTimeString()}</span>
        </div>
        <dl className="grid grid-cols-2 md:grid-cols-4 gap-5 mt-5">
          {Object.entries({
            PostgreSQL: 'Connected',
            Redis: state(feed.redis),
            Kafka: state(feed.kafka),
            'API uptime': Math.floor(sample.uptimeSeconds / 60) + ' min',
          }).map(([name, value]) => (
            <div key={name}>
              <dt className="text-sm text-slate-300">{name}</dt>
              <dd className="font-bold mt-1">{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="panel">
        <p className="eyebrow">Krowd Pulse · API and registration</p>
        <dl className="mt-3 grid grid-cols-2 gap-5 lg:grid-cols-5">
          {Object.entries({
            'Requests / sec': (requests / seconds).toFixed(2),
            'Server errors': requests ? ((100 * sum('failures')) / requests).toFixed(1) + '%' : '—',
            'API p95': sample.p95Ms == null ? '—' : sample.p95Ms + ' ms',
            'Kafka lag': sample.kafkaLag == null ? '—' : sample.kafkaLag.toLocaleString(),
            'Waiting room': sample.surge,
          }).map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm text-slate-600">{label}</dt>
              <dd className="mt-1 text-xl font-bold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-xs text-slate-600">
          Rates cover the five minute buckets below. Latency uses up to 2,048 completed requests
          from the last five minutes. Kafka lag counts uncommitted messages. A dash means no sample
          yet.
        </p>
      </section>
      <div className="grid md:grid-cols-[3fr_2fr] gap-4">
        <section className="panel">
          <p className="eyebrow">This API process</p>
          <h2>{sum('requests').toLocaleString()} requests</h2>
          <p className="text-sm text-slate-600">Five minutes including the current minute</p>
          <ol className="mt-6 grid gap-3 text-sm tabular-nums">
            {history.map((row) => (
              <li key={row.minute} className="flex gap-3 items-center">
                <time>{clock.format(row.minute * 60000)}</time>
                <div className="flex-1 bg-slate-100 rounded-full">
                  <div
                    className="bg-teal-700 rounded-full h-3"
                    style={{ width: (100 * row.requests) / peak + '%' }}
                  />
                </div>
                <strong className="min-w-8 text-right">{row.requests.toLocaleString()}</strong>
              </li>
            ))}
          </ol>
        </section>
        <section className="panel">
          <p className="eyebrow">Response quality</p>
          <h2>{sum('failures')} server errors</h2>
          <dl className="mt-4 divide-y divide-slate-200">
            {Object.entries({
              'At least one second': sum('slow'),
              'Rate limited': sum('limited'),
              'Disconnected early': sum('aborted'),
              'Active now, including streams': sample.active,
            }).map(([name, value]) => (
              <div key={name} className="flex justify-between gap-2 py-3 text-sm">
                <dt>{name}</dt>
                <dd className="font-bold">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
      <section className="panel">
        <p className="eyebrow">All colleges</p>
        <h2>
          {sample.pending} {sample.pending === 1 ? 'event' : 'events'} awaiting publication to Kafka
        </h2>
        <p className="text-sm text-slate-600">
          {!feed.enabled
            ? 'Live updates are disabled on this server.'
            : sample.pending
              ? 'Oldest pending revision changed ' + sample.oldestSeconds + ' seconds ago.'
              : 'All changes have been sent to the broker.'}
        </p>
      </section>
    </>
  )
}

export default function Operations() {
  const [revision, refresh] = useState(0)
  const { data, error } = useResource<Sample>('/operations', revision)
  useEffect(() => {
    const tick = () => {
      if (!document.hidden) refresh((n) => n + 1)
    }
    const timer = window.setInterval(tick, 15000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [])
  return (
    <section className="stack">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="eyebrow">Platform owner</p>
          <h1>Krowd Pulse</h1>
        </div>
        <Button variant="outline" onClick={() => refresh((n) => n + 1)}>
          <RefreshCw size={16} className="mr-2" />
          Refresh
        </Button>
      </div>
      {error ? (
        <p role="alert">Status unavailable. {error}</p>
      ) : data ? (
        <Snapshot sample={data} />
      ) : (
        <p role="status">Checking services…</p>
      )}
      <p className="text-sm text-slate-600">
        Refreshes every 15 seconds while this page is visible.
      </p>
    </section>
  )
}

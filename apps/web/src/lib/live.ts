import { useEffect, useState } from 'react'
import type { Listing } from './catalog'

type Update = {
  eventId: string
  revision: number
  confirmed: number
  waiting: number
  capacity: number | null
  cancelledAt: string | null
  archivedAt: string | null
  opensAt: string | null
  closesAt: string | null
  endsAt: string
}

export function useLive(path: string, reconnect = 0) {
  const [live, setLive] = useState(false)
  const [snapshot, setSnapshot] = useState<Update>()
  const [queueChange, setQueueChange] = useState(0)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let source: EventSource
    let retry: number | undefined
    let previous: Update | undefined
    let lastPulse = 0
    let degraded = false
    let lastRead = 0
    const refresh = () => {
      lastRead = Date.now()
      setRevision((n) => n + 1)
    }
    const connect = () => {
      source = new EventSource('/api/v2' + path + '/live')
      source.onopen = refresh
      source.onmessage = (e) => {
        const msg = JSON.parse(e.data)
        if ('live' in msg) {
          if (degraded && msg.live) refresh()
          degraded = !msg.live
          lastPulse = msg.live ? Date.now() : 0
          setLive(msg.live)
        } else if (msg.refresh) refresh()
        else if (msg.eventId) {
          // Individual joins each add one person and one revision. A larger revision
          // gap can hide a cancellation and promotion even if the queue grew overall.
          if (
            !previous ||
            msg.revision - previous.revision >
              msg.confirmed + msg.waiting - previous.confirmed - previous.waiting ||
            msg.capacity !== previous.capacity ||
            msg.cancelledAt
          )
            setQueueChange((n) => n + 1)
          previous = msg
          setSnapshot(msg)
        }
      }
      source.onerror = () => {
        source.close()
        lastPulse = 0
        setLive(false)
        // A normal API request can renew the session before opening another stream.
        refresh()
        retry = window.setTimeout(connect, 3000)
      }
    }
    connect()
    const timer = window.setInterval(() => {
      const healthy = Date.now() - lastPulse < 20000
      if (!healthy) setLive(false)
      if (Date.now() - lastRead >= (healthy ? 60000 : 15000)) refresh()
    }, 5000)
    window.addEventListener('focus', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      clearInterval(timer)
      clearTimeout(retry)
      source.close()
    }
  }, [path, reconnect])
  return { live, snapshot, revision, queueChange }
}

export function availability(event: Listing, update?: Update): Listing {
  if (update?.eventId !== event.id || update.revision <= (event.liveChange?.revision ?? 0))
    return event
  return {
    ...event,
    opensAt: update.opensAt,
    closesAt: update.closesAt,
    endsAt: update.endsAt,
    capacity: update.capacity,
    cancelledAt: update.cancelledAt,
    archivedAt: update.archivedAt,
    liveChange: { revision: update.revision },
    _count: { registrations: update.confirmed, bookings: update.waiting },
  }
}

export function countdown(milliseconds: number) {
  const seconds = Math.ceil(milliseconds / 1000)
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
}

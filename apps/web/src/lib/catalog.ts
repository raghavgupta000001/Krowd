import { useEffect, useState } from 'react'
import { api, message, type Change } from './api'

export type Campus = { id: string; name: string; slug: string; color: string }
export type Directory = (Campus & { clubs: { id: string; name: string }[] })[]
export type Host = { id: string; name: string; organization: Campus }
export type Listing = {
  id: string
  title: string
  location: string
  description: string
  category: string
  startsAt: string
  endsAt: string
  opensAt: string | null
  closesAt: string | null
  liveChange?: { revision: number } | null
  capacity: number | null
  minTeamSize: number
  maxTeamSize: number
  _count: { registrations: number; bookings: number }
  published: boolean
  cancelledAt: string | null
  archivedAt: string | null
  clubId: string
  club: Host
  poster: { eventId: string } | null
}
export type Personal = Listing & {
  saves: { savedAt: string }[]
  registrations: { status: string; booking: { confirmed: boolean } | null }[]
}
export type Reader = { library?: Personal[]; change: Change }
export type Results = { items: Listing[]; pages: number; total: number }
export const categories = ['Tech', 'Music', 'Sports', 'Dance', 'Art', 'Quiz', 'Gaming', 'Other']

export function useResource<T>(path: string, revision?: unknown): { data?: T; error?: string } {
  const [result, setResult] = useState<{ path: string; data?: T; error?: string }>()
  useEffect(() => {
    let active = true
    api<T>(path)
      .then((data) => {
        if (active) setResult({ path, data })
      })
      .catch((err) => {
        if (active) setResult({ path, error: message(err) })
      })
    return () => {
      active = false
    }
  }, [path, revision])
  return result?.path === path ? result : {}
}

export function phase(e: Listing) {
  const now = Date.now()
  if (e.cancelledAt) return 'Cancelled'
  if (e.archivedAt) return 'Archived'
  if (!e.published) return 'Draft'
  if (Date.parse(e.endsAt) <= now) return 'Completed'
  if (Date.parse(e.startsAt) <= now) return 'Live'
  if (e.opensAt && Date.parse(e.opensAt) > now) return 'Scheduled'
  if (e.closesAt && Date.parse(e.closesAt) <= now) return 'Registration closed'
  return 'Open'
}
export const time = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
export const date = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
export const when = (iso: string) => date(iso) + ' · ' + time(iso)

export function formatGroup({
  minTeamSize: min,
  maxTeamSize: max,
}: Pick<Listing, 'minTeamSize' | 'maxTeamSize'>) {
  return min === 1 ? 'Individual' : 'Teams of ' + (min === max ? min : min + '–' + max)
}

export const seats = (count: number) => (count === 1 ? '1 seat' : count + ' seats')
export const hasWaitlist = (event: Listing) =>
  event._count.bookings > 0 ||
  (event.capacity !== null && event.capacity - event._count.registrations < event.minTeamSize)

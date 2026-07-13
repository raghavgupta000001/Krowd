export type Profile = {
  id: string
  email: string
  name: string
  affiliation: string | null
  superAdmin: boolean
}
export type College = {
  id: string
  slug: string
  name: string
  color: string
  role: string | null
  clubs: {
    id: string
    name: string
    admin: boolean
    duties: { id: string; title: string; role: string }[]
  }[]
}
export type Invitation = { id: string; role: string; scope: string; organization: string }
export type CampusEvent = {
  id: string
  title: string
  location: string
  startsAt: string
  endsAt: string
  club: { name: string }
  clubId: string
  joined: boolean
}
export type Change = (path: string, data?: unknown, method?: string) => Promise<boolean>

let refreshing: Promise<Response> | undefined
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

export async function api<T>(path: string, method = 'GET', data?: unknown): Promise<T> {
  const headers = { 'Content-Type': 'application/json', 'X-Eigen': 'web' }
  const send = () => fetch('/api/v2' + path, { method, headers, body: JSON.stringify(data) })
  let response = await send()
  if (response.status === 401 && path !== '/auth/google') {
    refreshing ??= fetch('/api/v2/auth/refresh', { method: 'POST', headers }).finally(() => {
      refreshing = undefined
    })
    if ((await refreshing).ok) response = await send()
    if (response.status === 401) window.dispatchEvent(new Event('session-ended'))
  }
  if (response.status === 204) return undefined as T
  const result = await response.json()
  if (!response.ok) throw new ApiError(result.message ?? 'Request failed', response.status)
  return result
}

export function message(error: unknown) {
  return error instanceof ApiError ? error.message : 'Could not reach Eigen. Try again.'
}
export const roleName = (role: string) => role.toLowerCase().replaceAll('_', ' ')

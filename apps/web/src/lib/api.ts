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
  const retryable =
    method !== 'GET' &&
    /^\/events\/[^/]+\/(join|registration|team|scan|attendance\/manual)$/.test(path)
  const headers = {
    ...(retryable ? { 'Idempotency-Key': crypto.randomUUID() } : {}),
    'X-Eigen': 'web',
    ...(data instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
  }
  const sendOnce = () =>
    fetch('/api/v2' + path, {
      method,
      headers,
      body: data instanceof FormData ? data : JSON.stringify(data),
    })
  // Reuse the original command key even if the first response was lost.
  const send = async () => {
    if (!retryable) return sendOnce()
    let response = await sendOnce().catch(sendOnce)
    const joining =
      path.endsWith('/join') ||
      (path.endsWith('/team') && (data as { action?: string })?.action === 'submit')
    const limit = joining ? 12 : 2
    for (let attempt = 0; attempt < limit && response.status === 429; attempt++) {
      const delay = Number(response.headers.get('Retry-After'))
      if (delay !== 1) break
      await new Promise((resolve) => setTimeout(resolve, 1000 + Math.random() * 500))
      response = await sendOnce()
    }
    return response
  }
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
  if (!response.ok) {
    const id = response.headers.get('X-Request-Id')
    const reference = response.status >= 500 && id ? ' (request ' + id + ')' : ''
    throw new ApiError((result.message ?? 'Request failed') + reference, response.status)
  }
  return result
}

export function message(error: unknown) {
  return error instanceof ApiError ? error.message : 'Could not reach Eigen. Try again.'
}
export const roleName = (role: string) => role.toLowerCase().replaceAll('_', ' ')

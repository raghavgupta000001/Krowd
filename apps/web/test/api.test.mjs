import assert from 'node:assert/strict'
import test from 'node:test'
import { api, ApiError } from '../src/lib/api.ts'

test('retrying a lost booking response reuses the key only for that booking', async (t) => {
  const keys = []
  t.mock.method(globalThis, 'fetch', async (url, { headers }) => {
    assert.equal(url, '/api/v2/events/1/join')
    keys.push(headers['Idempotency-Key'])
    if (keys.length === 1) throw new TypeError('Connection lost')
    return Response.json({ confirmed: true })
  })

  assert.deepEqual(await api('/events/1/join', 'POST'), { confirmed: true })
  await api('/events/1/join', 'POST')
  assert.equal(keys.length, 3)
  assert.ok(keys[0])
  assert.equal(keys[0], keys[1])
  assert.notEqual(keys[1], keys[2])
})

test('two requests with expired sessions share one refresh and both resume', async (t) => {
  let refreshes = 0
  const calls = new Map()
  t.mock.method(globalThis, 'fetch', async (url, { method }) => {
    if (url === '/api/v2/auth/refresh') {
      assert.equal(method, 'POST')
      refreshes++
      return new Response(null, { status: 204 })
    }
    calls.set(url, (calls.get(url) ?? 0) + 1)
    if (calls.get(url) === 1) return new Response(null, { status: 401 })
    return Response.json(url)
  })

  assert.deepEqual(await Promise.all([api('/me'), api('/me/notices')]), [
    '/api/v2/me',
    '/api/v2/me/notices',
  ])
  assert.equal(refreshes, 1)
})

test('a server error includes a request ID without replaying the mutation', async (t) => {
  const request = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ message: 'Unavailable' }, { status: 503, headers: { 'X-Request-Id': 'demo' } }),
  )
  await assert.rejects(api('/events', 'POST', {}), (error) => {
    assert.ok(error instanceof ApiError)
    assert.equal(error.status, 503)
    assert.equal(error.message, 'Unavailable (request demo)')
    return true
  })
  assert.equal(request.mock.callCount(), 1)
})

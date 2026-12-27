const assert = require('node:assert/strict')
const { test } = require('node:test')
const request = require('supertest')
const { createApp } = require('../dist/app')
const { readConfig } = require('../dist/config')

test('configuration errors identify settings without printing credentials', () => {
  assert.throws(() => readConfig({ PORT: '0', DATABASE_URL: 'https://user:secret@example.com' }), {
    message: 'Invalid server configuration: PORT, DATABASE_URL',
  })
  assert.equal(readConfig({ DATABASE_URL: 'postgresql://localhost/krowd' }).PORT, 3000)
})

test('database failure affects readiness only and recovers without restarting', async (t) => {
  let available = false
  const app = await createApp(
    {
      organization: {
        async findFirst() {
          if (!available) throw new Error('connection failed')
          return null
        },
      },
      async $disconnect() {},
    },
    readConfig({ DATABASE_URL: 'postgresql://localhost/krowd' }),
    undefined,
    true,
  )
  t.after(() => app.close())
  await app.init()
  const client = request(app.getHttpServer())
  const probe = await client
    .get('/api/v2/health')
    .set('X-Request-Id', 'caller')
    .expect(200, { status: 'ok' })
  assert.match(probe.headers['x-request-id'], /^[a-f0-9-]{36}$/)
  await client.get('/api/v2/ready').expect(503, { status: 'unavailable' })
  available = true
  await client.get('/api/v2/ready').expect(200, { status: 'ready' })
  const { body } = await client.get('/api/docs-json').expect(200)
  assert.ok(body.paths['/api/v2/ready'].get.responses['503'])
})

test('traffic counters separate throttling, failures and disconnects and expire idle minutes', () => {
  const { Traffic } = require('../dist/traffic')
  const traffic = new Traffic()
  const now = 600000
  traffic.record(429, 2, now)
  traffic.record(503, 1000, now)
  traffic.record(0, 4, now)
  const first = traffic.snapshot(now).history.at(-1)
  assert.deepEqual(first, { minute: 10, requests: 3, failures: 1, limited: 1, slow: 1, aborted: 1 })
  assert.deepEqual(traffic.snapshot(now + 240000).history[0], first)
  assert.ok(traffic.snapshot(now + 300000).history.every((row) => !row.requests))
})

test('shutdown refuses new work but lets an already started database request finish', async (t) => {
  const { Traffic } = require('../dist/traffic')
  const started = Promise.withResolvers()
  const release = Promise.withResolvers()
  const app = await createApp(
    {
      organization: {
        findFirst() {
          started.resolve()
          return release.promise
        },
      },
      async $disconnect() {},
    },
    readConfig({ DATABASE_URL: 'postgresql://localhost/krowd' }),
    undefined,
    true,
  )
  t.after(() => app.close())
  await app.listen(0, '127.0.0.1')
  const client = request(app.getHttpServer())
  const running = client
    .get('/api/v2/ready')
    .expect(200)
    .then(() => true)
  await started.promise
  const drain = app.get(Traffic).drain()
  try {
    await client.get('/api/v2/ready').expect('Retry-After', '2').expect(503)
    await client.post('/api/v2/auth/google').expect(503)
    await client.get('/api/v2/health').expect(200)
    assert.equal(app.get(Traffic).snapshot().active, 1)
  } finally {
    release.resolve(null)
    await Promise.all([running, drain])
  }
})

test('Pulse reports a bounded p95 and exports only low-cardinality labels', async () => {
  const { Pulse } = require('../dist/pulse')
  const pulse = new Pulse()
  const now = Date.now()
  assert.equal(pulse.p95(now), null)
  for (let i = 0; i < 2048; i++) pulse.record(200, 30000, now)
  for (let i = 1; i <= 2048; i++) pulse.record(200, i, now)
  assert.equal(pulse.p95(now), 1946)
  assert.equal(pulse.p95(now + 300001), null)
  pulse.record(503, 70, now)
  pulse.decision('queued')
  const metrics = await pulse.registry.metrics()
  assert.match(metrics, /krowd_http_seconds_count\{outcome="error"\} 1/)
  assert.match(metrics, /krowd_admission_total\{result="queued"\} 1/)
  assert.doesNotMatch(metrics, /account|requestId|passId|email|eventId/)
})

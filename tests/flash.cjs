// Loopback only. Run against the Compose services using a disposable schema and topic.
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { setTimeout: pause } = require('node:timers/promises')
const path = require('node:path')
const api = require('node:module').createRequire(
  path.resolve(__dirname, '../apps/api/package.json'),
)
const { PrismaClient } = api('@eigen/database')
const { Kafka, logLevel } = api('kafkajs')
const { createApp } = api('./dist/app')
const { readConfig } = api('./dist/config')
const { Sessions } = api('./dist/session')
const count = Number(process.argv[2] || 120)
const concurrency = Number(process.argv[3] || Math.min(48, count))
assert.ok(Number.isInteger(count) && count >= 4 && count <= 10000)
assert.ok(Number.isInteger(concurrency) && concurrency > 0 && concurrency <= Math.min(256, count))
const capacity = Math.floor(count / 4)
const scope = 'flash_' + randomUUID().replaceAll('-', '')
const config = readConfig({
  DATABASE_URL:
    'postgresql://eigen:eigen_dev@127.0.0.1:55432/eigen?connection_limit=25&schema=' + scope,
  REDIS_URL: 'redis://127.0.0.1:56379',
  KAFKA_BROKER: '127.0.0.1:59092',
  LIVE_SCOPE: scope,
})
const db = new PrismaClient({ datasourceUrl: config.DATABASE_URL })
let app, stream

async function waitFor(check) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return
    await pause(200)
  }
  throw new Error('Timed out waiting for the live pipeline')
}

async function run() {
  execFileSync('./node_modules/.bin/prisma', ['migrate', 'deploy'], {
    cwd: path.resolve(__dirname, '../packages/database'),
    env: { ...process.env, DATABASE_URL: config.DATABASE_URL },
  })
  app = await createApp(db, config, undefined, true)
  await app.listen(0, '127.0.0.1')
  const base = (await app.getUrl()) + '/api/v2'
  await waitFor(async () => (await (await fetch(base + '/health/live')).json()).live)
  const event = await db.event.create({
    data: {
      title: 'Flash registration',
      capacity,
      published: true,
      location: 'Lab',
      startsAt: new Date(Date.now() + 3600000),
      endsAt: new Date(Date.now() + 7200000),
      club: {
        create: {
          name: 'Load test',
          organization: { create: { name: 'Test college', slug: scope } },
        },
      },
    },
  })
  const eventId = event.id
  const url = base + '/events/' + eventId
  // Prepare verified test sessions before timing. HTTP requests still go through the normal guard.
  const sessions = app.get(Sessions)
  const users = Array.from({ length: count }, (_, i) => ({
    id: randomUUID(),
    name: 'Student ' + i,
    googleSub: 'student' + i,
    email: i + '@example.test',
  }))
  await db.user.createMany({ data: users })
  const records = users.map((u) => ({
    id: randomUUID(),
    userId: u.id,
    expiresAt: new Date(Date.now() + 3600000),
  }))
  await db.session.createMany({ data: records })
  const headers = records.map((s) => ({
    'Idempotency-Key': randomUUID(),
    Authorization: 'Bearer ' + sessions.mobileToken(s.id),
  }))
  const join = (i) =>
    fetch(url + '/join', {
      method: 'POST',
      headers: headers[i],
      signal: AbortSignal.timeout(20000),
    })
  assert.equal((await fetch(base + '/studio/live')).status, 401)
  const result = await fetch(url + '/live', { signal: AbortSignal.timeout(300000) })
  assert.equal(result.status, 200)
  stream = result.body.pipeThrough(new TextDecoderStream()).getReader()
  let latest, received, streamError
  const listen = async () => {
    let pending = ''
    while (true) {
      const { value, done } = await stream.read()
      if (done) return
      const lines = (pending + value).split('\n')
      pending = lines.pop()
      for (const line of lines) {
        if (!line.startsWith('data:')) continue
        const msg = JSON.parse(line.slice(5))
        if (!msg.eventId) continue
        assert.equal(msg.eventId, eventId)
        assert.ok(msg.confirmed <= capacity)
        assert.ok(!latest || msg.revision > latest.revision)
        for (const key of ['userId', 'email', 'passId', 'team', 'invite'])
          assert.equal(msg[key], undefined)
        latest = msg
        received = performance.now()
      }
    }
  }
  void listen().catch((error) => {
    streamError = error
  })
  let next = 0,
    retries = 0,
    confirmed = 0
  const latencies = []
  const worker = async () => {
    while (next < count) {
      const i = next++,
        begin = performance.now()
      for (let attempt = 0; ; attempt++) {
        const res = await join(i)
        const data = await res.json()
        if (res.status === 429 && attempt < 12) {
          const seconds = Number(res.headers.get('Retry-After'))
          assert.equal(seconds, 1)
          retries++
          await pause(seconds * 1000 + Math.random() * 500)
          continue
        }
        assert.equal(res.status, 201, JSON.stringify(data))
        if (data.state === 'CONFIRMED') confirmed++
        else assert.equal(data.state, 'WAITLISTED')
        latencies.push(performance.now() - begin)
        break
      }
    }
  }
  const start = performance.now()
  const finished = await Promise.allSettled(Array.from({ length: concurrency }, worker))
  const end = performance.now()
  const failure = finished.find((r) => r.status === 'rejected')
  if (failure) throw failure.reason
  assert.equal(confirmed, capacity)
  assert.equal(await db.registration.count({ where: { eventId } }), count)
  assert.equal(
    await db.registration.count({ where: { eventId, booking: { confirmed: true } } }),
    capacity,
  )
  await waitFor(() => {
    if (streamError) throw streamError
    return latest?.revision === count
  })
  assert.equal(latest.confirmed, capacity)
  assert.equal(latest.waiting, count - capacity)
  latencies.sort((a, b) => a - b)
  const percentile = (p) => Math.round(latencies[Math.ceil(p * count) - 1])
  const metrics = {
    count,
    concurrency,
    confirmed,
    waitlisted: latest.waiting,
    retries,
    seconds: +((end - start) / 1000).toFixed(2),
    p50ms: percentile(0.5),
    p95ms: percentile(0.95),
    finalUpdateMs: Math.max(0, Math.round(received - end)),
  }
  // Replays must neither duplicate a booking nor allow an unlimited burst from one account.
  let limited = false
  for (let i = 0; i < 22; i++) {
    const res = await join(0)
    await res.text()
    if (res.status === 429) {
      limited = true
      break
    }
    assert.equal(res.status, 201)
  }
  assert.ok(limited)
  assert.equal(await db.booking.count({ where: { eventId } }), count)
  assert.equal((await db.liveChange.findUniqueOrThrow({ where: { eventId } })).revision, count)
  console.log(JSON.stringify(metrics))
}

async function cleanup() {
  await stream?.cancel()
  await app?.close()
  await db.$executeRawUnsafe('DROP SCHEMA IF EXISTS "' + scope + '" CASCADE')
  await db.$disconnect()
  if (!app) return
  const admin = new Kafka({
    brokers: [config.KAFKA_BROKER],
    logLevel: logLevel.NOTHING,
    retry: { retries: 1 },
  }).admin()
  try {
    await admin.connect()
    await admin.deleteTopics({ topics: ['eigen.registrations.v1.' + scope] })
  } finally {
    await admin.disconnect()
  }
}
run()
  .finally(cleanup)
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })

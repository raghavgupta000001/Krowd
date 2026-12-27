const { randomUUID } = require('node:crypto')
const assert = require('node:assert/strict')
const { setTimeout: pause } = require('node:timers/promises')
const { withEvent, waitFor } = require('./scenario.cjs')
const count = Number(process.argv[2] || 120)
const concurrency = Number(process.argv[3] || Math.min(48, count))
assert.ok(Number.isInteger(count) && count >= 4 && count <= 10000)
assert.ok(Number.isInteger(concurrency) && concurrency > 0 && concurrency <= Math.min(256, count))
const capacity = Math.floor(count / 4)

const scanners = Number(process.argv[4] || Math.min(8, capacity))
assert.ok(Number.isInteger(scanners) && scanners >= 1 && scanners <= Math.min(32, capacity))

async function measure(count, concurrency, action) {
  const latencies = []
  let next = 0
  async function worker() {
    while (next < count) {
      const start = performance.now()
      await action(next++)
      latencies.push(performance.now() - start)
    }
  }
  const start = performance.now()
  const finished = await Promise.allSettled(Array.from({ length: concurrency }, worker))
  const end = performance.now()
  const failure = finished.find((r) => r.status === 'rejected')
  if (failure) throw failure.reason
  assert.equal(latencies.length, count)
  latencies.sort((a, b) => a - b)
  const percentile = (p) => Math.round(latencies[Math.ceil(p * count) - 1])
  return {
    end,
    stats: {
      count,
      concurrency,
      seconds: +((end - start) / 1000).toFixed(2),
      perSecond: +((1000 * count) / (end - start)).toFixed(1),
      p50ms: percentile(0.5),
      p95ms: percentile(0.95),
      p99ms: percentile(0.99),
    },
  }
}

async function burst({ db, base, url, eventId, join, owner }) {
  await waitFor(async () => (await (await fetch(base + '/health/live')).json()).live)
  assert.equal((await fetch(base + '/studio/live')).status, 401)
  const result = await fetch(url + '/live', { signal: AbortSignal.timeout(1800000) })
  assert.equal(result.status, 200)
  const stream = result.body.pipeThrough(new TextDecoderStream()).getReader()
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
  let confirmed = 0,
    retries = 0
  const { stats, end } = await measure(count, concurrency, async (i) => {
    for (let attempt = 0; ; attempt++) {
      const res = await join(i)
      const data = await res.json()
      if (res.status === 429 && attempt < (process.env.TEST_SURGE_ADDR ? 240 : 12)) {
        const seconds = Number(res.headers.get('Retry-After'))
        assert.ok(seconds === 1 || (seconds === 2 && process.env.TEST_SURGE_ADDR))
        retries++
        await pause(seconds * 1000 + Math.random() * 500)
        continue
      }
      assert.equal(res.status, 201, JSON.stringify(data))
      if (data.state === 'CONFIRMED') confirmed++
      else assert.equal(data.state, 'WAITLISTED')
      break
    }
  })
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
  const metrics = {
    ...stats,
    confirmed,
    waitlisted: latest.waiting,
    retries,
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
  const passes = await db.registration.findMany({
    where: { eventId, booking: { confirmed: true } },
    select: { passId: true },
  })
  const scans = await measure(capacity, scanners, async (i) => {
    // Alternate v1 mobile and v2 web clients on the same confirmed roster.
    const endpoint = i % 2 ? url.replace('/api/v2/', '/api/v1/') : url
    const res = await fetch(endpoint + '/scan', {
      method: 'POST',
      headers: { ...owner, 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
      body: JSON.stringify({ qrCodeIdentifier: passes[i].passId, scanType: 'IN' }),
      signal: AbortSignal.timeout(20000),
    })
    assert.equal(res.status, 200)
    assert.equal((await res.json()).direction, 'IN')
  })
  await waitFor(() => {
    if (streamError) throw streamError
    return latest?.revision === count + capacity
  })
  assert.equal(await db.attendanceScan.count({ where: { eventId } }), capacity)
  const roster = await fetch(url + '/attendance', { headers: owner })
  assert.equal(roster.status, 200)
  assert.deepEqual((await roster.json()).counts, { REGISTERED: 0, IN: capacity, OUT: 0 })
  await stream.cancel()
  const report = {
    ...metrics,
    checkIn: { ...scans.stats, finalUpdateMs: Math.max(0, Math.round(received - scans.end)) },
  }
  console.log(JSON.stringify(report))
  for (const [name, actual] of Object.entries({
    JOIN_P95_MS: stats.p95ms,
    SCAN_P95_MS: scans.stats.p95ms,
    UPDATE_MS: Math.max(report.finalUpdateMs, report.checkIn.finalUpdateMs),
  })) {
    const limit = process.env[name]
    if (limit !== undefined)
      assert.ok(actual <= Number(limit), name + ' exceeded: ' + actual + ' > ' + limit)
  }
}

withEvent({ count, capacity }, burst).catch((e) => {
  console.error(e)
  process.exitCode = 1
})

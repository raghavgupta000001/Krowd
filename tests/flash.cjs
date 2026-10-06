const assert = require('node:assert/strict')
const { setTimeout: pause } = require('node:timers/promises')
const { withEvent, waitFor } = require('./scenario.cjs')
const count = Number(process.argv[2] || 120)
const concurrency = Number(process.argv[3] || Math.min(48, count))
assert.ok(Number.isInteger(count) && count >= 4 && count <= 10000)
assert.ok(Number.isInteger(concurrency) && concurrency > 0 && concurrency <= Math.min(256, count))
const capacity = Math.floor(count / 4)

async function burst({ db, base, url, eventId, join }) {
  await waitFor(async () => (await (await fetch(base + '/health/live')).json()).live)
  assert.equal((await fetch(base + '/studio/live')).status, 401)
  const result = await fetch(url + '/live', { signal: AbortSignal.timeout(300000) })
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
  await stream.cancel()
  console.log(JSON.stringify(metrics))
}

withEvent({ count, capacity }, burst).catch((e) => {
  console.error(e)
  process.exitCode = 1
})

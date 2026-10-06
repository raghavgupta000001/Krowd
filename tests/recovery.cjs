// Interrupt only this test's connections. The shared Compose services keep running.
const assert = require('node:assert/strict')
const net = require('node:net')
const { once } = require('node:events')
const { withEvent, waitFor, api } = require('./scenario.cjs')
const { LiveUpdates } = api('./dist/live')

async function gate(port, online = true) {
  const sockets = new Set()
  const server = net.createServer((socket) => {
    if (!online) return socket.destroy()
    const peer = net.connect(port, '127.0.0.1')
    for (const connection of [socket, peer]) {
      sockets.add(connection)
      connection.on('error', () => connection.destroy())
      connection.on('close', () => {
        sockets.delete(connection)
        peer.destroy()
        socket.destroy()
      })
    }
    socket.pipe(peer).pipe(socket)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  function disconnect() {
    online = false
    for (const socket of sockets) socket.destroy()
  }
  return {
    port: server.address().port,
    disconnect,
    reconnect() {
      online = true
    },
    close() {
      disconnect()
      server.close()
    },
  }
}

async function run() {
  const gates = {}
  try {
    gates.db = await gate(55432)
    gates.redis = await gate(56379)
    // Kafka advertises its real address after bootstrap. Simulate a cold start during an outage.
    gates.kafka = await gate(59092, false)
    const ports = Object.fromEntries(Object.entries(gates).map(([name, g]) => [name, g.port]))
    await withEvent(
      { count: 2, capacity: 1, ports },
      async ({ db, app, base, join, owner, eventId }) => {
        const get = (path) =>
          fetch(base + path, { headers: owner, signal: AbortSignal.timeout(8000) })
        const status = async () => {
          const res = await get('/operations')
          assert.equal(res.status, 200)
          return res.json()
        }
        const ready = async () => (await get('/ready')).status
        const register = async (index, expected) => {
          const res = await join(index)
          assert.equal(res.status, 201)
          assert.equal((await res.json()).state, expected)
        }
        let latest
        const sub = app.get(LiveUpdates).changes.subscribe((change) => {
          latest = change
        })
        try {
          assert.equal(await ready(), 200)
          await register(0, 'CONFIRMED')
          const offline = await status()
          assert.equal(offline.feed.kafka, false)
          assert.equal(offline.pending, 1)
          assert.ok(offline.alerts.some((text) => text.includes('Kafka')))
          gates.kafka.reconnect()
          await waitFor(() => latest?.revision === 1)
          await waitFor(async () => (await status()).pending === 0)
          assert.equal(latest.confirmed, 1)
          console.log('Kafka recovered and relayed the pending booking')

          gates.redis.disconnect()
          await waitFor(async () => !(await status()).feed.redis)
          await register(1, 'WAITLISTED')
          await waitFor(async () => (await status()).pending === 0)
          assert.equal(latest.revision, 1)
          gates.redis.reconnect()
          await waitFor(() => latest?.revision === 2)
          assert.equal(latest.waiting, 1)
          console.log('Local admission preserved capacity and the Redis feed caught up')

          gates.db.disconnect()
          assert.equal((await get('/health')).status, 200)
          assert.equal(await ready(), 503)
          const catalog = await get('/catalog')
          assert.equal(catalog.status, 503)
          assert.equal(catalog.headers.get('Retry-After'), '2')
          assert.deepEqual(await catalog.json(), { message: 'Database temporarily unavailable' })
          gates.db.reconnect()
          await waitFor(async () => (await ready()) === 200)
          await waitFor(async () => (await status()).feed.live)
          await register(0, 'CONFIRMED')
          assert.equal(await db.booking.count({ where: { eventId } }), 2)
          assert.equal((await db.liveChange.findUniqueOrThrow({ where: { eventId } })).revision, 2)
          console.log('PostgreSQL readiness recovered and replay created no extra seat')
        } finally {
          for (const gate of Object.values(gates)) gate.reconnect()
          sub.unsubscribe()
        }
      },
    )
  } finally {
    for (const gate of Object.values(gates)) gate.close()
  }
}
run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})

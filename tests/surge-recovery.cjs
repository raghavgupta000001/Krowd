// Isolate Surge's Redis connection without interrupting other clients.
const gate = require('./gate.cjs')
const { withEvent, waitFor } = require('./scenario.cjs')
const { spawn } = require('node:child_process')
const assert = require('node:assert/strict')
const { once } = require('node:events')

async function check() {
  const redis = await gate(56379)
  process.env.TEST_SURGE_ADDR = '127.0.0.1:50062'
  const service = spawn(process.argv[2], [], {
    env: {
      ...process.env,
      REDIS_URL: 'redis://127.0.0.1:' + redis.port,
      LISTEN: process.env.TEST_SURGE_ADDR,
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  })
  try {
    await once(service.stderr, 'data')
    assert.equal(service.exitCode, null)
    await withEvent({ count: 3, capacity: 1 }, async ({ join, db, eventId, owner, base }) => {
      assert.equal((await join(0)).status, 201)
      redis.disconnect()
      for (let i = 0; i < 3; i++) assert.equal((await join(2)).status, 503)
      const state = await (await fetch(base + '/operations', { headers: owner })).json()
      assert.equal(state.surge, 'Paused')
      assert.equal(await db.booking.count({ where: { eventId } }), 1)
      redis.reconnect()
      await waitFor(async () => {
        const response = await join(2)
        if (response.status === 503) return false
        assert.equal(response.status, 201)
        assert.equal((await response.json()).state, 'WAITLISTED')
        return true
      })
      assert.equal((await join(0)).status, 201)
      assert.equal(await db.booking.count({ where: { eventId } }), 2)
      console.log('Surge paused during Redis loss and recovered without a duplicate booking.')
    })
  } finally {
    service.kill()
    redis.close()
  }
}
check().catch((error) => {
  console.error(error)
  process.exitCode = 1
})

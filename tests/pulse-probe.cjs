// Piped into the API container by pulse.cjs. This only takes a short-lived
// lease under a random test namespace. It does not create seats or accounts.
const { randomUUID } = require('node:crypto')
const { Pulse } = require('./apps/api/dist/pulse')
const { Surge } = require('./apps/api/dist/surge')

async function probe() {
  const pulse = new Pulse()
  const { PULSE_TRACES, PULSE_LOKI, SURGE_ADDR } = process.env
  const room = new Surge({ LIVE_SCOPE: 'probe_' + randomUUID(), SURGE_ADDR })
  await pulse.listen({ PULSE_TRACES, PULSE_LOKI })
  const span = pulse.start(randomUUID())
  try {
    const decision = await room.enter(randomUUID(), randomUUID(), randomUUID(), span)
    if (!decision.admitted) throw new Error('Unexpected admission denial')
    decision.release()
    const { traceId } = span.spanContext()
    pulse.log(JSON.stringify({ message: 'Surge probe', traceId }))
    console.log(traceId)
  } finally {
    span.end()
    await pulse.close()
    room.onModuleDestroy()
  }
}
probe().catch((error) => {
  console.error(error)
  process.exitCode = 1
})

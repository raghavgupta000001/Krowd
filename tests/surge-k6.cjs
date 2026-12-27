// Supply only disposable sessions to k6, over stdin. Both APIs listen on loopback.
const { withEvent, waitFor } = require('./scenario.cjs')
const { spawn } = require('node:child_process')
const { once } = require('node:events')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const count = 200
const capacity = 50
assert.ok(process.env.TEST_SURGE_ADDR, 'Start Surge and set TEST_SURGE_ADDR first')

withEvent({ count, capacity }, async ({ db, url, alternate, headers, eventId, retire }) => {
  const runner = spawn(
    'docker',
    ['run', '--rm', '--network', 'host', '-i', 'grafana/k6:1.3.0', 'run', '--quiet', '-'],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  )
  const exit = once(runner, 'exit')
  const fixture = JSON.stringify({ url, alternate, headers })
  runner.stdin.end(
    'const fixture = ' + fixture + ';\n' + fs.readFileSync(__dirname + '/registration.k6.js'),
  )
  try {
    await waitFor(async () => (await db.registration.count({ where: { eventId } })) >= 30)
    await retire()
    const [code] = await exit
    assert.equal(code, 0)
    assert.equal(await db.registration.count({ where: { eventId } }), count)
    assert.equal(
      await db.registration.count({ where: { eventId, booking: { confirmed: true } } }),
      capacity,
    )
    console.log('One API retired during the burst. 50 confirmed and 150 waitlisted.')
  } finally {
    if (runner.exitCode === null) runner.kill()
  }
}).catch((e) => {
  console.error(e)
  process.exitCode = 1
})

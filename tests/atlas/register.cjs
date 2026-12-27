const { execFileSync, spawn } = require('node:child_process')
const { readFileSync } = require('node:fs')
const { randomUUID } = require('node:crypto')
const { once } = require('node:events')
const { setTimeout: pause } = require('node:timers/promises')
const assert = require('node:assert/strict')
const id = randomUUID()
const url = 'http://127.0.0.1:5380/api/v2/events/' + id
function k(args, input) {
  return execFileSync('kubectl', ['--context=k3d-krowd-atlas', '-n', 'krowd', ...args], {
    encoding: 'utf8',
    input,
    timeout: 30000,
  }).trim()
}
function fixture(action) {
  return k(
    ['exec', '-i', ready()[0], '--', 'node', '-', action, id],
    readFileSync(__dirname + '/fixture.cjs'),
  )
}
function ready() {
  const pods = JSON.parse(k(['get', 'pod', '-l', 'app=api', '-o', 'json']))
  return pods.items
    .filter(
      (p) =>
        !p.metadata.deletionTimestamp &&
        p.status.conditions?.some((c) => c.type === 'Ready' && c.status === 'True'),
    )
    .map((p) => p.metadata.name)
}
function counts() {
  return k([
    'exec',
    'deploy/db',
    '--',
    'psql',
    '-U',
    'krowd',
    '-d',
    'krowd',
    '-Atc',
    `SELECT count(*), count(*) FILTER (WHERE confirmed), count(*) FILTER (WHERE NOT confirmed) FROM "Booking" WHERE "eventId"='${id}'`,
  ])
    .split('|')
    .map(Number)
}
async function run() {
  assert.equal(JSON.parse(k(['get', 'rollout', 'api', '-o', 'json'])).status.phase, 'Healthy')
  const initial = ready()
  assert.ok(initial.length >= 2)
  const headers = JSON.parse(fixture('create'))
  try {
    const child = spawn(
      'docker',
      ['run', '--rm', '-i', '--network', 'host', 'grafana/k6:1.3.0', 'run', '--quiet', '-'],
      { stdio: ['pipe', 'inherit', 'inherit'] },
    )
    const exit = once(child, 'exit')
    child.stdin.end(
      'const fixture = ' +
        JSON.stringify({ headers, url, alternate: url }) +
        ';\n' +
        readFileSync(__dirname + '/../registration.k6.js'),
    )
    try {
      let done = 0
      for (let i = 0; i < 90 && child.exitCode === null; i++) {
        done = counts()[0]
        if (done >= 30) break
        await pause(250)
      }
      assert.ok(done >= 30 && done < headers.length, 'Expected an active registration burst')
      const start = performance.now()
      k(['delete', 'pod', initial[0], '--wait=false'])
      console.log('Requested pod termination after', done, 'bookings')
      const [code] = await exit
      assert.equal(code, 0)
      const totals = counts()
      console.log('Total, confirmed and waitlisted', totals)
      assert.deepEqual(totals, [400, 100, 300])
      for (let i = 0; i < 90; i++) {
        const active = ready()
        if (active.length >= 2 && active.some((name) => !initial.includes(name))) {
          console.log(
            'Replacement verified by',
            Math.round((performance.now() - start) / 1000),
            'seconds after deletion',
          )
          return
        }
        await pause(1000)
      }
      throw Error('No ready replacement')
    } finally {
      if (child.exitCode === null) child.kill()
    }
  } finally {
    fixture('remove')
  }
}
run().catch((err) => {
  console.error(err.message)
  process.exitCode = 1
})

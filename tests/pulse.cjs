// Run against ./ops/pulse.sh up. No operator credentials or public tunnel required.
const assert = require('node:assert/strict')
const { setTimeout: wait } = require('node:timers/promises')
const local = (port, path) =>
  fetch('http://127.0.0.1:' + port + path, { signal: AbortSignal.timeout(5000) })
async function json(port, path) {
  const response = await local(port, path)
  assert.ok(response.ok, path + ' returned ' + response.status)
  return response.json()
}
async function query(expr) {
  const result = await json(59090, '/api/v1/query?query=' + encodeURIComponent(expr))
  return result.data.result.map((row) => Number(row.value[1]))
}
async function verify(traceId) {
  assert.equal((await local(3100, '/metrics')).status, 404)
  assert.equal((await local(3100, '/api/v2/operations')).status, 401)
  const dashboard = await json(5300, '/api/dashboards/uid/krowd-pulse')
  assert.equal(dashboard.dashboard.title, 'Krowd Pulse')
  assert.ok(dashboard.dashboard.panels.length >= 8)
  const rules = await json(59090, '/api/v1/rules')
  assert.ok(rules.data.groups.some((g) => g.name === 'krowd' && g.rules.length === 4))
  assert.ok((await local(59093, '/-/ready')).ok)
  for (let i = 0; i < 10; i++) assert.ok((await local(3100, '/api/v2/catalog')).ok)
  assert.deepEqual(await query('up{job="krowd"} == 1'), [1, 1])
  assert.deepEqual(await query('krowd_feed_up'), [1, 1])
  assert.equal((await query('krowd_kafka_lag')).filter(Number.isFinite).length, 2)
  assert.ok((await query('sum(krowd_http_seconds_count)'))[0] > 0)
  const traces = await json(16686, '/api/traces?service=krowd-api&limit=10')
  assert.ok(traces.data.length > 0, 'No traces from the API')
  const linked = await json(16686, '/api/traces/' + traceId)
  const services = new Set(Object.values(linked.data[0].processes).map((p) => p.serviceName))
  assert.ok(
    services.has('krowd-api') && services.has('krowd-surge'),
    'Waiting for cross-service trace',
  )
  const logs = await json(
    5300,
    '/api/datasources/proxy/uid/krowd-logs/loki/api/v1/query_range?query=' +
      encodeURIComponent('{service="krowd-api"} |= "' + traceId + '"') +
      '&since=1h',
  )
  assert.ok(logs.data.result.length > 0, 'No Krowd logs in Loki')
}
async function run() {
  const traceId = require('node:child_process')
    .execFileSync('./ops/pulse.sh', ['exec', '-T', 'api', 'node'], {
      input: require('node:fs').readFileSync(__dirname + '/pulse-probe.cjs'),
      timeout: 15000,
      encoding: 'utf8',
    })
    .trim()
  assert.match(traceId, /^[0-9a-f]{32}$/)
  for (let attempt = 0; ; attempt++) {
    try {
      await verify(traceId)
      console.log(
        'Pulse verified two replicas, metrics, alerts, logs, traces and the Grafana dashboard.',
      )
      return
    } catch (error) {
      if (attempt >= 24) throw error
      if (attempt % 6 === 0) console.log('Waiting for Pulse:', error.message)
      await wait(5000)
    }
  }
}
run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})

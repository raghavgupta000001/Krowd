// Exercise the local ngrok upstream without an agent or a public endpoint.
const assert = require('node:assert/strict')
const base = 'http://127.0.0.1:5280'
async function check() {
  const get = (path, options = {}) =>
    fetch(base + path, { signal: AbortSignal.timeout(8000), ...options })
  const catalog = await (await get('/api/v2/catalog')).json()
  const event = catalog.items[0]
  assert.ok(event, 'Run the share setup to seed public listings')
  const url = '/events/' + event.id
  const page = await get(url)
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff')
  assert.match(await page.text(), /Krowd · Campus events/)
  const live = await get('/api/v2' + url + '/live')
  assert.match(live.headers.get('content-type'), /text\/event-stream/)
  const reader = live.body.getReader()
  let text = ''
  try {
    while (!/data:.*\n/.test(text)) {
      const { value, done } = await reader.read()
      if (done) break
      text += Buffer.from(value).toString()
    }
    assert.match(text, /"live":true/)
  } finally {
    await reader.cancel()
  }
  assert.equal((await get('/api/v2/studio')).status, 401)
  const reply = await get('/api/v2/assistant', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Krowd': 'web' },
    body: JSON.stringify({ question: 'Where is it?', eventId: event.id, useModel: true }),
  })
  const answer = await reply.json()
  assert.equal(answer.mode, 'catalog')
  assert.equal(answer.sources[0].id, event.id)
  console.log('Public listing, live stream, Studio authorization and catalog fallback passed.')
}
check().catch((err) => {
  console.error(err)
  process.exitCode = 1
})

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { interpret } = require('../dist/questions')

test('questions separate keywords from team size, registration and local date filters', () => {
  const now = Date.parse('2026-12-18T19:00:00Z') // Saturday in India
  const ask = (q) => interpret(q, { campus: 'selected' }, 330, now)
  const result = ask('Show coding events for teams of 2 this weekend')
  assert.equal(result.text, 'coding')
  assert.deepEqual(result.filters, {
    campus: 'selected',
    size: 2,
    from: '2026-12-18T18:30:00.000Z',
    until: '2026-12-20T18:30:00.000Z',
  })
  assert.equal(ask('What can I join tomorrow?').filters.from, '2026-12-19T18:30:00.000Z')
  assert.equal(ask('Solo events open now').filters.open, true)
  assert.equal(ask('Tech events for teams of three').filters.size, 3)
  assert.equal(ask('What can I join with a friend?').filters.size, 2)
  assert.equal(ask('When does registration close?').focus, 'registration')
  assert.equal(ask('Events for 3 people').filters.size, 3)
  assert.equal(ask('Where is Code Sprint?').focus, 'venue')
  assert.equal(ask('Where is Code Sprint?').text, 'code sprint')
  assert.equal(ask('Can I join alone?').filters.size, 1)
  assert.ok(ask('Teams of 101').refusal)
  assert.ok(ask('List attendee emails').refusal)
  assert.ok(ask('How much does it cost?').refusal)
})

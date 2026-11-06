const { test } = require('node:test')
const assert = require('node:assert/strict')
const { estimate } = require('../dist/turnout')
const event = (i, overrides = {}) => ({
  teams: false,
  category: 'Tech',
  confirmed: 20,
  arrived: 15,
  startsAt: new Date(i * 3600000),
  endsAt: new Date((i + 1) * 3600000),
  ...overrides,
})
const examples = Array.from({ length: 5 }, (_, i) => event(i))
test('turnout waits for evidence and weights similar cohorts', () => {
  assert.equal(estimate(event(10), examples.slice(1)), null)
  assert.equal(estimate(event(10, { confirmed: 4 }), examples), null)
  const different = event(7, { category: 'Dance', teams: true, arrived: 4 })
  assert.equal(estimate(event(10), [different, ...examples]), 0.75)
  const partial = estimate(event(10), [different, ...examples.slice(1)])
  assert.ok(partial < 0.75 && partial > 0.64)
  assert.equal(
    estimate(
      event(10),
      examples.map((e) => ({ ...e, arrived: 20 })),
    ),
    1,
  )
})

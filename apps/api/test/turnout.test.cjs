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

const { backtest } = require('../dist/turnout')
test('walk-forward evaluation skips overlapping outcomes and reports percentage points', () => {
  const spike = event(5, { arrived: 5, endsAt: event(10).endsAt })
  const history = [...examples, spike, event(6), event(7)]
  assert.equal(backtest(history.slice(0, 7)), null)
  assert.deepEqual(backtest(history), { count: 3, neighbors: 16.7, average: 16.7 })
  assert.deepEqual(backtest(history.reverse()), { count: 3, neighbors: 16.7, average: 16.7 })
  assert.deepEqual(backtest(Array.from({ length: 25 }, (_, i) => event(i))), {
    count: 10,
    neighbors: 0,
    average: 0,
  })
})
test('similar events can beat the overall club rate for mixed formats', () => {
  const history = Array.from({ length: 16 }, (_, i) =>
    event(i, i % 2 ? { teams: true, arrived: 5 } : {}),
  )
  const result = backtest(history)
  assert.ok(result.neighbors < result.average)
})

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { nextSlot } = require('../dist/venue')
const hour = 3600000
const time = (n) => new Date(n * hour)
const slot = (a, b) => ({ startsAt: time(a), endsAt: time(b) })

test('venue search keeps adjacent slots and skips chained conflicts', () => {
  assert.deepEqual(nextSlot(time(1), hour, [slot(0, 1), slot(2, 3)]), time(1))
  assert.deepEqual(
    nextSlot(time(1), 2 * hour, [slot(4, 6), slot(2, 3), slot(1, 2), slot(8, 10)]),
    time(6),
  )
  assert.equal(nextSlot(time(1), hour, [slot(0, 169)]), null)
})

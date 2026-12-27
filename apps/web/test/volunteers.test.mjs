import test from 'node:test'
import assert from 'node:assert/strict'
import { volunteerColumn } from '../src/lib/volunteers.ts'

test('only a bounded single email column can populate the invitation review', () => {
  assert.equal(
    volunteerColumn('\ufeff"Email"\r\n"One@example.com"\r\none@example.com\r\ntwo@example.com'),
    'one@example.com\ntwo@example.com',
  )
  for (const bad of [
    'email',
    'name,email\nSam,sam@example.com',
    '="a@example.com"',
    'bad',
    'a@example.org\n'.repeat(51),
  ])
    assert.throws(() => volunteerColumn(bad))
})

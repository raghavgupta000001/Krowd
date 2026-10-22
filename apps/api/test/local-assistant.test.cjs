const { test } = require('node:test')
const assert = require('node:assert/strict')
const { LocalAssistant } = require('../dist/local-assistant')
const { readConfig } = require('../dist/config')
const config = { OLLAMA_ORIGIN: 'http://127.0.0.1:11434' }
const sample = [
  { title: 'Concert', campus: 'Arts', facts: { team: 'Individual', overview: 'Music' } },
]
const good = { source: 1, lead: 'team', detail: 'venue' }
const reply = (picks) => Response.json({ message: { content: JSON.stringify(picks) } })

test('local synthesis only accepts existing sources and known fields', async () => {
  assert.throws(() =>
    readConfig({ DATABASE_URL: 'postgresql://localhost/db', OLLAMA_ORIGIN: 'https://example.org' }),
  )
  for (const picks of [
    [good, good],
    { ...good, source: 2 },
    { ...good, detail: 'email' },
    { ...good, url: 'invented' },
    [],
  ]) {
    const model = new LocalAssistant(config)
    assert.equal(await model.compose('test', sample, async () => reply(picks)), undefined)
  }
  const model = new LocalAssistant(config)
  const pending = Promise.withResolvers()
  const first = model.compose('test', sample, () => pending.promise)
  assert.equal(await model.compose('test', sample, async () => reply(good)), undefined)
  pending.resolve(reply(good))
  assert.deepEqual(await first, [good])
})

test('catalog mode works without a model and backs off after local inference failure', async () => {
  let calls = 0
  const fail = async () => {
    calls++
    throw new Error('timeout')
  }
  await new LocalAssistant({}).compose('test', sample, fail)
  assert.equal(calls, 0)
  const model = new LocalAssistant(config)
  assert.equal(await model.compose('test', sample, fail), undefined)
  await model.compose('test', sample, fail)
  assert.equal(calls, 1)
})

test('a listing withdrawn during model inference cannot appear in the answer', async () => {
  const { Assistant } = require('../dist/assistant')
  const id = '05a19da1-1b41-4787-9c22-ef763c91370b'
  let visible = true
  const db = {
    $transaction: (fn) => fn(db),
    $queryRaw: async () => [{ ids: visible ? [id] : [], total: Number(visible) }],
    event: {
      findMany: async () => [
        {
          id,
          title: 'Code Sprint',
          location: 'Lab',
          description: 'Solve challenges',
          minTeamSize: 1,
          maxTeamSize: 1,
          capacity: 6,
          startsAt: new Date(Date.now() + 60000),
          endsAt: new Date(Date.now() + 3600000),
          club: { name: 'Coding', organization: { name: 'Public College' } },
          _count: { registrations: 0, bookings: 0 },
        },
      ],
    },
  }
  for (const result of [[good], undefined]) {
    visible = true
    const model = {
      enabled: true,
      compose: async (question, docs) => {
        assert.equal(docs[0].title, 'Code Sprint')
        assert.ok(!JSON.stringify(docs).includes(id))
        visible = false
        return result
      },
    }
    const answer = await new Assistant(db, model).ask({ question: 'Code sprint', useModel: true })
    assert.deepEqual(answer.sources, [])
  }
})

test('the local writer can only supply reviewed listing text and a category', async () => {
  const model = new LocalAssistant(config)
  const copy = {
    title: 'Sketch jam',
    category: 'Art',
    description: 'Bring a pencil and sketch with friends.',
  }
  assert.deepEqual(
    await model.draft('Sketch jam', async (_, init) => {
      const input = JSON.parse(JSON.parse(init.body).messages[1].content)
      assert.deepEqual(input, { brief: 'Sketch jam' })
      return reply(copy)
    }),
    copy,
  )
  assert.equal(
    await model.draft('Sketch jam', async () => reply({ ...copy, published: true })),
    undefined,
  )
  assert.equal(await new LocalAssistant({}).draft('Sketch jam'), undefined)
})

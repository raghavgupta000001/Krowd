const assert = require('node:assert/strict')
const { test } = require('node:test')
const request = require('supertest')
const { createApp } = require('../dist/app')
const { readConfig } = require('../dist/config')

test('configuration errors identify settings without printing credentials', () => {
  assert.throws(() => readConfig({ PORT: '0', DATABASE_URL: 'https://user:secret@example.com' }), {
    message: 'Invalid server configuration: PORT, DATABASE_URL',
  })
  assert.equal(readConfig({ DATABASE_URL: 'postgresql://localhost/eigen' }).PORT, 3000)
})

test('database failure affects readiness only and recovers without restarting', async (t) => {
  let available = false
  const app = await createApp(
    {
      organization: {
        async findFirst() {
          if (!available) throw new Error('connection failed')
          return null
        },
      },
      async $disconnect() {},
    },
    readConfig({ DATABASE_URL: 'postgresql://localhost/eigen' }),
    undefined,
    true,
  )
  t.after(() => app.close())
  await app.init()
  const client = request(app.getHttpServer())
  await client.get('/api/v2/health').expect(200, { status: 'ok' })
  await client.get('/api/v2/ready').expect(503, { status: 'unavailable' })
  available = true
  await client.get('/api/v2/ready').expect(200, { status: 'ready' })
  const { body } = await client.get('/api/docs-json').expect(200)
  assert.ok(body.paths['/api/v2/ready'].get.responses['503'])
})

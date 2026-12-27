// Loopback only. Run against the Compose services using a disposable schema and topic.
const { randomUUID } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { setTimeout: pause } = require('node:timers/promises')
const path = require('node:path')
const api = require('node:module').createRequire(
  path.resolve(__dirname, '../apps/api/package.json'),
)
const { PrismaClient } = api('@krowd/database')
const { Kafka, logLevel } = api('kafkajs')
const { createApp } = api('./dist/app')
const { readConfig } = api('./dist/config')
const { Traffic } = api('./dist/traffic')
const { Sessions } = api('./dist/session')
async function waitFor(check) {
  for (let i = 0; i < 180; i++) {
    if (await check()) return
    await pause(200)
  }
  throw new Error('Timed out waiting for the live pipeline')
}

async function withEvent({ count, capacity, ports = {} }, exercise) {
  const scope = 'flash_' + randomUUID().replaceAll('-', '')
  const urlFor = (port) =>
    'postgresql://krowd:krowd_dev@127.0.0.1:' +
    port +
    '/krowd?connection_limit=25&connect_timeout=2&schema=' +
    scope
  const config = readConfig({
    DATABASE_URL: urlFor(ports.db || 55432),
    REDIS_URL: 'redis://127.0.0.1:' + (ports.redis || 56379),
    KAFKA_BROKER: '127.0.0.1:' + (ports.kafka || 59092),
    LIVE_SCOPE: scope,
    SURGE_ADDR: process.env.TEST_SURGE_ADDR,
    SUPER_ADMIN_SUB: 'student' + count,
  })
  const db = new PrismaClient({ datasourceUrl: urlFor(55432) })
  let app, second
  try {
    execFileSync('./node_modules/.bin/prisma', ['migrate', 'deploy'], {
      cwd: path.resolve(__dirname, '../packages/database'),
      env: { ...process.env, DATABASE_URL: urlFor(55432) },
    })
    app = await createApp(
      new PrismaClient({ datasourceUrl: config.DATABASE_URL }),
      config,
      undefined,
      true,
    )
    await app.listen(0, '127.0.0.1')
    if (config.SURGE_ADDR) {
      second = await createApp(
        new PrismaClient({ datasourceUrl: config.DATABASE_URL }),
        config,
        undefined,
        true,
      )
      await second.listen(0, '127.0.0.1')
    }
    const base = (await app.getUrl()) + '/api/v2'
    const event = await db.event.create({
      data: {
        title: 'Flash registration',
        capacity,
        published: true,
        location: 'Lab',
        startsAt: new Date(Date.now() + 3600000),
        endsAt: new Date(Date.now() + 7200000),
        club: {
          create: {
            name: 'Load test',
            organization: { create: { name: 'Test college', slug: scope } },
          },
        },
      },
    })
    const eventId = event.id
    const url = base + '/events/' + eventId
    // Prepare verified test sessions before timing. HTTP requests still go through the normal guard.
    const sessions = app.get(Sessions)
    const users = Array.from({ length: count + 1 }, (_, i) => ({
      id: randomUUID(),
      name: 'Student ' + i,
      googleSub: 'student' + i,
      email: i + '@example.test',
    }))
    await db.user.createMany({ data: users })
    const records = users.map((u) => ({
      id: randomUUID(),
      userId: u.id,
      expiresAt: new Date(Date.now() + 3600000),
    }))
    await db.session.createMany({ data: records })
    const headers = records.map((s) => ({
      'Idempotency-Key': randomUUID(),
      Authorization: 'Bearer ' + sessions.mobileToken(s.id),
    }))
    const alternate = second && (await second.getUrl()) + '/api/v2/events/' + eventId
    const join = (i) =>
      fetch((second && i % 2 ? alternate : url) + '/join', {
        method: 'POST',
        headers: headers[i],
        signal: AbortSignal.timeout(20000),
      })

    const owner = headers.pop()
    const retire = async () => {
      const replica = second
      second = undefined
      if (replica) {
        await replica.get(Traffic).drain()
        await replica.close()
      }
    }
    await exercise({ app, db, base, url, alternate, retire, eventId, scope, join, owner, headers })
  } finally {
    await second?.close()
    await app?.close()
    try {
      await db.$executeRawUnsafe('DROP SCHEMA IF EXISTS "' + scope + '" CASCADE')
    } finally {
      await db.$disconnect()
    }
    const admin = new Kafka({
      brokers: ['127.0.0.1:59092'],
      logLevel: logLevel.NOTHING,
      retry: { retries: 1 },
    }).admin()
    try {
      await admin.connect()
      const topic = 'krowd.registrations.v1.' + scope
      if ((await admin.listTopics()).includes(topic)) await admin.deleteTopics({ topics: [topic] })
    } finally {
      await admin.disconnect()
    }
  }
}
module.exports = { withEvent, waitFor, api }

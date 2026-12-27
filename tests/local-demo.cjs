// Interactive test harness. Intentionally outside the Docker build and production API.
const { createRequire } = require('node:module')
const { randomUUID } = require('node:crypto')
const { execFileSync, spawn } = require('node:child_process')
const { once } = require('node:events')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const api = createRequire(path.join(root, 'apps/api/package.json'))
const { PrismaClient } = api('@krowd/database')
const { createApp } = api('./dist/app')
const { readConfig } = api('./dist/config')
const web = path.join(root, 'apps/web/dist')
const schema = 'demo_' + randomUUID().replaceAll('-', '')
const database = 'postgresql://krowd:krowd_dev@127.0.0.1:55432/krowd?schema=' + schema
const db = new PrismaClient({ datasourceUrl: database })
const host = '127.0.0.1:5190'
const identities = new Map([
  ['owner', 'Platform owner'],
  ['student', 'Student'],
  ['teammate', 'Teammate'],
  ['guest', 'Guest student'],
  ['partner', 'Guest teammate'],
  ['organizer', 'Club admin'],
  ['volunteer', 'Door volunteer'],
])
const verifier = {
  async verifyIdToken({ idToken }) {
    if (!identities.has(idToken)) throw new Error('Only demo identities are available')
    return {
      getPayload: () => ({
        name: identities.get(idToken),
        email: idToken + '@example.test',
        sub: idToken,
        email_verified: true,
      }),
    }
  },
}

const chooser = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Krowd · Test accounts</title>
<style>body{font:16px/1.6 system-ui;color:#163331;background:#f6f7f4;max-width:520px;margin:10vh auto;padding:24px}
button{font:inherit;background:#142a2c;color:white;padding:16px 20px;margin:8px 0;border:none;border-radius:14px;cursor:pointer;width:100%;text-align:left}small{color:#c8ff60;display:block}</style>
<strong>KROWD / LOCAL DEMO</strong><h1>Choose a test account</h1>
<p>Try the two colleges with sample identities. Use fictional data. Changes disappear when the demo server stops.</p>
${Array.from(identities, ([id, name]) => '<button value="' + id + '">' + name + '<small>' + id + '@example.test</small></button>').join('')}
<p id="problem"></p><script src="/demo.js"></script>`
const script = `document.onclick=async e=>{
  const button=e.target.closest('button')
  if(!button)return
  const response=await fetch('/api/v2/auth/google',{method:'POST',headers:{'Content-Type':'application/json','X-Krowd':'web'},body:JSON.stringify({googleToken:button.value})})
  if(response.ok)location.assign('/dashboard')
  else document.querySelector('#problem').textContent='Unable to start this test session.'
}`

let app
async function close() {
  if (app) await app.close()
  await db.$executeRawUnsafe('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE')
  await db.$disconnect()
}

async function start() {
  const index = readFileSync(path.join(web, 'index.html'), 'utf8').replace(
    '<body>',
    '<body><a href="/demo" style="display:block;padding:8px;background:#c8ff60;text-align:center;font:600 14px system-ui">Local demo · Switch test accounts</a>',
  )
  execFileSync('./node_modules/.bin/prisma', ['migrate', 'deploy'], {
    cwd: path.join(root, 'packages/database'),
    env: { ...process.env, DATABASE_URL: database },
  })
  execFileSync(
    'docker',
    ['compose', 'exec', '-T', 'db', 'psql', '-v', 'ON_ERROR_STOP=1', '-U', 'krowd', '-d', 'krowd'],
    {
      cwd: root,
      input:
        'SET search_path TO ' +
        schema +
        ';\n' +
        readFileSync(path.join(__dirname, 'demo.sql'), 'utf8'),
    },
  )
  const club = await db.club.findFirstOrThrow({ where: { name: 'Coding Club' } })
  await db.user.create({
    data: {
      googleSub: 'organizer',
      name: 'Club admin',
      email: 'organizer@example.test',
      clubs: { create: { clubId: club.id } },
    },
  })
  if (process.argv.includes('--forecast-demo')) {
    const fixture = await require('./turnout-fixture.cjs')(db, club.id)
    await fixture.populate()
    console.log('Synthetic attendance enabled. Select Prototype Lab in the Studio forecast.')
  }
  const duty = await db.event.findFirstOrThrow({
    where: { clubId: club.id, title: 'Portfolio Review' },
  })
  await db.user.create({
    data: {
      googleSub: 'volunteer',
      name: 'Door volunteer',
      email: 'volunteer@example.test',
      duties: { create: { eventId: duty.id, role: 'VOLUNTEER' } },
    },
  })
  app = await createApp(
    db,
    readConfig({
      DATABASE_URL: database,
      OLLAMA_ORIGIN: process.env.OLLAMA_ORIGIN,
      SUPER_ADMIN_SUB: 'owner',
      LIVE_SCOPE: 'demo',
      REDIS_URL: 'redis://127.0.0.1:56379',
      KAFKA_BROKER: '127.0.0.1:59092',
    }),
    verifier,
    true,
  )
  app.use((req, res, next) => {
    if (
      req.headers.host !== host ||
      (req.headers.origin && req.headers.origin !== 'http://' + host)
    )
      return res.sendStatus(403)
    res.set(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
    )
    if (req.path.startsWith('/api/')) return next()
    if (req.path === '/demo' || req.path === '/') return res.send(chooser)
    if (req.path === '/demo.js') return res.type('js').send(script)
    if (req.path === '/krowd.svg') return res.sendFile(path.join(web, 'krowd.svg'))
    if (/^\/assets\/[\w.-]+\.(js|css|webp|woff2)$/.test(req.path))
      return res.sendFile(path.join(web, req.path))
    return res.send(index)
  })
  await app.listen(5190, '127.0.0.1')
  if (process.argv.includes('--test-mobile')) {
    const test = spawn(
      'flutter',
      [
        '--no-version-check', 'test', '--no-pub',
        '--dart-define=KROWD_API_BASE=http://' + host + '/api/v1',
        ...(process.env.FLUTTER_TEST_REPORT ? ['--file-reporter=json:' + process.env.FLUTTER_TEST_REPORT] : []),
      ],
      { cwd: path.join(root, 'apps/mobile'), stdio: 'inherit' },
    )
    const [status] = await once(test, 'exit')
    process.exitCode = status ?? 1
    return close()
  }
  console.log('Isolated demo at http://' + host + '/demo')
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, close)
}
start().catch(async (error) => {
  console.error(error.message)
  await close()
  process.exitCode = 1
})

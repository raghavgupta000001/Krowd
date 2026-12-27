import 'reflect-metadata'
import { PrismaClient } from '@krowd/database'
import { Streams } from './streams'
import { LiveUpdates } from './live'
import { Traffic } from './traffic'
import { createApp } from './app'
import { readConfig } from './config'

async function main() {
  const config = readConfig(process.env)
  const db = new PrismaClient({ datasourceUrl: config.DATABASE_URL })
  const app = await createApp(db, config)
  await app.get(Traffic).pulse.listen(config, app.get(LiveUpdates), db)
  const server = await app.listen(config.PORT, '0.0.0.0')
  server.headersTimeout = 15000
  server.requestTimeout = 30000
  let closing = false
  async function shutdown() {
    if (closing) return
    closing = true
    // Leave five seconds of the container's grace period for forced cleanup.
    setTimeout(() => process.exit(1), 25000).unref()
    const drained = app.get(Traffic).drain()
    app.get(Streams).endStreams()
    await drained
    await app.close()
  }
  for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, shutdown)
}

void main()

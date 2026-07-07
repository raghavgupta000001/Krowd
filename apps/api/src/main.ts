import 'reflect-metadata'
import { PrismaClient } from '@eigen/database'
import { createApp } from './app'
import { readConfig } from './config'

async function main() {
  const config = readConfig(process.env)
  const app = await createApp(new PrismaClient({ datasourceUrl: config.DATABASE_URL }), config)
  app.enableShutdownHooks()
  await app.listen(config.PORT, '0.0.0.0')
}

void main()

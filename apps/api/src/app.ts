import { Copilot } from './copilot'
import { Edge, PassSigner } from './edge'
import { Surge } from './surge'
import { Forecasts } from './forecast'
import { Planner } from './planner'
import { LocalAssistant } from './local-assistant'
import { Assistant } from './assistant'
import { OperationsController } from './operations'
import { Traffic } from './traffic'
import { Reports } from './reports'
import { Attendance } from './attendance'
import { Streams } from './streams'
import { LiveUpdates } from './live'
import { Admission, SharedRedis } from './admission'
import { Teams } from './teams'
import { Catalog } from './catalog'
import { Events } from './events'
import { Invitations } from './invitations'
import { Organizations } from './organizations'
import { OAuth2Client } from 'google-auth-library'
import cookieParser from 'cookie-parser'
import type { Request, Response, NextFunction } from 'express'
import { AccountController } from './account'
import { Sessions } from './session'
import { DatabaseErrors } from './input'
import type { Config } from './config'
import { Controller, Get, HttpStatus, Module, ServiceUnavailableException } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { ApiResponse, DocumentBuilder, SwaggerModule } from '@nestjs/swagger'
import { PrismaClient } from '@krowd/database'
import type { Health, Readiness } from '@krowd/contracts'

@Controller('api/v2')
class HealthController {
  constructor(
    private readonly db: PrismaClient,
    private live: LiveUpdates,
  ) {}

  @Get('health/live')
  streaming() {
    return this.live.status()
  }

  @Get('health')
  @ApiResponse({ status: HttpStatus.OK, example: { status: 'ok' } })
  health(): Health {
    return { status: 'ok' }
  }

  @Get('ready')
  @ApiResponse({ status: HttpStatus.OK, example: { status: 'ready' } })
  @ApiResponse({ status: HttpStatus.SERVICE_UNAVAILABLE, example: { status: 'unavailable' } })
  async ready(): Promise<Readiness> {
    try {
      // Query a migrated table so an empty database cannot report ready.
      await this.db.organization.findFirst({ select: { id: true } })
      return { status: 'ready' }
    } catch {
      throw new ServiceUnavailableException({ status: 'unavailable' })
    }
  }
}

@Module({
  controllers: [
    Assistant,
    Copilot,
    Planner,
    Forecasts,
    OperationsController,
    Reports,
    Edge,
    Attendance,
    Streams,
    Teams,
    HealthController,
    AccountController,
    Catalog,
    Events,
    Invitations,
    Organizations,
  ],
})
class AppModule {}

export async function createApp(
  db: PrismaClient,
  config: Config,
  google = new OAuth2Client(),
  quiet = false,
) {
  const app = await NestFactory.create(
    {
      module: AppModule,
      providers: [
        LocalAssistant,
        Traffic,
        SharedRedis,
        LiveUpdates,
        PassSigner,
        Surge,
        Admission,
        Sessions,
        { provide: 'CONFIG', useValue: config },
        { provide: OAuth2Client, useValue: google },
        { provide: PrismaClient, useValue: db },
        { provide: 'DATABASE_SHUTDOWN', useValue: { onModuleDestroy: () => db.$disconnect() } },
      ],
    },
    { abortOnError: false, logger: quiet ? false : undefined },
  )
  app.use(app.get(Traffic).observe)
  app.use(cookieParser())
  app.useGlobalFilters(new DatabaseErrors())
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.set('Cache-Control', 'no-store')
    // Cookie-authenticated mutations require a non-simple header. No cross-origin CORS.
    if (
      !['GET', 'HEAD'].includes(req.method) &&
      req.get('X-Krowd') !== 'web' &&
      !(
        req.path === '/api/v1/users/login/google' || req.get('authorization')?.startsWith('Bearer ')
      )
    ) {
      return res.status(403).json({ message: 'Missing client header' })
    }
    next()
  })
  const doc = new DocumentBuilder().setTitle('Krowd API').setVersion('2').build()
  SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, doc))
  return app
}

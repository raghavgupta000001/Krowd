import { Controller, Get, HttpStatus, Module, ServiceUnavailableException } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { ApiResponse, DocumentBuilder, SwaggerModule } from '@nestjs/swagger'
import { PrismaClient } from '@eigen/database'
import type { Health, Readiness } from '@eigen/contracts'

@Controller('api/v2')
class HealthController {
  constructor(private readonly db: PrismaClient) {}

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

@Module({ controllers: [HealthController] })
class AppModule {}

export async function createApp(db: PrismaClient, quiet = false) {
  const app = await NestFactory.create(
    {
      module: AppModule,
      providers: [
        { provide: PrismaClient, useValue: db },
        { provide: 'DATABASE_SHUTDOWN', useValue: { onModuleDestroy: () => db.$disconnect() } },
      ],
    },
    { abortOnError: false, logger: quiet ? false : undefined },
  )
  const doc = new DocumentBuilder().setTitle('Eigen API').setVersion('2').build()
  SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, doc))
  return app
}

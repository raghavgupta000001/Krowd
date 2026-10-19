import { Controller, Get, UseGuards } from '@nestjs/common'
import { PrismaClient } from '@eigen/database'
import type { Operations } from '@eigen/contracts'
import { requireAccess } from './access'
import { LiveUpdates } from './live'
import { Current, Sessions, type Actor } from './session'
import { Traffic } from './traffic'

@Controller('api/v2/operations')
@UseGuards(Sessions)
export class OperationsController {
  constructor(
    private db: PrismaClient,
    private live: LiveUpdates,
    private traffic: Traffic,
  ) {}

  @Get()
  async summary(@Current() actor: Actor): Promise<Operations> {
    requireAccess(actor.superAdmin)
    const pending = await this.db.liveChange.aggregate({
      where: { pending: true },
      _count: true,
      _min: { changedAt: true },
    })
    const now = Date.now()
    const oldestSeconds = Math.max(
      0,
      Math.floor((now - (pending._min.changedAt?.getTime() ?? now)) / 1000),
    )
    const { active, history } = this.traffic.snapshot(now)
    const feed = this.live.status()
    const alerts = []
    if (feed.enabled && !feed.redis)
      alerts.push('Redis is unavailable. Check registration limits and live updates.')
    if (feed.enabled && !feed.kafka)
      alerts.push('Kafka is unavailable. Check the broker and the API worker.')
    if (feed.enabled && oldestSeconds >= 30)
      alerts.push('Updates are delayed. Inspect the API logs for publication errors.')
    if (history.some((m) => m.failures))
      alerts.push('Server errors detected. Match request IDs with the API logs.')
    return {
      sampledAt: new Date(now).toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      active: Math.max(0, active - 1),
      history,
      feed,
      pending: pending._count,
      oldestSeconds,
      alerts,
    }
  }
}

import { Controller, Get, UseGuards } from '@nestjs/common'
import { PrismaClient } from '@krowd/database'
import type { Operations } from '@krowd/contracts'
import { requireAccess } from './access'
import { LiveUpdates } from './live'
import { Current, Sessions, type Actor } from './session'
import { Surge } from './surge'
import { Traffic } from './traffic'

@Controller('api/v2/operations')
@UseGuards(Sessions)
export class OperationsController {
  constructor(
    private db: PrismaClient,
    private live: LiveUpdates,
    private traffic: Traffic,
    private surge: Surge,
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
    const lag = this.live.lag()
    if (lag !== null && lag > 100) alerts.push('Kafka consumers are more than 100 messages behind.')
    if (this.surge.open) alerts.push('The waiting room is unavailable. New joins are paused.')
    if (feed.enabled && !feed.redis)
      alerts.push('Redis is unavailable. Check registration limits and live updates.')
    if (feed.enabled && !feed.kafka)
      alerts.push('Kafka is unavailable. Check the broker and the API worker.')
    if (feed.enabled && oldestSeconds >= 30)
      alerts.push('Updates are delayed. Inspect the API logs for publication errors.')
    if (history.some((m) => m.failures))
      alerts.push('Server errors detected. Match request IDs with the API logs.')
    return {
      p95Ms: this.traffic.pulse.p95(now),
      kafkaLag: lag,
      surge: !this.surge.enabled ? 'Local limits' : this.surge.open ? 'Paused' : 'Enabled',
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

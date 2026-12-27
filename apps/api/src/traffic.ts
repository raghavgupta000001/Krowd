import { Pulse } from './pulse'
import { Injectable, Logger } from '@nestjs/common'
import { setTimeout as pause } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'

function bucket(minute: number) {
  return { minute, requests: 0, failures: 0, limited: 0, slow: 0, aborted: 0 }
}

// Fixed storage per process regardless of how many students or events are active.
@Injectable()
export class Traffic {
  readonly pulse = new Pulse()
  onModuleDestroy() {
    return this.pulse.close()
  }
  private readonly logger = new Logger('Traffic')
  private readonly minutes = Array.from({ length: 5 }, () => bucket(-1))
  private active = 0
  private draining = false

  async drain() {
    this.draining = true
    const deadline = performance.now() + 12000
    while (this.active && performance.now() < deadline) await pause(50)
    if (this.active) this.logger.warn('Request drain deadline reached')
  }

  record(status: number, elapsed: number, now = Date.now()) {
    const minute = Math.floor(now / 60000)
    this.pulse.record(status, elapsed, now)
    const index = minute % this.minutes.length
    if (this.minutes[index]?.minute !== minute) this.minutes[index] = bucket(minute)
    const current = this.minutes[index]!
    current.requests++
    if (status === 0) current.aborted++
    if (status >= 500) current.failures++
    if (status === 429) current.limited++
    if (elapsed >= 1000) current.slow++
  }

  snapshot(now = Date.now()) {
    const minute = Math.floor(now / 60000)
    const history = this.minutes.map((_, i) => {
      const time = minute - this.minutes.length + 1 + i
      const value = this.minutes[time % this.minutes.length]
      return value?.minute === time ? { ...value } : bucket(time)
    })
    return { active: this.active, history }
  }

  observe = (req: Request, res: Response, next: NextFunction) => {
    const requestId = randomUUID()
    res.setHeader('X-Request-Id', requestId)
    if (this.draining && req.path !== '/api/v2/health') {
      res.set({ Connection: 'close', 'Retry-After': '2', 'Cache-Control': 'no-store' })
      res.status(503).json({ status: 'unavailable', message: 'Server restarting' })
      return
    }
    const start = performance.now()
    const span = this.pulse.start(requestId)
    res.locals.trace = span
    this.active++
    res.once('close', () => {
      this.active--
      const status = res.writableFinished ? res.statusCode : 0
      const route = typeof req.route?.path === 'string' ? req.route.path : 'unmatched'
      this.pulse.finish(span, status, route, req.method)
      // Exclude infrastructure probes and long-lived event streams from latency measurements.
      if (
        ['/api/v2/health', '/api/v2/ready', '/api/v2/health/live', '/api/v2/operations'].includes(
          req.path,
        )
      )
        return
      if (String(res.getHeader('Content-Type')).startsWith('text/event-stream')) return
      const elapsed = Math.floor(performance.now() - start)
      this.record(status, elapsed)
      if (status >= 500 || elapsed >= 1000) {
        // The matched route is a server-defined template. Never include the URL, cookies or payload.
        const line = JSON.stringify({
          requestId,
          traceId: span?.spanContext().traceId,
          method: req.method,
          route,
          status,
          elapsed,
        })
        this.logger.warn(line)
        this.pulse.log(line)
      }
    })
    next()
  }
}

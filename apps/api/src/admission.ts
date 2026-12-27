import {
  Inject,
  Injectable,
  HttpException,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common'
import type { Request, Response } from 'express'
import { Traffic } from './traffic'
import { Surge } from './surge'
import Redis from 'ioredis'
import { randomUUID } from 'node:crypto'
import { finalize } from 'rxjs'
import { z } from 'zod'
import type { Config } from './config'
import type { Actor } from './session'

@Injectable()
export class SharedRedis {
  readonly client?: Redis
  readonly prefix: string
  constructor(@Inject('CONFIG') config: Config) {
    this.prefix = 'krowd:' + config.LIVE_SCOPE + ':'
    if (config.REDIS_URL) {
      this.client = new Redis(config.REDIS_URL, {
        commandTimeout: 1000,
        enableOfflineQueue: false,
        maxRetriesPerRequest: 1,
        retryStrategy: (attempt) => Math.min(5000, attempt * 200),
      })
      this.client.on('error', () => {
        /* Connection state is exposed by the live health endpoint. */
      })
    }
  }
  onModuleDestroy() {
    this.client?.disconnect()
  }
}

// Lease expiry covers process crashes. Use Redis time so API clock skew cannot evict active requests.
const acquire = `
local time = redis.call('TIME')
local now = time[1] * 1000 + math.floor(time[2] / 1000)
local hits = redis.call('INCR', KEYS[2])
if hits == 1 then redis.call('PEXPIRE', KEYS[2], 10000) end
if hits > 20 then return math.max(1, math.ceil(redis.call('PTTL',KEYS[2])/1000)) end
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now)
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[2]) then return 1 end
redis.call('ZADD', KEYS[1], now + 30000, ARGV[1])
redis.call('PEXPIRE', KEYS[1], 30000)
return 0
`

const slots = 16

type Lane = { active: number; waiting: Map<string, (ok: boolean) => void> }

// Give older callers a turn before new arrivals compete for Redis leases.
// A slot only grants permission to attempt a transaction. It never reserves a seat.
export class LocalSlots {
  private events = new Map<string, Lane>()
  private pending = 0
  constructor(
    private limit = slots,
    private timeout = 2500,
  ) {}

  async enter(id: string, user: string, response: Response) {
    if (response.destroyed) return false
    const lane = this.events.get(id) ?? {
      active: 0,
      waiting: new Map<string, (ok: boolean) => void>(),
    }
    if (lane.active < this.limit) {
      lane.active++
      this.events.set(id, lane)
      return true
    }
    if (this.pending >= 256 || lane.waiting.size >= 48 || lane.waiting.has(user)) return false
    return new Promise<boolean>((resolve) => {
      const cancel = () => finish(false)
      const timer = setTimeout(cancel, this.timeout)
      const finish = (ok: boolean) => {
        clearTimeout(timer)
        response.off('close', cancel)
        lane.waiting.delete(user)
        this.pending--
        resolve(ok)
      }
      this.pending++
      lane.waiting.set(user, finish)
      response.once('close', cancel)
    })
  }

  release(id: string) {
    const lane = this.events.get(id)!
    const next = lane.waiting.values().next().value
    if (next) next(true)
    else if (--lane.active === 0) this.events.delete(id)
  }
}

@Injectable()
export class Admission implements NestInterceptor {
  private local = new LocalSlots()
  constructor(
    private redis: SharedRedis,
    private surge: Surge,
    private traffic: Traffic,
  ) {}

  async intercept(context: ExecutionContext, next: CallHandler) {
    const http = context.switchToHttp()
    const req = http.getRequest<Request & { actor: Actor }>()
    const parsed = z.uuid().safeParse(req.params.id)
    if (!parsed.success) return next.handle() // Nest's UUID pipe returns the validation error.
    const id = parsed.data.toLowerCase()
    const key = this.redis.prefix + '{' + id + '}:active'
    const lease = randomUUID()
    const client = this.redis.client
    const response = http.getResponse<Response>()
    const busy = (seconds: number) => {
      if (!response.destroyed) response.setHeader('Retry-After', String(seconds))
      return new HttpException('Registration is busy. Try again shortly.', 429)
    }
    const user = req.actor.user.id
    const joining =
      req.method === 'POST' && (/\/join\/?$/i.test(req.path) || req.body?.action === 'submit')
    if (this.surge.enabled && joining) {
      const decision = await this.surge
        .enter(id, user, lease, response.locals.trace)
        .catch((error) => {
          this.traffic.pulse.decision('unavailable')
          throw error
        })
      this.traffic.pulse.decision(
        decision.admitted ? 'admitted' : decision.position ? 'queued' : 'limited',
      )
      response.locals.trace?.setAttribute('krowd.queue.position', decision.position)
      if (!decision.admitted) {
        if (decision.position) response.setHeader('X-Queue-Position', String(decision.position))
        throw busy(decision.retrySeconds)
      }
      if (response.destroyed) {
        decision.release()
        throw busy(1)
      }
      return next.handle().pipe(finalize(decision.release))
    }
    if (!(await this.local.enter(id, user, response))) throw busy(1)
    let leased = false
    const release = () => {
      if (leased)
        void client?.zrem(key, lease).catch(() => {
          // An unreleased lease expires automatically.
        })
      this.local.release(id)
    }
    try {
      if (client?.status === 'ready') {
        const retry = await client
          .eval(acquire, 2, key, key + ':' + user, lease, slots)
          .catch(() => null)
        if (typeof retry === 'number' && retry > 0) throw busy(retry)
        leased = retry === 0
      }
      if (response.destroyed) throw busy(1)
      return next.handle().pipe(finalize(release))
    } catch (error) {
      release()
      throw error
    }
  }
}

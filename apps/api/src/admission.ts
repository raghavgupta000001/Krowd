import {
  Inject,
  Injectable,
  HttpException,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common'
import type { Request, Response } from 'express'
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
    this.prefix = 'eigen:' + config.LIVE_SCOPE + ':'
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

@Injectable()
export class Admission implements NestInterceptor {
  private local = new Map<string, number>()
  constructor(private redis: SharedRedis) {}

  async intercept(context: ExecutionContext, next: CallHandler) {
    const http = context.switchToHttp()
    const req = http.getRequest<Request & { actor: Actor }>()
    const parsed = z.uuid().safeParse(req.params.id)
    if (!parsed.success) return next.handle() // Nest's UUID pipe returns the validation error.
    const id = parsed.data.toLowerCase()
    const key = this.redis.prefix + '{' + id + '}:active'
    const lease = randomUUID()
    const client = this.redis.client
    const token =
      client?.status === 'ready'
        ? await client
            .eval(acquire, 2, key, key + ':' + req.actor.user.id, lease, slots)
            .catch(() => null)
        : null
    const localCount = this.local.get(id) ?? 0
    const retry = typeof token === 'number' ? token : localCount >= slots ? 1 : 0
    if (retry) {
      http.getResponse<Response>().setHeader('Retry-After', String(retry))
      throw new HttpException('Registration is busy. Try again shortly.', 429)
    }
    if (token === null) this.local.set(id, localCount + 1)
    return next.handle().pipe(
      finalize(() => {
        if (token !== null) {
          void client?.zrem(key, lease).catch(() => {
            /* An unreleased lease expires automatically. */
          })
        } else {
          const remaining = (this.local.get(id) ?? 1) - 1
          if (remaining) this.local.set(id, remaining)
          else this.local.delete(id)
        }
      }),
    )
  }
}

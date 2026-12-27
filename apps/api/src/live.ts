import { Inject, Injectable, Logger } from '@nestjs/common'
import { PrismaClient } from '@krowd/database'
import { Kafka, Partitioners, logLevel } from 'kafkajs'
import type Redis from 'ioredis'
import { setTimeout as pause } from 'node:timers/promises'
import { Subject } from 'rxjs'
import { z } from 'zod'
import { SharedRedis } from './admission'
import type { Config } from './config'
import { flushChanges } from './outbox'

const change = z.strictObject({ eventId: z.uuid(), revision: z.int().positive() })
export const snapshot = change.extend({
  confirmed: z.int().nonnegative(),
  waiting: z.int().nonnegative(),
  capacity: z.int().positive().nullable(),
  cancelledAt: z.iso.datetime().nullable(),
  archivedAt: z.iso.datetime().nullable(),
  opensAt: z.iso.datetime().nullable(),
  closesAt: z.iso.datetime().nullable(),
  endsAt: z.iso.datetime(),
})

function decode<T>(schema: z.ZodType<T>, raw: string) {
  try {
    return schema.safeParse(JSON.parse(raw)).data
  } catch {
    return undefined
  }
}

// A redelivery or a slow consumer must not overwrite a newer projection.
const publish = `
local current = redis.call('GET',KEYS[1])
if current and cjson.decode(current).revision >= tonumber(ARGV[1]) then return 0 end
redis.call('SET',KEYS[1],ARGV[2],'EX',3600)
redis.call('PUBLISH',ARGV[3],ARGV[2])
return 1
`

@Injectable()
export class LiveUpdates {
  private readonly logger = new Logger('LiveUpdates')
  private subscriber?: Redis
  private closing = false
  private worker?: Promise<void>
  private committedLag?: { value: number; at: number }
  lag() {
    return this.committedLag && this.status().kafka && Date.now() - this.committedLag.at < 45000
      ? this.committedLag.value
      : null
  }
  private heartbeat = 0
  private relaying = false
  private subscribed = false
  private readonly channel: string
  readonly changes = new Subject<z.infer<typeof snapshot>>()

  constructor(
    private db: PrismaClient,
    private redis: SharedRedis,
    @Inject('CONFIG') private config: Config,
  ) {
    this.channel = redis.prefix + 'live'
  }

  status() {
    const redis = this.redis.client?.status === 'ready' && this.subscribed
    const kafka = this.relaying && Date.now() - this.heartbeat < 15000
    return { enabled: !!this.config.KAFKA_BROKER, redis, kafka, live: redis && kafka }
  }

  onModuleInit() {
    const client = this.redis.client
    if (!client || !this.config.KAFKA_BROKER) return
    const sub = (this.subscriber = client.duplicate({ autoResubscribe: false }))
    sub.on('error', () => {
      this.subscribed = false
    })
    sub.on('close', () => {
      this.subscribed = false
    })
    sub.on('ready', () => {
      void sub
        .subscribe(this.channel)
        .then(() => {
          this.subscribed = true
        })
        .catch(() => sub.disconnect(true))
    })
    sub.on('message', (_, raw) => {
      const data = decode(snapshot, raw)
      if (data) this.changes.next(data)
    })
    this.worker = this.run(this.config.KAFKA_BROKER)
  }

  async onModuleDestroy() {
    this.closing = true
    this.changes.complete()
    this.subscriber?.disconnect()
    await this.worker
  }

  private async run(broker: string) {
    const topic = 'krowd.registrations.v1.' + this.config.LIVE_SCOPE
    const kafka = new Kafka({
      clientId: 'krowd',
      brokers: [broker],
      logLevel: logLevel.NOTHING,
      retry: { retries: 3 },
      requestTimeout: 5000,
    })
    while (!this.closing) {
      const admin = kafka.admin()
      const producer = kafka.producer({ createPartitioner: Partitioners.DefaultPartitioner })
      const consumer = kafka.consumer({ groupId: topic + '.dashboard', maxWaitTimeInMs: 1000 })
      let crashed = false
      let measuring = false
      const sample = async () => {
        if (measuring || this.closing) return
        measuring = true
        try {
          const [heads, groups] = await Promise.all([
            admin.fetchTopicOffsets(topic),
            admin.fetchOffsets({ groupId: topic + '.dashboard', topics: [topic] }),
          ])
          const offsets = new Map(groups[0]?.partitions.map((p) => [p.partition, Number(p.offset)]))
          const value = heads.reduce(
            (sum, p) =>
              sum +
              Math.max(0, Number(p.high) - Math.max(Number(p.low), offsets.get(p.partition) ?? 0)),
            0,
          )
          this.committedLag = { value, at: Date.now() }
        } catch {
          this.committedLag = undefined
        } finally {
          measuring = false
        }
      }
      let timer: NodeJS.Timeout | undefined
      const alive = () => {
        this.heartbeat = Date.now()
      }
      consumer.on(consumer.events.HEARTBEAT, alive)
      consumer.on(consumer.events.GROUP_JOIN, alive)
      consumer.on(consumer.events.CRASH, ({ payload }) => {
        this.heartbeat = 0
        crashed = !payload.restart
      })
      try {
        await admin.connect()
        await admin.createTopics({
          topics: [{ topic, numPartitions: 3, replicationFactor: 1 }],
          waitForLeaders: true,
        })
        timer = setInterval(() => void sample(), 15000)
        timer.unref()
        await producer.connect()
        await consumer.connect()
        await consumer.subscribe({ topic, fromBeginning: true })
        await consumer.run({
          eachMessage: async ({ message, heartbeat }) => {
            const data = decode(change, message.value?.toString() ?? '')
            if (!data) return
            // Keep the offset uncommitted while Redis or PostgreSQL is unavailable.
            while (!this.closing) {
              try {
                // During reconnect the command client can be ready before the subscription.
                if (!this.subscribed) throw new Error('Waiting for the live subscription')
                await this.project(data.eventId)
                return
              } catch {
                await pause(1000)
                await heartbeat()
              }
            }
            throw Error('Stopping live updates')
          },
        })
        void sample()
        while (!this.closing && !crashed) {
          await flushChanges(this.db, async (batch) => {
            await producer.send({
              topic,
              acks: -1,
              messages: batch.map((row) => ({ key: row.eventId, value: JSON.stringify(row) })),
            })
          })
          this.relaying = true
          await pause(300)
        }
      } catch {
        if (!this.closing) this.logger.warn('Live updates paused. Retrying the outbox.')
      } finally {
        clearInterval(timer)
        this.committedLag = undefined
        this.relaying = false
        this.heartbeat = 0
        await Promise.allSettled([admin.disconnect(), producer.disconnect(), consumer.disconnect()])
      }
      if (!this.closing) await pause(2000)
    }
  }

  private async project(eventId: string) {
    const event = await this.db.$transaction(
      (tx) =>
        tx.event.findUnique({
          where: { id: eventId },
          select: {
            published: true,
            opensAt: true,
            closesAt: true,
            endsAt: true,
            cancelledAt: true,
            archivedAt: true,
            capacity: true,
            liveChange: { select: { revision: true } },
            _count: {
              select: {
                registrations: { where: { booking: { confirmed: true } } },
                bookings: { where: { confirmed: false } },
              },
            },
          },
        }),
      { isolationLevel: 'RepeatableRead' },
    )
    if (!event?.published || !event.liveChange) return
    const value: z.infer<typeof snapshot> = {
      eventId,
      revision: event.liveChange.revision,
      confirmed: event._count.registrations,
      waiting: event._count.bookings,
      capacity: event.capacity,
      opensAt: event.opensAt?.toISOString() ?? null,
      closesAt: event.closesAt?.toISOString() ?? null,
      endsAt: event.endsAt.toISOString(),
      cancelledAt: event.cancelledAt?.toISOString() ?? null,
      archivedAt: event.archivedAt?.toISOString() ?? null,
    }
    await this.redis.client!.eval(
      publish,
      1,
      this.channel + ':' + eventId,
      value.revision,
      JSON.stringify(value),
      this.channel,
    )
  }
}

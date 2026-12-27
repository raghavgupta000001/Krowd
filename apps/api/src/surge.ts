import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common'
import { join } from 'node:path'
import {
  Metadata,
  credentials,
  loadPackageDefinition,
  type Client,
  type ServiceClientConstructor,
} from '@grpc/grpc-js'
import type { Span } from '@opentelemetry/api'
import { loadSync } from '@grpc/proto-loader'
import type { Config } from './config'

type Ticket = { scope: string; account: string; event: string; lease: string }
type Decision = { admitted: boolean; position: number; retrySeconds: number }
type Room = Client &
  Record<
    'enter' | 'release',
    (
      ticket: Ticket,
      metadata: Metadata,
      options: { deadline: number },
      cb: (err: Error | null, value: Decision) => void,
    ) => void
  >

@Injectable()
export class Surge {
  private client?: Room
  private stopped = false
  private failures = 0
  private resumeAt = 0
  constructor(@Inject('CONFIG') private config: Config) {
    if (!config.SURGE_ADDR) return
    const definition = loadPackageDefinition(
      loadSync(join(__dirname, '../surge.proto'), { defaults: true }),
    )
    const { WaitingRoom } = definition.surge as { WaitingRoom: ServiceClientConstructor }
    this.client = new WaitingRoom(
      config.SURGE_ADDR,
      credentials.createInsecure(),
    ) as unknown as Room
  }
  get enabled() {
    return !!this.client
  }
  get open() {
    return this.resumeAt > Date.now()
  }
  onModuleDestroy() {
    this.stopped = true
    this.client?.close()
  }
  async enter(event: string, account: string, lease: string, span?: Span) {
    const metadata = new Metadata()
    if (span) {
      const { traceId, spanId } = span.spanContext()
      metadata.set('traceparent', '00-' + traceId + '-' + spanId + '-01')
    }
    const client = this.client!
    const ticket = { scope: this.config.LIVE_SCOPE, event, account, lease }
    const unavailable = () =>
      new ServiceUnavailableException('Waiting room reconnecting. Retry shortly.')
    if (this.stopped || this.open) throw unavailable()
    return new Promise<Decision & { release: () => void }>((resolve, reject) => {
      client.enter(ticket, metadata, { deadline: Date.now() + 1600 }, (error, result) => {
        if (error) {
          if (++this.failures >= 3) this.resumeAt = Date.now() + 3000
          return reject(unavailable())
        }
        this.failures = 0
        resolve({
          ...result,
          release: () => {
            // A late completion can outlive the channel. Redis reaps the lease in that case.
            if (!this.stopped)
              client.release(ticket, metadata, { deadline: Date.now() + 800 }, () => {})
          },
        })
      })
    })
  }
}

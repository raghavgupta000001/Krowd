import { createServer, type Server } from 'node:http'
import { Counter, Gauge, Histogram, Registry } from 'prom-client'
import { BasicTracerProvider, BatchSpanProcessor } from '@opentelemetry/sdk-trace-base'
import { resourceFromAttributes } from '@opentelemetry/resources'
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'
import { SpanKind, SpanStatusCode, type Span } from '@opentelemetry/api'
import type { Config } from './config'
import type { LiveUpdates } from './live'
import type { PrismaClient } from '@krowd/database'

const samples = 2048
export class Pulse {
  readonly registry = new Registry()
  private readonly timing = new Histogram({
    name: 'krowd_http_seconds',
    help: 'Completed API requests excluding probes and streams',
    labelNames: ['outcome'],
    buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 3, 5, 10, 30],
    registers: [this.registry],
  })
  private readonly admission = new Counter({
    name: 'krowd_admission_total',
    help: 'Admission decisions on joins and team submissions',
    labelNames: ['result'],
    registers: [this.registry],
  })
  private recent: Array<{ at: number; ms: number }> = []
  private cursor = 0
  private server?: Server
  private provider?: BasicTracerProvider
  private loki?: string
  private sending = 0

  record(status: number, ms: number, at: number) {
    if (!status) return
    this.recent[this.cursor++ % samples] = { at, ms }
    this.timing.observe(
      {
        outcome:
          status >= 500 ? 'error' : status === 429 ? 'limited' : status >= 400 ? 'rejected' : 'ok',
      },
      ms / 1000,
    )
  }
  p95(now: number) {
    const times = this.recent
      .filter((s) => s.at >= now - 300000)
      .map((s) => s.ms)
      .sort((a, b) => a - b)
    return times[Math.ceil(times.length * 0.95) - 1] ?? null
  }
  decision(result: 'admitted' | 'queued' | 'limited' | 'unavailable') {
    this.admission.inc({ result })
  }

  start(requestId: string) {
    return this.provider
      ?.getTracer('krowd')
      .startSpan('HTTP', { kind: SpanKind.SERVER, attributes: { 'krowd.request_id': requestId } })
  }

  finish(span: Span | undefined, status: number, route: string, method: string) {
    span?.updateName(method + ' ' + route)
    span?.setAttributes({
      'http.response.status_code': status,
      'http.route': route,
      'http.request.method': method,
    })
    if (status >= 500 || !status) span?.setStatus({ code: SpanStatusCode.ERROR })
    span?.end()
  }

  // Telemetry is best effort. Bound queued work even if Loki is down.
  log(line: string) {
    if (!this.loki || this.sending >= 4) return
    this.sending++
    const body = JSON.stringify({
      streams: [{ stream: { service: 'krowd-api' }, values: [[Date.now() + '000000', line]] }],
    })
    void fetch(this.loki, {
      method: 'POST',
      body,
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(1500),
    })
      .then((res) => res.body?.cancel())
      .catch(() => {})
      .finally(() => this.sending--)
  }

  async listen(config: Config, live: LiveUpdates, db: PrismaClient) {
    this.loki = config.PULSE_LOKI
    if (config.PULSE_TRACES)
      this.provider = new BasicTracerProvider({
        resource: resourceFromAttributes({ 'service.name': 'krowd-api' }),
        spanProcessors: [
          new BatchSpanProcessor(
            new OTLPTraceExporter({ url: config.PULSE_TRACES, timeoutMillis: 2000 }),
          ),
        ],
      })
    this.log(JSON.stringify({ message: 'Krowd telemetry started' }))
    if (!config.PULSE_PORT) return
    const gauge = (name: string, help: string) =>
      new Gauge({ name, help, registers: [this.registry] })
    const feed = gauge('krowd_feed_up', 'Whether the live update pipeline is ready')
    const lag = gauge('krowd_kafka_lag', 'Uncommitted Kafka offsets across dashboard partitions')
    const pending = gauge('krowd_outbox_pending', 'Events awaiting a Kafka publish')
    const conflicts = gauge(
      'krowd_edge_conflicts',
      'Rejected Edge scans received in the last five minutes',
    )
    // No public /api route and no identifiers in metric labels.
    this.server = createServer(async (req, res) => {
      if (req.method !== 'GET' || req.url !== '/metrics') {
        res.writeHead(404).end()
        return
      }
      try {
        const [count, rejected] = await Promise.all([
          db.liveChange.count({ where: { pending: true } }),
          db.edgeReceipt.count({
            where: {
              receivedAt: { gte: new Date(Date.now() - 300000) },
              result: { not: 'ACCEPTED' },
            },
          }),
        ])
        feed.set(Number(live.status().live))
        lag.set(live.lag() ?? NaN)
        pending.set(count)
        conflicts.set(rejected)
        res.setHeader('Content-Type', this.registry.contentType)
        res.end(await this.registry.metrics())
      } catch {
        res.writeHead(503).end()
      }
    })
    await new Promise<void>((resolve, reject) => {
      this.server!.once('error', reject)
      this.server!.listen(config.PULSE_PORT, config.PULSE_BIND, resolve)
    })
  }

  async close() {
    this.server?.close()
    await this.provider?.shutdown()
  }
}

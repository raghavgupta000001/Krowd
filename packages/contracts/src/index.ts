export type Health = { status: 'ok' }
export type Readiness = { status: 'ready' | 'unavailable' }

export type Operations = {
  sampledAt: string
  uptimeSeconds: number
  active: number
  history: {
    minute: number
    requests: number
    failures: number
    limited: number
    slow: number
    aborted: number
  }[]
  feed: { enabled: boolean; redis: boolean; kafka: boolean; live: boolean }
  pending: number
  oldestSeconds: number
  alerts: string[]
}

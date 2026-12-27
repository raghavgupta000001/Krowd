export type Health = { status: 'ok' }
export type Readiness = { status: 'ready' | 'unavailable' }

export type Operations = {
  kafkaLag: number | null
  p95Ms: number | null
  surge: 'Local limits' | 'Paused' | 'Enabled'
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

export type Answer = {
  canRefine?: boolean
  mode: 'catalog' | 'local'
  message: string
  sources: {
    id: string
    title: string
    campus: string
    startsAt: string
    facts: string[]
  }[]
}

export type EventPlan = {
  writer: 'local' | 'brief' | 'fallback'
  venue: { status: 'clear' | 'unchecked' } | { status: 'overlap'; alternative: string | null }
  checklist: string[]
  draft: {
    clubId: string
    title: string
    description: string
    category: string
    location: string
    startsAt: string
    endsAt: string
    minTeamSize: number
    maxTeamSize: number
    capacity: number
  }
}

export type TurnoutForecast = {
  confirmed: number
  arrived: number
  history: number
  minimumConfirmed: number
  minimumHistory: number
  prediction: null | {
    expected: number
    method: 'neighbors' | 'average'
    evaluation: null | { count: number; neighbors: number; average: number }
  }
}

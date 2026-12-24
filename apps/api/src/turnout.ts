// Event-level features only. No individual participant attributes enter this model.
export type Cohort = {
  category: string
  teams: boolean
  startsAt: Date
  endsAt: Date
  confirmed: number
}
export type Observation = Cohort & { arrived: number }

export const minimumHistory = 5
export const minimumConfirmed = 5

function distance(a: Cohort, b: Cohort) {
  const duration = (event: Cohort) => Math.max(1, event.endsAt.getTime() - event.startsAt.getTime())
  return (
    Number(a.category !== b.category) * 2 +
    Number(a.teams !== b.teams) * 2 +
    Math.abs(Math.log2(a.confirmed / b.confirmed)) +
    Math.abs(Math.log2(duration(a) / duration(b))) * 0.5
  )
}

// Five-nearest-neighbor regression of an event's turnout fraction.
// A unit offset keeps duplicate matches finite and able to share weight.
export function estimate(target: Cohort, history: Observation[]) {
  if (target.confirmed < minimumConfirmed || history.length < minimumHistory) return null
  const nearest = history
    .map((row) => ({ row, distance: distance(target, row) }))
    .sort((a, b) => a.distance - b.distance || b.row.endsAt.getTime() - a.row.endsAt.getTime())
    .slice(0, 5)
  let total = 0
  let weight = 0
  for (const match of nearest) {
    const w = 1 / (1 + match.distance)
    total += (w * match.row.arrived) / match.row.confirmed
    weight += w
  }
  return total / weight
}

export function clubMean(history: Observation[]) {
  return history.reduce((sum, row) => sum + row.arrived / row.confirmed, 0) / history.length
}

// Simulate each past event using only events completed by its start.
// Errors are absolute differences in turnout rates, in percentage points.
export function backtest(history: Observation[]) {
  let count = 0
  let neighbors = 0
  let average = 0
  const recent = [...history].sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime())
  for (const sample of recent) {
    const earlier = history.filter((row) => row.endsAt <= sample.startsAt)
    const guess = estimate(sample, earlier)
    if (guess === null) continue
    const actual = sample.arrived / sample.confirmed
    neighbors += Math.abs(guess - actual)
    average += Math.abs(clubMean(earlier) - actual)
    if (++count === 10) break
  }
  if (count < 3) return null
  const points = (sum: number) => Math.round((sum * 1000) / count) / 10
  return { count, neighbors: points(neighbors), average: points(average) }
}

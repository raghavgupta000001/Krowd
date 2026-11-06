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

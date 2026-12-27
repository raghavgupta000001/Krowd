import type { OperationsPlan, Scenario } from '@krowd/contracts'

export type Evidence = Pick<
  OperationsPlan,
  'event' | 'forecast' | 'venue' | 'waiting' | 'pending' | 'gates' | 'perVolunteer' | 'duties'
>

export function chooseScenario(question: string): Scenario {
  if (/offline|wi[- ]?fi|internet|network|connectivity/i.test(question)) return 'offline'
  if (
    /clos(e|ed|es|ure)|lose|unavailable|blocked|shut|down/i.test(question) &&
    /gate|entrance/i.test(question)
  )
    return 'gateClosure'
  if (/venue|clash|conflict|time|schedule|room/i.test(question)) return 'schedule'
  if (/capacity|everyone|full|sell.?out|waitlist/i.test(question)) return 'fullHouse'
  return 'staffing'
}

// A forecast describes likely arrivals. Size the desk for all confirmed passes.
export function brief(
  facts: Evidence,
  scenario: Scenario,
  source: OperationsPlan['source'],
): OperationsPlan {
  const { gates, duties, perVolunteer, forecast, event, venue, waiting, pending } = facts
  const staffFor = (people: number) => Math.max(gates, Math.ceil(people / perVolunteer))
  const required = staffFor(forecast.confirmed)
  const shortage = Math.max(0, required - duties.length)
  const staffing = shortage
    ? `Find ${shortage} more ${shortage === 1 ? 'volunteer' : 'volunteers'} for the confirmed roster. ${pending ? 'Follow up on pending invitations.' : 'Invite available volunteers before doors open.'}`
    : 'Confirm the shift with each assigned volunteer before doors open.'
  const schedule =
    venue.status === 'clear'
      ? 'No overlapping listing found. Confirm the reservation with the venue coordinator.'
      : venue.status === 'overlap'
        ? 'Another listing overlaps this venue. Resolve the conflict before directing attendees here.'
        : 'The calendar check was incomplete. Check the venue manually.'
  const scenarios: Record<Scenario, string> = {
    staffing,
    schedule,
    offline:
      'Download the roster on each phone before losing connectivity. Direct each attendee to one gate and reconcile conflicting scans after reconnecting.',
    gateClosure:
      gates === 1
        ? 'Closing the only gate stops entry. Arrange an alternate entrance with the venue team.'
        : `With one gate closed and arrivals split evenly, expect up to ${Math.ceil(forecast.confirmed / (gates - 1))} confirmed per remaining gate. Move staff from the closed gate to the open entrances.`,
    fullHouse:
      event.capacity === null
        ? 'This event has no registration limit. Confirm the venue limit before planning a full house.'
        : `For a full house of ${event.capacity}, plan for ${staffFor(event.capacity)} ${staffFor(event.capacity) === 1 ? 'volunteer' : 'volunteers'}. Additional staff needed at capacity · ${Math.max(0, staffFor(event.capacity) - duties.length)}.`,
  }
  const tasks = [
    schedule,
    staffing,
    waiting ? 'Check the waitlist before preparing the final gate roster.' : '',
    'Refresh the confirmed roster before entry. Test a signed pass on every scanner.',
    'After entry, sync each device and review rejected scans with the organizer.',
  ]
  const briefing = scenarios[scenario]
  return {
    ...facts,
    required,
    shortage,
    scenario,
    source,
    briefing,
    checklist: tasks.filter((t) => t && t !== briefing),
  }
}

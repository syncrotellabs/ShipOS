import type { CovenantCruisePlan, CovenantState, CovenantStop } from './covenant'

/** Pickups and deliveries share the same ordered route; booking insertion order is irrelevant. */
export function nextDispatchStop(state: CovenantState) {
  const outstanding = new Set(state.contracts.flatMap(contract => contract.status === 'accepted'
    ? [contract.originStopId]
    : contract.status === 'aboard' ? [contract.destinationStopId] : []))
  // A broken active stop reference must not silently fall back to an unrelated destination.
  return outstanding.size ? state.stops.find(stop => outstanding.has(stop.id)) : state.stops[1]
}

/** A cruise budget includes every listed stay, including departure and final-port time. */
export function voyageTiming(stops: CovenantStop[], cruiseSpeed: number) {
  const distanceMeters = stops.slice(1).reduce((sum, stop, index) => {
    const previous = stops[index]
    return sum + Math.hypot(stop.x - previous.x, stop.y - previous.y, stop.z - previous.z)
  }, 0)
  const stopMinutes = stops.reduce((sum, stop) => sum + stop.dwellMinutes, 0)
  const flightMinutes = stops.length >= 2 && Number.isFinite(cruiseSpeed) && cruiseSpeed > 0 ? distanceMeters / cruiseSpeed / 60 : null
  return { distanceMeters, stopMinutes, flightMinutes, totalMinutes: flightMinutes === null ? null : flightMinutes + stopMinutes }
}

export function timingDuration(minutes: number) {
  if (!Number.isFinite(minutes) || minutes < 0) return 'Not estimated'
  if (minutes === 0) return '0 min'
  const seconds = Math.max(1, Math.round(minutes * 60))
  if (seconds < 60) return `${seconds} sec`
  const roundedMinutes = Math.ceil(seconds / 60)
  const days = Math.floor(roundedMinutes / 1440), hours = Math.floor(roundedMinutes / 60) % 24, remainder = roundedMinutes % 60
  return [days && `${days}d`, hours && `${hours}h`, remainder && `${remainder} min`].filter(Boolean).join(' ')
}

export function cruisePlanLabel(plan?: CovenantCruisePlan) {
  if (!plan || plan.mode === 'open') return 'Open-ended'
  const divisor = plan.unit === 'days' ? 1440 : 60
  const value = (minutes: number) => (minutes / divisor).toLocaleString(undefined, { maximumFractionDigits: 4 })
  return plan.mode === 'target' ? `About ${value(plan.minMinutes!)} ${plan.unit}` : `${value(plan.minMinutes!)}–${value(plan.maxMinutes!)} ${plan.unit}`
}

/** Informational budget comparison only: never deadlines or booking eligibility. */
export function cruiseBudgetMessage(plan: CovenantCruisePlan | undefined, totalMinutes: number | null) {
  if (!plan || plan.mode === 'open') return 'No arrival deadline. Add stops and take your time.'
  if (totalMinutes === null) return 'Your cruise duration is saved independently. A route estimate appears after you file two stops and set a cruise speed.'
  const upper = plan.mode === 'range' ? plan.maxMinutes! : plan.minMinutes!
  if (totalMinutes > upper) return `${timingDuration(totalMinutes - upper)} beyond your ${plan.mode === 'range' ? 'preferred range' : 'rough target'}. That is fine—this is a flexible plan, not a deadline.`
  if (plan.mode === 'range' && totalMinutes >= plan.minMinutes!) return `Within your preferred range, with ${timingDuration(upper - totalMinutes)} to spare at the upper end.`
  return `${timingDuration(upper - totalMinutes)} unallocated within your ${plan.mode === 'range' ? 'upper planning limit' : 'rough target'} for exploring, detours, or longer stays.`
}

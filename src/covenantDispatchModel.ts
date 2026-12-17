import type { CovenantState } from './covenant'

/** Pickups and deliveries share the same ordered route; booking insertion order is irrelevant. */
export function nextDispatchStop(state: CovenantState) {
  const outstanding = new Set(state.contracts.flatMap(contract => contract.status === 'accepted'
    ? [contract.originStopId]
    : contract.status === 'aboard' ? [contract.destinationStopId] : []))
  // A broken active stop reference must not silently fall back to an unrelated destination.
  return outstanding.size ? state.stops.find(stop => outstanding.has(stop.id)) : state.stops[1]
}

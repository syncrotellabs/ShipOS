export type TravelPoint = { id: string; name: string; x: number; y: number; z: number }

export function travelDistance(points: Pick<TravelPoint, 'x' | 'y' | 'z'>[]) {
  let total = 0
  for (let index = 1; index < points.length; index++) {
    const a = points[index - 1], b = points[index]
    const distance = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)
    if (!Number.isFinite(distance)) return NaN
    total += distance
  }
  return total
}

export function travelEstimate(meters: number, speed: number) {
  if (!Number.isFinite(meters) || meters < 0 || !Number.isFinite(speed) || speed <= 0) return 'Set full speed'
  const seconds = Math.ceil(meters / speed)
  if (seconds < 60) return `${seconds}s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`
}

export function cheatCredit(amount: number, now = Date.now()) {
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 1_000_000_000) throw Error('Enter a whole amount from 1 to 1,000,000,000 credits.')
  return { id: `bank-cheat-${crypto.randomUUID()}`, date: new Date(now).toISOString().slice(0, 10), kind: 'income' as const, vendor: 'Sandbox cheat', category: 'Cheat credit', amount, recurring: false, notes: 'Manual sandbox credit. ShipOS ledger only; no Space Engineers credits were changed.' }
}

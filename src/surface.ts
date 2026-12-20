// Shared geometry/protocol. Generated into runtime/surface-domain.mjs for both servers.
export type SurfaceVector = { x: number; y: number; z: number }
export type SurfacePlanet = { id: string; name: string; center: SurfaceVector; radius: number; divisions: number }
export type SurfaceCell = SurfaceVector & { face: number; i: number; j: number; source: 'model' | 'physics'; sampledAt: string }
export type SurfaceSurvey = { version: 1; planet: SurfacePlanet; status: 'surveying' | 'standby-high-altitude'; cells: SurfaceCell[] }
export type SurfaceSnapshot = { scope: string; planet: SurfacePlanet | null; cells: SurfaceCell[]; truncated: boolean; updatedAt: string | null }
export type SurfacePacket = Partial<SurfaceVector> & {
  stamp?: string; ship?: string; worldId?: string; speed?: number; surfaceAltitude?: number; seaLevelAltitude?: number;
  forwardX?: number; forwardY?: number; forwardZ?: number; velocityX?: number; velocityY?: number; velocityZ?: number;
  vx?: number; vy?: number; vz?: number; surfaceProtocol?: number; surfaceScope?: string; surfacePlanetId?: string; surfaceStatus?: string; surfaceSurvey?: SurfaceSurvey;
}
export type SurfaceContact = SurfaceVector & { id: string; name: string; kind: string; color?: string; relationship?: string }
export type SurfaceCourse = { destination: SurfaceContact; cruiseSpeed: number } | null
export const SURFACE_SPACING = 250
export const SURFACE_CELL_LIMIT = 256
export const SURFACE_VIEW_LIMIT = 4096
export const SURFACE_CONTACT_CEILING = 12000
export const surfaceKey = (cell: Pick<SurfaceCell, 'face' | 'i' | 'j'>) => `${cell.face}:${cell.i}:${cell.j}`
export const add = (a: SurfaceVector, b: SurfaceVector): SurfaceVector => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z })
export const sub = (a: SurfaceVector, b: SurfaceVector): SurfaceVector => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
export const mul = (a: SurfaceVector, n: number): SurfaceVector => ({ x: a.x * n, y: a.y * n, z: a.z * n })
export const dot = (a: SurfaceVector, b: SurfaceVector) => a.x * b.x + a.y * b.y + a.z * b.z
export const length = (a: SurfaceVector) => Math.hypot(a.x, a.y, a.z)
export const unit = (a: SurfaceVector): SurfaceVector | null => { const size = length(a); return size > 1e-8 && Number.isFinite(size) ? mul(a, 1 / size) : null }
export const cross = (a: SurfaceVector, b: SurfaceVector): SurfaceVector => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x })
export const isSurfacePosition = (value: unknown): value is SurfaceVector => !!value && ['x', 'y', 'z'].every(key => typeof (value as Record<string, unknown>)[key] === 'number' && Number.isFinite((value as Record<string, number>)[key]) && Math.abs((value as Record<string, number>)[key]) <= 1e12)

// Cube faces avoid longitude wrapping and polar singularities in persistent cell keys.
export function surfaceDirection(face: number, i: number, j: number, divisions: number): SurfaceVector {
  const u = -1 + 2 * i / divisions, v = -1 + 2 * j / divisions
  const faces = [{ x: 1, y: u, z: v }, { x: -1, y: u, z: v }, { x: u, y: 1, z: v }, { x: u, y: -1, z: v }, { x: u, y: v, z: 1 }, { x: u, y: v, z: -1 }]
  return unit(faces[face])!
}
export function surfaceIndex(direction: SurfaceVector, divisions: number) {
  const a = [Math.abs(direction.x), Math.abs(direction.y), Math.abs(direction.z)]
  const axis = a[0] >= a[1] && a[0] >= a[2] ? 0 : a[1] >= a[2] ? 1 : 2
  const dominant = a[axis]
  if (dominant < 1e-8 || !Number.isFinite(dominant)) throw Error('Surface direction is unavailable.')
  const face = axis * 2 + ([direction.x, direction.y, direction.z][axis] < 0 ? 1 : 0)
  const u = (axis === 0 ? direction.y : direction.x) / dominant
  const v = (axis === 2 ? direction.y : direction.z) / dominant
  return { face, i: Math.max(0, Math.min(divisions, Math.round((u + 1) * divisions / 2))), j: Math.max(0, Math.min(divisions, Math.round((v + 1) * divisions / 2))) }
}
export function surfaceBasis(planet: SurfacePlanet, position: SurfaceVector, forward?: SurfaceVector | null, headingUp = false) {
  const up = unit(sub(position, planet.center))
  if (!up) return null
  const northAxis = Math.abs(up.y) > 0.999 ? { x: 0, y: 0, z: -1 } : { x: 0, y: 1, z: 0 }
  const north = unit(sub(northAxis, mul(up, dot(northAxis, up))))!
  const ahead = headingUp && forward ? unit(sub(forward, mul(up, dot(forward, up)))) || north : north
  const right = unit(cross(ahead, up))!
  return { up, north, ahead, right }
}
export function surfaceProject(point: SurfaceVector, center: SurfaceVector, basis: NonNullable<ReturnType<typeof surfaceBasis>>) {
  const delta = sub(point, center)
  return { x: dot(delta, basis.right), y: -dot(delta, basis.ahead) }
}
export const surfaceHeight = (planet: SurfacePlanet, point: SurfaceVector) => length(sub(point, planet.center)) - planet.radius
export const surfaceFresh = (cell: SurfaceCell, now: number, connected: boolean) => connected && now - Date.parse(cell.sampledAt) >= -5000 && now - Date.parse(cell.sampledAt) < 30000

// Display-only filter shared by private/public surface views. Local terrain altitude
// is a reference band, not a claim that each contact has measured atmospheric density.
export function surfaceContactVisible(contact: SurfaceContact, planet: SurfacePlanet, position: SurfaceVector, mapWidth: number, groundHeight: number | null) {
  if (contact.kind === 'asteroid' || contact.kind === 'body' || !isSurfacePosition(contact)) return false
  if (groundHeight === null || !Number.isFinite(groundHeight) || !Number.isFinite(mapWidth) || mapWidth <= 0) return false
  const up = unit(sub(position, planet.center)), radial = unit(sub(contact, planet.center))
  if (!up || !radial || dot(radial, up) < 0.95 || length(sub(contact, position)) > mapWidth * 2) return false
  return surfaceHeight(planet, contact) - groundHeight <= SURFACE_CONTACT_CEILING
}

export function validateSurfaceSurvey(value: unknown, packet: { worldId?: string; stamp?: string }) : SurfaceSurvey {
  const fail = () => { throw Object.assign(Error('Invalid surface survey. No terrain was saved.'), { status: 400 }) }
  const object = (item: unknown): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item)
  const only = (item: Record<string, unknown>, keys: string[]) => Object.keys(item).every(key => keys.includes(key))
  if (!object(value) || !only(value, ['version','planet','status','cells']) || value.version !== 1 || !['surveying','standby-high-altitude'].includes(String(value.status)) || !/^[A-Za-z0-9_-]{8,80}$/.test(packet.worldId || '') || !Number.isFinite(Date.parse(packet.stamp || ''))) return fail()
  const p = value.planet
  if (!object(p) || !only(p, ['id','name','center','radius','divisions']) || !/^se-planet--?\d{1,20}$/.test(String(p.id)) || typeof p.name !== 'string' || !p.name.trim() || p.name.length > 120 || /[\x00-\x1f\x7f]/.test(p.name) || !isSurfacePosition(p.center) || !only(p.center, ['x','y','z']) || typeof p.radius !== 'number' || !Number.isFinite(p.radius) || p.radius < 100 || p.radius > 1e7 || p.divisions !== Math.ceil(2 * p.radius / SURFACE_SPACING)) return fail()
  if (!Array.isArray(value.cells) || value.cells.length > SURFACE_CELL_LIMIT) return fail()
  const seen = new Set<string>(), planet = p as unknown as SurfacePlanet
  for (const raw of value.cells) {
    if (!object(raw) || !only(raw, ['face','i','j','x','y','z','source','sampledAt']) || !isSurfacePosition(raw)) return fail()
    const cell = raw as unknown as SurfaceCell
    if (!Number.isSafeInteger(cell.face) || cell.face < 0 || cell.face > 5 || !Number.isSafeInteger(cell.i) || cell.i < 0 || cell.i > planet.divisions || !Number.isSafeInteger(cell.j) || cell.j < 0 || cell.j > planet.divisions || !['model','physics'].includes(cell.source) || typeof cell.sampledAt !== 'string') return fail()
    const at = Date.parse(cell.sampledAt), distance = length(sub(cell, planet.center))
    if (!Number.isFinite(at) || at > Date.parse(packet.stamp!) + 5000 || at < Date.UTC(2000,0,1) || distance < planet.radius * 0.5 || distance > planet.radius * 1.5) return fail()
    // A nearest-surface query can move slightly sideways on a slope. Reject unrelated points.
    if (length(sub(mul(unit(sub(cell, planet.center))!, planet.radius), mul(surfaceDirection(cell.face, cell.i, cell.j, planet.divisions), planet.radius))) > SURFACE_SPACING * 2) return fail()
    const key = surfaceKey(cell)
    if (seen.has(key)) return fail()
    seen.add(key)
  }
  return value as unknown as SurfaceSurvey
}

export type SurfaceTriangle = [SurfaceCell, SurfaceCell, SurfaceCell]
export function surfaceTriangles(cells: SurfaceCell[]): SurfaceTriangle[] {
  const lookup = new Map(cells.map(cell => [surfaceKey(cell), cell])), triangles: SurfaceTriangle[] = []
  for (const a of cells) {
    const b = lookup.get(`${a.face}:${a.i + 1}:${a.j}`), c = lookup.get(`${a.face}:${a.i}:${a.j + 1}`), d = lookup.get(`${a.face}:${a.i + 1}:${a.j + 1}`)
    // Never interpolate across missing samples, planet faces, or uncharted holes.
    if (b && c && d) { triangles.push([a, b, c], [b, d, c]) }
  }
  return triangles
}
export function contourSegment(triangle: SurfaceTriangle, planet: SurfacePlanet, height: number): SurfaceVector[] {
  const points: SurfaceVector[] = []
  for (let i = 0; i < 3; i++) {
    const a = triangle[i], b = triangle[(i + 1) % 3], ha = surfaceHeight(planet, a), hb = surfaceHeight(planet, b)
    if ((ha <= height && hb > height) || (hb <= height && ha > height)) points.push(add(a, mul(sub(b, a), (height - ha) / (hb - ha))))
  }
  return points
}

// Barycentric interpolation only inside a complete sampled triangle. Missing is null, not zero.
export function surfaceProfile(triangles: SurfaceTriangle[], planet: SurfacePlanet, position: SurfaceVector, forward: SurfaceVector, range = 2000) {
  const basis = surfaceBasis(planet, position, forward, true)
  if (!basis) return []
  const projected = triangles.map(triangle => ({ triangle, points: triangle.map(point => surfaceProject(point, position, basis)) }))
  return Array.from({ length: 41 }, (_, index) => {
    const ahead = index * range / 40, q = { x: 0, y: -ahead }
    for (const { triangle, points: [a,b,c] } of projected) {
      const denominator = (b.y-c.y)*(a.x-c.x)+(c.x-b.x)*(a.y-c.y)
      if (Math.abs(denominator) < 1e-6) continue
      const u = ((b.y-c.y)*(q.x-c.x)+(c.x-b.x)*(q.y-c.y))/denominator
      const v = ((c.y-a.y)*(q.x-c.x)+(a.x-c.x)*(q.y-c.y))/denominator, w = 1-u-v
      if (u >= -1e-6 && v >= -1e-6 && w >= -1e-6) return { ahead, height: surfaceHeight(planet, triangle[0])*u + surfaceHeight(planet, triangle[1])*v + surfaceHeight(planet, triangle[2])*w }
    }
    return { ahead, height: null }
  })
}

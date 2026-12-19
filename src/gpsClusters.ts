import * as THREE from 'three'

export type GpsScreenPoint = { id: string; x: number; y: number }
export type GpsCluster = { ids: string[]; x: number; y: number }

// Bound the whole cluster diameter: a chain of nearby points must not swallow
// the entire chart. Stable IDs make grouping independent of packet ordering.
export function clusterGpsPoints(points: readonly GpsScreenPoint[], radius = 56): GpsCluster[] {
  if (!Number.isFinite(radius) || radius <= 0) return []
  const groups: GpsScreenPoint[][] = []
  const seen = new Set<string>()
  for (const point of [...points].sort((a, b) => a.id.localeCompare(b.id))) {
    if (seen.has(point.id) || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue
    seen.add(point.id)
    const group = groups.find(items => items.every(item => Math.hypot(point.x - item.x, point.y - item.y) <= radius))
    if (group) group.push(point)
    else groups.push([point])
  }
  return groups.filter(items => items.length > 1).map(items => ({
    ids: items.map(item => item.id),
    x: items.reduce((sum, item) => sum + item.x, 0) / items.length,
    y: items.reduce((sum, item) => sum + item.y, 0) / items.length,
  }))
}

export type GpsMapMarker = { id: string; position: THREE.Vector3; objects: THREE.Object3D[]; protected: boolean }

// This layer owns only its synthetic sprites. Raw GPS objects and coordinates
// stay intact; selected/focused/navigation-destination markers never collapse.
export function createGpsClusterLayer(options: {
  markers: GpsMapMarker[]; camera: THREE.PerspectiveCamera; group: THREE.Group
  canvas: Pick<HTMLCanvasElement, 'clientWidth' | 'clientHeight'>
  createMarker: (count: number) => THREE.Sprite
  onGroups: (groups: string[][]) => void
}) {
  const sprites = new Map<string, THREE.Sprite>()
  const projected = new THREE.Vector3()
  let lastView = '', lastGroups = ''
  const remove = (key: string, sprite: THREE.Sprite) => {
    options.group.remove(sprite)
    sprite.material.map?.dispose()
    sprite.material.dispose()
    sprites.delete(key)
  }
  const update = (enabled: boolean) => {
    const { camera, canvas, markers } = options
    camera.updateMatrixWorld()
    const view = `${enabled}:${canvas.clientWidth}:${canvas.clientHeight}:${camera.matrixWorld.elements.join(',')}:${camera.projectionMatrix.elements.join(',')}`
    if (view === lastView) return
    lastView = view
    const points: GpsScreenPoint[] = []
    if (enabled && canvas.clientWidth > 0 && canvas.clientHeight > 0) for (const marker of markers) {
      if (marker.protected) continue
      projected.copy(marker.position).project(camera)
      if (![projected.x, projected.y, projected.z].every(Number.isFinite) || projected.z < -1 || projected.z > 1 || Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1) continue
      points.push({ id: marker.id, x: (projected.x + 1) * canvas.clientWidth / 2, y: (1 - projected.y) * canvas.clientHeight / 2 })
    }
    const groups = clusterGpsPoints(points)
    const hidden = new Set(groups.flatMap(group => group.ids))
    for (const marker of markers) for (const object of marker.objects) object.visible = !hidden.has(marker.id)
    const keep = new Set<string>()
    for (const cluster of groups) {
      const key = JSON.stringify(cluster.ids)
      keep.add(key)
      let sprite = sprites.get(key)
      if (!sprite) {
        sprite = options.createMarker(cluster.ids.length)
        sprite.userData.gpsClusterIds = cluster.ids
        sprite.renderOrder = 32
        sprites.set(key, sprite)
        options.group.add(sprite)
      }
      sprite.position.set(0, 0, 0)
      for (const id of cluster.ids) sprite.position.add(markers.find(marker => marker.id === id)!.position)
      sprite.position.divideScalar(cluster.ids.length)
    }
    for (const [key, sprite] of sprites) if (!keep.has(key)) remove(key, sprite)
    const membership = JSON.stringify(groups.map(group => group.ids))
    if (membership !== lastGroups) { lastGroups = membership; options.onGroups(groups.map(group => group.ids)) }
  }
  const dispose = () => {
    for (const [key, sprite] of sprites) remove(key, sprite)
    for (const marker of options.markers) for (const object of marker.objects) object.visible = true
  }
  return { update, dispose }
}

import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import * as THREE from 'three'
import { clusterGpsPoints, createGpsClusterLayer } from '../src/gpsClusters.ts'

test('GPS groups are deterministic, diameter bounded, and do not mutate points', () => {
  const points = [{ id: 'c', x: 100, y: 0 }, { id: 'a', x: 0, y: 0 }, { id: 'b', x: 50, y: 0 }]
  const before = structuredClone(points)
  const groups = clusterGpsPoints(points)
  assert.deepEqual(groups, [{ ids: ['a', 'b'], x: 25, y: 0 }])
  assert.deepEqual(clusterGpsPoints([...points].reverse()), groups)
  assert.deepEqual(points, before)
  assert.deepEqual(clusterGpsPoints(points, 0), [])
  assert.deepEqual(clusterGpsPoints(points, NaN), [])
  assert.deepEqual(clusterGpsPoints([{ id: 'bad', x: NaN, y: 0 }, points[0]]), [])
})

test('coincident GPS points form one group without duplicate IDs', () => {
  const points = Array.from({ length: 256 }, (_, i) => ({ id: `gps-${i}`, x: 5, y: 5 }))
  const groups = clusterGpsPoints([...points, points[0]])
  assert.equal(groups.length, 1)
  assert.equal(groups[0].ids.length, 256)
})

function fixture() {
  const camera = new THREE.PerspectiveCamera(54, 1, 0.05, 2200)
  camera.position.set(0, 0, 100)
  camera.lookAt(0, 0, 0)
  const group = new THREE.Group()
  const marker = (id, position, protectedMarker = false) => {
    const objects = [new THREE.Object3D(), new THREE.Object3D()]
    group.add(...objects)
    return { id, position: new THREE.Vector3(...position), objects, protected: protectedMarker }
  }
  const markers = [marker('a', [0, 0, 0]), marker('b', [1, 0, 0]), marker('selected', [0.5, 0, 0], true), marker('behind', [0, 0, 200]), marker('offscreen', [1000, 0, 0])]
  const reports = [], created = []
  const canvas = { clientWidth: 800, clientHeight: 800 }
  const layer = createGpsClusterLayer({ markers, camera, group, canvas, onGroups: groups => reports.push(groups), createMarker: count => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.Texture() }))
    const record = { sprite, count, texturesDisposed: 0, materialsDisposed: 0 }
    sprite.material.map.addEventListener('dispose', () => record.texturesDisposed++)
    sprite.material.addEventListener('dispose', () => record.materialsDisposed++)
    created.push(record)
    return sprite
  } })
  return { camera, group, markers, reports, created, canvas, layer }
}

test('GPS layer groups visible points only and protects selected/destination markers', () => {
  const f = fixture()
  f.layer.update(true)
  assert.deepEqual(f.reports, [[['a', 'b']]])
  assert.ok(f.markers.slice(0, 2).every(marker => marker.objects.every(object => !object.visible)))
  assert.ok(f.markers.slice(2).every(marker => marker.objects.every(object => object.visible)))
  assert.equal(f.created[0].count, 2)
  assert.deepEqual(f.created[0].sprite.userData.gpsClusterIds, ['a', 'b'])
  assert.equal(f.created[0].sprite.userData.contactId, undefined)
  assert.deepEqual(f.created[0].sprite.position.toArray(), [0.5, 0, 0])
  f.layer.update(true)
  assert.equal(f.reports.length, 1)
  assert.equal(f.created.length, 1)
  f.layer.dispose()
})

test('zooming, disabling and disposal restore original GPS markers and release group textures', () => {
  const f = fixture()
  f.layer.update(true)
  f.camera.position.z = 10
  f.layer.update(true)
  assert.deepEqual(f.reports.at(-1), [])
  assert.ok(f.markers.every(marker => marker.objects.every(object => object.visible)))
  assert.equal(f.created[0].texturesDisposed, 1)
  assert.equal(f.created[0].materialsDisposed, 1)
  f.camera.position.z = 100
  f.layer.update(true)
  assert.deepEqual(f.reports.at(-1), [['a', 'b']])
  f.layer.update(false)
  assert.deepEqual(f.reports.at(-1), [])
  assert.ok(f.markers.every(marker => marker.objects.every(object => object.visible)))
  f.layer.update(true)
  f.layer.dispose()
  assert.ok(f.markers.every(marker => marker.objects.every(object => object.visible)))
  assert.ok(f.created.every(record => record.texturesDisposed === 1 && record.materialsDisposed === 1))
  assert.equal(f.group.children.length, f.markers.length * 2)
})

test('GPS grouping reacts to canvas size and projection changes', () => {
  const f = fixture()
  f.layer.update(true)
  f.canvas.clientWidth = 8000
  f.layer.update(true)
  assert.deepEqual(f.reports.at(-1), [])
  f.canvas.clientWidth = 800
  f.layer.update(true)
  assert.deepEqual(f.reports.at(-1), [['a', 'b']])
  f.camera.zoom = 20
  f.camera.updateProjectionMatrix()
  f.layer.update(true)
  assert.deepEqual(f.reports.at(-1), [])
  f.layer.dispose()
})

test('map integration picks only visible objects and sends real GPS IDs to selection', async () => {
  const source = await readFile(new URL('../src/ShipOSPage.tsx', import.meta.url), 'utf8')
  assert.match(source, /filter\(child => child.visible\)/)
  assert.match(source, /gpsClusterIds/)
  assert.match(source, /onSelectContact\(contact.id\)/)
  assert.match(source, /protected: isSelected \|\| projectedContact\?\.id === contact.id/)
  assert.match(source, /event\.code\.startsWith\('Numpad'\)/)
  assert.match(source, /Group crowded GPS/)
})

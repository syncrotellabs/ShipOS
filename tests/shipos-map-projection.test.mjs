import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import * as THREE from 'three'

// Run the real map math without needing a WebGL/browser context.
async function mapHelpers() {
  const source = await readFile(new URL('../src/ShipOSPage.tsx', import.meta.url), 'utf8')
  const ast = ts.createSourceFile('ShipOSPage.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const names = new Set(['mapScale', 'defaultSystemMapProjection', 'createSystemMapProjection',
    'hasTelemetryCoordinate', 'contactPosition', 'displayContactPosition', 'planarDistanceMeters',
    'moonVisualOrbitRadius', 'bodyVisualRadius', 'bodyRadiusMeters', 'bodyOrbitSpecs', 'isMoonBody', 'clampNumber'])
  const declarations = ast.statements.filter(statement =>
    (ts.isFunctionDeclaration(statement) && names.has(statement.name?.text))
    || (ts.isVariableStatement(statement) && statement.declarationList.declarations.some(item => names.has(item.name.getText(ast)))))
  assert.equal(declarations.length, names.size)
  const code = ts.transpileModule(declarations.map(item => item.getText(ast)).join('\n'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText
  return new Function('THREE', code + '\nreturn {mapScale, createSystemMapProjection, contactPosition, displayContactPosition, moonVisualOrbitRadius, bodyVisualRadius};')(THREE)
}

test('local live history and public snapshots use identical planet and GPS positions', async () => {
  const h = await mapHelpers()
  const origin = { x: -56888, y: -59227, z: -71337 }
  const publicProjection = h.createSystemMapProjection([])
  const localProjection = h.createSystemMapProjection([{ ...origin, stamp: '2026-12-20T10:00:00Z' }])
  assert.equal(publicProjection.liveFocus, false)
  assert.equal(localProjection.liveFocus, true)
  assert.equal(localProjection.scale, publicProjection.scale)
  for (const body of [
    { id: 'mars', x: 1031072.5, y: 131072.5, z: 1631072.5 },
    { id: 'europa', x: 916384.5, y: 16384.5, z: 1616384.5 },
    { id: 'alien', x: 131072.5, y: 131072.5, z: 5731072.5 },
    { id: 'triton', x: -284463.5, y: -2434463.5, z: 365536.5 },
  ]) {
    const planet = { ...body, kind: 'body' }
    const gps = { ...body, id: 'gps-' + body.id, kind: 'gps' }
    const expected = h.contactPosition(body, origin, h.mapScale)
    assert.deepEqual(h.displayContactPosition(planet, origin, localProjection).toArray(), expected.toArray())
    assert.deepEqual(h.displayContactPosition(planet, origin, publicProjection).toArray(), expected.toArray())
    assert.deepEqual(h.displayContactPosition(gps, origin, localProjection).toArray(), expected.toArray())
  }
})

test('a planet center and nearby waypoint retain their actual offset, not separate compressed ranges', async () => {
  const h = await mapHelpers(), origin = { x: 50000, y: -20000, z: 30000 }
  const projection = h.createSystemMapProjection([origin])
  const planet = { id: 'remote', kind: 'body', x: 8000000, y: -2000000, z: 9000000 }
  const port = { ...planet, id: 'orbital-port', kind: 'station', x: planet.x + 65000 }
  const delta = h.displayContactPosition(port, origin, projection).sub(h.displayContactPosition(planet, origin, projection))
  assert.ok(Math.abs(delta.x - 65000 * h.mapScale) < 1e-10)
  assert.equal(delta.y, 0)
  assert.equal(delta.z, 0)
  const movedOrigin = { x: origin.x + 1000000, y: origin.y, z: origin.z }
  const shifted = h.displayContactPosition(planet, movedOrigin, projection)
  assert.deepEqual(shifted.toArray(), h.contactPosition(planet, movedOrigin, h.mapScale).toArray())
})

test('moon guides keep their real radius and marker-size modes never move planet centers', async () => {
  const h = await mapHelpers(), origin = { x: 0, y: 0, z: 0 }
  const parent = { id: 'body-ares', kind: 'body', radiusMeters: 60000, x: 1000000, y: 1000, z: 1600000 }
  const moon = { id: 'body-europa', kind: 'body', radiusMeters: 9500, x: 1000100, y: 1000, z: 1600000 }
  assert.equal(h.moonVisualOrbitRadius(moon, parent), 100 * h.mapScale)
  const projection = h.createSystemMapProjection([origin])
  const before = h.displayContactPosition(moon, origin, projection).toArray()
  assert.notEqual(h.bodyVisualRadius(moon, h.mapScale, 'true-scale'), h.bodyVisualRadius(moon, h.mapScale, 'tactical'))
  assert.deepEqual(before, h.contactPosition(moon, origin, h.mapScale).toArray())
  assert.deepEqual(h.displayContactPosition(moon, origin, projection).toArray(), before)
  assert.equal(h.createSystemMapProjection([{ x: NaN, y: 0, z: 0 }]).scale, h.mapScale)
})

test('rendering uses the shared projection for labels, markers, focus, routes and measurement endpoints', async () => {
  const source = await readFile(new URL('../src/ShipOSPage.tsx', import.meta.url), 'utf8')
  assert.match(source, /const mapProjection = createSystemMapProjection\(telemetryTrail\)/)
  for (const contact of ['focusedContact', 'point.contact', 'rangeArc.from', 'rangeArc.to', 'projectedContact', 'selectedContact', 'contact']) {
    assert.ok(source.includes(`displayContactPosition(${contact}, currentPosition, mapProjection)`), contact)
  }
  assert.match(source, /corridor\.points\.map\(point => contactPosition\(point, currentPosition, mapProjection\.scale\)\)/)
  assert.doesNotMatch(source, /clampMapVector|bodyReferenceRangeMeters|liveMapTargetRadius|bodyIsReference/)
})

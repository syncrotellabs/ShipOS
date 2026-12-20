import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import * as THREE from 'three'

// Exercise the actual map helpers without mounting the browser-only page.
async function loadContactAppearanceHelpers() {
  const source = await readFile(new URL('../src/ShipOSPage.tsx', import.meta.url), 'utf8')
  const ast = ts.createSourceFile('ShipOSPage.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const names = new Set([
    'currentShipContactId', 'defenseEnvelopeRingsMeters', 'contactEnvelopeRingsMeters', 'orbitLineSegments',
    'contactManualDisposition', 'applyContactColorOverride', 'isHostileContact', 'isFriendlyContact',
    'isDefenseGridContact', 'isNeutralContact', 'contactDefenseEnvelope', 'displayColorForContact',
    'disableMapPicking', 'createHorizontalCirclePoints', 'addDefenseEnvelope',
  ])
  const declarations = ast.statements.filter(statement =>
    (ts.isFunctionDeclaration(statement) && names.has(statement.name?.text))
    || (ts.isVariableStatement(statement) && statement.declarationList.declarations.some(declaration => names.has(declaration.name.getText(ast))))
  )
  assert.equal(declarations.length, names.size)
  const code = ts.transpileModule(declarations.map(statement => statement.getText(ast)).join('\n'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText
  return new Function('THREE', code + '\nreturn { applyContactColorOverride, contactDefenseEnvelope, displayColorForContact, isHostileContact, addDefenseEnvelope, currentShipContactId };')(THREE)
}

test('ShipOS pins friendly and owned contacts while allowing GPS visibility to be toggled', async () => {
  const source = await readFile(new URL('../src/ShipOSPage.tsx', import.meta.url), 'utf8')
  const alwaysVisibleStart = source.indexOf('function contactAlwaysVisible')
  const alwaysVisibleEnd = source.indexOf('function contactVisibleByFilters', alwaysVisibleStart)
  const alwaysVisibleSource = source.slice(alwaysVisibleStart, alwaysVisibleEnd)

  assert.match(source, /function contactAlwaysVisible\(contact: ShipContact\)/)
  assert.match(alwaysVisibleSource, /return isFriendlyContact\(contact\)/)
  assert.doesNotMatch(alwaysVisibleSource, /contact\.kind === 'gps'/)
  assert.match(source, /contactAlwaysVisible\(contact\) \|\| contactMatchesSearch/)
  assert.match(source, /function memoryContactAlwaysVisible\(contact: EncounterMemoryContact\)/)
  assert.match(source, /contact\.iff === 'friendly' \|\| contact\.iff === 'owned'/)
  assert.match(source, /if \(memoryContactAlwaysVisible\(contact\)\) return true/)
  assert.match(source, /Friendly fleet contacts are pinned to the chart/)
  assert.match(source, /Friendly \(Pinned\)/)
})

test('ShipOS enlarges map labels while preserving zoom scaling', async () => {
  const source = await readFile(new URL('../src/ShipOSPage.tsx', import.meta.url), 'utf8')

  assert.match(source, /const mapLabelSizeMultiplier = 2\.0/)
  assert.match(source, /const scaledWidth = width \* mapLabelSizeMultiplier/)
  assert.match(source, /const scaledHeight = height \* mapLabelSizeMultiplier/)
  assert.match(source, /baseLabelScale = \{ x: scaledWidth, y: scaledHeight \}/)
})

test('GPS visibility takes precedence over a friendly or owned GPS designation', async () => {
  const source = await readFile(new URL('../src/ShipOSPage.tsx', import.meta.url), 'utf8')
  const ast = ts.createSourceFile('ShipOSPage.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const fn = ast.statements.find(statement => ts.isFunctionDeclaration(statement) && statement.name?.text === 'contactVisibleByFilters')
  const code = ts.transpileModule(fn.getText(ast), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
  const visible = new Function('contactAlwaysVisible', code + '; return contactVisibleByFilters;')(() => true)
  assert.equal(visible({ kind: 'gps' }, { classes: { gpsWaypoints: false } }), false)
  assert.equal(visible({ kind: 'gps' }, { classes: { gpsWaypoints: true } }), true)
  assert.equal(visible({ kind: 'ship' }, { classes: { gpsWaypoints: false } }), true)
  assert.match(source, /if \(contact.kind === 'gps' && !normalizedContactFilters.classes.gpsWaypoints\) return false/)
})

test('ShipOS toggles non-player grid labels while preserving per-contact pins and color overrides', async () => {
  const source = await readFile(new URL('../src/ShipOSPage.tsx', import.meta.url), 'utf8')

  assert.match(source, /shipos-non-player-grid-labels-visible/)
  assert.match(source, /shipos-pinned-contact-labels/)
  assert.match(source, /shipos-contact-color-overrides/)
  assert.match(source, /isNonPlayerGridContact\(contact\)\) return nonPlayerGridLabelsVisible/)
  assert.match(source, /selected \|\| labelPinned/)
  assert.match(source, /Keep this non-player grid label visible when labels are toggled off/)
  assert.match(source, /Marker, label & sphere color/)
  assert.match(source, /Sphere \/ defense envelope color/)
  assert.match(source, /Fleet dots and map names stay purple/)
  assert.match(source, /Use automatic color/)
  assert.match(source, /if \(contact\.colorOverride\) return contact\.colorOverride/)
  assert.match(source, /IFF filtering, threat alarms, and the game-reported relationship do not change/)
})

test('contact color overrides tint defense and traffic spheres and reset to automatic colors', async () => {
  const { applyContactColorOverride, contactDefenseEnvelope, displayColorForContact, currentShipContactId } = await loadContactAppearanceHelpers()
  for (const [id, relationship, defaultColor, ranges] of [
    ['satellite', 'owned', '#3dff93', [4000, 8000]],
    ['drone', 'neutral', '#f4f7f8', [4000]],
    [currentShipContactId, 'owned', '#3dff93', [4000, 8000]],
  ]) {
    const contact = { id, name: id, kind: 'ship', relationship, color: '#75d69d' }
    const automatic = contactDefenseEnvelope(contact)
    assert.equal(automatic.color, defaultColor)
    assert.deepEqual(automatic.ranges, ranges)
    const custom = applyContactColorOverride(contact, '#4080ff')
    assert.equal(displayColorForContact(custom), '#4080ff')
    assert.deepEqual(contactDefenseEnvelope(custom), { ...automatic, color: '#4080ff' })
    assert.equal(contactDefenseEnvelope(applyContactColorOverride(contact, undefined)).color, defaultColor)
    assert.equal(contactDefenseEnvelope(applyContactColorOverride(contact, 'invalid')).color, defaultColor)
    assert.equal(contact.relationship, relationship)
  }
})

test('override colors reach every rendered sphere shell and range ring', async () => {
  const { contactDefenseEnvelope, addDefenseEnvelope } = await loadContactAppearanceHelpers()
  for (const relationship of ['owned', 'neutral']) {
    for (const selected of [false, true]) {
      const group = new THREE.Group()
      const position = new THREE.Vector3(10, 20, 30)
      const envelope = contactDefenseEnvelope({ id: 'satellite', kind: 'ship', relationship, colorOverride: '#4080ff' })
      addDefenseEnvelope(group, position, 0.01, selected, envelope.color, envelope.ranges)
      assert.equal(group.children.length, envelope.ranges.length * 2)
      group.children.forEach((object, index) => {
        assert.equal(object.material.color.getHexString(), '4080ff')
        assert.ok(object.position.equals(position))
        if (index % 2 === 0) {
          assert.equal(object.material.wireframe, true)
          assert.equal(object.geometry.parameters.radius, envelope.ranges[index / 2] * 0.01)
        } else {
          assert.equal(object.userData.defenseEnvelopeMeters, envelope.ranges[(index - 1) / 2])
        }
        object.geometry.dispose()
        object.material.dispose()
      })
    }
  }
})

test('a cosmetic color never creates an envelope or changes hostile classification', async () => {
  const { contactDefenseEnvelope, isHostileContact } = await loadContactAppearanceHelpers()
  const hostile = { id: 'enemy', kind: 'ship', relationship: 'hostile', colorOverride: '#4080ff' }
  assert.equal(isHostileContact(hostile), true)
  assert.equal(contactDefenseEnvelope(hostile), null)
  for (const kind of ['asteroid', 'body', 'gps', 'waypoint', 'relay']) {
    assert.equal(contactDefenseEnvelope({ id: kind, kind, relationship: 'neutral', colorOverride: '#4080ff' }), null)
  }
})

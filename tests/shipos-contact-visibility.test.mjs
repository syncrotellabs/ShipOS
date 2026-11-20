import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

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

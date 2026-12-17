import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { portraitDossiers, portraitDossierBiography } from '../src/portraitDossiers.ts'
import { portraitOptions } from '../src/portraitCatalog.ts'
import { createCovenantState, reconcilePortraitContacts, validateCovenantState, personQualifies } from '../src/covenant.ts'

const worldId = 'authored-dossier-world'
const newContacts = entries => reconcilePortraitContacts(createCovenantState(), worldId, entries)
const textFields = ['name', 'title', 'origin', 'backstory', 'serviceRecord', 'disciplinaryRecord', 'custodyRecord', 'motivation']

test('all 84 portrait assets have complete, uniquely identified fictional character dossiers', () => {
  assert.equal(portraitDossiers.length, 84)
  assert.equal(new Set(portraitDossiers.map(dossier => dossier.portraitId)).size, 84)
  assert.equal(new Set(portraitDossiers.map(dossier => dossier.name)).size, 84)
  assert.deepEqual(portraitDossiers.map(dossier => dossier.portraitId).sort(), portraitOptions.map(option => option.id).sort())
  for (const dossier of portraitDossiers) {
    for (const key of textFields) {
      assert.equal(typeof dossier[key], 'string', `${dossier.portraitId}: ${key}`)
      assert.ok(dossier[key].trim().length > 0, `${dossier.portraitId}: ${key}`)
      assert.doesNotMatch(dossier[key], /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/)
    }
    assert.ok(dossier.name.length <= 120)
    assert.match(dossier.name, /\S+\s+\S+/, 'contacts have individual names, not only asset labels')
    assert.notEqual(dossier.name, portraitOptions.find(option => option.id === dossier.portraitId).label)
    assert.ok(Array.isArray(dossier.qualifications) && dossier.qualifications.length > 0 && dossier.qualifications.length <= 32)
    for (const qualification of dossier.qualifications) assert.ok(typeof qualification === 'string' && qualification.trim() && qualification.length <= 120)
  }
})

test('biographies label every dossier section, disclaim verification/scoring, and fit character and UTF-8 limits', () => {
  for (const dossier of portraitDossiers) {
    const biography = portraitDossierBiography(dossier)
    for (const heading of ['Title:', 'Origin:', 'Background:', 'Service record:', 'Disciplinary record:', 'Custody / prison record:', 'Current aims:']) assert.ok(biography.includes(heading), `${dossier.portraitId}: ${heading}`)
    assert.match(biography, /^Title: [\s\S]*?\n\nBackground:/)
    assert.ok(biography.indexOf('Background:') < biography.indexOf('Origin:'), 'card previews introduce the character before the record details')
    assert.match(biography, /Fictional Covenant NPC dossier\./)
    assert.match(biography, /not verified credentials, a background check, or a trustworthiness score/)
    assert.ok(biography.length < 4000, dossier.portraitId)
    assert.ok(Buffer.byteLength(biography, 'utf8') < 4000, dossier.portraitId)
    assert.ok(biography.includes(dossier.custodyRecord))
  }
  assert.throws(() => portraitDossierBiography({ ...portraitDossiers[0], serviceRecord: '' }), /Incomplete/)
  assert.throws(() => portraitDossierBiography({ ...portraitDossiers[0], backstory: '🚀'.repeat(1100) }), /biography limit/)
})

test('catalog keeps original atlas metadata while seeding dossier names and biographies into existing person fields', () => {
  const seeded = newContacts(portraitOptions)
  assert.equal(seeded.people.length, 84)
  assert.deepEqual(validateCovenantState(seeded), [])
  for (const option of portraitOptions) {
    const dossier = portraitDossiers.find(item => item.portraitId === option.id)
    const person = seeded.people.find(item => item.catalogId === option.id)
    assert.equal(option.contactName, dossier.name)
    assert.equal(option.contactBiography, portraitDossierBiography(dossier))
    assert.deepEqual(option.contactQualifications, dossier.qualifications)
    assert.equal(person.name, dossier.name)
    assert.equal(person.biography, portraitDossierBiography(dossier))
    assert.equal(person.specialty, option.specialty)
    assert.equal(person.portraitId, option.id)
    for (const qualification of dossier.qualifications) assert.ok(person.qualifications.includes(qualification.trim()))
    assert.equal(person.employment, 'available')
    assert.deepEqual(person.history, [])
    assert.equal(person.crewId, undefined)
    assert.equal(person.passengerId, undefined)
    assert.equal('dossier' in person, false, 'no new persisted field is required')
  }
  assert.deepEqual(newContacts(portraitOptions), seeded, 'initialization stays deterministic across copies')
})

test('authored qualifications supplement rather than erase canonical doctor, pilot and engineer eligibility', () => {
  const entries = [
    { id: 'portrait-test-doctor', label: 'Trauma Doctor', specialty: 'Medical', contactQualifications: ['Patient transfer', 'Medical doctor'] },
    { id: 'portrait-test-pilot', label: 'Flight Pilot', specialty: 'Flight', contactQualifications: ['Instrument approach'] },
    { id: 'portrait-test-engineer', label: 'Engineer Veteran', specialty: 'Engineering', contactQualifications: ['Pressure repair'] },
  ]
  const seeded = newContacts(entries)
  for (const [index, role] of ['doctor', 'pilot', 'engineer'].entries()) {
    assert.equal(personQualifies(seeded.people[index], role), true)
    assert.ok(seeded.people[index].qualifications.includes(entries[index].contactQualifications[0]))
    assert.equal(new Set(seeded.people[index].qualifications).size, seeded.people[index].qualifications.length)
  }
  assert.equal(personQualifies(newContacts(portraitOptions).people.find(person => person.catalogId === 'portrait-trauma-doctor'), 'doctor'), true)
})

test('dossier defaults never rewrite previously seeded or user-authored people, even when metadata changes', () => {
  const oldEntries = portraitOptions.map(({ id, label, specialty }) => ({ id, label, specialty }))
  const legacy = newContacts(oldEntries)
  legacy.people[0] = { ...legacy.people[0], name: 'Captain Custom Name', biography: 'The captain’s established story.', employment: 'hired', crewId: 'original-crew', rate: 9999, qualifications: ['User qualification'], history: [{ id: 'voyage-old', at: 123, kind: 'completed', note: 'Preserve this.' }] }
  const before = structuredClone(legacy)
  assert.equal(reconcilePortraitContacts(legacy, worldId, portraitOptions), legacy)
  assert.deepEqual(legacy, before)
  const authored = { ...legacy.people[0], id: 'authored-original', source: 'authored', catalogId: undefined, catalogWorldId: undefined }
  const state = { ...createCovenantState(), people: [authored] }
  const hydrated = reconcilePortraitContacts(state, worldId, portraitOptions)
  assert.equal(hydrated.people[0], authored)
  assert.equal(hydrated.people.filter(person => person.portraitId === authored.portraitId).length, 1)
  assert.equal(reconcilePortraitContacts(hydrated, worldId, portraitOptions.map(item => ({ ...item, contactName: 'Replacement Default', contactBiography: 'New default only.' }))), hydrated)
})

test('malformed dossier seed metadata is skipped without producing invalid or partially authored profiles', () => {
  const base = { id: 'portrait-test-contact', label: 'Test Contact', specialty: 'Civilian' }
  for (const change of [
    { contactName: '' }, { contactName: 42 }, { contactName: 'x'.repeat(121) },
    { contactBiography: '' }, { contactBiography: '\u0000bad' }, { contactBiography: 'x'.repeat(4001) },
    { contactQualifications: null }, { contactQualifications: 'Pilot' }, { contactQualifications: [''] }, { contactQualifications: [123] }, { contactQualifications: ['x'.repeat(121)] }, { contactQualifications: Array.from({ length: 33 }, (_, index) => `Skill ${index}`) },
  ]) assert.equal(newContacts([{ ...base, ...change }]).people.length, 0)
  const tooMany = { ...base, label: 'Doctor Pilot Engineer', contactQualifications: Array.from({ length: 31 }, (_, index) => `Skill ${index}`) }
  assert.equal(newContacts([tooMany]).people.length, 0, 'canonical additions must still fit the 32-qualification bound')
  const fallback = newContacts([base]).people[0]
  assert.equal(fallback.name, base.label)
  assert.match(fallback.biography, /editable profile comes from the ShipOS portrait catalog/)
})

test('runtime covenant validation remains independent of the authored dossier catalog', async () => {
  const source = await readFile(new URL('../src/covenant.ts', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /^import .*portraitDossiers/m)
  assert.doesNotMatch(source, /^import .*portraitCatalog/m)
})

import { isDeepStrictEqual } from 'node:util'

// Explicit allowlist: adding a new persisted field must not silently grant a
// telemetry relay access to it. Device settings and the navigation command
// channel deliberately stay outside mission synchronization.
export const MISSION_RECORD_KEYS = Object.freeze([
  'shipos-mission', 'shipos-custom-contacts', 'shipos-crew-roster',
  'shipos-cargo-items', 'shipos-job-records', 'shipos-passenger-files',
  'shipos-covenant', 'shipos-armada', 'shipos-quarters', 'shipos-bank-entries', 'shipos-waves',
  'shipos-auto-wave-enabled', 'shipos-logs', 'shipos-contact-notes',
  'shipos-contact-images', 'shipos-generated-portraits', 'shipos-metagame-records',
  'shipos-location-records', 'shipos-directory-entities', 'shipos-ship-configurations',
  'shipos-squawk-list', 'shipos-commitments', 'shipos-chronicle',
  'shipos-medical-facilities', 'shipos-security-incidents', 'shipos-stores-records',
  'shipos-blueprint-snapshots', 'shipos-blueprint-view-preset',
  'shipos-contact-designations', 'shipos-contact-factions',
  'shipos-non-player-grid-labels-visible', 'shipos-pinned-contact-labels',
  'shipos-contact-color-overrides', 'shipos-travel-corridors', 'shipos-map-measurement',
])

// These records share references and settlement invariants. Concurrent changes
// must be resolved as a whole, never spliced into an inconsistent crew/manifest.
const linkedRecords = [
  'shipos-covenant', 'shipos-armada', 'shipos-crew-roster', 'shipos-passenger-files',
  'shipos-quarters', 'shipos-bank-entries',
]
const mergeGroups = [linkedRecords, ...MISSION_RECORD_KEYS.filter(key => !linkedRecords.includes(key)).map(key => [key])]
const own = (value, key) => Object.hasOwn(value, key)
const copy = value => structuredClone(value)
const object = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {}

export function missionRecords(state) {
  const source = object(state)
  return Object.fromEntries(MISSION_RECORD_KEYS.filter(key => own(source, key)).map(key => [key, copy(source[key])]))
}

export function applyMissionRecords(fullState, records) {
  const result = copy(object(fullState))
  for (const key of MISSION_RECORD_KEYS) delete result[key]
  return Object.assign(result, missionRecords(records))
}

export function mergeMissionRecords(base, local, remote) {
  const ancestor = missionRecords(base)
  const ours = missionRecords(local)
  const theirs = missionRecords(remote)
  const state = {}
  const conflicts = []
  const pick = (source, keys) => Object.fromEntries(keys.filter(key => own(source, key)).map(key => [key, source[key]]))
  for (const keys of mergeGroups) {
    const before = pick(ancestor, keys)
    const left = pick(ours, keys)
    const right = pick(theirs, keys)
    if (isDeepStrictEqual(left, right) || isDeepStrictEqual(right, before)) Object.assign(state, left)
    else if (isDeepStrictEqual(left, before)) Object.assign(state, right)
    else conflicts.push(...keys.filter(key => !isDeepStrictEqual(pick(left, [key]), pick(right, [key]))))
  }
  // A conflicting result is never a partially merged document.
  return { state: copy(conflicts.length ? ours : state), conflicts }
}

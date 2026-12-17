/** Shared portrait assets and metadata. IDs and atlas coordinates are stable across consoles. */
import { portraitDossiers, portraitDossierBiography } from './portraitDossiers.ts'

const dossierByPortrait = new Map(portraitDossiers.map(dossier => [dossier.portraitId, dossier]))

export type PortraitOption = {
  id: string
  label: string
  specialty: string
  sheetUrl: string
  column: number
  row: number
  contactName?: string
  contactBiography?: string
  contactQualifications?: readonly string[]
}

export type PortraitEntry = {
  id: string
  label: string
  specialty: string
  contactName?: string
  contactBiography?: string
  contactQualifications?: readonly string[]
}

export type PortraitSheetConfig = {
  label: string
  url: string
  entries: PortraitEntry[]
}
function portraitEntry(id: string, label: string, specialty: string): PortraitEntry {
  const dossier = dossierByPortrait.get(id)
  return { id, label, specialty, ...(dossier ? { contactName: dossier.name, contactBiography: portraitDossierBiography(dossier), contactQualifications: dossier.qualifications } : {}) }
}

function createPortraitOptions(sheetUrl: string, entries: PortraitEntry[]): PortraitOption[] {
  return entries.map((entry, index) => ({
    ...entry,
    sheetUrl,
    column: index % 4,
    row: Math.floor(index / 4),
  }))
}

export const portraitSheetConfigs: PortraitSheetConfig[] = [
  {
    label: 'Shipboard Core',
    url: '/shipos/portrait-sheet.png',
    entries: [
      portraitEntry('portrait-command-red', 'Command Red', 'Captain / XO'),
      portraitEntry('portrait-security-blue', 'Security Blue', 'Security / Tactical'),
      portraitEntry('portrait-nav-slate', 'Nav Slate', 'Navigator / Comms'),
      portraitEntry('portrait-frontier-olive', 'Frontier Olive', 'Pilot / Contractor'),
      portraitEntry('portrait-flight-white', 'Flight White', 'Flight officer'),
      portraitEntry('portrait-engineer-veteran', 'Engineer Veteran', 'Engineering'),
      portraitEntry('portrait-medical-white', 'Medical White', 'Medical / Science'),
      portraitEntry('portrait-dock-amber', 'Dock Amber', 'Steward / Broker'),
      portraitEntry('portrait-admin-green', 'Admin Green', 'Station official'),
      portraitEntry('portrait-crew-olive', 'Crew Olive', 'Deckhand / Passenger'),
      portraitEntry('portrait-signals-rust', 'Signals Rust', 'Signals / Analyst'),
      portraitEntry('portrait-owner-grey', 'Owner Grey', 'Owner / Patron'),
    ],
  },
  {
    label: 'Frontier & Station',
    url: '/shipos/portrait-sheet-02.png',
    entries: [
      portraitEntry('portrait-frontier-watch', 'Frontier Watch', 'Expedition support'),
      portraitEntry('portrait-orbital-tech', 'Orbital Tech', 'Station technician'),
      portraitEntry('portrait-port-security', 'Port Security', 'Security / Watch'),
      portraitEntry('portrait-station-operator', 'Station Operator', 'Control room'),
      portraitEntry('portrait-blackwatch', 'Blackwatch', 'Boarding defense'),
      portraitEntry('portrait-trail-surveyor', 'Trail Surveyor', 'Outer survey'),
      portraitEntry('portrait-family-traveler', 'Family Traveler', 'Civilian passage'),
      portraitEntry('portrait-blue-crewman', 'Blue Crewman', 'Deck operations'),
      portraitEntry('portrait-admin-blonde', 'Admin Clerk', 'Station administration'),
      portraitEntry('portrait-hazard-miner', 'Hazard Miner', 'Industrial crew'),
      portraitEntry('portrait-red-runner', 'Red Runner', 'Courier / Rescue'),
      portraitEntry('portrait-field-analyst', 'Field Analyst', 'Medical / Science'),
    ],
  },
  {
    label: 'Naval & Operations',
    url: '/shipos/portrait-sheet-03.png',
    entries: [
      portraitEntry('portrait-navy-captain', 'Navy Captain', 'Command veteran'),
      portraitEntry('portrait-xo-slate', 'XO Slate', 'Executive officer'),
      portraitEntry('portrait-field-pilot', 'Field Pilot', 'Flight operations'),
      portraitEntry('portrait-trauma-doctor', 'Trauma Doctor', 'Ship medical'),
      portraitEntry('portrait-fusion-engineer', 'Fusion Engineer', 'Engineering'),
      portraitEntry('portrait-boarding-veteran', 'Boarding Veteran', 'Security'),
      portraitEntry('portrait-galley-chief', 'Galley Chief', 'Steward / Cook'),
      portraitEntry('portrait-comms-headset', 'Comms Headset', 'Signals'),
      portraitEntry('portrait-salvage-operator', 'Salvage Operator', 'Recovery'),
      portraitEntry('portrait-dock-inspector', 'Dock Inspector', 'Port services'),
      portraitEntry('portrait-cargo-master', 'Cargo Master', 'Freight'),
      portraitEntry('portrait-yard-chief', 'Yard Chief', 'Shipyard'),
    ],
  },
  {
    label: 'Civilian & Trade',
    url: '/shipos/portrait-sheet-04.png',
    entries: [
      portraitEntry('portrait-hydroponics', 'Hydroponics', 'Agricultural systems'),
      portraitEntry('portrait-civil-engineer', 'Civil Engineer', 'Infrastructure'),
      portraitEntry('portrait-clergy-traveler', 'Clergy Traveler', 'Religious vocation'),
      portraitEntry('portrait-outer-surveyor', 'Outer Surveyor', 'Exploration'),
      portraitEntry('portrait-passenger-red', 'Passenger Red', 'Civilian traveler'),
      portraitEntry('portrait-device-rep', 'Device Rep', 'Medical sales'),
      portraitEntry('portrait-parish-admin', 'Parish Admin', 'Civilian support'),
      portraitEntry('portrait-cargo-broker', 'Cargo Broker', 'Freight business'),
      portraitEntry('portrait-station-teacher', 'Station Teacher', 'Civilian educator'),
      portraitEntry('portrait-repair-foreman', 'Repair Foreman', 'Port labor'),
      portraitEntry('portrait-freight-clerk', 'Freight Clerk', 'Manifest desk'),
      portraitEntry('portrait-commuter', 'Commuter', 'Passenger'),
    ],
  },
  {
    label: 'Medical & Rescue',
    url: '/shipos/portrait-sheet-05.png',
    entries: [
      portraitEntry('portrait-or-surgeon', 'OR Surgeon', 'Surgery'),
      portraitEntry('portrait-flight-nurse', 'Flight Nurse', 'Critical care'),
      portraitEntry('portrait-ambulance-pilot', 'Ambulance Pilot', 'Medical flight'),
      portraitEntry('portrait-rescue-tech', 'Rescue Tech', 'Patient movement'),
      portraitEntry('portrait-cryo-specialist', 'Cryo Specialist', 'Cryogenic medicine'),
      portraitEntry('portrait-toxicology', 'Toxicology', 'Exposure control'),
      portraitEntry('portrait-biomed-engineer', 'Biomed Engineer', 'Medical systems'),
      portraitEntry('portrait-hospital-admin', 'Hospital Admin', 'Clinical authority'),
      portraitEntry('portrait-field-medic', 'Field Medic', 'Emergency medicine'),
      portraitEntry('portrait-quarantine', 'Quarantine', 'Isolation control'),
      portraitEntry('portrait-recovery-coord', 'Recovery Coord', 'Recovery coordinator'),
      portraitEntry('portrait-medical-logistics', 'Medical Logistics', 'Supplies'),
    ],
  },
  {
    label: 'Industrial & Belt',
    url: '/shipos/portrait-sheet-06.png',
    entries: [
      portraitEntry('portrait-asteroid-prospector', 'Prospector', 'Asteroid work'),
      portraitEntry('portrait-ore-pilot', 'Ore Pilot', 'Heavy lift'),
      portraitEntry('portrait-plant-mechanic', 'Plant Mechanic', 'Fusion plant'),
      portraitEntry('portrait-salvage-cutter', 'Salvage Cutter', 'Wreck recovery'),
      portraitEntry('portrait-drone-surveyor', 'Drone Surveyor', 'Survey drones'),
      portraitEntry('portrait-union-rep', 'Union Rep', 'Freight labor'),
      portraitEntry('portrait-station-welder', 'Station Welder', 'Structural work'),
      portraitEntry('portrait-hydrogen-tech', 'Hydrogen Tech', 'Fuel plant'),
      portraitEntry('portrait-roughneck-medic', 'Roughneck Medic', 'Industrial medical'),
      portraitEntry('portrait-belt-courier', 'Belt Courier', 'Courier work'),
      portraitEntry('portrait-hazard-adjuster', 'Hazard Adjuster', 'Claims'),
      portraitEntry('portrait-frontier-mayor', 'Frontier Mayor', 'Settlement admin'),
    ],
  },
  {
    label: 'Authority & Network',
    url: '/shipos/portrait-sheet-07.png',
    entries: [
      portraitEntry('portrait-district-marshal', 'District Marshal', 'Local authority'),
      portraitEntry('portrait-traffic-control', 'Traffic Control', 'Local traffic (fiction)'),
      portraitEntry('portrait-port-inspector', 'Port Inspector', 'Port authority'),
      portraitEntry('portrait-registry-archivist', 'Registry Archivist', 'Archive records'),
      portraitEntry('portrait-relay-clerk', 'Relay Clerk', 'OldEarth relay'),
      portraitEntry('portrait-guild-dispatch', 'Guild Dispatch', 'Flight guild'),
      portraitEntry('portrait-passenger-agent', 'Passenger Agent', 'Passenger exchange'),
      portraitEntry('portrait-customs-officer', 'Customs Officer', 'Customs'),
      portraitEntry('portrait-copper-wake', 'Copper Wake', 'Hiring hall'),
      portraitEntry('portrait-contract-broker', 'Contract Broker', 'Job market'),
      portraitEntry('portrait-legal-advocate', 'Legal Advocate', 'Contract law'),
      portraitEntry('portrait-systems-admin', 'Systems Admin', 'Orbital systems'),
    ],
  },
]

export const portraitOptions: PortraitOption[] = portraitSheetConfigs.flatMap((sheet) => createPortraitOptions(sheet.url, sheet.entries))
export function portraitOptionForId(id?: string) {
  return portraitOptions.find((option) => option.id === id) ?? portraitOptions[0]
}

export function portraitBackgroundStyle(id?: string) {
  const portrait = portraitOptionForId(id)
  const x = portrait.column === 0 ? 0 : (portrait.column / 3) * 100
  const y = portrait.row === 0 ? 0 : (portrait.row / 2) * 100
  return {
    backgroundImage: `url("${portrait.sheetUrl}")`,
    backgroundPosition: `${x}% ${y}%`,
  }
}

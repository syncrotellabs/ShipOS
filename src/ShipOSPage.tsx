import { usePersistentState, localApi } from './localState'
import { useSharedNavigation } from './navigation'
import type { SurfaceSurvey } from './surface'
import { SurfaceNavigation } from './SurfaceNavigation'
import { RecordEditor } from './RecordEditor'
import { MissionWorkspace } from './MissionWorkspace'
import { CovenantConsole } from './CovenantConsole'
import { createCovenantState, validateCovenantState, type CovenantState } from './covenant'
import { reconcileCrewEdit } from './covenantBridge'
import { portraitOptions, portraitSheetConfigs, portraitBackgroundStyle } from './portraitCatalog'
import type { BedScan, QuartersState } from './quarters'
import { buildMissionOpportunities, isHiredCrew } from './missions'
import { MapPlanner, type MapPick } from './MapPlanner'
import { cheatCredit, travelDistance, travelEstimate, type TravelPoint } from './travel'
import { CheatSettings } from './CheatSettings'
import { CommandReference } from './CommandReference'
import { friendlyFleet, focusedTelemetry, fleetLabel, playerTrailPacket } from './fleet'
import { ArmadaPanel } from './ArmadaPanel'
import { armadaDisplayName, armadaDistance, armadaEta, armadaRecord, fleetIsLive, putArmadaRecord, type ArmadaState } from './armada'
import { useFleetTelemetry } from './useFleetTelemetry'
import { createGpsClusterLayer, type GpsMapMarker } from './gpsClusters'
import { FLEET_MARKER_COLOR, mapContactLabelVisible, mapGpsVisible, setGpsVisibility, type MapLabelMode } from './mapPresentation'
import { useMapPreferences } from './useMapPreferences'
import { blockDamageReport, type NonFunctionalBlock } from './damage'
import { useAlarmAudio } from './useAlarmAudio'
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties, type Dispatch, type FormEvent, type SetStateAction, type ReactNode } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import './ShipOSPage.css'

type ShipCoordinate = {
  x: number
  y: number
  z: number
}
export type TravelCorridor = {
  id: string
  name: string
  color: string
  visible: boolean
  points: { id: string; name: string; x: number; y: number; z: number }[]
}
export type MapMeasurement = { fromId: string; toId: string; fullSpeed: string; visible: boolean }
type RangeArc = { from: ShipContact; to: ShipContact; label: string }

type ShipVelocityVector = ShipCoordinate

type ShipContactKind = 'body' | 'relay' | 'ship' | 'station' | 'gps' | 'asteroid' | 'radar' | 'signal' | 'waypoint' | 'custom'
type ContactClassFilterId = 'bodies' | 'stations' | 'ships' | 'asteroids' | 'radar' | 'signals' | 'gpsWaypoints' | 'relays'
type ContactIffFilterId = 'owned' | 'friendly' | 'neutral' | 'hostile' | 'unknown'
type ContactVisibilityShortcutId = 'asteroids' | 'neutral' | 'hostile' | 'gpsWaypoints' | 'nonPlayerLabels'
type ContactDispositionId = 'auto' | 'owned' | ContactIffFilterId
type ContactDispositionOverride = Exclude<ContactDispositionId, 'auto'>
type ContactSortKey = 'distance' | 'name' | 'kind' | 'iff' | 'faction' | 'source' | 'className' | 'status'
type ContactSortDirection = 'asc' | 'desc'
type ContactSortState = {
  key: ContactSortKey
  direction: ContactSortDirection
}
type BodyScaleMode = 'true-scale' | 'tactical'
type MapCameraMode = 'overhead' | 'forward'
type MasterAlarmLevel = 'normal' | 'caution' | 'critical'
type MasterAlarmState = {
  level: MasterAlarmLevel
  reason: string
  triggeredAt: number | null
}
type ShipOsFontFace = 'tech' | 'sans' | 'serif'
type ShipOsDisplayPreferences = {
  fontSize: number
  fontFace: ShipOsFontFace
}

type ShipOsAiModelOption = {
  providerName: string
  modelName: string
  displayName: string
  isDefault: boolean
}

type ShipOsAiResponse = {
  reply: string
  providerName: string
  modelName: string
  createdAt: string
}
type ContactFilterState = {
  classes: Record<ContactClassFilterId, boolean>
  iff: Record<ContactIffFilterId, boolean>
  factions: Record<string, boolean>
}

type ContactFactionOption = {
  id: string
  label: string
  source: string
}

type PlanetaryChartOverride = ShipCoordinate & {
  source: string
  updatedAt: number
  originalName?: string
  radiusMeters?: number
  entityId?: string
  generatorName?: string
  storageName?: string
}

type PlanetaryChartOverrides = Record<string, PlanetaryChartOverride>

type ShipContact = ShipCoordinate & {
  id: string
  name: string
  className: string
  kind: ShipContactKind
  status: string
  color: string
  notes: string
  shortLabel?: string
  rangeMeters?: number
  radiusMeters?: number
  entityId?: string
  generatorName?: string
  storageName?: string
  hasAtmosphere?: boolean
  surfaceGravity?: number
  sourceName?: string
  relationship?: string
  relationshipSource?: string
  hostileBlockCount?: number
  ownedBlockCount?: number
  friendlyBlockCount?: number
  neutralBlockCount?: number
  relationshipBlockCount?: number
  ownerCount?: number
  contactSource?: string
  antennaName?: string
  faction?: string
  colorOverride?: string
  manualName?: boolean
  manualRecord?: boolean
  telemetryManaged?: boolean
  manualDisposition?: ContactDispositionOverride
  velocityX?: number
  velocityY?: number
  velocityZ?: number
  speed?: number
}

type EncounterMemoryContact = ShipCoordinate & {
  key: string
  id: string
  name: string
  kind: ShipContactKind
  color: string
  classFilter: ContactClassFilterId
  iff: ContactIffFilterId
  factionFilter: string
  firstSeen: number
  lastSeen: number
}

type PersonnelFileSelection = {
  kind: 'crew' | 'passenger'
  id: string
}

type OfficerShipTabId = 'captain' | 'firstOfficer' | 'flight' | 'engineering' | 'medical' | 'security' | 'steward' | 'surveyAid' | 'chronicle' | 'metagame'
type PrimaryShipTabId = OfficerShipTabId | 'telemetry'
type LegacyShipToolId = 'navigation' | 'crew' | 'logs' | 'bank'
type ShipTabId = PrimaryShipTabId | LegacyShipToolId
type WavePriority = 'routine' | 'priority' | 'urgent'
type WaveChannel = 'wave' | 'hail' | 'ship-to-ship' | 'ship-to-shore' | 'docking'
type EchoMailFolder = 'inbox' | 'sent' | 'pending' | 'hails' | 'all'

type Wave = {
  id: string
  direction: 'incoming' | 'outgoing'
  network: string
  from: string
  to: string
  subject: string
  body: string
  createdAt: number
  status: 'received' | 'sent' | 'awaiting-response' | 'responded'
  responseDueAt?: number
  crewTarget?: string
  priority?: WavePriority
  channel?: WaveChannel
  contactId?: string
  contactName?: string
  clearanceStatus?: 'Requested' | 'Granted' | 'Denied' | 'Negotiating'
  feesCredits?: number
}

type WaveDraft = {
  network: string
  to: string
  subject: string
  body: string
  crewTarget: string
  priority: WavePriority
  channel: WaveChannel
  contactId: string
}

type EchoMailThread = {
  key: string
  waves: Wave[]
  latest: Wave
  pendingCount: number
  incomingCount: number
  priority: WavePriority
  channel: WaveChannel
  contactId?: string
  contactName?: string
}

export type CrewMember = {
  id: string
  name: string
  role: string
  shift: string
  status: string
  clearance: string
  serviceNumber?: string
  department?: string
  billet?: string
  rateMonthly?: number
  contractStatus?: string
  registryStanding?: string
  quarters?: string
  medicalStatus?: string
  credentials?: string[]
  notes?: string
  hiredAt?: number
  portraitId?: string
  employment?: 'available' | 'hired'
  npcRole?: 'CREW' | 'REPAIR' | 'COMBAT' | 'SCAVENGER'
  npcModel?: 'Default_Astronaut' | 'Default_Astronaut_Female'
  suitColor?: string
}

type CrewFormDraft = {
  portraitId: string
  name: string
  role: string
  department: string
  serviceNumber: string
  billet: string
  rateMonthly: string
  contractStatus: string
  registryStanding: string
  quarters: string
  shift: string
  status: string
  clearance: string
  medicalStatus: string
  credentials: string
  notes: string
}

type CargoItem = {
  id: string
  name: string
  category: string
  quantity: number
  mass: number
  bay: string
}

export type JobRecord = {
  id: string
  title: string
  client: string
  route: string
  destination: string
  status: 'Prospect' | 'Booked' | 'Boarding' | 'In Transit' | 'Complete' | 'On Hold'
  payout: number
  departure: string
  due: string
  notes: string
  createdAt: number
  destinationContactId?: string
  motivation?: string
  successCriteria?: string
  sourceOpportunityId?: string
  settledAt?: number
}

export type PassengerFile = {
  id: string
  jobId: string
  name: string
  manifestId: string
  origin: string
  destination: string
  cabin: string
  fare: number
  status: 'Prospect' | 'Booked' | 'Boarded' | 'In Transit' | 'Delivered' | 'Flagged' | 'Declined'
  clearance: string
  risk: string
  baggageKg: number
  contact: string
  medical: string
  notes: string
  createdAt: number
  portraitId?: string
}

type ShipLog = {
  id: string
  stamp: number
  system: string
  entry: string
}

type ContactImageAttachment = {
  id: string
  contactId: string
  contactName: string
  fileName: string
  caption: string
  dataUrl: string
  width: number
  height: number
  byteSize: number
  createdAt: number
}

type BankEntry = {
  id: string
  date: string
  kind: 'income' | 'expense'
  vendor: string
  category: string
  amount: number
  recurring: boolean
  notes: string
}

type TerrainScanSample = {
  row: number
  column: number
  ahead: number
  lateral: number
  clearance: number
  surfaceDelta: number
}

type TelemetryReading = {
  surfaceProtocol?: number
  surfaceScope?: string
  surfacePlanetId?: string
  surfaceStatus?: string
  surfaceSurvey?: SurfaceSurvey
  crewSupport?: { protocol: number; ready: boolean; reason: string; creditsReady?: boolean }
  worldId?: string
  controlMode?: string
  protocol?: string
  source?: string
  modVersion?: string
  navigationProtocol?: number
  version?: number
  packetId?: string
  sequence?: number
  ship?: string
  stamp?: string
  x?: number
  y?: number
  z?: number
  velocityX?: number
  velocityY?: number
  velocityZ?: number
  angularVelocityX?: number
  angularVelocityY?: number
  angularVelocityZ?: number
  speed?: number
  mass?: number
  naturalGravity?: number
  surfaceAltitude?: number
  seaLevelAltitude?: number
  verticalSpeed?: number
  horizontalSpeed?: number
  gravityX?: number
  gravityY?: number
  gravityZ?: number
  forwardX?: number
  forwardY?: number
  forwardZ?: number
  upX?: number
  upY?: number
  upZ?: number
  planetCenterX?: number
  planetCenterY?: number
  planetCenterZ?: number
  terrainScanRange?: number
  terrainScanWidth?: number
  terrainScanRows?: number
  terrainScanColumns?: number
  terrainScanSource?: string
  terrainScanStatus?: string
  terrainScan?: TerrainScanSample[]
  dampeners?: boolean
  underControl?: boolean
  batteryPercent?: number
  hydrogenPercent?: number
  oxygenPercent?: number
  jumpPercent?: number
  reactorPercent?: number
  thrustPercent?: number
  cargoPercent?: number
  cargoCurrentVolume?: number
  cargoMaxVolume?: number
  terminalBlockCount?: number
  functionalBlockCount?: number
  nonFunctionalBlockCount?: number
  nonFunctionalBlocks?: NonFunctionalBlock[]
  notWorkingBlockCount?: number
  batteryCount?: number
  gasTankCount?: number
  hydrogenTankCount?: number
  oxygenTankCount?: number
  jumpDriveCount?: number
  reactorCount?: number
  inventoryCount?: number
  thrusterCount?: number
  gyroCount?: number
  connectorCount?: number
  connectedConnectorCount?: number
  landingGearCount?: number
  lockedLandingGearCount?: number
  airVentCount?: number
  pressurizedVentCount?: number
  antennaCount?: number
  weaponCount?: number
  toolCount?: number
  instructionCount?: number
  controller?: string
  grid?: string
  notes?: string
}

export type TaggedGridTelemetry = TelemetryReading & {
  id: string
  name: string
  tag: '[ShipOS]'
  relationship: 'owned' | 'friendly'
  kind: 'ship' | 'station'
  x: number
  y: number
  z: number
}

export type TelemetryPacket = TelemetryReading & {
  bedScan?: BedScan
  contacts?: TelemetryContactPacket[]
  fleetTag?: string
  fleetEligibleCount?: number
  fleet?: TaggedGridTelemetry[]
}

type TelemetrySample = TelemetryPacket & {
  id: string
  receivedAt: number
  importedBy: 'manual' | 'bridge'
}

type NavigationPlanDraft = {
  destinationId: string
  cruiseSpeed: string
  fuelReserve: string
  notes: string
}

type FlightRoutePoint = {
  label: string
  coordinate: ShipCoordinate
  contact?: ShipContact
}

type FlightRoutePlan = {
  id: string
  label: string
  status: JobRecord['status']
  color: string
  points: FlightRoutePoint[]
  pointLabels: string[]
  destinationName: string
  distanceMeters: number
  eta: string
  passengerCount: number
}

type BridgeConfig = {
  endpoint: string
  status: string
  lastAttemptAt?: number
  lastSuccessAt?: number
  lastHealthAt?: number
  autoPoll?: boolean
  pollSeconds?: number
  consecutiveFailures?: number
  packetCount?: number
  latestStamp?: string
  bridgeUptimeSeconds?: number
}

type TelemetryContactPacket = {
  fleetMember?: boolean
  id?: string
  name?: string
  className?: string
  kind?: ShipContactKind | string
  status?: string
  color?: string
  notes?: string
  relationship?: string
  relationshipSource?: string
  hostileBlockCount?: number | string
  ownedBlockCount?: number | string
  friendlyBlockCount?: number | string
  neutralBlockCount?: number | string
  relationshipBlockCount?: number | string
  ownerCount?: number | string
  contactSource?: string
  antennaName?: string
  faction?: string
  factionName?: string
  owner?: string
  distanceMeters?: number | string
  velocityX?: number | string
  velocityY?: number | string
  velocityZ?: number | string
  vx?: number | string
  vy?: number | string
  vz?: number | string
  speed?: number | string
  radiusMeters?: number | string
  entityId?: number | string
  generatorName?: string
  storageName?: string
  hasAtmosphere?: boolean | string
  surfaceGravity?: number | string
  x?: number | string
  y?: number | string
  z?: number | string
}

type VelocityTelemetryRow = {
  id: string
  label: string
  kind: string
  source: string
  rangeMeters: number | null
  absoluteSpeed: number | null
  relativeSpeed: number | null
  rangeRate: number | null
  bearingDegrees: number | null
  elevationDegrees: number | null
  vector: ShipVelocityVector | null
  selected: boolean
  contactId: string
}

type BlueprintBlockCategory = 'armor' | 'propulsion' | 'power' | 'cargo' | 'control' | 'weapon' | 'life' | 'utility' | 'interior'
type BlueprintBlockShape = 'cube' | 'slope' | 'corner' | 'thin' | 'truss'
type BlueprintViewPreset = 'shape' | 'actual' | 'category'

type BlueprintBlockFootprint = {
  sizeX: number
  sizeY: number
  sizeZ: number
}

type BlueprintModelBlock = {
  x: number
  y: number
  z: number
  category: BlueprintBlockCategory
  shape?: BlueprintBlockShape
  subtype: string
  forward?: string
  up?: string
  sizeX?: number
  sizeY?: number
  sizeZ?: number
}

type BlueprintBounds = {
  minX: number
  maxX: number
  minY: number
  maxY: number
  minZ: number
  maxZ: number
}

type BlueprintSnapshot = {
  id: string
  fileName: string
  name: string
  importedAt: number
  rawSize: number
  gridCount: number
  blockCount: number
  largestGrid: string
  cockpitCount: number
  thrusterCount: number
  gyroCount: number
  cargoCount: number
  batteryCount: number
  reactorCount: number
  jumpDriveCount: number
  connectorCount: number
  renderedBlockCount?: number
  bounds?: BlueprintBounds
  modelBlocks?: BlueprintModelBlock[]
  notes: string
}

const blueprintViewPresetOptions: { id: BlueprintViewPreset; label: string }[] = [
  { id: 'shape', label: 'Shape layer' },
  { id: 'actual', label: 'Actual footprint' },
  { id: 'category', label: 'Category cubes' },
]

type DraftWaypoint = {
  name: string
  className: string
  kind: ShipContactKind
  x: string
  y: string
  z: string
  notes: string
}

type ContactModalDraft = {
  name: string
  className: string
  factionName: string
  notes: string
}

type PlanetaryCalibrationDraft = {
  bodyId: string
  x: string
  y: string
  z: string
  gpsLines: string
}

type BankDraft = {
  date: string
  kind: 'income' | 'expense'
  vendor: string
  category: string
  amount: string
  recurring: boolean
  notes: string
}

type JobDraft = {
  title: string
  client: string
  route: string
  destination: string
  status: JobRecord['status']
  payout: string
  departure: string
  due: string
  notes: string
}

type PassengerDraft = {
  portraitId: string
  jobId: string
  name: string
  manifestId: string
  origin: string
  destination: string
  cabin: string
  fare: string
  status: PassengerFile['status']
  clearance: string
  risk: string
  baggageKg: string
  contact: string
  medical: string
  notes: string
}

type GeneratedPortrait = {
  id: string
  name: string
  skinTone: string
  hairColor: string
  eyeColor: string
  uniformColor: string
  accentColor: string
  hairStyle: 'cropped' | 'swept' | 'long' | 'buzz'
  notes: string
  createdAt: number
}

type PortraitMakerDraft = Omit<GeneratedPortrait, 'id' | 'createdAt'>

type MetagameRecord = {
  id: string
  kind: 'Character' | 'Faction' | 'Location' | 'Mystery' | 'Rumor' | 'Contract' | 'System Note'
  name: string
  visibility: 'Canon' | 'GM-only' | 'Rumor' | 'Not Yet Established'
  status: string
  tags: string[]
  notes: string
  createdAt: number
}

type MetagameDraft = {
  kind: MetagameRecord['kind']
  name: string
  visibility: MetagameRecord['visibility']
  status: string
  tags: string
  notes: string
}

type KnowledgeState = 'DETECTED' | 'OBSERVED' | 'SURVEYED' | 'VERIFIED' | 'DISPUTED' | 'OBSOLETE' | 'DESTROYED'
type ConfidenceState = 'CONFIRMED' | 'PROBABLE' | 'RUMOR' | 'DISPUTED'

type LocationRecord = ShipCoordinate & {
  id: string
  contactId?: string
  name: string
  body: string
  className: string
  knowledgeState: KnowledgeState
  confidence: ConfidenceState
  altitude: string
  gravity: string
  atmosphere: string
  landingSuitability: string
  approachNotes: string
  hazards: string
  previousVisits: string[]
  knownRoutes: string[]
  pilotAnnotations: string
  whyHere: string
  relatedJobIds: string[]
  relatedEntityIds: string[]
  updatedAt: number
}

type DirectoryEntity = {
  id: string
  kind: 'Person' | 'Organization' | 'Ship' | 'Faction'
  name: string
  role: string
  relationship: string
  standing: ConfidenceState
  privacy: 'Public' | 'Shipboard' | 'Sensitive'
  locationIds: string[]
  jobIds: string[]
  notes: string
}

type ShipConfigurationRecord = {
  id: string
  version: string
  date: string
  change: string
  reason: string
  shipyard: string
  engineer: string
  cost: number
  previousVersion?: string
  relatedJobId?: string
  relatedIncidentId?: string
  notes: string
}

type SquawkState = 'OPEN' | 'WATCH' | 'DEFERRED' | 'GROUNDING' | 'CLOSED'

type SquawkRecord = {
  id: string
  system: string
  title: string
  state: SquawkState
  condition: string
  openedAt: string
  inspectionDue: string
  responsible: string
  relatedConfigId?: string
  notes: string
}

type CommitmentRecord = {
  id: string
  person: string
  promise: string
  date: string
  location: string
  timeframe: string
  status: 'Open' | 'Watching' | 'Fulfilled' | 'Deferred'
  notes: string
}

type ChronicleEntry = {
  id: string
  title: string
  stamp: number
  source: string
  status: 'Recorded' | 'Pending' | 'Forecast'
  notes: string
}

type MedicalFacilityRecord = {
  id: string
  name: string
  locationId: string
  access: string
  capabilities: string[]
  travelNote: string
  notes: string
}

type SecurityIncidentRecord = {
  id: string
  title: string
  locationId: string
  confidence: ConfidenceState
  permission: 'Public' | 'Shipboard' | 'Sensitive'
  involved: string[]
  outcome: string
  notes: string
}

type StoresRecord = {
  id: string
  item: string
  quantity: number
  unit: string
  storage: string
  desiredMinimum: number
  purchaseLocation: string
  lastPrice: number
  expiration?: string
  notes: string
}


export type ShipOSExperience = 'navigation' | 'fleet' | 'console' | 'surface'
export type ShipOSTelemetrySource = 'local' | 'hosted'

type ShipOSPageProps = {
  configuration?: ReactNode
  worldId?: string
  readOnly?: boolean
  experience?: ShipOSExperience
  telemetrySource?: ShipOSTelemetrySource
  telemetryLive?: boolean
}





const shipName = 'Engineer'
const captainName = 'Local player'

const holdingJobId = 'job-holding'


const currentShipTime = 'Player-defined mission time'

















const bodyOrbitSpecs: Record<string, { parentId: string | null; guide: string }> = {
  'body-helena': { parentId: null, guide: 'Star System chart origin' },
  'body-mourning': { parentId: 'body-helena', guide: 'Helena moon track' },
  'body-ares': { parentId: 'body-helena', guide: 'Inner system guide' },
  'body-europa': { parentId: 'body-ares', guide: 'Ares moon track' },
  'body-pelagos': { parentId: 'body-helena', guide: 'Outer system guide' },
  'body-vesper': { parentId: 'body-pelagos', guide: 'Pelagos companion track' },
  'body-triton': { parentId: 'body-helena', guide: 'High-inclination guide' },
  'body-pertam': { parentId: 'body-helena', guide: 'Outer dry-world guide' },
}

const starSystemBodies: ShipContact[] = [
  { id: 'body-helena', generatorName: 'EarthLike', name: 'EarthLike', className: 'Temperate terrestrial world', kind: 'body', x: 0, y: 0, z: 0, status: 'Unverified Star System preset', color: '#75d69d', radiusMeters: 60000, hasAtmosphere: true, surfaceGravity: 1, notes: 'Reference preset only. Live planet registry determines positions in your world.' },
  { id: 'body-mourning', generatorName: 'Moon', name: 'Moon', className: 'Industrial moon', kind: 'body', x: 16384, y: 136384, z: -113615, status: 'Unverified Star System preset', color: '#c7d6ff', radiusMeters: 9500, hasAtmosphere: false, surfaceGravity: 0.25, notes: 'Reference preset only. Live planet registry determines positions in your world.' },
  { id: 'body-ares', generatorName: 'Mars', name: 'Mars', className: 'Cold desert world', kind: 'body', x: 1031072, y: 131072, z: 1631072, status: 'Unverified Star System preset', color: '#e06d4f', radiusMeters: 60000, hasAtmosphere: true, surfaceGravity: 0.9, notes: 'Reference preset only. Live planet registry determines positions in your world.' },
  { id: 'body-europa', generatorName: 'Europa', name: 'Europa', className: 'Hydrogen ice moon', kind: 'body', x: 916384, y: 16384, z: 1616384, status: 'Unverified Star System preset', color: '#f6f2a2', radiusMeters: 9500, hasAtmosphere: true, surfaceGravity: 0.25, notes: 'Reference preset only. Live planet registry determines positions in your world.' },
  { id: 'body-pelagos', generatorName: 'Alien', name: 'Alien', className: 'Ocean-heavy world', kind: 'body', x: 131072, y: 131072, z: 5731072, status: 'Unverified Star System preset', color: '#4fb8ff', radiusMeters: 60000, hasAtmosphere: true, surfaceGravity: 1.1, notes: 'Reference preset only. Live planet registry determines positions in your world.' },
  { id: 'body-vesper', generatorName: 'Titan', name: 'Titan', className: 'Dense terraformed biosphere', kind: 'body', x: 36384, y: 226384, z: 5796384, status: 'Unverified Star System preset', color: '#9e7cff', radiusMeters: 9500, hasAtmosphere: true, surfaceGravity: 0.25, notes: 'Reference preset only. Live planet registry determines positions in your world.' },
  { id: 'body-triton', generatorName: 'Triton', name: 'Triton', className: 'Frozen outer world', kind: 'body', x: -284463, y: -2434463, z: 365536, status: 'Unverified Star System preset', color: '#8ee8ff', radiusMeters: 40126.5, hasAtmosphere: true, surfaceGravity: 1, notes: 'Reference preset only. Live planet registry determines positions in your world.' },
  { id: 'body-pertam', generatorName: 'Pertam', name: 'Pertam', className: 'Hot dry outer world', kind: 'body', x: -3967232, y: -32232, z: -767232, status: 'Unverified Star System preset', color: '#ffb66e', radiusMeters: 30066.5, hasAtmosphere: true, surfaceGravity: 1.2, notes: 'Reference preset only. Live planet registry determines positions in your world.' },
]

const bodyCalibrationAliases: Record<string, string[]> = {
  'body-helena': ['helena', 'earthlike', 'earth-like', 'earth like', 'earth'],
  'body-mourning': ['mourning', 'moon', 'luna'],
  'body-ares': ['ares', 'mars'],
  'body-europa': ['europa'],
  'body-pelagos': ['pelagos', 'alien', 'alien planet'],
  'body-vesper': ['vesper', 'titan'],
  'body-triton': ['triton'],
  'body-pertam': ['pertam'],
}

const bodyIdByEntityId = new Map(starSystemBodies.flatMap((body) => body.entityId ? [[body.entityId, body.id] as const] : []))
const bodyIdByStorageName = new Map(starSystemBodies.flatMap((body) => body.storageName ? [[body.storageName.toLowerCase(), body.id] as const] : []))

const relayContacts: ShipContact[] = []

const initialCrew: CrewMember[] = []

const initialCargo: CargoItem[] = []

const initialJobs: JobRecord[] = []

const initialPassengerFiles: PassengerFile[] = []

const initialMetagameRecords: MetagameRecord[] = []

const initialLocationRecords: LocationRecord[] = []

const initialDirectoryEntities: DirectoryEntity[] = []

const initialShipConfigurations: ShipConfigurationRecord[] = []

const initialSquawks: SquawkRecord[] = []

const initialCommitments: CommitmentRecord[] = []

const initialChronicle: ChronicleEntry[] = []

const initialMedicalFacilities: MedicalFacilityRecord[] = []

const initialSecurityIncidents: SecurityIncidentRecord[] = []

const initialStoresRecords: StoresRecord[] = []

const hairColorPresets = ['#1e1511', '#4d2f1c', '#77512d', '#b7834d', '#d8c3a2', '#121417', '#5b6069', '#8b2f24']
const eyeColorPresets = ['#5b3a22', '#7a4f2a', '#3f6f54', '#2f6f8f', '#7088b8', '#9a7349', '#66736f']
const uniformColorPresets = ['#243f66', '#5d2831', '#314b3c', '#6b5b37', '#202529', '#d8d2c7', '#82482d', '#2b5f73']
const accentColorPresets = ['#7de8d2', '#f6b94d', '#e66f5c', '#8fb4ff', '#d68ebd', '#75d69d', '#f1e2c6']
const skinTonePresets = ['#f1c7a6', '#d7a379', '#b77956', '#8f563d', '#6f3f2e', '#4b2b23']
const metagameKinds: MetagameRecord['kind'][] = ['Character', 'Faction', 'Location', 'Mystery', 'Rumor', 'Contract', 'System Note']
const metagameVisibilities: MetagameRecord['visibility'][] = ['Canon', 'GM-only', 'Rumor', 'Not Yet Established']

const relayNetworks = ['Local story channel', 'Personal log', 'Simulated hails']

const reliefAuthorityBudget = 0
const reliefVolunteerBreakdown = [] as { name: string; count: number; type: string; role: string; specialty: string }[]
const reliefVolunteerVesselCount = 0
const rennHarrowCrewProfile = { name: 'Unassigned', billet: 'Unassigned', rateMonthly: 0, credential: 'Not entered', quarters: 'Not entered', authority: 'Add personnel and responsibilities for your own mission.' }

const echoMailFolders: Array<{ id: EchoMailFolder; label: string }> = [
  { id: 'inbox', label: 'Inbox' },
  { id: 'sent', label: 'Sent' },
  { id: 'pending', label: 'Pending' },
  { id: 'hails', label: 'Hails' },
  { id: 'all', label: 'All Mail' },
]

const wavePriorityOptions: Array<{ id: WavePriority; label: string }> = [
  { id: 'routine', label: 'Routine' },
  { id: 'priority', label: 'Priority' },
  { id: 'urgent', label: 'Urgent' },
]

const waveChannelOptions: Array<{ id: WaveChannel; label: string }> = [
  { id: 'wave', label: 'Wave Mail' },
  { id: 'hail', label: 'Open Hail' },
  { id: 'ship-to-ship', label: 'Ship to Ship' },
  { id: 'ship-to-shore', label: 'Ship to Shore' },
  { id: 'docking', label: 'Docking / Landing' },
]

const createDefaultWaveDraft = (): WaveDraft => ({
  network: relayNetworks[0],
  to: '',
  subject: '',
  body: '',
  crewTarget: '',
  priority: 'routine',
  channel: 'wave',
  contactId: '',
})

const shipSystemRows = [] as { name: string; value: number; note: string }[]

const initialPosition: ShipCoordinate = { x: 0, y: 0, z: 0 }
const mapScale = 1 / 56000
const liveMapRangeRingsMeters = [4000, 8000, 25000, 100000, 250000]
const mapLabelSizeMultiplier = 2.0
const defenseEnvelopeRingsMeters = [4000, 8000]
const asteroidCautionEnvelopeMeters = 2000
const contactEnvelopeRingsMeters = [4000]
const masterAlarmAltitudeCautionMeters = 1000
const masterAlarmCautionDurationMs = 5000
const orbitLineSegments = 160
const defaultBridgeEndpoint = '/api/telemetry/latest'



const telemetryHistoryLimit = 240
const blueprintModelBlockLimit = 6000
const currentShipContactId = 'ship-current-position'

const bodyRadiusMeters: Record<string, number> = {
  'body-helena': 60000,
  'body-mourning': 9500,
  'body-ares': 60000,
  'body-europa': 9500,
  'body-pelagos': 60000,
  'body-vesper': 9500,
  'body-triton': 40126.5,
  'body-pertam': 30066.5,
}

const asteroidNameAdjectives = [
  'Amber',
  'Blackglass',
  'Cinder',
  'Copper',
  'Ebon',
  'Farwake',
  'Glass',
  'Iron',
  'Keel',
  'Lantern',
  'Mourning',
  'Nickel',
  'Obsidian',
  'Pale',
  'Rime',
  'Sable',
  'Vesper',
  'Warden',
]

const asteroidNameNouns = [
  'Anchor',
  'Anvil',
  'Break',
  'Cairn',
  'Crown',
  'Drift',
  'Hollow',
  'Knife',
  'Lantern',
  'Needle',
  'Reef',
  'Shard',
  'Shelf',
  'Spindle',
  'Spur',
  'Wake',
]

const plottedContactKinds: { id: ShipContactKind; label: string; className: string }[] = [
  { id: 'gps', label: 'GPS Point', className: 'GPS fix' },
  { id: 'waypoint', label: 'Waypoint', className: 'Navigation waypoint' },
  { id: 'asteroid', label: 'Asteroid', className: 'Asteroid / resource contact' },
  { id: 'radar', label: 'Radar Contact', className: 'Radar contact' },
  { id: 'signal', label: 'Unidentified Signal', className: 'Unidentified signal' },
  { id: 'ship', label: 'Ship', className: 'Vessel contact' },
  { id: 'station', label: 'Station', className: 'Station contact' },
  { id: 'relay', label: 'Relay', className: 'Communications relay' },
]

const contactClassFilterOptions: { id: ContactClassFilterId; label: string }[] = [
  { id: 'bodies', label: 'Planets / Moons' },
  { id: 'stations', label: 'Stations' },
  { id: 'ships', label: 'Ships' },
  { id: 'asteroids', label: 'Asteroids' },
  { id: 'radar', label: 'Radar' },
  { id: 'signals', label: 'Signals' },
  { id: 'gpsWaypoints', label: 'GPS (Pinned) / Waypoints' },
  { id: 'relays', label: 'Relays' },
]

const contactIffFilterOptions: { id: ContactIffFilterId; label: string }[] = [
  { id: 'owned', label: 'Owned Grids (Pinned)' },
  { id: 'friendly', label: 'Friendly (Pinned)' },
  { id: 'neutral', label: 'Neutral' },
  { id: 'hostile', label: 'Hostile' },
  { id: 'unknown', label: 'Unknown' },
]

const contactSortOptions: { id: ContactSortKey; label: string }[] = [
  { id: 'distance', label: 'Range' },
  { id: 'name', label: 'Name' },
  { id: 'kind', label: 'Type' },
  { id: 'iff', label: 'IFF' },
  { id: 'faction', label: 'Faction' },
  { id: 'source', label: 'Source' },
  { id: 'className', label: 'Class' },
  { id: 'status', label: 'Status' },
]

const contactDispositionOptions: { id: ContactDispositionId; label: string; note: string }[] = [
  { id: 'auto', label: 'Auto', note: 'Use telemetry' },
  { id: 'owned', label: 'Owned Grid', note: 'Your armed grid' },
  { id: 'friendly', label: 'Friendly', note: 'Green contact' },
  { id: 'neutral', label: 'Neutral', note: 'Civil contact' },
  { id: 'hostile', label: 'Hostile', note: 'Red contact' },
  { id: 'unknown', label: 'Unknown', note: 'Unresolved' },
]

const defaultContactClassFilters: Record<ContactClassFilterId, boolean> = {
  bodies: true,
  stations: true,
  ships: true,
  asteroids: true,
  radar: true,
  signals: true,
  gpsWaypoints: true,
  relays: true,
}

const defaultContactIffFilters: Record<ContactIffFilterId, boolean> = {
  owned: true,
  friendly: true,
  neutral: true,
  hostile: true,
  unknown: true,
}

const defaultContactSortState: ContactSortState = {
  key: 'distance',
  direction: 'asc',
}

const unassignedFactionFilterId = 'faction-unassigned'

const shipOsFontFaceOptions: { id: ShipOsFontFace; label: string; family: string }[] = [
  { id: 'tech', label: 'Tech', family: '"Share Tech Mono", "IBM Plex Mono", "Rajdhani", "Eurostile", "Bank Gothic", Consolas, monospace' },
  { id: 'sans', label: 'Sans', family: 'Inter, "Segoe UI", Arial, sans-serif' },
  { id: 'serif', label: 'Serif', family: '"Iowan Old Style", "Palatino Linotype", Georgia, serif' },
]

const defaultShipOsDisplayPreferences: ShipOsDisplayPreferences = {
  fontSize: 13,
  fontFace: 'tech',
}

const contactImageStorageSoftLimit = 2_400_000
const contactImageLibraryLimit = 32


const shipOsPersistenceErrorEvent = 'shipos:persistence-error'

















function createDefaultContactFilters(): ContactFilterState {
  return {
    classes: { ...defaultContactClassFilters },
    iff: { ...defaultContactIffFilters },
    factions: {},
  }
}

function normalizeContactFilters(filters?: Partial<ContactFilterState> | null, factionIds: string[] = []): ContactFilterState {
  const classes = { ...defaultContactClassFilters }
  const iff = { ...defaultContactIffFilters }
  const factions = { ...(filters?.factions ?? {}) }
  const incomingClasses = (filters?.classes ?? {}) as Partial<Record<ContactClassFilterId, boolean>>
  const incomingIff = (filters?.iff ?? {}) as Partial<Record<ContactIffFilterId, boolean>>

  contactClassFilterOptions.forEach((option) => {
    const enabled = incomingClasses[option.id]
    if (typeof enabled === 'boolean') classes[option.id] = enabled
  })
  contactIffFilterOptions.forEach((option) => {
    const enabled = incomingIff[option.id]
    if (typeof enabled === 'boolean') iff[option.id] = enabled
  })
  factionIds.forEach((id) => {
    const enabled = factions[id]
    factions[id] = typeof enabled === 'boolean' ? enabled : true
  })

  return { classes, iff, factions }
}



function formatCoord(value: number) {
  return Math.round(value).toLocaleString()
}

function distanceMeters(left: ShipCoordinate, right: ShipCoordinate) {
  return Math.hypot(left.x - right.x, left.y - right.y, left.z - right.z)
}

function planarDistanceMeters(left: ShipCoordinate, right: ShipCoordinate) {
  return Math.hypot(left.x - right.x, left.z - right.z)
}

function formatKm(value: number) {
  const kilometers = value / 1000
  const digits = Math.abs(kilometers) >= 100 ? 0 : 1
  return `${kilometers.toLocaleString(undefined, { maximumFractionDigits: digits })} km`
}

function normalizeBodyLookupName(value?: string | null) {
  return String(value || '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

function bodyIdFromChartName(value?: string | null) {
  const normalized = normalizeBodyLookupName(value)
  if (!normalized) return ''
  const direct = starSystemBodies.find((body) => normalizeBodyLookupName(body.name) === normalized || normalizeBodyLookupName(body.id) === normalized)
  if (direct) return direct.id
  const entry = Object.entries(bodyCalibrationAliases).find(([, aliases]) => aliases.some((alias) => normalizeBodyLookupName(alias) === normalized))
  return entry?.[0] ?? ''
}

function bodyIdFromContactForCalibration(contact: ShipContact) {
  const entityId = contact.entityId?.trim() ?? ''
  if (entityId && bodyIdByEntityId.has(entityId)) return bodyIdByEntityId.get(entityId) ?? ''
  const storageName = contact.storageName?.trim().toLowerCase() ?? ''
  if (storageName && bodyIdByStorageName.has(storageName)) return bodyIdByStorageName.get(storageName) ?? ''
  if (contact.contactSource === 'planet-registry' && (entityId || storageName)) return ''
  return bodyIdFromChartName(contact.name)
    || bodyIdFromChartName(contact.sourceName)
    || bodyIdFromChartName(contact.generatorName)
    || bodyIdFromChartName(contact.className)
    || bodyIdFromChartName(contact.status)
}

function applyPlanetaryChartOverrides(bodies: ShipContact[], overrides: PlanetaryChartOverrides): ShipContact[] {
  return bodies.map((body) => {
    const override = overrides[body.id]
    if (!override) return body
    return {
      ...body,
      x: override.x,
      y: override.y,
      z: override.z,
      radiusMeters: override.radiusMeters ?? body.radiusMeters,
      entityId: override.entityId ?? body.entityId,
      generatorName: override.generatorName ?? body.generatorName,
      storageName: override.storageName ?? body.storageName,
      status: `${body.status} | calibrated`,
      notes: `${body.notes} Chart calibration source: ${override.source}.`,
    }
  })
}

function createDefaultPlanetaryCalibrationDraft(bodyId = starSystemBodies[0]?.id ?? ''): PlanetaryCalibrationDraft {
  const body = starSystemBodies.find((item) => item.id === bodyId) ?? starSystemBodies[0]
  return {
    bodyId: body?.id ?? '',
    x: body ? String(Math.round(body.x)) : '',
    y: body ? String(Math.round(body.y)) : '',
    z: body ? String(Math.round(body.z)) : '',
    gpsLines: '',
  }
}

function planetaryCalibrationDraftFromBody(body: ShipContact): PlanetaryCalibrationDraft {
  return {
    bodyId: body.id,
    x: String(Math.round(body.x)),
    y: String(Math.round(body.y)),
    z: String(Math.round(body.z)),
    gpsLines: '',
  }
}

function parsePlanetCalibrationGpsLines(raw: string): Array<{ bodyId: string; coordinate: ShipCoordinate; name: string }> {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const match = line.match(/^GPS:([^:]*):(-?\d+(?:\.\d+)?):(-?\d+(?:\.\d+)?):(-?\d+(?:\.\d+)?):?/i)
      if (!match) return null
      const bodyId = bodyIdFromChartName(match[1])
      if (!bodyId) return null
      const x = Number(match[2])
      const y = Number(match[3])
      const z = Number(match[4])
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null
      return { bodyId, coordinate: { x, y, z }, name: match[1]?.trim() || bodyId }
    })
    .filter((item): item is { bodyId: string; coordinate: ShipCoordinate; name: string } => Boolean(item))
}

function planetaryOverridesFromTelemetryContacts(contacts: ShipContact[]) {
  const overrides: Array<{ bodyId: string; override: PlanetaryChartOverride }> = []
  contacts.forEach((contact) => {
    if (contact.kind !== 'body') return
    const bodyId = bodyIdFromContactForCalibration(contact)
    if (!bodyId) return
    overrides.push({
      bodyId,
      override: {
        x: contact.x,
        y: contact.y,
        z: contact.z,
        source: `Telemetry body contact ${contact.sourceName || contact.name}`,
        originalName: contact.sourceName || contact.name,
        radiusMeters: contact.radiusMeters,
        entityId: contact.entityId,
        generatorName: contact.generatorName,
        storageName: contact.storageName,
        updatedAt: Date.now(),
      },
    })
  })
  return overrides
}

function planetaryChartOverrideMatches(left: PlanetaryChartOverride | undefined, right: PlanetaryChartOverride) {
  if (!left) return false
  return Math.abs(left.x - right.x) < 0.5
    && Math.abs(left.y - right.y) < 0.5
    && Math.abs(left.z - right.z) < 0.5
    && Math.abs((left.radiusMeters ?? 0) - (right.radiusMeters ?? 0)) < 0.5
    && (left.entityId ?? '') === (right.entityId ?? '')
    && (left.generatorName ?? '') === (right.generatorName ?? '')
    && (left.storageName ?? '') === (right.storageName ?? '')
    && left.source === right.source
}

function isKnownPlanetaryChartContact(contact: ShipContact) {
  return contact.kind === 'body' && Boolean(bodyIdFromContactForCalibration(contact))
}

function applyBodyCalibrationToLocation(location: LocationRecord, bodies: ShipContact[]) {
  if (!location.contactId) return location
  const body = bodies.find((item) => item.id === location.contactId)
  if (!body) return location
  return {
    ...location,
    name: location.name || body.name,
    body: body.name,
    x: body.x,
    y: body.y,
    z: body.z,
    updatedAt: Math.max(location.updatedAt, Date.now()),
  }
}

function calibrationSummaryForBody(body: ShipContact, overrides: PlanetaryChartOverrides) {
  const override = overrides[body.id]
  if (!override) return 'Preset'
  return `${override.source} | ${new Date(override.updatedAt).toLocaleString()}`
}

function normalizeFactionName(value?: string | null) {
  return String(value || '').replace(/\s+/g, ' ').trim()
}

function factionKey(value: string) {
  return normalizeFactionName(value).toLowerCase()
}

function factionFilterIdForName(name: string) {
  const clean = normalizeFactionName(name)
  if (!clean) return unassignedFactionFilterId
  const slug = clean.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'faction'
  return `faction-${slug}-${hashString(clean).toString(36)}`
}

function inferContactFactionName(contact: ShipContact) {
  const relationship = contact.relationship?.trim().toLowerCase() ?? ''
  const haystack = [
    contact.name,
    contact.className,
    contact.status,
    contact.notes,
    contact.sourceName,
    contact.antennaName,
    contact.contactSource,
    relationship,
  ].map((value) => String(value || '')).join(' ').toLowerCase()

  if (contact.id === currentShipContactId || relationship === 'owned' || /\bowned\b/.test(haystack)) return 'Local player'
  if (contact.kind === 'body') return ''
  if (haystack.includes('helena medical')) return 'Helena Medical Authority'
  if (/\b(civilian|commercial|merchant|independent)\b/.test(haystack)) return 'Independent Civilian Traffic'
  return ''
}

function contactFactionName(contact: ShipContact) {
  return normalizeFactionName(contact.faction) || inferContactFactionName(contact)
}

function contactFactionFilterId(contact: ShipContact) {
  return factionFilterIdForName(contactFactionName(contact))
}

function applyContactFactionAssignment(contact: ShipContact, faction?: string): ShipContact {
  const clean = normalizeFactionName(faction)
  return clean ? { ...contact, faction: clean } : contact
}

function createContactFactionOptions(
  contacts: ShipContact[],
  metagameRecords: MetagameRecord[],
  directoryEntities: DirectoryEntity[],
): ContactFactionOption[] {
  const options = new Map<string, ContactFactionOption>()
  const addOption = (name: string, source: string) => {
    const clean = normalizeFactionName(name)
    if (!clean) return
    const key = factionKey(clean)
    if (options.has(key)) return
    options.set(key, { id: factionFilterIdForName(clean), label: clean, source })
  }

  addOption('Local player', 'Ownship')
  relayNetworks.forEach((name) => addOption(name, 'Comms network'))
  addOption('Independent Civilian Traffic', 'Default faction')
  metagameRecords
    .filter((record) => record.kind === 'Faction')
    .forEach((record) => addOption(record.name, `Metagame / ${record.visibility}`))
  directoryEntities
    .filter((entity) => entity.kind === 'Organization' || entity.kind === 'Faction')
    .forEach((entity) => addOption(entity.name, `Directory / ${entity.kind}`))
  contacts.forEach((contact) => addOption(contactFactionName(contact), 'Contact file'))

  return [
    { id: unassignedFactionFilterId, label: 'Unassigned / Unknown', source: 'No faction tag' },
    ...Array.from(options.values()).sort((left, right) => left.label.localeCompare(right.label)),
  ]
}

function formatByteSize(value: number) {
  if (!Number.isFinite(value) || value <= 0) return '0 KB'
  if (value >= 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`
  return `${Math.max(1, Math.round(value / 1024)).toLocaleString()} KB`
}

function dataUrlByteSize(dataUrl: string) {
  const base64 = dataUrl.split(',')[1] ?? ''
  return Math.round((base64.length * 3) / 4)
}

function clampNumber(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min
  return Math.max(min, Math.min(max, value))
}

function readFileAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(reader.error ?? new Error('Image file could not be read.'))
    reader.readAsDataURL(file)
  })
}

function loadImageElement(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Image file could not be decoded.'))
    image.src = src
  })
}

async function prepareContactImageAttachment(file: File, contact: ShipContact): Promise<ContactImageAttachment> {
  const sourceUrl = await readFileAsDataUrl(file)
  const image = await loadImageElement(sourceUrl)
  const maxEdge = 1600
  const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth || image.width, image.naturalHeight || image.height))
  const width = Math.max(1, Math.round((image.naturalWidth || image.width) * scale))
  const height = Math.max(1, Math.round((image.naturalHeight || image.height) * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Image compressor is unavailable in this browser.')
  context.drawImage(image, 0, 0, width, height)
  const dataUrl = canvas.toDataURL('image/jpeg', 0.84)
  return {
    id: `contact-image-${Date.now()}-${Math.round(Math.random() * 100000)}`,
    contactId: contact.id,
    contactName: contactFileTitle(contact),
    fileName: file.name || 'screenshot.jpg',
    caption: '',
    dataUrl,
    width,
    height,
    byteSize: dataUrlByteSize(dataUrl),
    createdAt: Date.now(),
  }
}

function formatCredits(value: number) {
  const sign = value < 0 ? '-' : ''
  return `${sign}${Math.abs(Math.round(value)).toLocaleString()} cr`
}

function clampPercent(value?: number) {
  if (!Number.isFinite(value)) return null
  return Math.max(0, Math.min(100, Number(value)))
}

function telemetryPercent(value?: number, fallback = 0) {
  return clampPercent(value) ?? fallback
}

function coerceTelemetryNumber(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return undefined
}

function coerceTelemetryBoolean(value: unknown) {
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase()
    if (['true', 'yes', '1', 'on'].includes(normalized)) return true
    if (['false', 'no', '0', 'off'].includes(normalized)) return false
  }
  return undefined
}

function normalizeTelemetryPacket(payload: Record<string, unknown>): TelemetryPacket {
  const normalized = { ...payload } as TelemetryPacket
  const numberKeys = [
    'version',
    'sequence',
    'x',
    'y',
    'z',
    'velocityX',
    'velocityY',
    'velocityZ',
    'angularVelocityX',
    'angularVelocityY',
    'angularVelocityZ',
    'speed',
    'mass',
    'naturalGravity',
    'surfaceAltitude',
    'seaLevelAltitude',
    'verticalSpeed',
    'horizontalSpeed',
    'gravityX',
    'gravityY',
    'gravityZ',
    'forwardX',
    'forwardY',
    'forwardZ',
    'upX',
    'upY',
    'upZ',
    'planetCenterX',
    'planetCenterY',
    'planetCenterZ',
    'terrainScanRange',
    'terrainScanWidth',
    'terrainScanRows',
    'terrainScanColumns',
    'batteryPercent',
    'hydrogenPercent',
    'oxygenPercent',
    'jumpPercent',
    'reactorPercent',
    'thrustPercent',
    'cargoPercent',
    'cargoCurrentVolume',
    'cargoMaxVolume',
    'terminalBlockCount',
    'functionalBlockCount',
    'nonFunctionalBlockCount',
    'notWorkingBlockCount',
    'batteryCount',
    'gasTankCount',
    'hydrogenTankCount',
    'oxygenTankCount',
    'jumpDriveCount',
    'reactorCount',
    'inventoryCount',
    'thrusterCount',
    'gyroCount',
    'connectorCount',
    'connectedConnectorCount',
    'landingGearCount',
    'lockedLandingGearCount',
    'airVentCount',
    'pressurizedVentCount',
    'antennaCount',
    'weaponCount',
    'toolCount',
    'instructionCount',
  ]

  numberKeys.forEach((key) => {
    const value = coerceTelemetryNumber((payload as Record<string, unknown>)[key])
    if (value === undefined) delete (normalized as Record<string, unknown>)[key]
    else (normalized as Record<string, unknown>)[key] = value
  })

  const numberAliases: Array<[string, keyof TelemetryPacket]> = [
    ['vx', 'velocityX'],
    ['vy', 'velocityY'],
    ['vz', 'velocityZ'],
    ['avx', 'angularVelocityX'],
    ['avy', 'angularVelocityY'],
    ['avz', 'angularVelocityZ'],
  ]

  numberAliases.forEach(([alias, key]) => {
    if ((normalized as Record<string, unknown>)[key] !== undefined) return
    const value = coerceTelemetryNumber((payload as Record<string, unknown>)[alias])
    if (value !== undefined) (normalized as Record<string, unknown>)[key] = value
  })

  const dampeners = coerceTelemetryBoolean(payload.dampeners)
  const underControl = coerceTelemetryBoolean(payload.underControl)
  if (dampeners !== undefined) normalized.dampeners = dampeners
  if (underControl !== undefined) normalized.underControl = underControl

  if (Array.isArray(payload.terrainScan)) {
    normalized.terrainScan = payload.terrainScan.flatMap((rawSample) => {
      if (!rawSample || typeof rawSample !== 'object') return []
      const sample = rawSample as Record<string, unknown>
      const row = coerceTelemetryNumber(sample.row)
      const column = coerceTelemetryNumber(sample.column)
      const ahead = coerceTelemetryNumber(sample.ahead)
      const lateral = coerceTelemetryNumber(sample.lateral)
      const clearance = coerceTelemetryNumber(sample.clearance)
      const surfaceDelta = coerceTelemetryNumber(sample.surfaceDelta)
      if ([row, column, ahead, lateral, clearance].some((value) => value === undefined)) return []
      return [{
        row: Number(row),
        column: Number(column),
        ahead: Number(ahead),
        lateral: Number(lateral),
        clearance: Number(clearance),
        surfaceDelta: surfaceDelta === undefined ? 0 : Number(surfaceDelta),
      }]
    })
  }

  return normalized
}

function parseTelemetryPacket(raw: string): TelemetryPacket {
  const parsed = JSON.parse(raw) as unknown
  if (!parsed || typeof parsed !== 'object') throw new Error('Telemetry packet must be a JSON object.')
  return normalizeTelemetryPacket(parsed as Record<string, unknown>)
}

function hasTelemetryCoordinate(packet: TelemetryPacket) {
  return Number.isFinite(packet.x) && Number.isFinite(packet.y) && Number.isFinite(packet.z)
}

function coordinateFromTelemetry(packet: TelemetryPacket): ShipCoordinate | null {
  if (!hasTelemetryCoordinate(packet)) return null
  return { x: Number(packet.x), y: Number(packet.y), z: Number(packet.z) }
}

function createTelemetrySample(packet: TelemetryPacket, importedBy: TelemetrySample['importedBy']): TelemetrySample {
  return {
    ...playerTrailPacket(packet),
    id: packet.packetId || `telemetry-${Date.now()}-${Math.round(Math.random() * 10000)}`,
    receivedAt: Date.now(),
    importedBy,
  }
}

function telemetryPacketIdentity(packet: TelemetryPacket) {
  if (packet.packetId) return packet.packetId
  if (packet.sequence !== undefined && packet.stamp) return `${packet.sequence}-${packet.stamp}`
  if (packet.stamp && hasTelemetryCoordinate(packet)) return `${packet.ship || packet.grid || 'ship'}-${packet.stamp}-${packet.x}-${packet.y}-${packet.z}`
  return ''
}

function formatMetersPerSecond(value?: number) {
  return Number.isFinite(value) ? `${Number(value).toFixed(1)} m/s` : 'No speed'
}

function formatMetersPerSecondValue(value: number | null | undefined, missing = 'No packet') {
  return Number.isFinite(value) ? `${Number(value).toFixed(1)} m/s` : missing
}

function formatMass(value?: number) {
  return Number.isFinite(value) ? `${Math.round(Number(value)).toLocaleString()} kg` : 'No mass'
}

function formatVector3(x?: number, y?: number, z?: number, unit = '') {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return 'No vector'
  return `${Number(x).toFixed(1)}:${Number(y).toFixed(1)}:${Number(z).toFixed(1)}${unit ? ` ${unit}` : ''}`
}

function formatVelocityVector(vector: ShipVelocityVector | null) {
  return vector ? formatVector3(vector.x, vector.y, vector.z, 'm/s') : 'No vector'
}

function formatDegrees(value: number | null | undefined) {
  return Number.isFinite(value) ? `${Number(value).toFixed(1)} deg` : 'No bearing'
}

function formatRangeRate(value: number | null | undefined) {
  if (!Number.isFinite(value)) return 'No packet'
  const rate = Number(value)
  if (Math.abs(rate) < 0.05) return 'Range steady'
  return rate < 0 ? `Closing ${Math.abs(rate).toFixed(1)} m/s` : `Opening ${rate.toFixed(1)} m/s`
}

function velocityMagnitude(vector: ShipVelocityVector) {
  return Math.hypot(vector.x, vector.y, vector.z)
}

function subtractVelocity(left: ShipVelocityVector, right: ShipVelocityVector): ShipVelocityVector {
  return {
    x: left.x - right.x,
    y: left.y - right.y,
    z: left.z - right.z,
  }
}

function dotVelocity(left: ShipVelocityVector, right: ShipVelocityVector) {
  return left.x * right.x + left.y * right.y + left.z * right.z
}

function normalizeTelemetryVector(vector: ShipVelocityVector | null) {
  if (!vector) return null
  const magnitude = velocityMagnitude(vector)
  if (!Number.isFinite(magnitude) || magnitude < 0.0001) return null
  return { x: vector.x / magnitude, y: vector.y / magnitude, z: vector.z / magnitude }
}

function telemetryVectorFromKeys(
  packet: TelemetryPacket | null,
  xKey: keyof TelemetryPacket,
  yKey: keyof TelemetryPacket,
  zKey: keyof TelemetryPacket,
) {
  if (!packet) return null
  const x = coerceTelemetryNumber(packet[xKey])
  const y = coerceTelemetryNumber(packet[yKey])
  const z = coerceTelemetryNumber(packet[zKey])
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null
  return { x: Number(x), y: Number(y), z: Number(z) }
}

function crossVelocity(left: ShipVelocityVector, right: ShipVelocityVector): ShipVelocityVector {
  return {
    x: left.y * right.z - left.z * right.y,
    y: left.z * right.x - left.x * right.z,
    z: left.x * right.y - left.y * right.x,
  }
}

function scaleVelocity(vector: ShipVelocityVector, scalar: number): ShipVelocityVector {
  return { x: vector.x * scalar, y: vector.y * scalar, z: vector.z * scalar }
}

function formatAltitude(value: number | null | undefined) {
  if (!Number.isFinite(value)) return 'NO LOCK'
  const altitude = Number(value)
  if (Math.abs(altitude) >= 10000) return `${(altitude / 1000).toFixed(1)} km`
  return `${Math.round(altitude).toLocaleString()} m`
}

function formatSignedSpeed(value: number | null | undefined) {
  if (!Number.isFinite(value)) return 'NO VECTOR'
  const speed = Number(value)
  const sign = speed > 0.05 ? '+' : ''
  return `${sign}${speed.toFixed(1)} m/s`
}

function headingLabel(value: number | null) {
  if (!Number.isFinite(value)) return '---'
  const heading = ((Number(value) % 360) + 360) % 360
  const cardinal = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(heading / 45) % 8]
  return `${Math.round(heading).toString().padStart(3, '0')} / ${cardinal}`
}

function flightDirectorReading(packet: TelemetryPacket | null, currentPosition: ShipCoordinate, bodies: ShipContact[]) {
  const gravity = telemetryVectorFromKeys(packet, 'gravityX', 'gravityY', 'gravityZ')
  const forward = normalizeTelemetryVector(telemetryVectorFromKeys(packet, 'forwardX', 'forwardY', 'forwardZ'))
  const shipUp = normalizeTelemetryVector(telemetryVectorFromKeys(packet, 'upX', 'upY', 'upZ'))
  const velocity = packet ? velocityVectorFromFields(packet) : null
  const gravityMagnitude = gravity ? velocityMagnitude(gravity) : 0
  const radialUp = gravityMagnitude > 0.01 && gravity
    ? scaleVelocity(gravity, -1 / gravityMagnitude)
    : null
  const verticalSpeed = Number.isFinite(packet?.verticalSpeed)
    ? Number(packet?.verticalSpeed)
    : radialUp && velocity ? dotVelocity(velocity, radialUp) : null
  const horizontalSpeed = Number.isFinite(packet?.horizontalSpeed)
    ? Number(packet?.horizontalSpeed)
    : velocity && verticalSpeed !== null
      ? Math.sqrt(Math.max(0, velocityMagnitude(velocity) ** 2 - verticalSpeed ** 2))
      : null

  let pitchDegrees: number | null = null
  let rollDegrees: number | null = null
  let headingDegrees: number | null = null
  if (radialUp && forward) {
    pitchDegrees = Math.asin(clampNumber(dotVelocity(forward, radialUp), -1, 1)) * 180 / Math.PI
    const levelUp = normalizeTelemetryVector(subtractVelocity(radialUp, scaleVelocity(forward, dotVelocity(radialUp, forward))))
    const projectedShipUp = shipUp
      ? normalizeTelemetryVector(subtractVelocity(shipUp, scaleVelocity(forward, dotVelocity(shipUp, forward))))
      : null
    if (levelUp && projectedShipUp) {
      rollDegrees = Math.atan2(
        dotVelocity(crossVelocity(levelUp, projectedShipUp), forward),
        clampNumber(dotVelocity(levelUp, projectedShipUp), -1, 1),
      ) * 180 / Math.PI
    }

    const projectedForward = normalizeTelemetryVector(subtractVelocity(forward, scaleVelocity(radialUp, dotVelocity(forward, radialUp))))
    const worldNorth = Math.abs(radialUp.y) < 0.96 ? { x: 0, y: 1, z: 0 } : { x: 0, y: 0, z: -1 }
    const localNorth = normalizeTelemetryVector(subtractVelocity(worldNorth, scaleVelocity(radialUp, dotVelocity(worldNorth, radialUp))))
    if (projectedForward && localNorth) {
      const localEast = normalizeTelemetryVector(crossVelocity(localNorth, radialUp))
      if (localEast) {
        headingDegrees = (Math.atan2(dotVelocity(projectedForward, localEast), dotVelocity(projectedForward, localNorth)) * 180 / Math.PI + 360) % 360
      }
    }
  }

  const planetCenter = telemetryVectorFromKeys(packet, 'planetCenterX', 'planetCenterY', 'planetCenterZ')
  const referenceCoordinate = planetCenter ?? currentPosition
  const body = nearestBodyForCoordinate(referenceCoordinate, bodies)
  const surfaceAltitude = Number.isFinite(packet?.surfaceAltitude) ? Number(packet?.surfaceAltitude) : null
  const seaLevelAltitude = Number.isFinite(packet?.seaLevelAltitude) ? Number(packet?.seaLevelAltitude) : null
  const descentRate = verticalSpeed === null ? null : Math.max(0, -verticalSpeed)
  const timeToSurfaceSeconds = surfaceAltitude !== null && descentRate !== null && descentRate > 0.1
    ? surfaceAltitude / descentRate
    : null
  const descentAngle = descentRate !== null && horizontalSpeed !== null
    ? Math.atan2(descentRate, Math.max(0.01, horizontalSpeed)) * 180 / Math.PI
    : null

  let state: 'offline' | 'nominal' | 'caution' | 'critical' = surfaceAltitude === null || !radialUp ? 'offline' : 'nominal'
  let status = state === 'offline' ? 'NO PLANET LOCK' : verticalSpeed !== null && verticalSpeed > 1 ? 'ASCENT PROFILE' : 'PLANETARY FLIGHT'
  if (surfaceAltitude !== null && descentRate !== null) {
    if ((surfaceAltitude < 250 && descentRate > 5) || (surfaceAltitude < 1000 && descentRate > 20)) {
      state = 'critical'
      status = 'PULL UP / ARREST DESCENT'
    } else if ((surfaceAltitude < 1000 && descentRate > 8) || (surfaceAltitude < 5000 && descentRate > 25)) {
      state = 'caution'
      status = 'DESCENT RATE HIGH'
    } else if (descentRate > 0.1) {
      status = surfaceAltitude < 5000 ? 'LANDING PROFILE' : 'DESCENT PROFILE'
    }
  }

  return {
    body,
    surfaceAltitude,
    seaLevelAltitude,
    verticalSpeed,
    horizontalSpeed,
    pitchDegrees,
    rollDegrees,
    headingDegrees,
    descentAngle,
    timeToSurfaceSeconds,
    state,
    status,
    gravityG: Number.isFinite(packet?.naturalGravity) ? Number(packet?.naturalGravity) : gravityMagnitude > 0 ? gravityMagnitude / 9.81 : null,
  }
}

function terrainClearanceColor(clearance: number, speed: number) {
  const criticalFloor = 45 + speed * 1.2
  const cautionFloor = 120 + speed * 2.5
  if (clearance <= criticalFloor) return '#ff4f4f'
  if (clearance <= cautionFloor) return '#f6b94d'
  return '#80ffad'
}

function ShipTerrainScan({ packet, surfaceAltitude }: { packet: TelemetryPacket | null; surfaceAltitude: number | null }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const liveSamples = useMemo(() => packet?.terrainScan ?? [], [packet?.terrainScan])
  const hasLiveScan = liveSamples.length >= 5
  const scanStatus = packet?.terrainScanStatus ?? (packet?.terrainScanSource ? 'standby' : 'unavailable')
  const scanRange = Number.isFinite(packet?.terrainScanRange)
    ? Math.max(100, Number(packet?.terrainScanRange))
    : 1600
  const scanWidth = Number.isFinite(packet?.terrainScanWidth)
    ? Math.max(100, Number(packet?.terrainScanWidth))
    : 1000
  const speed = Number.isFinite(packet?.speed) ? Math.max(0, Number(packet?.speed)) : 0
  const samples = useMemo(() => {
    if (hasLiveScan) return liveSamples
    const aheadRows = [0, 200, 450, 800, 1200, 1600]
    const fallbackClearance = surfaceAltitude ?? 0
    return aheadRows.flatMap((ahead, row) => {
      const halfWidth = 50 + ahead * 0.28
      return [-1, -0.5, 0, 0.5, 1].map((lateralFactor, column) => ({
        row,
        column,
        ahead,
        lateral: halfWidth * lateralFactor,
        clearance: fallbackClearance,
        surfaceDelta: 0,
      }))
    })
  }, [hasLiveScan, liveSamples, surfaceAltitude])
  const minimumSample = hasLiveScan
    ? liveSamples.reduce<TerrainScanSample | null>((minimum, sample) => (
      !minimum || sample.clearance < minimum.clearance ? sample : minimum
    ), null)
    : null
  const minimumClearance = minimumSample?.clearance ?? surfaceAltitude
  const peakRise = hasLiveScan ? Math.max(...liveSamples.map((sample) => sample.surfaceDelta)) : null
  const cautionFloor = 120 + speed * 2.5
  const criticalFloor = 45 + speed * 1.2
  const scanState = minimumClearance === null
    ? 'offline'
    : minimumClearance <= criticalFloor
      ? 'critical'
      : minimumClearance <= cautionFloor
        ? 'caution'
        : 'clear'

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return undefined

    const draw = () => {
      const rect = canvas.getBoundingClientRect()
      const width = Math.max(240, Math.round(rect.width || 720))
      const height = Math.max(180, Math.round(rect.height || 250))
      const pixelRatio = Math.min(2, window.devicePixelRatio || 1)
      const targetWidth = Math.round(width * pixelRatio)
      const targetHeight = Math.round(height * pixelRatio)
      if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
        canvas.width = targetWidth
        canvas.height = targetHeight
      }

      const context = canvas.getContext('2d')
      if (!context) return
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
      context.clearRect(0, 0, width, height)
      context.fillStyle = '#010504'
      context.fillRect(0, 0, width, height)

      const plotTop = 34
      const plotBottom = height - 31
      const plotHeight = plotBottom - plotTop
      const centerX = width / 2
      const halfPlotWidth = width * 0.46
      const maxAhead = Math.max(scanRange, ...samples.map((sample) => sample.ahead), 1)
      const halfScanWidth = Math.max(scanWidth / 2, ...samples.map((sample) => Math.abs(sample.lateral)), 1)
      const reliefLimit = Math.max(250, Math.abs(peakRise ?? 0), surfaceAltitude ?? 0)
      const reliefScale = Math.min(0.16, Math.max(0.035, 48 / reliefLimit))
      const project = (sample: TerrainScanSample) => ({
        x: centerX + sample.lateral / halfScanWidth * halfPlotWidth,
        y: plotBottom - sample.ahead / maxAhead * plotHeight - sample.surfaceDelta * reliefScale,
      })

      context.lineWidth = 1
      context.strokeStyle = hasLiveScan ? 'rgba(85, 211, 132, 0.22)' : 'rgba(125, 232, 210, 0.13)'
      for (let row = 0; row <= 5; row += 1) {
        const ratio = row / 5
        const y = plotBottom - ratio * plotHeight
        const halfWidth = 30 + ratio * (halfPlotWidth - 30)
        context.beginPath()
        context.moveTo(centerX - halfWidth, y)
        context.lineTo(centerX + halfWidth, y)
        context.stroke()
      }
      for (const ratio of [-1, -0.5, 0, 0.5, 1]) {
        context.beginPath()
        context.moveTo(centerX + ratio * 30, plotBottom)
        context.lineTo(centerX + ratio * halfPlotWidth, plotTop)
        context.stroke()
      }

      const byRow = new Map<number, TerrainScanSample[]>()
      samples.forEach((sample) => {
        const row = byRow.get(sample.row) ?? []
        row.push(sample)
        byRow.set(sample.row, row)
      })
      const orderedRows = [...byRow.entries()].sort(([left], [right]) => left - right)
      const byColumn = new Map<number, TerrainScanSample[]>()
      samples.forEach((sample) => {
        const column = byColumn.get(sample.column) ?? []
        column.push(sample)
        byColumn.set(sample.column, column)
      })

      context.lineWidth = hasLiveScan ? 1.5 : 1
      orderedRows.forEach(([, rowSamples]) => {
        const ordered = [...rowSamples].sort((left, right) => left.column - right.column)
        for (let index = 1; index < ordered.length; index += 1) {
          const previous = ordered[index - 1]
          const current = ordered[index]
          const from = project(previous)
          const to = project(current)
          context.strokeStyle = hasLiveScan
            ? terrainClearanceColor(Math.min(previous.clearance, current.clearance), speed)
            : 'rgba(125, 232, 210, 0.22)'
          context.beginPath()
          context.moveTo(from.x, from.y)
          context.lineTo(to.x, to.y)
          context.stroke()
        }
      })
      byColumn.forEach((columnSamples) => {
        const ordered = [...columnSamples].sort((left, right) => left.row - right.row)
        for (let index = 1; index < ordered.length; index += 1) {
          const previous = ordered[index - 1]
          const current = ordered[index]
          const from = project(previous)
          const to = project(current)
          context.strokeStyle = hasLiveScan
            ? terrainClearanceColor(Math.min(previous.clearance, current.clearance), speed)
            : 'rgba(125, 232, 210, 0.18)'
          context.beginPath()
          context.moveTo(from.x, from.y)
          context.lineTo(to.x, to.y)
          context.stroke()
        }
      })

      samples.forEach((sample) => {
        const point = project(sample)
        context.fillStyle = hasLiveScan ? terrainClearanceColor(sample.clearance, speed) : '#346a5c'
        context.fillRect(point.x - 2, point.y - 2, 4, 4)
      })

      context.strokeStyle = '#f1e2c6'
      context.lineWidth = 1.5
      context.beginPath()
      context.moveTo(centerX - 22, plotBottom + 5)
      context.lineTo(centerX - 6, plotBottom + 5)
      context.lineTo(centerX, plotBottom - 2)
      context.lineTo(centerX + 6, plotBottom + 5)
      context.lineTo(centerX + 22, plotBottom + 5)
      context.stroke()

      context.font = '10px "IBM Plex Mono", "Share Tech Mono", monospace'
      context.fillStyle = '#7de8d2'
      context.fillText(`0`, 8, plotBottom + 4)
      context.fillText(`${Math.round(maxAhead)} M`, 8, plotTop + 4)
      context.textAlign = 'right'
      context.fillText(hasLiveScan ? 'VOXEL RETURN' : 'AGL FALLBACK', width - 8, 15)
      context.textAlign = 'left'

      if (hasLiveScan) {
        const sweepY = plotTop + ((Date.now() / 35) % Math.max(1, plotHeight))
        context.strokeStyle = 'rgba(128, 255, 173, 0.34)'
        context.beginPath()
        context.moveTo(centerX - halfPlotWidth, sweepY)
        context.lineTo(centerX + halfPlotWidth, sweepY)
        context.stroke()
      }

      context.strokeStyle = 'rgba(125, 232, 210, 0.36)'
      context.strokeRect(0.5, 0.5, width - 1, height - 1)
    }

    draw()
    const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(draw)
    resizeObserver?.observe(canvas)
    return () => resizeObserver?.disconnect()
  }, [hasLiveScan, peakRise, samples, scanRange, scanWidth, speed, surfaceAltitude])

  return (
    <div className={`shipOsTerrainScan shipOsTerrainScan-${scanState}`}>
      <header>
        <div><span>Synthetic FLIR / Terrain Scan</span><strong>{hasLiveScan ? 'FORWARD VOXEL MESH' : 'SINGLE-BEAM AGL'}</strong></div>
        <small>{hasLiveScan
          ? `${liveSamples.length} returns / ${Math.round(scanRange).toLocaleString()} m fan`
          : scanStatus === 'standby-high-altitude'
            ? 'Scan standby above 12 km AGL'
            : packet?.terrainScanSource
              ? `Scan ${scanStatus.replaceAll('-', ' ')}`
              : 'Install the current local telemetry mod for terrain returns'}</small>
      </header>
      <canvas
        ref={canvasRef}
        aria-label={`Forward terrain scan. ${hasLiveScan ? `${liveSamples.length} sampled terrain returns` : 'Surface altitude fallback only'}. Minimum clearance ${formatAltitude(minimumClearance)}.`}
        role="img"
      />
      <dl>
        <div><dt>Minimum Clearance</dt><dd>{formatAltitude(minimumClearance)}</dd></div>
        <div><dt>Peak Rise</dt><dd>{peakRise === null ? 'NO MESH' : formatAltitude(peakRise)}</dd></div>
        <div><dt>Closest Hazard</dt><dd>{minimumSample ? `${Math.round(minimumSample.ahead).toLocaleString()} m ahead` : 'NO RETURN'}</dd></div>
        <div><dt>Clearance State</dt><dd>{scanState.toUpperCase()}</dd></div>
      </dl>
      <p>Sampled elevation display, not thermal imagery. Red and amber returns indicate speed-adjusted terrain clearance; it is advisory and does not command the ship.</p>
    </div>
  )
}

function ShipFlightDirector({
  packet,
  currentPosition,
  bodies,
}: {
  packet: TelemetryPacket | null
  currentPosition: ShipCoordinate
  bodies: ShipContact[]
}) {
  const reading = flightDirectorReading(packet, currentPosition, bodies)
  const terrainMinimum = packet?.terrainScan?.length
    ? Math.min(...packet.terrainScan.map((sample) => sample.clearance))
    : null
  const terrainSpeed = Number.isFinite(packet?.speed) ? Math.max(0, Number(packet?.speed)) : 0
  const terrainCritical = terrainMinimum !== null && terrainMinimum <= 45 + terrainSpeed * 1.2
  const terrainCaution = terrainMinimum !== null && terrainMinimum <= 120 + terrainSpeed * 2.5
  const directorState = terrainCritical ? 'critical' : terrainCaution && reading.state !== 'critical' ? 'caution' : reading.state
  const directorStatus = terrainCritical ? 'TERRAIN / PULL UP' : terrainCaution ? 'TERRAIN AHEAD' : reading.status
  const pitch = reading.pitchDegrees ?? 0
  const roll = reading.rollDegrees ?? 0
  const horizonTransform = `translateY(${clampNumber(pitch, -40, 40) * 2}px) rotate(${-clampNumber(roll, -90, 90)}deg)`
  const timeToSurface = reading.timeToSurfaceSeconds === null
    ? reading.verticalSpeed !== null && reading.verticalSpeed >= 0 ? 'OPENING' : 'NO CLOSURE'
    : reading.timeToSurfaceSeconds < 120
      ? `${Math.max(0, Math.round(reading.timeToSurfaceSeconds))} sec`
      : `${(reading.timeToSurfaceSeconds / 60).toFixed(1)} min`

  return (
    <section className={`shipOsFlightDirector shipOsFlightDirector-${directorState}`} aria-label="Focused subject planetary flight director">
      <header>
        <div>
          <span>{packet?.ship || 'Player'} · Flight Director</span>
          <strong>{directorStatus}</strong>
        </div>
        <small>{reading.surfaceAltitude === null ? 'Awaiting controller elevation telemetry' : `${reading.body.name} gravity reference / ${packet?.source || 'telemetry'}`}</small>
      </header>
      <div className="shipOsFlightDirectorGrid">
        <div className="shipOsArtificialHorizon" role="img" aria-label={`Artificial horizon. Pitch ${formatDegrees(reading.pitchDegrees)}, roll ${formatDegrees(reading.rollDegrees)}, heading ${headingLabel(reading.headingDegrees)}.`}>
          <div className="shipOsHorizonMoving" style={{ transform: horizonTransform }}>
            <div className="shipOsHorizonSky" />
            <div className="shipOsHorizonGround" />
            <div className="shipOsHorizonLine" />
            {[-30, -20, -10, 10, 20, 30].map((mark) => (
              <i key={mark} className="shipOsPitchMark" style={{ top: `calc(50% + ${mark * 2}px)` }}><span>{Math.abs(mark)}</span></i>
            ))}
          </div>
          <div className="shipOsHorizonBankIndex" aria-hidden="true" />
          <div className="shipOsHorizonAircraft" aria-hidden="true"><i /><b /><i /></div>
          <div className="shipOsHorizonReadout shipOsHorizonPitch">PITCH {formatDegrees(reading.pitchDegrees)}</div>
          <div className="shipOsHorizonReadout shipOsHorizonRoll">ROLL {formatDegrees(reading.rollDegrees)}</div>
          <div className="shipOsHorizonHeading">HDG {headingLabel(reading.headingDegrees)}</div>
        </div>
        <dl className="shipOsLandingTelemetry">
          <div className="primary"><dt>Radar Altitude / AGL</dt><dd>{formatAltitude(reading.surfaceAltitude)}</dd></div>
          <div><dt>Sea-Level Altitude</dt><dd>{formatAltitude(reading.seaLevelAltitude)}</dd></div>
          <div><dt>Vertical Speed</dt><dd>{formatSignedSpeed(reading.verticalSpeed)}</dd></div>
          <div><dt>Horizontal Speed</dt><dd>{formatMetersPerSecondValue(reading.horizontalSpeed, 'NO VECTOR')}</dd></div>
          <div><dt>Gravity</dt><dd>{reading.gravityG === null ? 'NO LOCK' : `${reading.gravityG.toFixed(2)} g`}</dd></div>
          <div><dt>Descent Angle</dt><dd>{reading.descentAngle === null ? 'NO DESCENT' : `${reading.descentAngle.toFixed(1)} deg`}</dd></div>
          <div><dt>Time to Terrain</dt><dd>{timeToSurface}</dd></div>
          <div><dt>Dampeners</dt><dd>{formatTelemetryFlag(packet?.dampeners, 'ON', 'OFF')}</dd></div>
        </dl>
      </div>
      <ShipTerrainScan packet={packet} surfaceAltitude={reading.surfaceAltitude} />
      <p>Surface altitude is reported for the selected subject: cockpit elevation for the player in a seat, character position on foot, or grid origin for a tagged grid. Grid altitude is not hull clearance. Time-to-terrain is a straight-line estimate, not an autopilot guarantee.</p>
    </section>
  )
}

function velocityVectorFromFields(fields: {
  velocityX?: unknown
  velocityY?: unknown
  velocityZ?: unknown
  vx?: unknown
  vy?: unknown
  vz?: unknown
}) {
  const x = coerceTelemetryNumber(fields.velocityX ?? fields.vx)
  const y = coerceTelemetryNumber(fields.velocityY ?? fields.vy)
  const z = coerceTelemetryNumber(fields.velocityZ ?? fields.vz)
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null
  return { x: Number(x), y: Number(y), z: Number(z) }
}

function motionVectorForContact(contact: ShipContact): { vector: ShipVelocityVector | null; source: string } {
  const liveVector = velocityVectorFromFields(contact)
  if (liveVector) return { vector: liveVector, source: 'Live vector' }
  if (['body', 'relay', 'gps', 'waypoint', 'custom', 'asteroid', 'station'].includes(contact.kind)) {
    return { vector: { x: 0, y: 0, z: 0 }, source: 'Assumed fixed' }
  }
  return { vector: null, source: 'No motion packet' }
}

function speedForMotion(vector: ShipVelocityVector | null, reportedSpeed?: number) {
  if (Number.isFinite(reportedSpeed)) return Number(reportedSpeed)
  return vector ? velocityMagnitude(vector) : null
}

function bearingFromRelativePosition(contact: ShipCoordinate, currentPosition: ShipCoordinate) {
  const dx = contact.x - currentPosition.x
  const dy = contact.y - currentPosition.y
  const dz = contact.z - currentPosition.z
  const planar = Math.hypot(dx, dz)
  const distance = Math.hypot(dx, dy, dz)
  if (distance < 0.001) return { bearingDegrees: null, elevationDegrees: null, unit: null as ShipVelocityVector | null }
  const bearingDegrees = (Math.atan2(dx, dz) * 180 / Math.PI + 360) % 360
  const elevationDegrees = Math.atan2(dy, planar) * 180 / Math.PI
  return {
    bearingDegrees,
    elevationDegrees,
    unit: { x: dx / distance, y: dy / distance, z: dz / distance },
  }
}

function formatTelemetryFlag(value: boolean | undefined, active: string, inactive: string, missing = 'No packet') {
  if (typeof value !== 'boolean') return missing
  return value ? active : inactive
}

function normalizeBridgePollSeconds(value?: number) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return 5
  return Math.max(2, Math.min(120, Math.round(parsed)))
}



function bridgeTelemetryEndpointFromHealth() { return defaultBridgeEndpoint }

async function fetchJsonWithTimeout(endpoint: string, timeoutMs = 8000) {
  const abortController = new AbortController()
  const timeout = window.setTimeout(() => abortController.abort(), timeoutMs)
  try {
    const response = await fetch(endpoint, {
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
      },
      mode: 'cors',
      signal: abortController.signal,
    })
    if (!response.ok) throw new Error(`Bridge returned HTTP ${response.status}.`)
    return await response.json()
  } finally {
    window.clearTimeout(timeout)
  }
}

function bridgeEndpointCandidates(_endpoint: string, health = false) { return [health ? '/api/status' : defaultBridgeEndpoint] }

function telemetryPacketAge(stamp?: string) {
  if (!stamp) return null
  const packetTime = Date.parse(stamp)
  if (!Number.isFinite(packetTime)) return null
  return Math.max(0, Date.now() - packetTime)
}

function telemetryPacketAgeLabel(stamp?: string) {
  const age = telemetryPacketAge(stamp)
  if (age === null) return 'Unknown'
  const seconds = Math.floor(age / 1000)
  if (seconds < 15) return 'Live'
  if (seconds < 120) return `${seconds}s old`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 120) return `${minutes}m old`
  const hours = Math.floor(minutes / 60)
  if (hours < 48) return `${hours}h old`
  return `${Math.floor(hours / 24)}d old`
}

function bridgePacketStatus(stamp: string | undefined, didImport: boolean) {
  const age = telemetryPacketAge(stamp)
  if (age !== null && age > 30000) return 'Game packet stale — last known position'
  return didImport ? 'Live packet received' : 'Bridge steady, no new packet'
}

function bridgeFetchErrorMessage(error: unknown, _endpoint: string) { return error instanceof Error ? error.message : 'Local telemetry is unavailable. Check the helper on the gaming PC.' }

async function fetchBridgeWithFallback(endpoint: string, health = false) {
  const attempts: string[] = []
  for (const candidate of bridgeEndpointCandidates(endpoint, health)) {
    try {
      return {
        endpoint: candidate,
        payload: await fetchJsonWithTimeout(candidate),
        attempts,
      }
    } catch (error) {
      attempts.push(bridgeFetchErrorMessage(error, candidate))
    }
  }
  throw new Error(attempts.join(' | ') || 'Bridge request failed.')
}

function buildTelemetryAlerts(packet: TelemetryPacket | null, history: TelemetrySample[]) {
  const alerts: { level: 'Watch' | 'Caution' | 'Critical'; label: string; detail: string }[] = []
  if (!packet) return alerts

  const checks = [
    { key: 'hydrogenPercent' as const, label: 'Hydrogen reserve', caution: 35, critical: 18 },
    { key: 'oxygenPercent' as const, label: 'Oxygen reserve', caution: 35, critical: 18 },
    { key: 'batteryPercent' as const, label: 'Battery charge', caution: 28, critical: 12 },
    { key: 'jumpPercent' as const, label: 'Jump charge', caution: 25, critical: 8 },
  ]

  checks.forEach((check) => {
    const value = clampPercent(packet[check.key])
    if (value === null) return
    if (value <= check.critical) alerts.push({ level: 'Critical', label: check.label, detail: `${value.toFixed(1)}% remaining` })
    else if (value <= check.caution) alerts.push({ level: 'Caution', label: check.label, detail: `${value.toFixed(1)}% remaining` })
  })

  const cargoPercent = clampPercent(packet.cargoPercent)
  if (cargoPercent !== null && cargoPercent >= 92) alerts.push({ level: 'Caution', label: 'Cargo capacity', detail: `${cargoPercent.toFixed(1)}% full` })
  if (Number.isFinite(packet.speed) && Number(packet.speed) > 95) alerts.push({ level: 'Watch', label: 'Velocity envelope', detail: `${Number(packet.speed).toFixed(1)} m/s` })
  if (Number.isFinite(packet.nonFunctionalBlockCount) && Number(packet.nonFunctionalBlockCount) > 0) {
    alerts.push({ level: 'Critical', label: 'Block damage', detail: blockDamageReport(packet).detail })
  }
  if (Number.isFinite(packet.notWorkingBlockCount) && Number(packet.notWorkingBlockCount) > 0) {
    alerts.push({ level: 'Caution', label: 'Offline systems', detail: `${Number(packet.notWorkingBlockCount).toLocaleString()} blocks not working` })
  }
  if (Number.isFinite(packet.naturalGravity) && Number(packet.naturalGravity) > 0.4 && Number.isFinite(packet.speed) && Number(packet.speed) > 80) {
    alerts.push({ level: 'Watch', label: 'Gravity maneuver', detail: `${Number(packet.naturalGravity).toFixed(2)} g at ${Number(packet.speed).toFixed(1)} m/s` })
  }
  if (history.length >= 2) {
    const latest = coordinateFromTelemetry(history[0])
    const prior = coordinateFromTelemetry(history[1])
    if (latest && prior && distanceMeters(latest, prior) > 250000) {
      alerts.push({ level: 'Watch', label: 'Position jump', detail: `${formatKm(distanceMeters(latest, prior))} since last packet` })
    }
  }

  return alerts
}

function telemetryPathDistance(history: TelemetrySample[]) {
  const coordinates = history.map(coordinateFromTelemetry).filter(Boolean) as ShipCoordinate[]
  return coordinates.slice(1).reduce((total, coordinate, index) => total + distanceMeters(coordinates[index], coordinate), 0)
}

function formatDurationFromSeconds(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return 'No estimate'
  const minutes = Math.ceil(seconds / 60)
  if (minutes < 90) return `${minutes.toLocaleString()} min`
  const hours = minutes / 60
  return `${hours.toLocaleString(undefined, { maximumFractionDigits: hours >= 10 ? 0 : 1 })} hr`
}

function nearestBodyForCoordinate(coordinate: ShipCoordinate, bodies: ShipContact[] = starSystemBodies) {
  return bodies
    .map((body) => ({ body, distance: distanceMeters(coordinate, body) }))
    .sort((left, right) => left.distance - right.distance)[0]?.body ?? bodies[0] ?? starSystemBodies[0]
}

function locationRecordFromContact(contact: ShipContact, bodies: ShipContact[] = starSystemBodies): LocationRecord {
  const nearestBody = contact.kind === 'body' ? contact : nearestBodyForCoordinate(contact, bodies)
  const isBody = contact.kind === 'body'
  return {
    id: `loc-${contact.id}`,
    contactId: contact.id,
    name: contact.name,
    body: nearestBody.name,
    className: contact.className,
    knowledgeState: isBody ? 'SURVEYED' : contact.kind === 'signal' || contact.kind === 'radar' ? 'DETECTED' : 'OBSERVED',
    confidence: contact.kind === 'signal' || contact.kind === 'radar' ? 'PROBABLE' : 'CONFIRMED',
    x: contact.x,
    y: contact.y,
    z: contact.z,
    altitude: isBody ? 'Planetary datum' : 'Unmeasured',
    gravity: isBody ? 'Gravity well cataloged' : 'Unknown',
    atmosphere: isBody ? 'Planetary profile pending detail' : 'Unknown',
    landingSuitability: contact.kind === 'station' ? 'Docking/approach record exists' : isBody ? 'Requires local LZ record' : 'Not assessed',
    approachNotes: contact.notes,
    hazards: contact.status,
    previousVisits: [],
    knownRoutes: [],
    pilotAnnotations: '',
    whyHere: contact.kind === 'asteroid' ? 'Sensor return / resource candidate.' : contact.notes || 'Imported contact requiring operational context.',
    relatedJobIds: [],
    relatedEntityIds: [],
    updatedAt: Date.now(),
  }
}

function linkedLocationIdsForJob(job: JobRecord, locations: LocationRecord[]) {
  const haystack = `${job.title} ${job.client} ${job.route} ${job.destination} ${job.notes}`.toLowerCase()
  return locations
    .filter((location) => haystack.includes(location.name.toLowerCase()) || haystack.includes(location.body.toLowerCase()))
    .map((location) => location.id)
}

function linkedEntityIdsForJob(job: JobRecord, entities: DirectoryEntity[]) {
  const haystack = `${job.title} ${job.client} ${job.route} ${job.destination} ${job.notes}`.toLowerCase()
  return entities
    .filter((entity) => haystack.includes(entity.name.toLowerCase()) || haystack.includes(entity.role.toLowerCase()))
    .map((entity) => entity.id)
}

function createDefaultNavigationPlan(): NavigationPlanDraft { return { destinationId: '', cruiseSpeed: '100', fuelReserve: '30', notes: '' } }

function createDefaultBridgeConfig(): BridgeConfig {
  return {
    endpoint: defaultBridgeEndpoint,
    status: 'Connecting to local telemetry',
    autoPoll: true,
    pollSeconds: 5,
    consecutiveFailures: 0,
  }
}

function contactMatchIndex(contact: ShipContact, text: string) {
  const normalized = text.trim().toLowerCase()
  if (!normalized) return Number.POSITIVE_INFINITY
  const name = contact.name.toLowerCase()
  const className = contact.className.toLowerCase()
  const nameIndex = normalized.indexOf(name)
  if (nameIndex >= 0) return nameIndex
  const classIndex = normalized.indexOf(className)
  if (classIndex >= 0) return classIndex + 500
  if (name.includes(normalized)) return 0
  return Number.POSITIVE_INFINITY
}

function findBestContactInText(contacts: ShipContact[], text: string) {
  return contacts
    .map((contact, order) => ({ contact, score: contactMatchIndex(contact, text), order }))
    .filter((item) => Number.isFinite(item.score))
    .sort((left, right) => left.score - right.score || left.order - right.order)[0]?.contact ?? null
}

function findJobDestinationContact(contacts: ShipContact[], job: JobRecord) {
  return contacts.find(contact => contact.id === job.destinationContactId)
    ?? findBestContactInText(contacts, job.destination)
    ?? findBestContactInText(contacts, job.route)
}

function findJobOriginContact(contacts: ShipContact[], job: JobRecord) {
  const routeStart = job.route.split(/\s*(?:->|=>|→)\s*/)[0] ?? job.route
  return findBestContactInText(contacts, routeStart)
}

function flightRouteColor(job: JobRecord, index: number) {
  if (/medical|patient|critical/i.test(`${job.title} ${job.client} ${job.notes}`)) return '#ffbf6e'
  if (/passenger|manifest|boarding/i.test(`${job.title} ${job.client} ${job.notes}`)) return '#7de8d2'
  if (job.status === 'Prospect') return '#8fb4ff'
  if (job.status === 'In Transit') return '#75d69d'
  return ['#f6b94d', '#d68ebd', '#63d7ff'][index % 3]
}

function uniqueRoutePoints(points: FlightRoutePoint[]) {
  return points.filter((point, index) => {
    const previous = points[index - 1]
    if (!previous) return true
    return previous.label !== point.label || distanceMeters(previous.coordinate, point.coordinate) > 100
  })
}

function routePointDistance(points: FlightRoutePoint[]) {
  return points.slice(1).reduce((total, point, index) => total + distanceMeters(points[index].coordinate, point.coordinate), 0)
}

function buildFlightRoutePlan(
  job: JobRecord,
  contacts: ShipContact[],
  currentPosition: ShipCoordinate,
  cruiseSpeed: number,
  passengerCount: number,
  index: number,
): FlightRoutePlan | null {
  const destination = findJobDestinationContact(contacts, job)
  if (!destination) return null
  const origin = findJobOriginContact(contacts, job)
  const routeMentionsShip = /\b(dsv\s+intrepid|intrepid|ship)\b/i.test(job.route)
  const rawPoints: FlightRoutePoint[] = []
  if (origin && origin.id !== destination.id) {
    rawPoints.push({ label: origin.name, coordinate: origin, contact: origin })
  }
  if (routeMentionsShip || !origin) {
    rawPoints.push({ label: shipName, coordinate: currentPosition })
  }
  rawPoints.push({ label: destination.name, coordinate: destination, contact: destination })
  const points = uniqueRoutePoints(rawPoints)
  if (points.length < 2) return null
  const distance = routePointDistance(points)
  return {
    id: job.id,
    label: job.title,
    status: job.status,
    color: flightRouteColor(job, index),
    points,
    pointLabels: points.map((point) => point.label),
    destinationName: destination.name,
    distanceMeters: distance,
    eta: formatDurationFromSeconds(distance / cruiseSpeed),
    passengerCount,
  }
}

function parseBridgePacket(payload: unknown): TelemetryPacket {
  if (Array.isArray(payload)) {
    const latest = [...payload].reverse().find((item) => item && typeof item === 'object')
    if (!latest) throw new Error('Bridge returned an empty telemetry list.')
    return normalizeTelemetryPacket(latest as Record<string, unknown>)
  }
  if (!payload || typeof payload !== 'object') throw new Error('Bridge response must be a telemetry object or list.')
  const bridgePayload = payload as Record<string, unknown>
  if (bridgePayload.packet && typeof bridgePayload.packet === 'object') return normalizeTelemetryPacket(bridgePayload.packet as Record<string, unknown>)
  if (bridgePayload.latest && typeof bridgePayload.latest === 'object') return normalizeTelemetryPacket(bridgePayload.latest as Record<string, unknown>)
  return normalizeTelemetryPacket(bridgePayload)
}

function blueprintBlockCategory(type: string): BlueprintBlockCategory {
  const normalized = type.toLowerCase()
  if (normalized.includes('thrust') || normalized.includes('engine')) return 'propulsion'
  if (normalized.includes('battery') || normalized.includes('reactor') || normalized.includes('solar') || normalized.includes('hydrogenengine')) return 'power'
  if (normalized.includes('cargo') || normalized.includes('container') || normalized.includes('connector') || normalized.includes('collector')) return 'cargo'
  if (normalized.includes('cockpit') || normalized.includes('flightseat') || normalized.includes('remotecontrol') || normalized.includes('programmable') || normalized.includes('button')) return 'control'
  if (normalized.includes('turret') || normalized.includes('gun') || normalized.includes('launcher') || normalized.includes('missile')) return 'weapon'
  if (normalized.includes('oxygen') || normalized.includes('hydrogen') || normalized.includes('vent') || normalized.includes('medical') || normalized.includes('survival')) return 'life'
  if (normalized.includes('bed') || normalized.includes('kitchen') || normalized.includes('locker') || normalized.includes('shower') || normalized.includes('desk') || normalized.includes('viewport')) return 'interior'
  if (normalized.includes('armor') || normalized.includes('slope') || normalized.includes('corner') || normalized.includes('truss')) return 'armor'
  return 'utility'
}

function blueprintBlockShape(type: string): BlueprintBlockShape {
  const normalized = type.toLowerCase()
  if (normalized.includes('truss') || normalized.includes('catwalk')) return 'truss'
  if (normalized.includes('slope') || normalized.includes('ramp')) return 'slope'
  if (normalized.includes('corner')) return 'corner'
  if (normalized.includes('window') || normalized.includes('viewport') || normalized.includes('door') || normalized.includes('light') || normalized.includes('panel') || normalized.includes('locker') || normalized.includes('bed') || normalized.includes('desk')) return 'thin'
  return 'cube'
}

function blueprintBlockFootprint(type: string): BlueprintBlockFootprint {
  const normalized = type.toLowerCase()
  if (normalized.includes('largeblockprototechthruster') || normalized.includes('prototechthruster')) return { sizeX: 3, sizeY: 3, sizeZ: 2 }
  if (normalized.includes('largeblocklargeflatatmosphericthrust') || normalized.includes('largeflatatmosphericthrust')) return { sizeX: 3, sizeY: 1, sizeZ: 3 }
  return { sizeX: 1, sizeY: 1, sizeZ: 1 }
}

function sanitizeFootprintSize(value: unknown, fallback: number) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : fallback
}

function blueprintFootprintForBlock(block: BlueprintModelBlock): BlueprintBlockFootprint {
  const fallback = blueprintBlockFootprint(block.subtype)
  return {
    sizeX: sanitizeFootprintSize(block.sizeX, fallback.sizeX),
    sizeY: sanitizeFootprintSize(block.sizeY, fallback.sizeY),
    sizeZ: sanitizeFootprintSize(block.sizeZ, fallback.sizeZ),
  }
}

function blueprintCategoryColor(category: BlueprintBlockCategory) {
  const colors: Record<BlueprintBlockCategory, string> = {
    armor: '#88949a',
    propulsion: '#f6b94d',
    power: '#ffe06f',
    cargo: '#7db7e8',
    control: '#7de8d2',
    weapon: '#ff6b61',
    life: '#8fe07a',
    utility: '#c9b89e',
    interior: '#b79df2',
  }
  return colors[category]
}

function orientationForBlock(element: Element) {
  const orientation = element.querySelector('BlockOrientation')
  return {
    forward: orientation?.getAttribute('Forward') || 'Forward',
    up: orientation?.getAttribute('Up') || 'Up',
  }
}

function elementPosition(element: Element): ShipCoordinate | null {
  const min = element.querySelector('Min')
  if (!min) return null
  const x = Number(min.getAttribute('x'))
  const y = Number(min.getAttribute('y'))
  const z = Number(min.getAttribute('z'))
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null
  return { x, y, z }
}

function boundsForBlocks(blocks: BlueprintModelBlock[], includeFootprints = false): BlueprintBounds {
  return blocks.reduce<BlueprintBounds>((bounds, block) => {
    const footprint = includeFootprints ? blueprintFootprintForBlock(block) : { sizeX: 1, sizeY: 1, sizeZ: 1 }
    const halfX = (footprint.sizeX - 1) / 2
    const halfY = (footprint.sizeY - 1) / 2
    const halfZ = (footprint.sizeZ - 1) / 2
    return {
      minX: Math.min(bounds.minX, block.x - halfX),
      maxX: Math.max(bounds.maxX, block.x + halfX),
      minY: Math.min(bounds.minY, block.y - halfY),
      maxY: Math.max(bounds.maxY, block.y + halfY),
      minZ: Math.min(bounds.minZ, block.z - halfZ),
      maxZ: Math.max(bounds.maxZ, block.z + halfZ),
    }
  }, {
    minX: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
    minZ: Number.POSITIVE_INFINITY,
    maxZ: Number.NEGATIVE_INFINITY,
  })
}

function normalizeBounds(bounds: BlueprintBounds): BlueprintBounds {
  if (!Number.isFinite(bounds.minX)) {
    return { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 }
  }
  return bounds
}

function parseBlueprintSnapshot(text: string, fileName: string): BlueprintSnapshot {
  const normalizedText = text.includes('xmlns:xsi') ? text : text.replace(/xsi:/g, 'xsi_')
  const parser = new DOMParser()
  const document = parser.parseFromString(normalizedText, 'text/xml')
  if (document.querySelector('parsererror')) throw new Error('Blueprint XML could not be parsed.')

  const elements = Array.from(document.getElementsByTagName('*'))
  const gridElements = elements.filter((element) => /CubeGrid$/i.test(element.tagName))
  const blockElements = elements.filter((element) => element.parentElement && /CubeBlocks$/i.test(element.parentElement.tagName))
  const readText = (selector: string) => document.querySelector(selector)?.textContent?.trim() || ''
  const typeForBlock = (element: Element) => [
    element.getAttribute('xsi:type'),
    element.getAttribute('xsi_type'),
    element.getAttribute('type'),
    element.getAttribute('Type'),
    element.querySelector('SubtypeName')?.textContent,
    element.tagName,
  ].filter(Boolean).join(' ').toLowerCase()

  const blockTypes = blockElements.map(typeForBlock)
  const countMatching = (...patterns: string[]) => blockTypes.filter((type) => patterns.some((pattern) => type.includes(pattern))).length
  const allModelBlocks = blockElements.map((element, index) => {
    const position = elementPosition(element) ?? { x: 0, y: 0, z: 0 }
    const subtype = element.querySelector('SubtypeName')?.textContent?.trim() || typeForBlock(element) || `Block ${index + 1}`
    const blockType = `${typeForBlock(element)} ${subtype}`
    const orientation = orientationForBlock(element)
    const footprint = blueprintBlockFootprint(blockType)
    return {
      x: position.x,
      y: position.y,
      z: position.z,
      category: blueprintBlockCategory(blockType),
      shape: blueprintBlockShape(blockType),
      subtype,
      ...orientation,
      ...footprint,
    }
  })
  const stride = Math.max(1, Math.ceil(allModelBlocks.length / blueprintModelBlockLimit))
  const modelBlocks = allModelBlocks.filter((_, index) => index % stride === 0).slice(0, blueprintModelBlockLimit)
  const bounds = normalizeBounds(boundsForBlocks(allModelBlocks))
  const gridNames = gridElements
    .map((grid) => grid.querySelector('DisplayName')?.textContent?.trim() || '')
    .filter(Boolean)
  const displayNames = Array.from(document.querySelectorAll('DisplayName'))
    .map((element) => element.textContent?.trim() || '')
    .filter(Boolean)
  const cleanName = [...gridNames, ...displayNames].find((name) => !/[\uE000-\uF8FF]/u.test(name))
  const displayName = cleanName || readText('EntityId') || fileName.replace(/\.(sbc|xml)$/i, '')
  const largestGrid = gridNames.find((name) => !/[\uE000-\uF8FF]/u.test(name))
    || gridElements.map((grid) => grid.querySelector('EntityId')?.textContent?.trim()).find(Boolean)
    || displayName

  return {
    id: `blueprint-${Date.now()}-${Math.round(Math.random() * 10000)}`,
    fileName,
    name: displayName,
    importedAt: Date.now(),
    rawSize: text.length,
    gridCount: Math.max(1, gridElements.length),
    blockCount: blockElements.length,
    largestGrid,
    cockpitCount: countMatching('cockpit', 'flightseat', 'remotecontrol'),
    thrusterCount: countMatching('thrust'),
    gyroCount: countMatching('gyro'),
    cargoCount: countMatching('cargo', 'container'),
    batteryCount: countMatching('battery'),
    reactorCount: countMatching('reactor'),
    jumpDriveCount: countMatching('jumpdrive'),
    connectorCount: countMatching('connector'),
    renderedBlockCount: modelBlocks.length,
    bounds,
    modelBlocks,
    notes: blockElements.length ? 'Parsed from Space Engineers blueprint XML.' : 'Parsed XML but no CubeBlocks section was detected.',
  }
}


function generatedPortraitStyle(portrait: GeneratedPortrait): CSSProperties {
  return {
    '--portrait-skin': portrait.skinTone,
    '--portrait-hair': portrait.hairColor,
    '--portrait-eye': portrait.eyeColor,
    '--portrait-uniform': portrait.uniformColor,
    '--portrait-accent': portrait.accentColor,
  } as CSSProperties
}

function portraitFromDraft(draft: PortraitMakerDraft, existing?: GeneratedPortrait): GeneratedPortrait {
  return {
    id: existing?.id ?? `portrait-maker-${Date.now()}-${Math.round(Math.random() * 10000)}`,
    name: draft.name.trim() || 'Unnamed Portrait',
    skinTone: draft.skinTone,
    hairColor: draft.hairColor,
    eyeColor: draft.eyeColor,
    uniformColor: draft.uniformColor,
    accentColor: draft.accentColor,
    hairStyle: draft.hairStyle,
    notes: draft.notes.trim(),
    createdAt: existing?.createdAt ?? Date.now(),
  }
}

function createDefaultPortraitDraft(): PortraitMakerDraft {
  return {
    name: '',
    skinTone: '#d7a379',
    hairColor: '#1e1511',
    eyeColor: '#2f6f8f',
    uniformColor: '#243f66',
    accentColor: '#7de8d2',
    hairStyle: 'swept',
    notes: '',
  }
}

function portraitDraftFromGenerated(portrait: GeneratedPortrait): PortraitMakerDraft {
  return {
    name: portrait.name,
    skinTone: portrait.skinTone,
    hairColor: portrait.hairColor,
    eyeColor: portrait.eyeColor,
    uniformColor: portrait.uniformColor,
    accentColor: portrait.accentColor,
    hairStyle: portrait.hairStyle,
    notes: portrait.notes,
  }
}

function createDefaultMetagameDraft(): MetagameDraft {
  return {
    kind: 'System Note',
    name: '',
    visibility: 'GM-only',
    status: 'Draft',
    tags: '',
    notes: '',
  }
}

function metagameDraftFromRecord(record: MetagameRecord): MetagameDraft {
  return {
    kind: record.kind,
    name: record.name,
    visibility: record.visibility,
    status: record.status,
    tags: record.tags.join(', '),
    notes: record.notes,
  }
}

function metagameRecordFromDraft(draft: MetagameDraft, existing?: MetagameRecord): MetagameRecord {
  return {
    id: existing?.id ?? `meta-${Date.now()}-${Math.round(Math.random() * 10000)}`,
    kind: draft.kind,
    name: draft.name.trim(),
    visibility: draft.visibility,
    status: draft.status.trim() || 'Draft',
    tags: draft.tags.split(',').map((tag) => tag.trim()).filter(Boolean),
    notes: draft.notes.trim(),
    createdAt: existing?.createdAt ?? Date.now(),
  }
}

function defaultPortraitIdForRecord(name: string, role = '') {
  const key = `${name} ${role}`.toLowerCase()
  if (key.includes('captain') || key.includes('hales') || key.includes('owner')) return 'portrait-owner-grey'
  if (key.includes('first officer') || key.includes('executive') || key.includes('mara')) return 'portrait-command-red'
  if (key.includes('pilot') || key.includes('flight') || key.includes('kessa')) return 'portrait-flight-white'
  if (key.includes('engineer') || key.includes('cheng') || key.includes('toren')) return 'portrait-engineer-veteran'
  if (key.includes('doctor') || key.includes('medical') || key.includes('selene')) return 'portrait-medical-white'
  if (key.includes('security') || key.includes('tactical') || key.includes('garran')) return 'portrait-security-blue'
  if (key.includes('steward') || key.includes('cook') || key.includes('broker') || key.includes('luca')) return 'portrait-dock-amber'
  if (key.includes('passenger') || key.includes('civilian')) return 'portrait-crew-olive'
  return portraitOptions[hashString(key) % portraitOptions.length].id
}

function passengerPortraitId(file: PassengerFile) {
  return file.portraitId || defaultPortraitIdForRecord(file.name, `Passenger ${file.status} ${file.risk}`)
}

function GeneratedPortraitPreview({ portrait, className = 'shipOsRecordPortrait' }: { portrait: GeneratedPortrait; className?: string }) {
  return (
    <i className={`${className} shipOsGeneratedPortrait hair-${portrait.hairStyle}`} style={generatedPortraitStyle(portrait)} title={portrait.name}>
      <span className="shipOsGeneratedNeck" />
      <span className="shipOsGeneratedUniform" />
      <span className="shipOsGeneratedHead">
        <span className="shipOsGeneratedHair" />
        <span className="shipOsGeneratedEyes"><b /><b /></span>
        <span className="shipOsGeneratedNose" />
        <span className="shipOsGeneratedMouth" />
      </span>
      <span className="shipOsGeneratedCollar" />
    </i>
  )
}

function PortraitTile({ portraitId, customPortraits, className = 'shipOsRecordPortrait' }: { portraitId?: string; customPortraits: GeneratedPortrait[]; className?: string }) {
  const customPortrait = customPortraits.find((portrait) => portrait.id === portraitId)
  if (customPortrait) return <GeneratedPortraitPreview portrait={customPortrait} className={className} />
  return <i className={className} style={portraitBackgroundStyle(portraitId)} />
}

function ColorSwatches({ colors, value, onChange, label }: { colors: string[]; value: string; onChange: (value: string) => void; label: string }) {
  return (
    <div className="shipOsColorSwatches" aria-label={label}>
      {colors.map((color) => (
        <button
          type="button"
          key={color}
          className={color.toLowerCase() === value.toLowerCase() ? 'active' : ''}
          aria-label={`Use ${color} for ${label}`}
          aria-pressed={color.toLowerCase() === value.toLowerCase()}
          style={{ backgroundColor: color }}
          onClick={() => onChange(color)}
          title={color}
        />
      ))}
    </div>
  )
}

function ContactFilterChecklist({
  contacts,
  filters,
  factionOptions,
  visibleCount,
  memoryCount,
  memoryVisible,
  onToggleClass,
  onToggleIff,
  onToggleFaction,
  onSetAll,
  onToggleMemory,
}: {
  contacts: ShipContact[]
  filters: ContactFilterState
  factionOptions: ContactFactionOption[]
  visibleCount: number
  memoryCount: number
  memoryVisible: boolean
  onToggleClass: (id: ContactClassFilterId, enabled: boolean) => void
  onToggleIff: (id: ContactIffFilterId, enabled: boolean) => void
  onToggleFaction: (id: string, enabled: boolean) => void
  onSetAll: (enabled: boolean) => void
  onToggleMemory: (enabled: boolean) => void
}) {
  const hiddenCount = Math.max(0, contacts.length - visibleCount)
  const classCounts = contactClassFilterOptions.reduce((counts, option) => {
    counts[option.id] = contacts.filter((contact) => contactClassFilterId(contact) === option.id).length
    return counts
  }, {} as Record<ContactClassFilterId, number>)
  const iffCounts = contactIffFilterOptions.reduce((counts, option) => {
    counts[option.id] = contacts.filter((contact) => contactIffFilterId(contact) === option.id).length
    return counts
  }, {} as Record<ContactIffFilterId, number>)
  const factionCounts = factionOptions.reduce((counts, option) => {
    counts[option.id] = contacts.filter((contact) => contactFactionFilterId(contact) === option.id).length
    return counts
  }, {} as Record<string, number>)

  return (
    <details className="shipOsContactFilters">
      <summary aria-label="Sensor contact visibility filters">
        <div>
          <span>Sensor Layer Filters</span>
          <strong>{visibleCount.toLocaleString()} live / {memoryCount.toLocaleString()} memory</strong>
        </div>
        <small>{hiddenCount ? `${hiddenCount.toLocaleString()} current contacts hidden by filters/search` : `${contacts.length.toLocaleString()} current contacts`}</small>
        <span className="shipOsFilterDrawerCue" aria-hidden="true">
          <span className="shipOsFilterDrawerClosed">Open filters</span>
          <span className="shipOsFilterDrawerOpen">Close filters</span>
        </span>
      </summary>
      <div className="shipOsFilterDrawerPanel">
        <div className="shipOsFilterQuickActions">
          <button type="button" onClick={() => onSetAll(true)}>Show all</button>
          <button type="button" onClick={() => onSetAll(false)}>Hide all</button>
          <small>Friendly fleet contacts are pinned to the chart.</small>
        </div>
        <div className="shipOsFilterGroups">
          <fieldset>
            <legend>Object Class</legend>
            <div className="shipOsCheckGrid">
              {contactClassFilterOptions.map((option) => (
                <label key={option.id}>
                  <input
                    type="checkbox"
                    checked={filters.classes[option.id]}
                    onChange={(event) => onToggleClass(option.id, event.target.checked)}
                  />
                  <span>{option.label}</span>
                  <small>{contactFilterCountLabel(classCounts[option.id])}</small>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>IFF / Disposition</legend>
            <div className="shipOsCheckGrid shipOsIffCheckGrid">
              {contactIffFilterOptions.map((option) => (
                <label key={option.id}>
                  <input
                    type="checkbox"
                    checked={option.id === 'owned' || option.id === 'friendly' || filters.iff[option.id]}
                    disabled={option.id === 'owned' || option.id === 'friendly'}
                    onChange={(event) => onToggleIff(option.id, event.target.checked)}
                  />
                  <span>{option.label}</span>
                  <small>{contactFilterCountLabel(iffCounts[option.id])}</small>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>Faction</legend>
            <div className="shipOsCheckGrid shipOsFactionCheckGrid">
              {factionOptions.map((option) => (
                <label key={option.id} title={option.source}>
                  <input
                    type="checkbox"
                    checked={filters.factions[option.id] ?? true}
                    onChange={(event) => onToggleFaction(option.id, event.target.checked)}
                  />
                  <span>{option.label}</span>
                  <small>{contactFilterCountLabel(factionCounts[option.id] ?? 0)}</small>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>History</legend>
            <div className="shipOsCheckGrid">
              <label>
                <input type="checkbox" checked={memoryVisible} onChange={(event) => onToggleMemory(event.target.checked)} />
                <span>Encounter Memory</span>
                <small>{memoryCount.toLocaleString()} batched traces</small>
              </label>
            </div>
          </fieldset>
        </div>
      </div>
    </details>
  )
}

function PortraitSelector({ value, onChange, customPortraits }: { value: string; onChange: (id: string) => void; customPortraits: GeneratedPortrait[] }) {
  const selectedCustomPortrait = customPortraits.find((portrait) => portrait.id === value)
  const selectedPresetPortrait = portraitOptions.find((portrait) => portrait.id === value)
  const selectedPortraitLabel = selectedCustomPortrait?.name ?? selectedPresetPortrait?.label ?? 'Not selected'

  return (
    <div className="shipOsPortraitSelector">
      <header>
        <span>Portrait</span>
        <strong>{selectedPortraitLabel}</strong>
      </header>
      <div className="shipOsPortraitCollections">
        {customPortraits.length > 0 && (
          <section className="shipOsPortraitCollection">
            <header><span>Metagame Portraits</span><small>{customPortraits.length}</small></header>
            <div className="shipOsPortraitGrid">
              {customPortraits.map((portrait) => (
                <button
                  type="button"
                  key={portrait.id}
                  className={portrait.id === value ? 'active' : ''}
                  aria-pressed={portrait.id === value}
                  onClick={() => onChange(portrait.id)}
                  title={`${portrait.name}: Metagame portrait`}
                >
                  <PortraitTile portraitId={portrait.id} customPortraits={customPortraits} className="shipOsPortraitThumb" />
                  <strong>{portrait.name}</strong>
                  <small>Metagame portrait</small>
                </button>
              ))}
            </div>
          </section>
        )}
        {portraitSheetConfigs.map((sheet) => (
          <section className="shipOsPortraitCollection" key={sheet.url}>
            <header><span>{sheet.label}</span><small>{sheet.entries.length}</small></header>
            <div className="shipOsPortraitGrid">
              {portraitOptions.filter((option) => option.sheetUrl === sheet.url).map((option) => (
                <button
                  type="button"
                  key={option.id}
                  className={option.id === value ? 'active' : ''}
                  aria-pressed={option.id === value}
                  onClick={() => onChange(option.id)}
                  title={`${option.label}: ${option.specialty}`}
                >
                  <PortraitTile portraitId={option.id} customPortraits={customPortraits} className="shipOsPortraitThumb" />
                  <strong>{option.label}</strong>
                  <small>{option.specialty}</small>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}

function currentIsoDate() {
  return new Date().toISOString().slice(0, 10)
}

function currentMonthKey() {
  return currentIsoDate().slice(0, 7)
}

function departmentFromRole(role: string) {
  const normalized = role.toLowerCase()
  if (normalized.includes('captain') || normalized.includes('first officer') || normalized.includes('executive')) return 'Command'
  if (normalized.includes('pilot') || normalized.includes('flight')) return 'Flight'
  if (normalized.includes('engineer') || normalized.includes('cheng')) return 'Engineering'
  if (normalized.includes('doctor') || normalized.includes('medical')) return 'Medical'
  if (normalized.includes('security') || normalized.includes('tactical')) return 'Security'
  if (normalized.includes('steward') || normalized.includes('cook') || normalized.includes('galley')) return 'Hospitality'
  if (normalized.includes('comms') || normalized.includes('signals')) return 'Signals'
  return 'Operations'
}

function normalizeCrewMember(member: CrewMember): CrewMember {
  const department = member.department || departmentFromRole(member.role)
  return {
    ...member,
    serviceNumber: member.serviceNumber || `INT-${department.slice(0, 3).toUpperCase()}-${member.id.slice(-4).toUpperCase()}`,
    department,
    billet: member.billet || member.role,
    rateMonthly: Number.isFinite(member.rateMonthly) ? member.rateMonthly : 0,
    contractStatus: member.contractStatus || (member.clearance === 'Applicant' || member.clearance === 'Candidate' ? 'Pending hire' : 'Active'),
    registryStanding: member.registryStanding || 'Unverified',
    quarters: member.quarters || 'Unassigned berth',
    medicalStatus: member.medicalStatus || 'Intake needed',
    credentials: member.credentials?.length ? member.credentials : [member.clearance],
    notes: member.notes || member.status,
    hiredAt: member.hiredAt || Date.now(),
    portraitId: member.portraitId || defaultPortraitIdForRecord(member.name, member.role),
  }
}

function createDefaultCrewDraft(): CrewFormDraft {
  return {
    portraitId: 'portrait-flight-white',
    name: '',
    role: 'Pilot / Flight Officer',
    department: 'Flight',
    serviceNumber: '',
    billet: 'Flight Officer',
    rateMonthly: '0',
    contractStatus: 'Available for hire',
    registryStanding: 'Unverified',
    quarters: 'Unassigned',
    shift: 'Unassigned',
    status: 'Available contact',
    clearance: 'Candidate',
    medicalStatus: 'Intake needed',
    credentials: '',
    notes: '',
  }
}

function crewDraftFromMember(member: CrewMember): CrewFormDraft {
  const normalized = normalizeCrewMember(member)
  return {
    portraitId: normalized.portraitId || defaultPortraitIdForRecord(normalized.name, normalized.role),
    name: normalized.name,
    role: normalized.role,
    department: normalized.department || departmentFromRole(normalized.role),
    serviceNumber: normalized.serviceNumber || '',
    billet: normalized.billet || normalized.role,
    rateMonthly: String(normalized.rateMonthly || 0),
    contractStatus: normalized.contractStatus || '',
    registryStanding: normalized.registryStanding || '',
    quarters: normalized.quarters || '',
    shift: normalized.shift,
    status: normalized.status,
    clearance: normalized.clearance,
    medicalStatus: normalized.medicalStatus || '',
    credentials: normalized.credentials?.join(', ') || '',
    notes: normalized.notes || '',
  }
}

function crewMemberFromDraft(draft: CrewFormDraft, existing?: CrewMember): CrewMember {
  const rateMonthly = Number(draft.rateMonthly)
  const role = draft.role.trim()
  const department = draft.department.trim() || departmentFromRole(role)
  return {
    ...existing,
    id: existing?.id ?? `crew-${Date.now()}-${Math.round(Math.random() * 10000)}`,
    name: draft.name.trim(),
    role,
    serviceNumber: draft.serviceNumber.trim() || existing?.serviceNumber || `INT-${department.slice(0, 3).toUpperCase()}-${Math.round(Math.random() * 9000 + 1000)}`,
    department,
    billet: draft.billet.trim() || role,
    rateMonthly: Number.isFinite(rateMonthly) ? Math.max(0, rateMonthly) : 0,
    contractStatus: draft.contractStatus.trim() || 'Active',
    registryStanding: draft.registryStanding.trim() || 'Unverified',
    quarters: draft.quarters.trim() || 'Unassigned berth',
    shift: draft.shift.trim() || 'Reserve',
    status: draft.status.trim() || 'Ready',
    clearance: draft.clearance.trim() || 'Crew',
    medicalStatus: draft.medicalStatus.trim() || 'Intake needed',
    credentials: draft.credentials.split(',').map((credential) => credential.trim()).filter(Boolean),
    notes: draft.notes.trim(),
    hiredAt: existing?.hiredAt ?? Date.now(),
    portraitId: draft.portraitId || existing?.portraitId || defaultPortraitIdForRecord(draft.name, draft.role),
  }
}

function createDefaultJobDraft(): JobDraft {
  return {
    title: '',
    client: 'Passenger Exchange',
    route: '',
    destination: '',
    status: 'Prospect',
    payout: '',
    departure: currentIsoDate(),
    due: currentIsoDate(),
    notes: '',
  }
}

function jobDraftFromRecord(job: JobRecord): JobDraft {
  return {
    title: job.title,
    client: job.client,
    route: job.route,
    destination: job.destination,
    status: job.status,
    payout: String(job.payout || 0),
    departure: job.departure,
    due: job.due,
    notes: job.notes,
  }
}

function jobRecordFromDraft(draft: JobDraft, existing?: JobRecord): JobRecord {
  const payout = Math.abs(Number(draft.payout))
  return {
    ...existing,
    destinationContactId: existing?.destination === draft.destination.trim() ? existing.destinationContactId : undefined,
    id: existing?.id ?? `job-${Date.now()}-${Math.round(Math.random() * 10000)}`,
    title: draft.title.trim(),
    client: draft.client.trim() || 'Unlisted client',
    route: draft.route.trim() || 'Route pending',
    destination: draft.destination.trim() || 'TBD',
    status: draft.status,
    payout: Number.isFinite(payout) ? payout : 0,
    departure: draft.departure || currentIsoDate(),
    due: draft.due || draft.departure || currentIsoDate(),
    notes: draft.notes.trim(),
    createdAt: existing?.createdAt ?? Date.now(),
  }
}

function createDefaultPassengerDraft(jobId = holdingJobId): PassengerDraft {
  return {
    portraitId: 'portrait-crew-olive',
    jobId,
    name: '',
    manifestId: '',
    origin: '',
    destination: '',
    cabin: 'Unassigned cabin',
    fare: '',
    status: 'Prospect',
    clearance: 'Pending verification',
    risk: 'Low',
    baggageKg: '0',
    contact: 'Passenger Exchange',
    medical: 'No flag',
    notes: '',
  }
}

function passengerDraftFromFile(file: PassengerFile): PassengerDraft {
  return {
    portraitId: passengerPortraitId(file),
    jobId: file.jobId,
    name: file.name,
    manifestId: file.manifestId,
    origin: file.origin,
    destination: file.destination,
    cabin: file.cabin,
    fare: String(file.fare || 0),
    status: file.status,
    clearance: file.clearance,
    risk: file.risk,
    baggageKg: String(file.baggageKg || 0),
    contact: file.contact,
    medical: file.medical,
    notes: file.notes,
  }
}

function passengerFileFromDraft(draft: PassengerDraft, existing?: PassengerFile): PassengerFile {
  const fare = Math.abs(Number(draft.fare))
  const baggageKg = Math.abs(Number(draft.baggageKg))
  const destination = draft.destination.trim() || 'TBD'
  return {
    id: existing?.id ?? `pax-${Date.now()}-${Math.round(Math.random() * 10000)}`,
    jobId: draft.jobId || holdingJobId,
    name: draft.name.trim(),
    manifestId: draft.manifestId.trim() || `PAX-${Math.round(Math.random() * 900000 + 100000)}`,
    origin: draft.origin.trim() || '',
    destination,
    cabin: draft.cabin.trim() || 'Unassigned cabin',
    fare: Number.isFinite(fare) ? fare : 0,
    status: draft.status,
    clearance: draft.clearance.trim() || 'Pending verification',
    risk: draft.risk.trim() || 'Low',
    baggageKg: Number.isFinite(baggageKg) ? baggageKg : 0,
    contact: draft.contact.trim() || 'Passenger Exchange',
    medical: draft.medical.trim() || 'No flag',
    notes: draft.notes.trim(),
    createdAt: existing?.createdAt ?? Date.now(),
    portraitId: draft.portraitId || existing?.portraitId || defaultPortraitIdForRecord(draft.name, `Passenger ${draft.status}`),
  }
}

function jobStatusRank(status: JobRecord['status']) {
  const ranks: Record<JobRecord['status'], number> = {
    Boarding: 0,
    Booked: 1,
    Prospect: 2,
    'In Transit': 3,
    'On Hold': 4,
    Complete: 5,
  }
  return ranks[status]
}

function minutesUntil(timestamp?: number) {
  if (!timestamp) return ''
  return `${Math.max(0, Math.ceil((timestamp - Date.now()) / 60000))} min`
}

function contactKindLabel(kind: ShipContactKind) {
  return plottedContactKinds.find((item) => item.id === kind)?.label
    ?? (kind === 'body' ? 'Planetary Body' : kind === 'custom' ? 'Custom Plot' : kind)
}

function defaultClassForContactKind(kind: ShipContactKind) {
  return plottedContactKinds.find((item) => item.id === kind)?.className ?? 'Waypoint'
}

function colorForContactKind(kind: ShipContactKind) {
  if (kind === 'gps') return '#3dff93'
  if (kind === 'waypoint' || kind === 'custom') return '#f1e2c6'
  if (kind === 'asteroid') return '#8d9498'
  if (kind === 'radar') return '#8fb4ff'
  if (kind === 'signal') return '#ff6b61'
  if (kind === 'ship') return '#d68ebd'
  if (kind === 'station') return '#f6b94d'
  if (kind === 'relay') return '#63d7ff'
  return '#7de8d2'
}

function statusForContactKind(kind: ShipContactKind) {
  if (kind === 'gps') return 'GPS imported'
  if (kind === 'asteroid') return 'Asteroid contact'
  if (kind === 'radar') return 'Radar contact'
  if (kind === 'signal') return 'Unidentified signal'
  if (kind === 'ship') return 'Vessel contact'
  if (kind === 'station') return 'Station contact'
  if (kind === 'relay') return 'Relay contact'
  return 'User plotted'
}

function createDefaultWaypointDraft(kind: ShipContactKind = 'gps'): DraftWaypoint {
  return {
    name: '',
    className: defaultClassForContactKind(kind),
    kind,
    x: '',
    y: '',
    z: '',
    notes: '',
  }
}

function parseGpsColor(value?: string) {
  if (!value) return colorForContactKind('gps')
  const clean = value.trim().replace('#', '')
  if (clean.length === 8) return `#${clean.slice(2)}`
  if (clean.length === 6) return `#${clean}`
  return colorForContactKind('gps')
}

function parseSpaceEngineersGpsLines(raw: string): ShipContact[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, index): ShipContact | null => {
      const match = line.match(/^GPS:([^:]*):(-?\d+(?:\.\d+)?):(-?\d+(?:\.\d+)?):(-?\d+(?:\.\d+)?):?([^:]*)?:?/i)
      if (!match) return null
      const x = Number(match[2])
      const y = Number(match[3])
      const z = Number(match[4])
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null
      const name = match[1]?.trim() || `GPS ${index + 1}`
      return {
        id: `gps-${Date.now()}-${index}-${Math.round(Math.random() * 10000)}`,
        name,
        className: 'GPS fix',
        kind: 'gps' as const,
        x,
        y,
        z,
        status: 'GPS imported',
        color: parseGpsColor(match[5]),
        notes: line,
      }
    })
    .filter((contact): contact is ShipContact => Boolean(contact))
}

function dedupeGpsContacts(contacts: ShipContact[]) {
  const deduped: ShipContact[] = []
  const gpsIndexes = new Map<string, number>()
  contacts.forEach((contact) => {
    if (contact.kind !== 'gps') {
      deduped.push(contact)
      return
    }
    const key = [
      normalizeContactSearchText(contact.name),
      Math.round(contact.x * 10),
      Math.round(contact.y * 10),
      Math.round(contact.z * 10),
    ].join(':')
    const existingIndex = gpsIndexes.get(key)
    if (existingIndex === undefined) {
      gpsIndexes.set(key, deduped.length)
      deduped.push(contact)
      return
    }
    if (contact.telemetryManaged && !deduped[existingIndex].telemetryManaged) deduped[existingIndex] = contact
  })
  return deduped
}

function normalizeTelemetryContactKind(value: unknown): ShipContactKind {
  const normalized = String(value || '').trim().toLowerCase()
  if (normalized === 'body' || normalized === 'planet' || normalized === 'moon') return 'body'
  if (normalized === 'gps') return 'gps'
  if (normalized === 'asteroid' || normalized === 'ore' || normalized === 'resource') return 'asteroid'
  if (normalized === 'radar' || normalized === 'contact') return 'radar'
  if (normalized === 'signal' || normalized === 'unknown' || normalized === 'unidentified') return 'signal'
  if (normalized === 'ship' || normalized === 'vessel') return 'ship'
  if (normalized === 'station' || normalized === 'base') return 'station'
  if (normalized === 'relay' || normalized === 'beacon' || normalized === 'antenna' || normalized === 'radio' || normalized === 'broadcast') return 'relay'
  if (normalized === 'waypoint') return 'waypoint'
  return 'signal'
}

function cleanTelemetryContactName(value: string) {
  const original = value.trim()
  if (!original) return ''
  const withoutPrefix = original
    .replace(/^SB[_\s-]*\d+[\s,;:/|_-]*/i, '')
    .replace(/^SE[_\s-]*\d+[\s,;:/|_-]*/i, '')
    .replace(/^Entity[_\s-]*\d+[\s,;:/|_-]*/i, '')
    .replace(/^Grid[_\s-]*\d+[\s,;:/|_-]*/i, '')
    .replace(/^[\s,;:/|_-]+/, '')
    .trim()
  return withoutPrefix || original
}

function isGenericSubgridName(value?: string) {
  const normalized = cleanTelemetryContactName(String(value || ''))
    .replace(/[\s_-]+/g, ' ')
    .trim()
  return /^(?:(?:small|large)\s+)?sub\s*grid(?:\s*[#-]?\s*\d+)?$/i.test(normalized)
}

function isGenericSubgridContact(contact: ShipContact) {
  return isGenericSubgridName(contact.name) || (!contact.manualName && isGenericSubgridName(contact.sourceName))
}

function isInternalTelemetryContactName(value: string) {
  const normalized = value.trim().toLowerCase()
  if (!normalized) return false
  return normalized.includes('dshield')
    || normalized.includes('defensiveshield')
    || normalized.includes('defense shield')
    || normalized.includes('defensive shield')
    || normalized.includes('shieldentity')
    || normalized.includes('shield field')
    || normalized.includes('shield hit')
}

function isHiddenTelemetryContact(contact: {
  id?: unknown
  name?: unknown
  className?: unknown
  status?: unknown
  notes?: unknown
  sourceName?: unknown
  antennaName?: unknown
}) {
  const haystack = [
    contact.id,
    contact.name,
    contact.className,
    contact.status,
    contact.notes,
    contact.sourceName,
    contact.antennaName,
  ].map((value) => String(value || '')).join(' ')
  return isInternalTelemetryContactName(haystack)
}

function asteroidShortLabelFromSeed(seed: string, fallbackIndex = 0) {
  const normalized = seed.trim()
  const numeric = normalized.match(/(?:^|[^\d])(\d{1,4})(?:[^\d]|$)/)
  if (numeric) return `A-${numeric[1].padStart(3, '0')}`
  return `A-${String((hashString(`${normalized || 'asteroid'}-${fallbackIndex}`) % 900) + 100)}`
}

function asteroidShortLabel(contact: Pick<ShipContact, 'id' | 'name' | 'kind' | 'shortLabel'>, fallbackIndex = 0) {
  if (contact.kind !== 'asteroid') return contact.name
  if (contact.shortLabel?.trim()) return contact.shortLabel.trim()
  return asteroidShortLabelFromSeed(`${contact.name} ${contact.id}`, fallbackIndex)
}

function isGenericAsteroidName(value: string) {
  const normalized = value.trim().toLowerCase()
  if (!normalized) return true
  if (/^contact\s+\d+$/i.test(value)) return true
  if (/^asteroid(?:\s+return)?(?:\s+\d+)?$/i.test(value)) return true
  if (/^\d{8,}$/.test(normalized)) return true
  return false
}

function generatedAsteroidName(seed: string, shortLabel: string) {
  const hash = hashString(seed || shortLabel)
  const adjective = asteroidNameAdjectives[hash % asteroidNameAdjectives.length]
  const noun = asteroidNameNouns[Math.floor(hash / asteroidNameAdjectives.length) % asteroidNameNouns.length]
  return `${adjective} ${noun} ${shortLabel}`
}

function mapLabelForContact(contact: ShipContact, fallbackIndex = 0) {
  if (contact.manualName && contact.name.trim()) return contact.name.trim()
  return contact.kind === 'asteroid' ? asteroidShortLabel(contact, fallbackIndex) : cleanTelemetryContactName(contact.name)
}

function contactFileTitle(contact: ShipContact) {
  if (contact.manualName && contact.name.trim()) return contact.name.trim()
  if (contact.kind === 'asteroid') return contact.name
  return cleanTelemetryContactName(contact.name) || contact.name
}

function originalNameForContact(contact: ShipContact) {
  const cleanName = cleanTelemetryContactName(contact.name)
  if (contact.sourceName && contact.sourceName !== contact.name) return contact.sourceName
  if (cleanName && cleanName !== contact.name) return contact.name
  return ''
}

function isGridContact(contact: ShipContact) {
  const source = contact.contactSource?.trim().toLowerCase() ?? ''
  const classStatusText = [contact.className, contact.status].join(' ').toLowerCase()
  return contact.kind === 'ship'
    || contact.kind === 'station'
    || contact.kind === 'radar'
    || ['grid', 'antenna', 'beacon'].includes(source)
    || /\b(grid|antenna contact|beacon contact|static grid|mobile grid)\b/.test(classStatusText)
}

function isNonPlayerGridContact(contact: ShipContact) {
  return contact.id !== currentShipContactId && isGridContact(contact) && !isFriendlyContact(contact)
}

function shouldShowContactLabel(
  contact: ShipContact,
  selected: boolean,
  nonPlayerGridLabelsVisible: boolean,
  labelPinned: boolean,
) {
  if (contact.kind === 'asteroid') return false
  if (selected || labelPinned) return true
  if (isGenericSubgridContact(contact)) return false
  if (isNonPlayerGridContact(contact)) return nonPlayerGridLabelsVisible
  if (isFriendlyContact(contact)) return true
  return ['gps', 'waypoint', 'signal', 'station', 'relay', 'custom'].includes(contact.kind)
}

function contactManualDisposition(contact: ShipContact): ContactDispositionOverride | null {
  return contact.manualDisposition ?? null
}

function applyContactDispositionOverride(contact: ShipContact, disposition?: ContactDispositionOverride): ShipContact {
  if (!disposition) return contact
  return { ...contact, relationship: disposition, manualDisposition: disposition }
}

function applyContactColorOverride(contact: ShipContact, color?: string): ShipContact {
  const normalized = color?.trim()
  if (!normalized || !/^#[0-9a-f]{6}$/i.test(normalized)) return contact
  return { ...contact, colorOverride: normalized }
}

function contactDispositionLabel(disposition: ContactDispositionId) {
  return contactDispositionOptions.find((option) => option.id === disposition)?.label ?? disposition
}

function isHostileContact(contact: ShipContact) {
  if (contact.kind === 'body' || contact.id === currentShipContactId) return false
  const manualDisposition = contactManualDisposition(contact)
  if (manualDisposition) return manualDisposition === 'hostile'
  const relationship = contact.relationship?.trim().toLowerCase()
  if (relationship && /\b(hostile|enemy|pirate|raider|marauder|bandit|threat|red)\b/.test(relationship)) return true
  const searchText = [
    contact.name,
    contact.className,
    contact.status,
    contact.notes,
    contact.sourceName ?? '',
  ].join(' ').toLowerCase()
  return /\b(hostile|enemy|pirate|raider|marauder|bandit|attack|attacking|weapon lock|red contact|threat)\b/.test(searchText)
}

function displayColorForContact(contact: ShipContact) {
  if (contact.colorOverride) return contact.colorOverride
  if (isHostileContact(contact)) return '#ff0000'
  const relationship = contact.relationship?.toLowerCase()
  if (relationship === 'friendly' || relationship === 'ally' || relationship === 'owned') return '#75d69d'
  if (relationship === 'neutral') return '#c9cdd2'
  if (relationship === 'unknown') return contact.kind === 'asteroid' ? '#8d9498' : '#d68ebd'
  if (contact.kind === 'asteroid') return '#8d9498'
  return contact.color
}

function contactClassFilterId(contact: ShipContact): ContactClassFilterId {
  if (contact.kind === 'body') return 'bodies'
  if (contact.kind === 'station') return 'stations'
  if (contact.kind === 'ship') return 'ships'
  if (contact.kind === 'asteroid') return 'asteroids'
  if (contact.kind === 'radar') return 'radar'
  if (contact.kind === 'signal') return 'signals'
  if (contact.kind === 'relay') return 'relays'
  return 'gpsWaypoints'
}

function isFriendlyContact(contact: ShipContact) {
  if (isHostileContact(contact)) return false
  const manualDisposition = contactManualDisposition(contact)
  if (manualDisposition) return manualDisposition === 'owned' || manualDisposition === 'friendly'
  const relationship = contact.relationship?.trim().toLowerCase() ?? ''
  const searchText = [
    relationship,
    contact.className,
    contact.status,
    contact.notes,
  ].join(' ').toLowerCase()
  return /\b(friendly|ally|allied|owned|green|trusted|fleet|crew|shipboard)\b/.test(searchText)
}

function isDefenseGridContact(contact: ShipContact) {
  if (contact.id === currentShipContactId || contact.kind === 'body' || isHostileContact(contact)) return false
  const manualDisposition = contactManualDisposition(contact)
  if (manualDisposition === 'owned') return true
  if (manualDisposition) return false
  const relationship = contact.relationship?.trim().toLowerCase() ?? ''
  const source = contact.contactSource?.trim().toLowerCase() ?? ''
  const classStatusText = [contact.className, contact.status].join(' ').toLowerCase()
  const gridLike = contact.kind === 'ship'
    || contact.kind === 'station'
    || ['grid', 'antenna', 'beacon'].includes(source)
    || /\b(grid|antenna contact|beacon contact|static grid|mobile grid)\b/.test(classStatusText)
  const ownedByPlayer = relationship === 'owned' || /\bowned\b/.test(classStatusText)
  return gridLike && ownedByPlayer
}

function isNeutralContact(contact: ShipContact) {
  if (isHostileContact(contact) || isFriendlyContact(contact)) return false
  const manualDisposition = contactManualDisposition(contact)
  if (manualDisposition) return manualDisposition === 'neutral'
  const relationship = contact.relationship?.trim().toLowerCase() ?? ''
  const searchText = [
    relationship,
    contact.className,
    contact.status,
    contact.notes,
  ].join(' ').toLowerCase()
  return /\b(neutral|civilian|unclassified|white|local traffic|commercial)\b/.test(searchText)
}

function contactDefenseEnvelope(contact: ShipContact) {
  if (contact.id === currentShipContactId || isDefenseGridContact(contact)) {
    return {
      color: contact.colorOverride || '#3dff93',
      label: '4 km point defense / 8 km extended defense',
      ranges: defenseEnvelopeRingsMeters,
    }
  }
  if (['body', 'gps', 'waypoint', 'relay'].includes(contact.kind)) return null
  if (isHostileContact(contact) || contact.kind === 'asteroid') return null
  if (isNeutralContact(contact)) {
    return {
      color: contact.colorOverride || '#f4f7f8',
      label: '4 km neutral traffic envelope',
      ranges: contactEnvelopeRingsMeters,
    }
  }
  return null
}

function contactIffFilterId(contact: ShipContact): ContactIffFilterId {
  if (isHostileContact(contact)) return 'hostile'
  if (isDefenseGridContact(contact)) return 'owned'
  if (isFriendlyContact(contact)) return 'friendly'
  if (isNeutralContact(contact)) return 'neutral'
  return 'unknown'
}

function contactAlwaysVisible(contact: ShipContact) {
  return isFriendlyContact(contact)
}

function contactVisibleByFilters(contact: ShipContact, filters: ContactFilterState) {
  if (contact.kind === 'gps' && !filters.classes.gpsWaypoints) return false
  if (contactAlwaysVisible(contact)) return true
  const factionId = contactFactionFilterId(contact)
  return filters.classes[contactClassFilterId(contact)]
    && filters.iff[contactIffFilterId(contact)]
    && (filters.factions[factionId] ?? true)
}

function contactMemoryKey(contact: ShipContact) {
  if (contact.entityId) return `${contact.kind}:entity:${contact.entityId}`
  if (!contact.id.startsWith('uplink-contact-')) return `${contact.kind}:id:${contact.id}`
  const sourceName = normalizeContactSearchText(contact.sourceName || contact.name) || 'unnamed'
  const x = Math.round(contact.x / 250)
  const y = Math.round(contact.y / 250)
  const z = Math.round(contact.z / 250)
  return `${contact.kind}:fallback:${sourceName}:${x}:${y}:${z}`
}

function encounterMemoryRecord(contact: ShipContact, seenAt: number): EncounterMemoryContact {
  return {
    key: contactMemoryKey(contact),
    id: contact.id,
    name: contactFileTitle(contact),
    kind: contact.kind,
    color: displayColorForContact(contact),
    classFilter: contactClassFilterId(contact),
    iff: contactIffFilterId(contact),
    factionFilter: contactFactionFilterId(contact),
    x: Math.round(contact.x),
    y: Math.round(contact.y),
    z: Math.round(contact.z),
    firstSeen: seenAt,
    lastSeen: seenAt,
  }
}

function mergeEncounterMemory(current: EncounterMemoryContact[], contacts: ShipContact[], seenAt: number) {
  if (!contacts.length) return current
  const records = new Map(current.map((record) => [record.key, record] as const))
  let changed = false

  contacts.forEach((contact) => {
    if (contact.kind === 'body' || contact.id === currentShipContactId) return
    const incoming = encounterMemoryRecord(contact, seenAt)
    const existing = records.get(incoming.key)
    const next = existing ? { ...incoming, firstSeen: existing.firstSeen } : incoming
    if (!existing || JSON.stringify(existing) !== JSON.stringify(next)) {
      records.set(incoming.key, next)
      changed = true
    }
  })

  return changed ? Array.from(records.values()) : current
}

function memoryContactVisibleByFilters(contact: EncounterMemoryContact, filters: ContactFilterState) {
  return filters.classes[contact.classFilter]
    && filters.iff[contact.iff]
    && (filters.factions[contact.factionFilter] ?? true)
}

function memoryContactAlwaysVisible(contact: EncounterMemoryContact) {
  return contact.iff === 'friendly' || contact.iff === 'owned'
}

function contactFilterCountLabel(count: number) {
  return count.toLocaleString()
}

function normalizeContactSearchText(value: string) {
  return value.replace(/\s+/g, ' ').trim().toLowerCase()
}

function contactSearchHaystack(contact: ShipContact) {
  const gpsLine = `GPS:${contact.name}:${contact.x}:${contact.y}:${contact.z}:`
  return [
    contact.name,
    mapLabelForContact(contact),
    contact.sourceName ?? '',
    contactKindLabel(contact.kind),
    contactDispositionLabel(contactIffFilterId(contact)),
    contactFactionName(contact),
    contact.relationship ?? '',
    contact.relationshipSource ?? '',
    contact.contactSource ?? '',
    contact.antennaName ?? '',
    contact.className,
    contact.status,
    contact.notes,
    gpsLine,
    formatCoord(contact.x),
    formatCoord(contact.y),
    formatCoord(contact.z),
  ].join(' ').toLowerCase()
}

function contactMatchesSearch(contact: ShipContact, searchText: string) {
  const terms = normalizeContactSearchText(searchText).split(' ').filter(Boolean)
  if (!terms.length) return true
  const haystack = contactSearchHaystack(contact)
  return terms.every((term) => haystack.includes(term))
}

function normalizeContactSortState(sort?: Partial<ContactSortState> | null): ContactSortState {
  const candidateKey = sort?.key
  const key = contactSortOptions.some((option) => option.id === candidateKey) ? candidateKey as ContactSortKey : defaultContactSortState.key
  const direction = sort?.direction === 'desc' ? 'desc' : 'asc'
  return { key, direction }
}

function nextContactSortState(current: ContactSortState, key: ContactSortKey): ContactSortState {
  const normalized = normalizeContactSortState(current)
  if (normalized.key !== key) return { key, direction: 'asc' }
  return { key, direction: normalized.direction === 'asc' ? 'desc' : 'asc' }
}

function contactSortArrow(sort: ContactSortState, key: ContactSortKey) {
  if (sort.key !== key) return '↕'
  return sort.direction === 'asc' ? '↑' : '↓'
}

function contactSortValue(contact: ShipContact, distance: number, key: ContactSortKey) {
  if (key === 'distance') return distance
  if (key === 'name') return mapLabelForContact(contact)
  if (key === 'kind') return contactKindLabel(contact.kind)
  if (key === 'iff') return contactDispositionLabel(contactIffFilterId(contact))
  if (key === 'faction') return contactFactionName(contact) || 'Unassigned / Unknown'
  if (key === 'source') return contact.contactSource || contact.antennaName || contact.sourceName || ''
  if (key === 'className') return contact.className
  return contact.status
}

function compareContactRows(
  left: { contact: ShipContact; distance: number },
  right: { contact: ShipContact; distance: number },
  sort: ContactSortState,
) {
  const normalized = normalizeContactSortState(sort)
  const leftValue = contactSortValue(left.contact, left.distance, normalized.key)
  const rightValue = contactSortValue(right.contact, right.distance, normalized.key)
  let result = 0
  if (typeof leftValue === 'number' && typeof rightValue === 'number') {
    result = leftValue - rightValue
  } else {
    result = String(leftValue).localeCompare(String(rightValue), undefined, { numeric: true, sensitivity: 'base' })
  }
  if (result === 0) {
    result = mapLabelForContact(left.contact).localeCompare(mapLabelForContact(right.contact), undefined, { numeric: true, sensitivity: 'base' })
  }
  if (result === 0) result = left.distance - right.distance
  return normalized.direction === 'asc' ? result : -result
}

function createVelocityTelemetryRows(
  contacts: ShipContact[],
  currentShipContact: ShipContact,
  currentPosition: ShipCoordinate,
  selectedContactId: string | null,
): VelocityTelemetryRow[] {
  const ownVector = velocityVectorFromFields(currentShipContact)
  const ownSpeed = speedForMotion(ownVector, currentShipContact.speed)
  const ownRow: VelocityTelemetryRow = {
    id: currentShipContact.id,
    label: currentShipContact.name,
    kind: 'Ownship',
    source: ownVector ? 'Live vector' : 'No motion packet',
    rangeMeters: 0,
    absoluteSpeed: ownSpeed,
    relativeSpeed: ownVector ? 0 : null,
    rangeRate: 0,
    bearingDegrees: null,
    elevationDegrees: null,
    vector: ownVector,
    selected: selectedContactId === currentShipContact.id,
    contactId: currentShipContact.id,
  }

  const contactRows = contacts.map((contact): VelocityTelemetryRow => {
    const motion = motionVectorForContact(contact)
    const contactSpeed = speedForMotion(motion.vector, contact.speed)
    const rangeMeters = distanceMeters(currentPosition, contact)
    const relativeVector = ownVector && motion.vector ? subtractVelocity(motion.vector, ownVector) : null
    const bearing = bearingFromRelativePosition(contact, currentPosition)
    const rangeRate = relativeVector && bearing.unit ? dotVelocity(relativeVector, bearing.unit) : null
    return {
      id: contact.id,
      label: mapLabelForContact(contact),
      kind: contactKindLabel(contact.kind),
      source: motion.source,
      rangeMeters,
      absoluteSpeed: contactSpeed,
      relativeSpeed: relativeVector ? velocityMagnitude(relativeVector) : null,
      rangeRate,
      bearingDegrees: bearing.bearingDegrees,
      elevationDegrees: bearing.elevationDegrees,
      vector: motion.vector,
      selected: selectedContactId === contact.id,
      contactId: contact.id,
    }
  })

  return [ownRow, ...contactRows].sort((left, right) => {
    if (left.id === currentShipContact.id) return -1
    if (right.id === currentShipContact.id) return 1
    if (left.selected) return -1
    if (right.selected) return 1
    return (left.rangeMeters ?? Number.MAX_SAFE_INTEGER) - (right.rangeMeters ?? Number.MAX_SAFE_INTEGER)
  })
}

function defaultTelemetryNote(sourceIdentity: string, rawName: string, shortLabel?: string) {
  const labelText = shortLabel ? ` Tactical label ${shortLabel}.` : ''
  const sourceText = rawName ? ` Original SE contact: ${rawName}.` : ''
  return `Imported from telemetry packet ${sourceIdentity}.${labelText}${sourceText}`
}

function isDefaultTelemetryNote(note: string) {
  const normalized = note.trim()
  return !normalized
    || normalized.startsWith('Imported from telemetry packet ')
    || normalized.startsWith('Space Engineers entity ')
    || normalized.startsWith('Client plugin ')
}

function isTelemetryManagedContact(contact: ShipContact) {
  if (contact.telemetryManaged) return true
  const id = contact.id.trim().toLowerCase()
  const notes = contact.notes.trim()
  return ['se-', 'grid-', 'voxel-', 'signal-', 'planet-', 'uplink-contact-'].some((prefix) => id.startsWith(prefix))
    || ['antenna', 'beacon', 'game-gps', 'grid', 'planet-registry'].includes(contact.contactSource?.trim().toLowerCase() ?? '')
    || notes.startsWith('Imported from telemetry packet ')
    || notes.startsWith('Space Engineers entity ')
    || notes.startsWith('Client plugin ')
}

function contactsFromTelemetryPacket(packet: TelemetryPacket): ShipContact[] {
  const rawContacts = Array.isArray(packet.contacts) ? packet.contacts : []
  const sourceIdentity = telemetryPacketIdentity(packet) || String(Date.now())
  return rawContacts.map((rawContact, index) => {
    if (!rawContact || typeof rawContact !== 'object') return null
    if (isHiddenTelemetryContact(rawContact)) return null
    const x = coerceTelemetryNumber(rawContact.x)
    const y = coerceTelemetryNumber(rawContact.y)
    const z = coerceTelemetryNumber(rawContact.z)
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null
    const kind = normalizeTelemetryContactKind(rawContact.kind)
    const id = rawContact.id?.trim() || `uplink-contact-${sourceIdentity}-${index}`
    const rawName = rawContact.name?.trim() || ''
    const cleanName = cleanTelemetryContactName(rawName)
    const shortLabel = kind === 'asteroid' ? asteroidShortLabelFromSeed(`${rawName} ${id}`, index) : undefined
    const name = kind === 'asteroid'
      ? isGenericAsteroidName(rawName)
        ? generatedAsteroidName(`${id} ${rawName}`, shortLabel || `A-${String(index + 1).padStart(3, '0')}`)
        : cleanName || rawName
      : cleanName || `${contactKindLabel(kind)} ${index + 1}`
    const rangeMeters = coerceTelemetryNumber(rawContact.distanceMeters)
    const rawNotes = rawContact.notes?.trim()
    const relationship = rawContact.relationship?.trim()
    const relationshipSource = rawContact.relationshipSource?.trim()
    const contactSource = rawContact.contactSource?.trim().toLowerCase()
    const antennaName = rawContact.antennaName?.trim()
    const faction = normalizeFactionName(rawContact.factionName)
      || normalizeFactionName(rawContact.faction)
      || normalizeFactionName(rawContact.owner)
    const velocityVector = velocityVectorFromFields(rawContact)
    const speed = coerceTelemetryNumber(rawContact.speed)
    const radiusMeters = coerceTelemetryNumber(rawContact.radiusMeters)
    const entityId = String(rawContact.entityId ?? '').trim()
    const generatorName = rawContact.generatorName?.trim()
    const storageName = rawContact.storageName?.trim()
    const hasAtmosphere = coerceTelemetryBoolean(rawContact.hasAtmosphere)
    const surfaceGravity = coerceTelemetryNumber(rawContact.surfaceGravity)
    const notes = rawNotes && kind === 'asteroid' && shortLabel && !rawNotes.includes(shortLabel)
      ? `${rawNotes} Tactical label ${shortLabel}.`
      : rawNotes || defaultTelemetryNote(sourceIdentity, rawName, shortLabel)
    const contact: ShipContact = {
      id,
      name,
      className: rawContact.className?.trim()
        || (contactSource === 'antenna' || contactSource === 'beacon' ? `${relationship || 'Unclassified'} ${contactSource} contact` : defaultClassForContactKind(kind)),
      kind,
      x: Number(x),
      y: Number(y),
      z: Number(z),
      status: rawContact.status?.trim() || statusForContactKind(kind),
      color: rawContact.color?.trim() || colorForContactKind(kind),
      notes,
      telemetryManaged: true,
    }
    if (shortLabel) contact.shortLabel = shortLabel
    if (rangeMeters !== undefined) contact.rangeMeters = rangeMeters
    if (radiusMeters !== undefined && radiusMeters > 0) contact.radiusMeters = radiusMeters
    if (entityId) contact.entityId = entityId
    if (generatorName) contact.generatorName = generatorName
    if (storageName) contact.storageName = storageName
    if (hasAtmosphere !== undefined) contact.hasAtmosphere = hasAtmosphere
    if (surfaceGravity !== undefined) contact.surfaceGravity = surfaceGravity
    if (rawName) contact.sourceName = rawName
    if (relationship) contact.relationship = relationship
    if (relationshipSource) contact.relationshipSource = relationshipSource
    const relationshipCounts: Array<[
      keyof Pick<ShipContact, 'hostileBlockCount' | 'ownedBlockCount' | 'friendlyBlockCount' | 'neutralBlockCount' | 'relationshipBlockCount' | 'ownerCount'>,
      number | string | undefined,
    ]> = [
      ['hostileBlockCount', rawContact.hostileBlockCount],
      ['ownedBlockCount', rawContact.ownedBlockCount],
      ['friendlyBlockCount', rawContact.friendlyBlockCount],
      ['neutralBlockCount', rawContact.neutralBlockCount],
      ['relationshipBlockCount', rawContact.relationshipBlockCount],
      ['ownerCount', rawContact.ownerCount],
    ]
    relationshipCounts.forEach(([key, rawValue]) => {
      const value = coerceTelemetryNumber(rawValue)
      if (value !== undefined) contact[key] = value
    })
    if (contactSource) contact.contactSource = contactSource
    if (antennaName) contact.antennaName = antennaName
    if (faction) contact.faction = faction
    if (velocityVector) {
      contact.velocityX = velocityVector.x
      contact.velocityY = velocityVector.y
      contact.velocityZ = velocityVector.z
    }
    if (speed !== undefined) contact.speed = speed
    else if (velocityVector) contact.speed = velocityMagnitude(velocityVector)
    return contact
  }).filter((contact): contact is ShipContact => Boolean(contact))
}

function applySavedTelemetryContactOverride(contact: ShipContact, saved?: ShipContact) {
  if (!saved || !isTelemetryManagedContact(saved)) return contact
  return {
    ...contact,
    name: saved.manualName ? saved.name : contact.name,
    className: saved.manualRecord && saved.className ? saved.className : contact.className,
    notes: saved.manualRecord && !isDefaultTelemetryNote(saved.notes) ? saved.notes : contact.notes,
    manualName: saved.manualName,
    manualRecord: saved.manualRecord,
  }
}

function bodyVisualRadius(contact: ShipContact, scale = mapScale, bodyScaleMode: BodyScaleMode = 'tactical') {
  const physicalRadius = contact.radiusMeters ?? bodyRadiusMeters[contact.id]
  if (physicalRadius) {
    const rawRadius = physicalRadius * scale
    if (bodyScaleMode === 'true-scale') {
      return Math.max(rawRadius, isMoonBody(contact) ? 0.16 : 0.24)
    }
    return clampNumber(rawRadius, isMoonBody(contact) ? 0.42 : 1.05, isMoonBody(contact) ? 2.2 : 26)
  }
  if (isMoonBody(contact)) {
    if (contact.id === 'body-europa') return 0.58
    if (contact.id === 'body-mourning') return 0.64
    return 0.7
  }
  if (contact.id === 'body-helena') return 2.95
  if (contact.id === 'body-pelagos') return 2.72
  if (contact.id === 'body-ares') return 2.48
  if (contact.id === 'body-triton') return 1.58
  if (contact.id === 'body-pertam') return 1.82
  if (contact.kind === 'body') return 2.15
  return 0.82
}

function isMoonBody(contact: ShipContact) {
  return Boolean(bodyOrbitSpecs[contact.id]?.parentId)
}

function nonBodyVisualRadius(contact: ShipContact, selected: boolean) {
  const base = ['gps', 'waypoint', 'custom'].includes(contact.kind)
    ? 0.36
    : contact.kind === 'asteroid'
      ? 0.26
      : contact.kind === 'signal'
        ? 0.42
        : contact.kind === 'station'
          ? 0.66
          : 0.48
  return selected ? base * 1.38 : base
}

function moonVisualOrbitRadius(body: ShipContact, parent: ShipContact, scale = mapScale) {
  return planarDistanceMeters(parent, body) * scale
}

type SystemMapProjection = {
  scale: number
  liveFocus: boolean
}

const defaultSystemMapProjection: SystemMapProjection = {
  scale: mapScale,
  liveFocus: false,
}

function createSystemMapProjection(telemetryTrail: TelemetrySample[]): SystemMapProjection {
  // History enables range guides, not a different coordinate system. All views
  // use one scale for planets, GPS points, ships, corridors and course endpoints.
  return { ...defaultSystemMapProjection, liveFocus: telemetryTrail.some(hasTelemetryCoordinate) }
}

function displayContactPosition(
  contact: ShipContact,
  currentPosition: ShipCoordinate,
  projection: SystemMapProjection = defaultSystemMapProjection,
) {
  // Tactical mode may enlarge a planet's marker, but never move its center.
  return contactPosition(contact, currentPosition, projection.scale)
}

type PlanetEnvironment = 'earthlike' | 'moon' | 'mars' | 'ice' | 'ocean' | 'alien' | 'titan' | 'desert' | 'terrestrial' | 'airless'

type PlanetSkinProfile = {
  base: string
  low: string
  high: string
  land: string
  accent: string
  cloud: string
}

const planetSkinProfiles: Record<PlanetEnvironment, PlanetSkinProfile> = {
  earthlike: { base: '#176ca6', low: '#0a3158', high: '#65b9db', land: '#438a45', accent: '#ad8b55', cloud: '#ffffff' },
  moon: { base: '#85898c', low: '#36393d', high: '#d0d3d3', land: '#72767a', accent: '#ece5d2', cloud: '#aeb3b5' },
  mars: { base: '#ad4d2d', low: '#4b1e17', high: '#e58a54', land: '#85351f', accent: '#d8b38d', cloud: '#d9aa82' },
  ice: { base: '#b9dce4', low: '#527d99', high: '#f5ffff', land: '#dceceb', accent: '#76bcd5', cloud: '#ffffff' },
  ocean: { base: '#125d9a', low: '#082c55', high: '#4bbde4', land: '#32a584', accent: '#a8d26d', cloud: '#f1ffff' },
  alien: { base: '#263c83', low: '#171743', high: '#6f70d5', land: '#7d4ea4', accent: '#42c893', cloud: '#ddbfff' },
  titan: { base: '#a9682f', low: '#41261c', high: '#e7ac5d', land: '#7a462a', accent: '#2e302d', cloud: '#edbd79' },
  desert: { base: '#c37a3d', low: '#59301e', high: '#f1bd71', land: '#9c5630', accent: '#e3d099', cloud: '#d9a572' },
  terrestrial: { base: '#39736f', low: '#183b42', high: '#86b8a0', land: '#66884d', accent: '#a1885c', cloud: '#edf2e8' },
  airless: { base: '#747b7e', low: '#292e31', high: '#bdc4c5', land: '#62686b', accent: '#d4c8ad', cloud: '#aab0b2' },
}

function planetEnvironment(contact: ShipContact): PlanetEnvironment {
  const description = [contact.generatorName, contact.name, contact.className, contact.notes].join(' ').toLowerCase()
  if (/earthlike|earth-like|terran|temperate/.test(description)) return 'earthlike'
  if (/europa|triton|ice|icy|frozen|snow/.test(description)) return 'ice'
  if (/\bmoon\b|lunar/.test(description)) return 'moon'
  if (/\bmars\b|\bares\b|martian/.test(description)) return 'mars'
  if (/\balien\b/.test(description)) return 'alien'
  if (/pelagos|ocean|water world/.test(description)) return 'ocean'
  if (/\btitan\b|vesper/.test(description)) return 'titan'
  if (/pertam|desert|arid|dry world/.test(description)) return 'desert'
  if (contact.hasAtmosphere === false) return 'airless'
  if (contact.hasAtmosphere === true) return 'terrestrial'
  return 'airless'
}

function hashString(value: string) {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function seededRandom(seed: number) {
  let state = seed || 1
  return () => {
    state = Math.imul(1664525, state) + 1013904223
    return ((state >>> 0) / 4294967296)
  }
}

const planetTextureCache = new Map<string, THREE.Texture>()
const planetTextureLoader = new THREE.TextureLoader()
const nasaPlanetTextureUrls: Partial<Record<PlanetEnvironment, string>> = {
  earthlike: '/shipos/textures/planets/earth-blue-marble-1024.png',
  moon: '/shipos/textures/planets/moon-lro-1024.jpg',
  airless: '/shipos/textures/planets/moon-lro-1024.jpg',
  mars: '/shipos/textures/planets/mars-viking-1024.jpg',
  ice: '/shipos/textures/planets/europa-voyager-1024.jpg',
  desert: '/shipos/textures/planets/venus-magellan-1024.jpg',
}

function configurePlanetTexture(texture: THREE.Texture) {
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.ClampToEdgeWrapping
  texture.anisotropy = 4
  texture.userData.shipOsCached = true
  return texture
}

function drawPlanetBlob(
  context: CanvasRenderingContext2D,
  random: () => number,
  x: number,
  y: number,
  radiusX: number,
  radiusY: number,
  color: string,
  alpha = 1,
) {
  context.save()
  context.globalAlpha = alpha
  context.fillStyle = color
  context.beginPath()
  const points = 16
  for (let index = 0; index <= points; index += 1) {
    const angle = index / points * Math.PI * 2
    const wobble = 0.72 + random() * 0.4
    const pointX = x + Math.cos(angle) * radiusX * wobble
    const pointY = y + Math.sin(angle) * radiusY * wobble
    if (index === 0) context.moveTo(pointX, pointY)
    else context.lineTo(pointX, pointY)
  }
  context.closePath()
  context.fill()
  context.restore()
}

function createPlanetTexture(contact: ShipContact) {
  const environment = planetEnvironment(contact)
  const cacheKey = `${contact.id}:${contact.color}:${contact.generatorName || ''}:${contact.hasAtmosphere ?? 'unknown'}:${environment}`
  const cached = planetTextureCache.get(cacheKey)
  if (cached) return cached
  const nasaTextureUrl = nasaPlanetTextureUrls[environment]
  if (nasaTextureUrl) {
    const texture = configurePlanetTexture(planetTextureLoader.load(nasaTextureUrl))
    planetTextureCache.set(cacheKey, texture)
    return texture
  }
  const profile = planetSkinProfiles[environment]
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  canvas.width = 512
  canvas.height = 256
  if (context) {
    const gradient = context.createLinearGradient(0, 0, 0, canvas.height)
    gradient.addColorStop(0, profile.low)
    gradient.addColorStop(0.48, profile.base)
    gradient.addColorStop(1, profile.high)
    context.fillStyle = gradient
    context.fillRect(0, 0, canvas.width, canvas.height)

    const random = seededRandom(hashString(`${contact.id}:${environment}`))
    const oceanWorld = environment === 'earthlike' || environment === 'ocean' || environment === 'alien'
    const airless = environment === 'moon' || environment === 'airless'
    const dryWorld = environment === 'mars' || environment === 'desert' || environment === 'titan'

    if (oceanWorld || environment === 'terrestrial') {
      const landCount = environment === 'ocean' ? 8 : 18
      for (let index = 0; index < landCount; index += 1) {
        const x = random() * canvas.width
        const y = 28 + random() * (canvas.height - 56)
        const radiusX = 22 + random() * (environment === 'ocean' ? 44 : 72)
        const radiusY = 8 + random() * 26
        for (const wrap of [-canvas.width, 0, canvas.width]) {
          drawPlanetBlob(context, random, x + wrap, y, radiusX, radiusY, index % 4 === 0 ? profile.accent : profile.land, 0.82 + random() * 0.18)
        }
      }
      if (environment === 'earthlike') {
        context.fillStyle = 'rgba(245, 250, 244, 0.88)'
        context.fillRect(0, 0, canvas.width, 13)
        context.fillRect(0, canvas.height - 13, canvas.width, 13)
      }
    }

    if (dryWorld) {
      for (let index = 0; index < 38; index += 1) {
        drawPlanetBlob(context, random, random() * canvas.width, random() * canvas.height, 16 + random() * 62, 3 + random() * 12, index % 3 === 0 ? profile.accent : profile.land, 0.12 + random() * 0.22)
      }
      context.lineWidth = 1.5
      for (let index = 0; index < 18; index += 1) {
        const y = random() * canvas.height
        context.strokeStyle = hexToRgba(profile.high, 0.1 + random() * 0.14)
        context.beginPath()
        context.moveTo(0, y)
        for (let x = 0; x <= canvas.width; x += 20) context.lineTo(x, y + Math.sin((x + index * 31) / 34) * (2 + random() * 5))
        context.stroke()
      }
    }

    if (environment === 'ice') {
      context.strokeStyle = hexToRgba(profile.accent, 0.42)
      context.lineWidth = 1.2
      for (let index = 0; index < 34; index += 1) {
        let x = random() * canvas.width
        let y = random() * canvas.height
        context.beginPath()
        context.moveTo(x, y)
        for (let step = 0; step < 5; step += 1) {
          x += random() * 42 - 21
          y += 9 + random() * 24
          context.lineTo(x, y)
        }
        context.stroke()
      }
    }

    const craterCount = airless ? 78 : dryWorld ? 28 : environment === 'ice' ? 12 : 4
    for (let index = 0; index < craterCount; index += 1) {
      const x = random() * canvas.width
      const y = random() * canvas.height
      const radius = (airless ? 2.2 : 1.4) + random() * (airless ? 8 : 4)
      context.fillStyle = hexToRgba(profile.low, 0.18 + random() * 0.2)
      context.beginPath()
      context.ellipse(x, y, radius * (1.2 + random()), radius * 0.72, random() * Math.PI, 0, Math.PI * 2)
      context.fill()
      context.strokeStyle = hexToRgba(profile.high, 0.08)
      context.stroke()
    }

    const cloudCount = contact.hasAtmosphere === false || airless ? 0 : environment === 'mars' ? 5 : environment === 'titan' ? 12 : 22
    if (cloudCount) {
      for (let index = 0; index < cloudCount; index += 1) {
        const x = random() * canvas.width
        const y = random() * canvas.height
        context.strokeStyle = hexToRgba(profile.cloud, environment === 'titan' ? 0.12 + random() * 0.12 : 0.16 + random() * 0.24)
        context.lineWidth = 2 + random() * (environment === 'titan' ? 12 : 7)
        context.beginPath()
        context.moveTo(x, y)
        context.bezierCurveTo(
          x + 40 + random() * 120,
          y - 24 + random() * 48,
          x + 110 + random() * 160,
          y - 18 + random() * 44,
          x + 220 + random() * 160,
          y + random() * 38 - 19,
        )
        context.stroke()
      }
    }

    const shade = context.createLinearGradient(0, 0, canvas.width, 0)
    shade.addColorStop(0, 'rgba(0, 0, 0, 0.2)')
    shade.addColorStop(0.48, 'rgba(255, 255, 255, 0.08)')
    shade.addColorStop(1, 'rgba(0, 0, 0, 0.24)')
    context.fillStyle = shade
    context.fillRect(0, 0, canvas.width, canvas.height)
  }

  const texture = configurePlanetTexture(new THREE.CanvasTexture(canvas))
  planetTextureCache.set(cacheKey, texture)
  return texture
}

function hexToRgba(hex: string, alpha: number) {
  const clean = hex.replace('#', '')
  const normalized = clean.length === 3 ? clean.split('').map((value) => value + value).join('') : clean
  const value = Number.parseInt(normalized, 16)
  const red = (value >> 16) & 255
  const green = (value >> 8) & 255
  const blue = value & 255
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`
}

function disposeMaterial(material?: THREE.Material | THREE.Material[]) {
  if (!material) return
  const materials = Array.isArray(material) ? material : [material]
  materials.forEach((item) => {
    const maybeTextured = item as THREE.Material & { map?: THREE.Texture }
    if (!maybeTextured.map?.userData.shipOsCached) maybeTextured.map?.dispose()
    item.dispose()
  })
}

function createBodyLabel(text: string, color: string, selected: boolean) {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  const labelText = text.length > 60 ? text.slice(0, 59) + '…' : text
  if (context) context.font = '700 52px "Rajdhani", "IBM Plex Mono", sans-serif'
  canvas.width = Math.max(512, Math.ceil(context?.measureText(labelText).width ?? 480) + 40)
  canvas.height = 128
  if (context) {
    context.clearRect(0, 0, canvas.width, canvas.height)
    context.globalAlpha = 1
    context.font = '700 52px "Rajdhani", "IBM Plex Mono", sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.lineJoin = 'round'
    context.lineWidth = selected ? 11 : 9
    context.strokeStyle = 'rgba(0, 0, 0, 0.92)'
    context.strokeText(labelText, canvas.width / 2, 58)
    context.shadowColor = color
    context.shadowBlur = selected ? 20 : 12
    context.fillStyle = selected ? '#fff4d8' : '#f4eadb'
    context.fillText(labelText, canvas.width / 2, 58)
    context.shadowBlur = 0
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  const material = new THREE.SpriteMaterial({
    map: texture,
    depthTest: false,
    depthWrite: false,
    opacity: selected ? 1 : 0.84,
    transparent: true,
  })
  const sprite = new THREE.Sprite(material)
  sprite.userData.labelAspectMultiplier = canvas.width / 512
  sprite.userData.labelPriority = selected ? 2 : 1
  sprite.scale.set(17, 4.25, 1)
  sprite.renderOrder = 10
  return sprite
}

function createContactDotMarker(color: string, selected = false) {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  canvas.width = 128
  canvas.height = 128
  if (context) {
    const center = canvas.width / 2
    context.clearRect(0, 0, canvas.width, canvas.height)
    const halo = context.createRadialGradient(center, center, 2, center, center, selected ? 52 : 44)
    halo.addColorStop(0, color)
    halo.addColorStop(0.2, color)
    halo.addColorStop(0.45, hexToRgba(color, selected ? 0.52 : 0.34))
    halo.addColorStop(1, hexToRgba(color, 0))
    context.fillStyle = halo
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.shadowColor = color
    context.shadowBlur = selected ? 22 : 14
    context.fillStyle = selected ? '#fff4d8' : color
    context.beginPath()
    context.arc(center, center, selected ? 15 : 12, 0, Math.PI * 2)
    context.fill()
    context.shadowBlur = 0
    context.strokeStyle = selected ? '#fff4d8' : hexToRgba(color, 0.96)
    context.lineWidth = selected ? 5 : 3
    context.beginPath()
    context.arc(center, center, selected ? 28 : 22, 0, Math.PI * 2)
    context.stroke()
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  const material = new THREE.SpriteMaterial({
    map: texture,
    depthTest: false,
    depthWrite: false,
    opacity: selected ? 1 : 0.96,
    sizeAttenuation: false,
    transparent: true,
  })
  const sprite = new THREE.Sprite(material)
  const size = selected ? 0.082 : 0.064
  sprite.scale.set(size, size, 1)
  sprite.renderOrder = selected ? 28 : 24
  return sprite
}

function createGpsCrosshairMarker(color: string, selected = false, count?: number) {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  canvas.width = 128
  canvas.height = 128
  if (context) {
    const center = canvas.width / 2
    const innerGap = selected ? 13 : 15
    const armEnd = selected ? 58 : 55
    context.clearRect(0, 0, canvas.width, canvas.height)
    context.lineCap = 'square'
    context.lineJoin = 'miter'
    context.shadowColor = color
    context.shadowBlur = selected ? 18 : 12
    context.strokeStyle = selected ? '#fff4d8' : color
    context.lineWidth = selected ? 6 : 5
    context.beginPath()
    context.moveTo(center, center - armEnd)
    context.lineTo(center, center - innerGap)
    context.moveTo(center, center + innerGap)
    context.lineTo(center, center + armEnd)
    context.moveTo(center - armEnd, center)
    context.lineTo(center - innerGap, center)
    context.moveTo(center + innerGap, center)
    context.lineTo(center + armEnd, center)
    context.stroke()
    context.shadowBlur = 0
    context.strokeStyle = selected ? '#fff4d8' : hexToRgba(color, 0.92)
    context.lineWidth = selected ? 4 : 3
    context.beginPath()
    context.arc(center, center, selected ? 30 : 27, 0, Math.PI * 2)
    context.stroke()
    if (count !== undefined) {
      context.fillStyle = '#04110b'
      context.beginPath(); context.arc(center, center, 25, 0, Math.PI * 2); context.fill()
      context.fillStyle = '#e6fff1'
      context.font = `bold ${count > 99 ? 21 : 28}px sans-serif`
      context.textAlign = 'center'; context.textBaseline = 'middle'
      context.fillText(String(count), center, center + 1)
    }
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  const material = new THREE.SpriteMaterial({
    map: texture,
    depthTest: false,
    depthWrite: false,
    opacity: selected ? 1 : 0.96,
    sizeAttenuation: false,
    transparent: true,
  })
  const sprite = new THREE.Sprite(material)
  const size = count !== undefined ? 0.12 : selected ? 0.09 : 0.072
  sprite.scale.set(size, size, 1)
  sprite.renderOrder = selected ? 28 : 24
  return sprite
}

function setMapLabelScale(
  label: THREE.Sprite,
  width: number,
  height: number,
  minZoomScale = 0.34,
  maxZoomScale = 1.16,
  referenceDistance = 150,
) {
  const scaledWidth = width * mapLabelSizeMultiplier * (Number(label.userData.labelAspectMultiplier) || 1)
  const scaledHeight = height * mapLabelSizeMultiplier
  label.scale.set(scaledWidth, scaledHeight, 1)
  label.userData.baseLabelScale = { x: scaledWidth, y: scaledHeight }
  label.userData.labelScaleLimits = { min: minZoomScale, max: maxZoomScale }
  label.userData.labelScaleReferenceDistance = referenceDistance
}

function updateMapLabelZoomScale(root: THREE.Object3D, camera: THREE.Camera, target: THREE.Vector3, viewportHeight = 600) {
  const distance = camera.position.distanceTo(target)
  const labels: THREE.Object3D[] = []
  root.traverse((object) => {
    if (object.visible && object.userData.baseLabelScale) labels.push(object)
  })
  const occupied: { x: number; y: number; width: number; height: number }[] = []
  const cameraUp = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion)
  labels.sort((a, b) => (b.userData.labelPriority || 0) - (a.userData.labelPriority || 0))
  labels.forEach((object) => {
    const baseScale = object.userData.baseLabelScale as { x: number; y: number } | undefined
    if (!baseScale) return
    object.userData.labelAnchor ??= object.position.clone()
    object.position.copy(object.userData.labelAnchor)
    const limits = object.userData.labelScaleLimits as { min: number; max: number } | undefined
    const referenceDistance = Number(object.userData.labelScaleReferenceDistance) || 150
    const zoomScale = clampNumber(distance / referenceDistance, limits?.min ?? 0.34, limits?.max ?? 1.16)
    // Keep glyphs readable (~14 CSS pixels minimum) even when zoomed out on a tablet.
    let height = baseScale.y * zoomScale
    let unitsPerPixel = 0
    if (camera instanceof THREE.PerspectiveCamera) {
      const depth = object.getWorldPosition(new THREE.Vector3()).sub(camera.position).dot(camera.getWorldDirection(new THREE.Vector3()))
      unitsPerPixel = 2 * Math.max(0, depth) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.max(1, viewportHeight)
      height = Math.max(height, unitsPerPixel * 40)
    }
    object.scale.set(height * baseScale.x / baseScale.y, height, 1)
    if (unitsPerPixel <= 0 || !(camera instanceof THREE.PerspectiveCamera)) return
    const worldAnchor = object.getWorldPosition(new THREE.Vector3())
    const screen = worldAnchor.clone().project(camera)
    if (screen.z < -1 || screen.z > 1) return
    const rect = { x: (screen.x + 1) * viewportHeight * camera.aspect / 2, y: (1 - screen.y) * viewportHeight / 2, width: object.scale.x / unitsPerPixel, height: height / unitsPerPixel * 0.6 }
    const originalY = rect.y
    for (let step = 0; step < 16; step++) {
      if (!occupied.some(other => Math.abs(rect.x - other.x) < (rect.width + other.width) / 2 + 4 && Math.abs(rect.y - other.y) < (rect.height + other.height) / 2 + 4)) break
      const offset = Math.ceil((step + 1) / 2) * (rect.height + 6)
      rect.y = originalY + (step % 2 === 0 ? -offset : offset)
    }
    occupied.push(rect)
    const shifted = worldAnchor.addScaledVector(cameraUp, (originalY - rect.y) * unitsPerPixel)
    object.position.copy(object.parent ? object.parent.worldToLocal(shifted) : shifted)
  })
}

function disableMapPicking<T extends THREE.Object3D>(object: T) {
  object.raycast = () => undefined
  return object
}

function createHorizontalCirclePoints(radius: number, y = -0.08, segments = orbitLineSegments) {
  const points: THREE.Vector3[] = []
  for (let index = 0; index < segments; index += 1) {
    const theta = (index / segments) * Math.PI * 2
    points.push(new THREE.Vector3(Math.cos(theta) * radius, y, Math.sin(theta) * radius))
  }
  return points
}

function addDefenseEnvelope(
  markerGroup: THREE.Group,
  position: THREE.Vector3,
  mapProjectionScale: number,
  selected: boolean,
  color = '#3dff93',
  ranges = defenseEnvelopeRingsMeters,
) {
  ranges.forEach((rangeMeters, index) => {
    const radius = rangeMeters * mapProjectionScale
    if (radius < 0.56 || radius > 240) return
    const isInnerRing = index === 0
    const shell = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 40, 18),
      new THREE.MeshBasicMaterial({
        color,
        depthWrite: false,
        opacity: isInnerRing ? (selected ? 0.15 : 0.09) : (selected ? 0.095 : 0.052),
        transparent: true,
        wireframe: true,
      }),
    )
    shell.position.copy(position)
    shell.renderOrder = 2
    disableMapPicking(shell)
    markerGroup.add(shell)

    const ring = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(createHorizontalCirclePoints(radius, -0.06)),
      new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity: isInnerRing ? (selected ? 0.78 : 0.52) : (selected ? 0.56 : 0.34),
      }),
    )
    ring.position.copy(position)
    ring.renderOrder = 3
    ring.userData.defenseEnvelopeMeters = rangeMeters
    disableMapPicking(ring)
    markerGroup.add(ring)
  })
}

function createShipVectorGeometry(selected: boolean) {
  const geometry = new THREE.ConeGeometry(selected ? 0.94 : 0.78, selected ? 3.12 : 2.58, 3, 1)
  geometry.rotateX(Math.PI / 2)
  geometry.rotateZ(Math.PI / 6)
  return geometry
}

function latestMotionVector(telemetryTrail: TelemetrySample[]) {
  const velocitySample = telemetryTrail.find((sample) => {
    const velocityMagnitude = Math.hypot(
      Number(sample.velocityX) || 0,
      Number(sample.velocityY) || 0,
      Number(sample.velocityZ) || 0,
    )
    return velocityMagnitude > 0.05
  })
  if (velocitySample) {
    return new THREE.Vector3(
      Number(velocitySample.velocityX) || 0,
      (Number(velocitySample.velocityY) || 0) * 0.72,
      Number(velocitySample.velocityZ) || 0,
    ).normalize()
  }

  const latestCoordinate = coordinateFromTelemetry(telemetryTrail[0] ?? {})
  const previousCoordinate = coordinateFromTelemetry(telemetryTrail[1] ?? {})
  if (latestCoordinate && previousCoordinate) {
    const travelVector = new THREE.Vector3(
      latestCoordinate.x - previousCoordinate.x,
      (latestCoordinate.y - previousCoordinate.y) * 0.72,
      latestCoordinate.z - previousCoordinate.z,
    )
    if (travelVector.lengthSq() > 0.0001) return travelVector.normalize()
  }

  return new THREE.Vector3(0, 0, 1)
}

function latestShipAttitude(attitudeTelemetry: TelemetryPacket | null, telemetryTrail: TelemetrySample[]) {
  const attitudePacket = attitudeTelemetry
    ?? telemetryTrail.find((sample) => Boolean(normalizeTelemetryVector(telemetryVectorFromKeys(sample, 'forwardX', 'forwardY', 'forwardZ'))))
    ?? null
  const reportedForward = normalizeTelemetryVector(telemetryVectorFromKeys(attitudePacket, 'forwardX', 'forwardY', 'forwardZ'))
  const reportedUp = normalizeTelemetryVector(telemetryVectorFromKeys(attitudePacket, 'upX', 'upY', 'upZ'))
  const forward = reportedForward
    ? new THREE.Vector3(reportedForward.x, reportedForward.y * 0.72, reportedForward.z).normalize()
    : latestMotionVector(telemetryTrail)
  const up = reportedUp
    ? new THREE.Vector3(reportedUp.x, reportedUp.y * 0.72, reportedUp.z)
    : new THREE.Vector3(0, 1, 0)

  up.addScaledVector(forward, -up.dot(forward))
  if (up.lengthSq() < 0.0001) {
    up.copy(Math.abs(forward.y) < 0.92 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0))
    up.addScaledVector(forward, -up.dot(forward))
  }
  up.normalize()

  return { forward, up, source: reportedForward ? 'attitude' as const : 'motion' as const }
}

function focusMapCameraOn(camera: THREE.PerspectiveCamera, controls: OrbitControls, focusPosition: THREE.Vector3) {
  const previousTarget = controls.target.clone()
  const shift = focusPosition.clone().sub(previousTarget)
  camera.position.add(shift)
  controls.target.copy(focusPosition)
  controls.update()
}

function createInitialWaves(): Wave[] { return [] }

function createInitialLogs(): ShipLog[] { return [] }

function createInitialBankEntries(): BankEntry[] { return [] }



function normalizeWaveChannel(wave: Pick<Wave, 'channel'>): WaveChannel {
  return wave.channel ?? 'wave'
}

function normalizeWavePriority(wave: Pick<Wave, 'priority'>): WavePriority {
  return wave.priority ?? 'routine'
}

function waveChannelLabel(channel?: WaveChannel) {
  const normalized = channel ?? 'wave'
  return waveChannelOptions.find((option) => option.id === normalized)?.label ?? normalized
}

function wavePriorityLabel(priority?: WavePriority) {
  const normalized = priority ?? 'routine'
  return wavePriorityOptions.find((option) => option.id === normalized)?.label ?? normalized
}

function isHailChannel(channel?: WaveChannel) {
  const normalized = channel ?? 'wave'
  return normalized === 'hail' || normalized === 'ship-to-ship' || normalized === 'ship-to-shore' || normalized === 'docking'
}

function baseWaveSubject(subject: string) {
  return subject.replace(/^re:\s*/i, '').trim() || 'Untitled Wave'
}

function waveThreadKey(wave: Wave) {
  return [
    wave.network.trim().toLowerCase(),
    wave.crewTarget || 'ship',
    wave.contactId || wave.contactName || '',
    baseWaveSubject(wave.subject).toLowerCase(),
  ].join('|')
}

function waveMatchesFolder(wave: Wave, folder: EchoMailFolder) {
  if (folder === 'all') return true
  if (folder === 'inbox') return wave.direction === 'incoming'
  if (folder === 'sent') return wave.direction === 'outgoing'
  if (folder === 'pending') return wave.status === 'awaiting-response'
  if (folder === 'hails') return isHailChannel(wave.channel)
  return true
}

function waveMatchesSearch(wave: Wave, searchText: string) {
  const terms = normalizeContactSearchText(searchText).split(' ').filter(Boolean)
  if (!terms.length) return true
  const haystack = [
    wave.network,
    wave.from,
    wave.to,
    wave.subject,
    wave.body,
    wave.crewTarget,
    wave.contactName,
    wavePriorityLabel(wave.priority),
    waveChannelLabel(wave.channel),
    wave.clearanceStatus,
  ].map((value) => String(value || '')).join(' ').toLowerCase()
  return terms.every((term) => haystack.includes(term))
}

function createEchoMailThreads(waves: Wave[], folder: EchoMailFolder, searchText: string): EchoMailThread[] {
  const groups = new Map<string, Wave[]>()
  waves
    .filter((wave) => waveMatchesFolder(wave, folder) && waveMatchesSearch(wave, searchText))
    .forEach((wave) => {
      const key = waveThreadKey(wave)
      groups.set(key, [...(groups.get(key) ?? []), wave])
    })

  return Array.from(groups.entries())
    .map(([key, items]) => {
      const sorted = [...items].sort((left, right) => right.createdAt - left.createdAt)
      const latest = sorted[0]
      return {
        key,
        waves: sorted,
        latest,
        pendingCount: sorted.filter((wave) => wave.status === 'awaiting-response').length,
        incomingCount: sorted.filter((wave) => wave.direction === 'incoming').length,
        priority: normalizeWavePriority(latest),
        channel: normalizeWaveChannel(latest),
        contactId: latest.contactId,
        contactName: latest.contactName,
      }
    })
    .sort((left, right) => right.latest.createdAt - left.latest.createdAt)
}

function echoMailFolderCounts(waves: Wave[]) {
  return echoMailFolders.reduce((counts, folder) => {
    counts[folder.id] = waves.filter((wave) => waveMatchesFolder(wave, folder.id)).length
    return counts
  }, {} as Record<EchoMailFolder, number>)
}

function waveSnippet(body: string) {
  const clean = body.replace(/\s+/g, ' ').trim()
  return clean.length > 180 ? `${clean.slice(0, 177)}...` : clean
}

function waveTimeLabel(stamp: number) {
  return new Date(stamp).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function dockingFeeForWave(wave: Wave) {
  if (wave.feesCredits && wave.feesCredits > 0) return wave.feesCredits
  const channel = normalizeWaveChannel(wave)
  const base = channel === 'docking' ? 3200 : channel === 'ship-to-shore' ? 2200 : channel === 'hail' ? 800 : 0
  if (!base) return 0
  const variation = hashString(`${wave.network}-${wave.to}-${wave.subject}`) % 2800
  return Math.round((base + variation) / 50) * 50
}

function relayNetworkForContact(contact: ShipContact) {
  const faction = contactFactionName(contact)
  if (relayNetworks.includes(faction)) return faction
  return relayNetworks[0]
}

function recipientForHailTarget(contact: ShipContact) {
  const title = contactFileTitle(contact)
  if (contact.kind === 'body') return `${title} Surface Control`
  if (contact.kind === 'ship') return title
  if (contact.kind === 'relay') return title
  if (contact.kind === 'station') return `${title} Traffic Control`
  return `${title} Control`
}

function channelForHailTarget(contact: ShipContact): WaveChannel {
  if (contact.kind === 'ship') return 'ship-to-ship'
  if (contact.kind === 'body') return 'ship-to-shore'
  if (contact.kind === 'station') return 'docking'
  return 'hail'
}

function hailableContact(contact: ShipContact) {
  if (contact.id === currentShipContactId || contact.kind === 'asteroid' || contact.kind === 'gps') return false
  return ['body', 'relay', 'ship', 'station', 'signal', 'custom', 'waypoint', 'radar'].includes(contact.kind)
}

function hailRangeState(distance: number) {
  if (distance <= 8000) return 'Inside defense traffic envelope'
  if (distance <= 50000) return 'Local control space'
  if (distance <= 250000) return 'Approach-control range'
  return 'Long-range wave'
}

function createHailDraftForContact(contact: ShipContact, currentPosition: ShipCoordinate): WaveDraft {
  const title = contactFileTitle(contact)
  const channel = channelForHailTarget(contact)
  const purpose = channel === 'docking'
    ? 'berthing clearance'
    : channel === 'ship-to-shore'
      ? 'landing rights'
      : channel === 'ship-to-ship'
        ? 'traffic coordination'
        : 'channel handshake'
  const distance = distanceMeters(currentPosition, contact)
  const network = relayNetworkForContact(contact)
  return {
    network,
    to: recipientForHailTarget(contact),
    subject: `Hail: ${title} ${purpose}`,
    body: [
      `${shipName} to ${recipientForHailTarget(contact)}.`,
      `Requesting ${purpose} for Local player.`,
      `Current GPS ${formatCoord(currentPosition.x)}:${formatCoord(currentPosition.y)}:${formatCoord(currentPosition.z)}; contact range ${formatKm(distance)}.`,
      'Fictional hail draft. Enter your identity and purpose; no game transmission will be sent.',
      'Please advise approach corridor, pad or berth assignment, local fees, transponder requirements, and any weapons-safe or customs constraints.',
    ].join(' '),
    crewTarget: '',
    priority: channel === 'docking' || channel === 'ship-to-shore' ? 'priority' : 'routine',
    channel,
    contactId: contact.id,
  }
}

function generateRelayReply(wave: Wave): Wave { return { id: 'story-reply-' + Date.now(), direction: 'incoming', network: wave.network, from: wave.to || 'Fictional correspondent', to: wave.from, subject: 'Re: ' + wave.subject, body: 'Simulated acknowledgement. Decide what happens next in your story; this message is not a game transmission or clearance.', createdAt: Date.now(), status: 'received', priority: wave.priority, channel: wave.channel, contactId: wave.contactId, contactName: wave.contactName } }

function createRandomWave(crewMembers: CrewMember[]): Wave { return { id: 'story-prompt-' + Date.now(), direction: 'incoming', network: 'Local story channel', from: 'Story prompt (fiction)', to: crewMembers[0]?.name || 'Player', subject: 'An optional beginning', body: 'You pause on the surface of an unfamiliar world. What is your next small goal: shelter, power, exploration, or something else? This is a writing prompt, not a detected event.', createdAt: Date.now(), status: 'received', priority: 'routine', channel: 'wave' } }

function contactPosition(contact: ShipCoordinate, currentPosition: ShipCoordinate, scale = mapScale) {
  return new THREE.Vector3(
    (contact.x - currentPosition.x) * scale,
    (contact.y - currentPosition.y) * scale * 0.72,
    (contact.z - currentPosition.z) * scale,
  )
}

function ShipSystemMap({
  contacts: inputContacts,
  gpsContacts,
  fleetContactIds,
  preferenceScope,
  gpsVisible = true,
  onEnableGps,
  encounterMemory: inputEncounterMemory,
  systemBodies,
  currentPosition,
  currentShipContact,
  flightRoutes,
  travelCorridors,
  rangeArc,
  focusContactId,
  focusRequestId,
  projectedContact: inputProjectedContact,
  selectedContactId,
  bodyScaleMode,
  cameraMode,
  attitudeTelemetry,
  nonPlayerGridLabelsVisible,
  pinnedContactLabels,
  onSelectContact,
  telemetryTrail,
}: {
  contacts: ShipContact[]
  gpsContacts: ShipContact[]
  fleetContactIds: ReadonlySet<string>
  preferenceScope: string
  gpsVisible?: boolean
  onEnableGps?: () => void
  encounterMemory: EncounterMemoryContact[]
  systemBodies: ShipContact[]
  currentPosition: ShipCoordinate
  currentShipContact: ShipContact
  flightRoutes: FlightRoutePlan[]
  travelCorridors: TravelCorridor[]
  rangeArc: RangeArc | null
  focusContactId: string
  focusRequestId: number
  projectedContact: ShipContact | null
  selectedContactId: string | null
  bodyScaleMode: BodyScaleMode
  cameraMode: MapCameraMode
  attitudeTelemetry: TelemetryPacket | null
  nonPlayerGridLabelsVisible: boolean
  pinnedContactLabels: Record<string, boolean>
  onSelectContact: (id: string) => void
  telemetryTrail: TelemetrySample[]
}) {
  const [preferences, updatePreferences] = useMapPreferences(preferenceScope)
  const [gpsSearch, setGpsSearch] = useState('')
  const hiddenGpsIds = useMemo(() => new Set(preferences.hiddenGpsIds), [preferences.hiddenGpsIds])
  const allGps = useMemo(() => [...new Map(gpsContacts.filter(contact => contact.kind === 'gps').map(contact => [contact.id, contact])).values()].sort((a, b) => a.name.localeCompare(b.name)), [gpsContacts])
  const contacts = useMemo(() => [...inputContacts.filter(contact => contact.kind !== 'gps'), ...allGps.filter(contact => mapGpsVisible(contact.id, hiddenGpsIds, gpsVisible))], [inputContacts, allGps, hiddenGpsIds, gpsVisible])
  // GPS memory must not leave ghost markers behind the checklist's visibility state.
  const encounterMemory = useMemo(() => inputEncounterMemory.filter(contact => contact.kind !== 'gps'), [inputEncounterMemory])
  const projectedContact = inputProjectedContact?.kind === 'gps' && !mapGpsVisible(inputProjectedContact.id, hiddenGpsIds, gpsVisible) ? null : inputProjectedContact
  const searchedGps = allGps.filter(contact => contact.name.toLowerCase().includes(gpsSearch.trim().toLowerCase()))
  const setGpsShown = (ids: string[], visible: boolean) => {
    updatePreferences(previous => setGpsVisibility(previous, ids, visible))
    if (visible && !gpsVisible) onEnableGps?.()
  }
  const [hover, setHover] = useState<{ name: string; x: number; y: number } | null>(null)
  const contactNamesRef = useRef(new Map<string, string>())
  contactNamesRef.current = new Map([...contacts, currentShipContact].map(contact => [contact.id, contact.name]))
  const mountRef = useRef<HTMLDivElement | null>(null)
  const sceneRef = useRef<THREE.Scene | null>(null)
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null)
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null)
  const controlsRef = useRef<OrbitControls | null>(null)
  const markerGroupRef = useRef<THREE.Group | null>(null)
  const focusedContactIdRef = useRef<string | null>(null)
  const focusedPositionRef = useRef<THREE.Vector3 | null>(null)
  const focusedRequestRef = useRef(0)
  const cameraModeRef = useRef<MapCameraMode>('overhead')
  const overheadCameraRef = useRef<{ position: THREE.Vector3; target: THREE.Vector3 } | null>(null)
  const onSelectContactRef = useRef(onSelectContact)
  onSelectContactRef.current = onSelectContact
  const [groupGps, setGroupGps] = useState(true)
  const [gpsGroups, setGpsGroups] = useState<string[][]>([])
  const [openGpsGroup, setOpenGpsGroup] = useState<string[] | null>(null)
  const gpsPickerRef = useRef<HTMLElement | null>(null)
  const groupGpsRef = useRef(groupGps)
  groupGpsRef.current = groupGps
  const gpsLayerRef = useRef<ReturnType<typeof createGpsClusterLayer> | null>(null)
  const gpsMembers = openGpsGroup ? contacts.filter(contact => contact.kind === 'gps' && openGpsGroup.includes(contact.id)) : []
  useEffect(() => { if (openGpsGroup) gpsPickerRef.current?.focus() }, [openGpsGroup])
  useEffect(() => { setHover(null); setOpenGpsGroup(null) }, [preferenceScope, hiddenGpsIds, gpsVisible])

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return

    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#020507')

    const camera = new THREE.PerspectiveCamera(54, 1, 0.05, 2200)
    camera.position.set(0, 72, 148)

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    mount.appendChild(renderer.domElement)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controls.enablePan = true
    controls.screenSpacePanning = true
    controls.zoomSpeed = 1.05
    controls.panSpeed = 1.12
    controls.minDistance = 1.35
    controls.maxDistance = 760

    const markerGroup = new THREE.Group()
    scene.add(markerGroup)

    const ambient = new THREE.AmbientLight('#9adbcf', 0.48)
    scene.add(ambient)
    const key = new THREE.PointLight('#7de8d2', 3.1, 520)
    key.position.set(28, 58, 24)
    scene.add(key)
    const rim = new THREE.DirectionalLight('#f6b94d', 1.1)
    rim.position.set(-42, 36, -60)
    scene.add(rim)

    const grid = new THREE.GridHelper(340, 34, '#31534f', '#182623')
    grid.position.y = -0.2
    scene.add(grid)

    const starPositions: number[] = []
    for (let index = 0; index < 900; index += 1) {
      const a = index * 12.9898
      const b = index * 78.233
      const x = (Math.sin(a) * 43758.5453 % 1) * 520
      const y = (Math.sin(b) * 24634.6345 % 1) * 340
      const z = (Math.cos(a + b) * 34654.223 % 1) * 520
      starPositions.push(x, y, z)
    }
    const stars = new THREE.BufferGeometry()
    stars.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3))
    scene.add(new THREE.Points(stars, new THREE.PointsMaterial({ color: '#f1e2c6', size: 0.72, transparent: true, opacity: 0.78 })))

    const resize = () => {
      const width = Math.max(320, mount.clientWidth)
      const height = Math.max(180, mount.clientHeight)
      renderer.setSize(width, height)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
    }
    resize()

    const resizeObserver = new ResizeObserver(resize)
    resizeObserver.observe(mount)

    let animationFrame = 0
    const animate = () => {
      if (document.hidden) {
        animationFrame = 0
        return
      }
      controls.update()
      gpsLayerRef.current?.update(groupGpsRef.current)
      markerGroup.children.forEach((child) => {
        if (typeof child.userData.spinRate === 'number') child.rotation.y += child.userData.spinRate
      })
      updateMapLabelZoomScale(markerGroup, camera, controls.target, renderer.domElement.clientHeight)
      renderer.render(scene, camera)
      animationFrame = window.requestAnimationFrame(animate)
    }
    const startAnimation = () => {
      if (!document.hidden && animationFrame === 0) animationFrame = window.requestAnimationFrame(animate)
    }
    const handleVisibilityChange = () => {
      if (document.hidden && animationFrame !== 0) {
        window.cancelAnimationFrame(animationFrame)
        animationFrame = 0
      } else {
        startAnimation()
      }
    }
    startAnimation()
    document.addEventListener('visibilitychange', handleVisibilityChange)

    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    let pointerDownPosition: { x: number; y: number } | null = null
    const pickContact = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect()
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(pointer, camera)
      return raycaster.intersectObjects(markerGroup.children.filter(child => child.visible), false)
        .find(item => typeof item.object.userData.contactId === 'string' || Array.isArray(item.object.userData.gpsClusterIds))?.object
    }
    const clearHover = () => { setHover(null); renderer.domElement.style.cursor = '' }
    const handlePointerMove = (event: PointerEvent) => {
      if (event.buttons || pointerDownPosition) { clearHover(); return }
      const picked = pickContact(event)
      const cluster = picked?.userData.gpsClusterIds as string[] | undefined
      const name = cluster ? `${cluster.length} GPS points · click to choose` : contactNamesRef.current.get(picked?.userData.contactId)
      if (!name) { clearHover(); return }
      const rect = renderer.domElement.getBoundingClientRect()
      renderer.domElement.style.cursor = 'pointer'
      setHover({ name, x: Math.max(8, Math.min(event.clientX - rect.left + 14, rect.width - 250)), y: Math.max(8, Math.min(event.clientY - rect.top + 14, rect.height - 70)) })
    }
    const handlePointerLeave = () => { pointerDownPosition = null; clearHover() }
    const handlePointerDown = (event: PointerEvent) => {
      clearHover()
      pointerDownPosition = { x: event.clientX, y: event.clientY }
    }
    const handlePointerUp = (event: PointerEvent) => {
      if (!pointerDownPosition) return
      const movement = Math.hypot(event.clientX - pointerDownPosition.x, event.clientY - pointerDownPosition.y)
      pointerDownPosition = null
      if (movement > 6) return

      const picked = pickContact(event)
      const cluster = picked?.userData.gpsClusterIds
      if (cluster) { setOpenGpsGroup(cluster); return }
      const contactId = picked?.userData.contactId
      if (typeof contactId === 'string') {
        onSelectContactRef.current(contactId)
      }
    }
    renderer.domElement.addEventListener('pointerdown', handlePointerDown)
    renderer.domElement.addEventListener('pointerup', handlePointerUp)
    renderer.domElement.addEventListener('pointermove', handlePointerMove)
    renderer.domElement.addEventListener('pointerleave', handlePointerLeave)
    renderer.domElement.addEventListener('pointercancel', handlePointerLeave)
    controls.addEventListener('start', clearHover)

    sceneRef.current = scene
    cameraRef.current = camera
    rendererRef.current = renderer
    controlsRef.current = controls
    markerGroupRef.current = markerGroup

    return () => {
      gpsLayerRef.current?.dispose()
      gpsLayerRef.current = null
      window.cancelAnimationFrame(animationFrame)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown)
      renderer.domElement.removeEventListener('pointerup', handlePointerUp)
      renderer.domElement.removeEventListener('pointermove', handlePointerMove)
      renderer.domElement.removeEventListener('pointerleave', handlePointerLeave)
      renderer.domElement.removeEventListener('pointercancel', handlePointerLeave)
      controls.removeEventListener('start', clearHover)
      resizeObserver.disconnect()
      controls.dispose()
      renderer.dispose()
      mount.removeChild(renderer.domElement)
      scene.clear()
    }
  }, [])

  useEffect(() => {
    const markerGroup = markerGroupRef.current
    if (!markerGroup) return
    gpsLayerRef.current?.dispose()
    gpsLayerRef.current = null

    markerGroup.children.forEach((child) => {
      const object = child as THREE.Object3D & { geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[] }
      object.geometry?.dispose()
      disposeMaterial(object.material)
    })
    markerGroup.clear()

    const selectedContact = selectedContactId === currentShipContact.id
      ? currentShipContact
      : contacts.find((contact) => contact.id === selectedContactId) ?? null
    const focusedContact = focusContactId === currentShipContact.id
      ? currentShipContact
      : contacts.find((contact) => contact.id === focusContactId) ?? currentShipContact
    const mapProjection = createSystemMapProjection(telemetryTrail)
    const shipAttitude = latestShipAttitude(attitudeTelemetry, telemetryTrail)
    const shipVector = shipAttitude.forward
    const shipUp = shipAttitude.up
    const forwardDirection = shipVector.clone()
    const speedMetersPerSecond = Math.max(0, Number(attitudeTelemetry?.speed) || 0)
    const courseProjectionMeters = clampNumber(Math.max(25000, speedMetersPerSecond * 60), 25000, 250000)
    const courseProjectionLength = clampNumber(courseProjectionMeters * mapProjection.scale, 14, 180)
    const courseProjectionEnd = forwardDirection.clone().multiplyScalar(courseProjectionLength)
    const focusedPosition = focusedContact.id === currentShipContact.id
      ? new THREE.Vector3(0, 0, 0)
      : displayContactPosition(focusedContact, currentPosition, mapProjection)
    const controls = controlsRef.current
    const camera = cameraRef.current
    const previousCameraMode = cameraModeRef.current
    if (controls && camera && cameraMode === 'overhead' && previousCameraMode === 'forward') {
      controls.enabled = true
      camera.fov = 54
      camera.up.set(0, 1, 0)
      if (overheadCameraRef.current) {
        camera.position.copy(overheadCameraRef.current.position)
        controls.target.copy(overheadCameraRef.current.target)
      } else {
        camera.position.set(0, 72, 148)
        controls.target.set(0, 0, 0)
      }
      camera.updateProjectionMatrix()
      controls.update()
    }
    const shouldRefocus = focusedContactIdRef.current !== focusedContact.id
      || focusedRequestRef.current !== focusRequestId
      || !focusedPositionRef.current
      || focusedPositionRef.current.distanceToSquared(focusedPosition) > 0.0001
    if (controls && camera && cameraMode === 'overhead' && shouldRefocus) {
      focusMapCameraOn(camera, controls, focusedPosition)
      focusedContactIdRef.current = focusedContact.id
      focusedPositionRef.current = focusedPosition.clone()
      focusedRequestRef.current = focusRequestId
    }
    if (controls && camera && cameraMode === 'forward') {
      if (previousCameraMode !== 'forward') {
        overheadCameraRef.current = {
          position: camera.position.clone(),
          target: controls.target.clone(),
        }
      }
      const lookDistance = clampNumber(courseProjectionLength, 48, 220)
      camera.position.copy(forwardDirection).multiplyScalar(-2.4).addScaledVector(shipUp, 0.68)
      controls.target.copy(forwardDirection).multiplyScalar(lookDistance)
      controls.enabled = false
      camera.fov = 66
      camera.up.copy(shipUp)
      camera.lookAt(controls.target)
      camera.updateProjectionMatrix()
    }
    cameraModeRef.current = cameraMode
    const orbitMaterial = new THREE.LineBasicMaterial({ color: '#31534f', transparent: true, opacity: 0.46 })
    const moonOrbitMaterial = new THREE.LineBasicMaterial({ color: '#6b8790', transparent: true, opacity: 0.38 })

    if (mapProjection.liveFocus) {
      liveMapRangeRingsMeters.forEach((rangeMeters) => {
        const radius = rangeMeters * mapProjection.scale
        if (radius < 0.8 || radius > 240) return
        const points: THREE.Vector3[] = []
        for (let index = 0; index < orbitLineSegments; index += 1) {
          const theta = (index / orbitLineSegments) * Math.PI * 2
          points.push(new THREE.Vector3(Math.cos(theta) * radius, -0.18, Math.sin(theta) * radius))
        }
        const ring = new THREE.LineLoop(
          new THREE.BufferGeometry().setFromPoints(points),
          new THREE.LineBasicMaterial({ color: '#31534f', transparent: true, opacity: rangeMeters <= 8000 ? 0.42 : rangeMeters === 250000 ? 0.46 : 0.34 }),
        )
        disableMapPicking(ring)
        ring.userData.rangeGuide = rangeMeters
        markerGroup.add(ring)

        const label = createBodyLabel(formatKm(rangeMeters), '#6b8790', false)
        setMapLabelScale(label, rangeMeters <= 8000 ? 3.5 : 4.9, rangeMeters <= 8000 ? 0.86 : 1.2, 0.28, 1.05)
        label.position.set(radius + 2.6, 0.9, 0)
        disableMapPicking(label)
        markerGroup.add(label)
      })
    } else {
      systemBodies.forEach((body) => {
        const spec = bodyOrbitSpecs[body.id]
        if (!spec?.parentId) return
        const parent = systemBodies.find((candidate) => candidate.id === spec.parentId)
        if (!parent) return
        const center = contactPosition(parent, currentPosition, mapProjection.scale)
        const radius = moonVisualOrbitRadius(body, parent, mapProjection.scale)
      const points: THREE.Vector3[] = []
      for (let index = 0; index < orbitLineSegments; index += 1) {
        const theta = (index / orbitLineSegments) * Math.PI * 2
        points.push(new THREE.Vector3(
          center.x + Math.cos(theta) * radius,
          center.y - 0.12,
          center.z + Math.sin(theta) * radius,
        ))
      }
      const orbit = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(points),
        spec.guide.includes('moon') || spec.guide.includes('companion') ? moonOrbitMaterial.clone() : orbitMaterial.clone(),
      )
      disableMapPicking(orbit)
      orbit.userData.orbitGuide = body.id
      markerGroup.add(orbit)
      })
    }
    orbitMaterial.dispose()
    moonOrbitMaterial.dispose()

    const courseLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0.08, 0), courseProjectionEnd]),
      new THREE.LineDashedMaterial({ color: '#7de8d2', dashSize: 3.2, gapSize: 1.45, transparent: true, opacity: 0.82 }),
    )
    courseLine.computeLineDistances()
    courseLine.renderOrder = 5
    courseLine.userData.attitudeCourse = true
    disableMapPicking(courseLine)
    markerGroup.add(courseLine)

    const courseArrowGeometry = new THREE.ConeGeometry(0.72, 2.2, 4, 1)
    courseArrowGeometry.rotateX(Math.PI / 2)
    const courseArrow = new THREE.Mesh(
      courseArrowGeometry,
      new THREE.MeshBasicMaterial({ color: '#7de8d2', depthWrite: false, transparent: true, opacity: 0.92 }),
    )
    courseArrow.position.copy(courseProjectionEnd)
    courseArrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), forwardDirection)
    courseArrow.userData.attitudeCourse = true
    disableMapPicking(courseArrow)
    markerGroup.add(courseArrow)

    const courseLabel = createBodyLabel(`COURSE ${formatKm(courseProjectionMeters)}`, '#7de8d2', false)
    setMapLabelScale(courseLabel, 6.2, 1.52, 0.24, 0.94)
    courseLabel.position.copy(courseProjectionEnd).addScaledVector(shipUp, 3.2)
    courseLabel.userData.attitudeCourse = true
    disableMapPicking(courseLabel)
    markerGroup.add(courseLabel)

    const shipSelected = selectedContactId === currentShipContact.id || focusContactId === currentShipContact.id
    const shipGeometry = createShipVectorGeometry(shipSelected)
    const shipMaterial = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#7de8d2', emissiveIntensity: shipSelected ? 1.1 : 0.7 })
    const ship = new THREE.Mesh(shipGeometry, shipMaterial)
    ship.position.set(0, 0, 0)
    ship.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), shipVector)
    ship.userData.contactId = currentShipContact.id
    markerGroup.add(ship)

    const shipVectorEnd = shipVector.clone().multiplyScalar(shipSelected ? 7.2 : 5.4)
    shipVectorEnd.y += 0.05
    const shipVectorLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0.05, 0), shipVectorEnd]),
      new THREE.LineBasicMaterial({ color: '#3dff93', transparent: true, opacity: shipSelected ? 0.82 : 0.58 }),
    )
    shipVectorLine.renderOrder = 6
    disableMapPicking(shipVectorLine)
    markerGroup.add(shipVectorLine)

    const shipGlow = new THREE.Mesh(
      new THREE.SphereGeometry(shipSelected ? 5.2 : 4.5, 32, 32),
      new THREE.MeshBasicMaterial({
        color: '#3dff93',
        depthWrite: false,
        opacity: shipSelected ? 0.2 : 0.13,
        transparent: true,
      }),
    )
    disableMapPicking(shipGlow)
    markerGroup.add(shipGlow)

    const shipOuterGlow = new THREE.Mesh(
      new THREE.SphereGeometry(shipSelected ? 8.2 : 7.2, 32, 32),
      new THREE.MeshBasicMaterial({
        color: '#3dff93',
        depthWrite: false,
        opacity: shipSelected ? 0.08 : 0.052,
        transparent: true,
      }),
    )
    disableMapPicking(shipOuterGlow)
    markerGroup.add(shipOuterGlow)

    addDefenseEnvelope(markerGroup, new THREE.Vector3(0, 0, 0), mapProjection.scale, shipSelected, currentShipContact.colorOverride)

    const shipRing = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(Array.from({ length: 72 }, (_, index) => {
        const theta = (index / 72) * Math.PI * 2
        return new THREE.Vector3(Math.cos(theta) * 3.2, -0.06, Math.sin(theta) * 3.2)
      })),
      new THREE.LineBasicMaterial({ color: '#3dff93', transparent: true, opacity: shipSelected ? 0.92 : 0.62 }),
    )
    disableMapPicking(shipRing)
    markerGroup.add(shipRing)

    const shipLabel = createBodyLabel('PLAYER', '#3dff93', shipSelected)
    setMapLabelScale(shipLabel, 8.6, 2.12, 0.3, 1)
    shipLabel.position.set(0, 5.8, 0)
    disableMapPicking(shipLabel)
    markerGroup.add(shipLabel)

    const shipPickRadius = shipSelected ? 1.78 : 1.38
    const shipHitArea = new THREE.Mesh(
      new THREE.SphereGeometry(shipPickRadius, 12, 12),
      new THREE.MeshBasicMaterial({ color: '#7de8d2', depthWrite: false, opacity: 0, transparent: true }),
    )
    shipHitArea.userData.contactId = currentShipContact.id
    markerGroup.add(shipHitArea)

    const trailCoordinates = telemetryTrail
      .map(coordinateFromTelemetry)
      .filter(Boolean)
      .reverse() as ShipCoordinate[]
    if (trailCoordinates.length > 1) {
      const trailPoints = trailCoordinates.map((coordinate) => contactPosition(coordinate, currentPosition, mapProjection.scale))
      const trailGeometry = new THREE.BufferGeometry().setFromPoints(trailPoints)
      const trailMaterial = new THREE.LineBasicMaterial({ color: '#7de8d2', transparent: true, opacity: 0.78 })
      const trail = new THREE.Line(trailGeometry, trailMaterial)
      disableMapPicking(trail)
      trail.userData.telemetryTrail = true
      markerGroup.add(trail)

      const latestPoint = trailPoints[trailPoints.length - 1]
      const beacon = new THREE.Mesh(
        new THREE.SphereGeometry(0.7, 16, 16),
        new THREE.MeshBasicMaterial({ color: '#f1e2c6', transparent: true, opacity: 0.9 }),
      )
      disableMapPicking(beacon)
      beacon.position.copy(latestPoint)
      markerGroup.add(beacon)
    }

    flightRoutes.forEach((flightRoute, routeIndex) => {
      const routePoints = flightRoute.points.map((point) => {
        const position = point.contact
          ? displayContactPosition(point.contact, currentPosition, mapProjection)
          : contactPosition(point.coordinate, currentPosition, mapProjection.scale)
        return position.clone().setY(position.y + 0.18 + routeIndex * 0.08)
      })
      if (routePoints.length < 2) return
      const routeGeometry = new THREE.BufferGeometry().setFromPoints(routePoints)
      const routeMaterial = new THREE.LineDashedMaterial({
        color: flightRoute.color,
        dashSize: flightRoute.status === 'Prospect' ? 2.2 : 4,
        gapSize: flightRoute.status === 'Prospect' ? 1.7 : 1.4,
        transparent: true,
        opacity: flightRoute.status === 'Prospect' ? 0.42 : 0.72,
      })
      const route = new THREE.Line(routeGeometry, routeMaterial)
      route.computeLineDistances()
      route.renderOrder = 4
      disableMapPicking(route)
      markerGroup.add(route)
    })

    travelCorridors.filter(corridor => corridor.visible && corridor.points.length > 1).forEach(corridor => {
      const points = corridor.points.map(point => contactPosition(point, currentPosition, mapProjection.scale))
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: corridor.color, transparent: true, opacity: 0.9 }))
      line.renderOrder = 6
      disableMapPicking(line)
      markerGroup.add(line)
      const label = createBodyLabel(corridor.name, corridor.color, false)
      label.position.copy(points[Math.floor(points.length / 2)]).add(new THREE.Vector3(0, 1.5, 0))
      setMapLabelScale(label, 8.6, 2.2, 0.3, 1)
      markerGroup.add(disableMapPicking(label))
    })
    if (rangeArc && rangeArc.from.id !== rangeArc.to.id) {
      const from = displayContactPosition(rangeArc.from, currentPosition, mapProjection)
      const to = displayContactPosition(rangeArc.to, currentPosition, mapProjection)
      const midpoint = from.clone().lerp(to, 0.5)
      const sideways = new THREE.Vector3().subVectors(to, from).cross(new THREE.Vector3(0, 1, 0))
      if (sideways.lengthSq() < 0.001) sideways.set(1, 0, 0)
      midpoint.addScaledVector(sideways.normalize(), Math.max(2, from.distanceTo(to) * 0.22))
      midpoint.y += Math.max(1, from.distanceTo(to) * 0.08)
      const curve = new THREE.QuadraticBezierCurve3(from, midpoint, to)
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(64)), new THREE.LineDashedMaterial({ color: '#ffd787', dashSize: 1.2, gapSize: 0.6, depthTest: false, transparent: true, opacity: 0.95 }))
      line.computeLineDistances()
      line.renderOrder = 7
      markerGroup.add(disableMapPicking(line))
      const label = createBodyLabel(rangeArc.label, '#ffd787', true)
      label.position.copy(curve.getPoint(0.5)).add(new THREE.Vector3(0, 1.5, 0))
      setMapLabelScale(label, 8.6, 2.4, 0.3, 1)
      markerGroup.add(disableMapPicking(label))
    }
    if (projectedContact && projectedContact.id !== currentShipContact.id) {
      const projectedPosition = displayContactPosition(projectedContact, currentPosition, mapProjection)
      // Mark the shared coordinate even without a matching local sensor contact.
      const routeEnd = new THREE.Mesh(new THREE.OctahedronGeometry(1.2), new THREE.MeshBasicMaterial({ color: '#f6b94d', wireframe: true, depthTest: false }))
      routeEnd.position.copy(projectedPosition)
      markerGroup.add(disableMapPicking(routeEnd))
      const destinationLabel = createBodyLabel(`DEST ${projectedContact.name}`, '#f6b94d', true)
      setMapLabelScale(destinationLabel, 8.6, 2.1, 0.3, 1.1)
      destinationLabel.position.copy(projectedPosition).add(new THREE.Vector3(0, 3, 0))
      markerGroup.add(disableMapPicking(destinationLabel))
      const routeGeometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0.16, 0), projectedPosition.clone().setY(projectedPosition.y + 0.16)])
      const routeMaterial = new THREE.LineDashedMaterial({ color: '#f6b94d', dashSize: 3.8, gapSize: 1.8, transparent: true, opacity: 0.86 })
      const route = new THREE.Line(routeGeometry, routeMaterial)
      route.computeLineDistances()
      route.renderOrder = 5
      disableMapPicking(route)
      markerGroup.add(route)
    }

    if (selectedContact && selectedContact.id !== currentShipContact.id) {
      const selectedPosition = displayContactPosition(selectedContact, currentPosition, mapProjection)
      const vectorGeometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), selectedPosition])
      const vectorMaterial = new THREE.LineBasicMaterial({ color: '#f1e2c6', transparent: true, opacity: 0.72 })
      markerGroup.add(disableMapPicking(new THREE.Line(vectorGeometry, vectorMaterial)))
    }

    if (encounterMemory.length) {
      const memoryPositions: number[] = []
      const memoryColors: number[] = []
      encounterMemory.forEach((contact) => {
        const position = contactPosition(contact, currentPosition, mapProjection.scale)
        const color = new THREE.Color(contact.color || '#76918f')
        memoryPositions.push(position.x, position.y, position.z)
        memoryColors.push(color.r, color.g, color.b)
      })
      const memoryGeometry = new THREE.BufferGeometry()
      memoryGeometry.setAttribute('position', new THREE.Float32BufferAttribute(memoryPositions, 3))
      memoryGeometry.setAttribute('color', new THREE.Float32BufferAttribute(memoryColors, 3))
      memoryGeometry.computeBoundingSphere()
      const memoryMaterial = new THREE.PointsMaterial({
        size: 0.58,
        sizeAttenuation: true,
        vertexColors: true,
        depthWrite: false,
        opacity: 0.42,
        transparent: true,
      })
      const memoryCloud = new THREE.Points(memoryGeometry, memoryMaterial)
      memoryCloud.renderOrder = 1
      memoryCloud.userData.encounterMemory = true
      markerGroup.add(disableMapPicking(memoryCloud))
    }

    const gpsMarkers: GpsMapMarker[] = []
    contacts.forEach((contact) => {
      const firstObject = markerGroup.children.length
      const isSelected = contact.id === selectedContactId || contact.id === focusContactId
      const contactColor = fleetContactIds.has(contact.id) ? FLEET_MARKER_COLOR : contact.kind === 'gps' ? '#3dff93' : displayColorForContact(contact)
      const showLabel = mapContactLabelVisible(preferences.labelMode, isSelected, Boolean(pinnedContactLabels[contact.id]), contact.kind === 'body' || shouldShowContactLabel(contact, isSelected, nonPlayerGridLabelsVisible, Boolean(pinnedContactLabels[contact.id])))
      const radius = bodyVisualRadius(contact, mapProjection.scale, bodyScaleMode)
      const markerPosition = displayContactPosition(contact, currentPosition, mapProjection)
      const defenseEnvelope = contactDefenseEnvelope(contact)
      if (defenseEnvelope) {
        addDefenseEnvelope(markerGroup, markerPosition, mapProjection.scale, isSelected, defenseEnvelope.color, defenseEnvelope.ranges)
      }

      if (contact.kind !== 'body') {
        const marker = contact.kind === 'gps'
          ? createGpsCrosshairMarker(contactColor, isSelected)
          : createContactDotMarker(contactColor, isSelected)
        marker.position.copy(markerPosition)
        marker.userData.contactId = contact.id
        marker.userData.fleetMember = fleetContactIds.has(contact.id)
        markerGroup.add(marker)
      } else {
        const geometry = new THREE.SphereGeometry(isSelected ? radius * 1.12 : radius, 36, 36)
        const material = new THREE.MeshStandardMaterial({
          color: '#ffffff',
          emissive: contactColor,
          emissiveIntensity: isSelected ? 0.18 : 0.06,
          map: createPlanetTexture(contact),
          metalness: 0,
          roughness: 0.82,
        })
        const marker = new THREE.Mesh(geometry, material)
        marker.position.copy(markerPosition)
        marker.userData.contactId = contact.id
        marker.userData.spinRate = isMoonBody(contact) ? 0.0012 : 0.0007
        markerGroup.add(marker)

        const glow = new THREE.Mesh(
          new THREE.SphereGeometry(radius * 1.34, 36, 36),
          new THREE.MeshBasicMaterial({
            color: contactColor,
            depthWrite: false,
            opacity: isSelected ? 0.18 : 0.1,
            transparent: true,
          }),
        )
        disableMapPicking(glow)
        glow.position.copy(markerPosition)
        markerGroup.add(glow)

        if (showLabel) {
          const label = createBodyLabel(contact.name, contactColor, isSelected)
          if (isMoonBody(contact)) setMapLabelScale(label, isSelected ? 9.4 : 7.8, isSelected ? 2.32 : 1.92, 0.3, 1.08)
          else setMapLabelScale(label, isSelected ? 12.2 : 10.2, isSelected ? 3.0 : 2.5, 0.3, 1.1)
          label.position.copy(markerPosition)
          label.position.y += radius + (isMoonBody(contact) ? 2.35 : isSelected ? 4.1 : 3.4)
          disableMapPicking(label)
          markerGroup.add(label)
        }
      }

      if (contact.kind !== 'body' && showLabel) {
        const label = createBodyLabel(mapLabelForContact(contact), contactColor, isSelected)
        if (contact.kind === 'gps') {
          setMapLabelScale(label, isSelected ? 7.2 : 5.4, isSelected ? 1.78 : 1.34, 0.22, 0.92)
        } else {
          setMapLabelScale(label, isSelected ? 8.8 : 6.6, isSelected ? 2.18 : 1.64, 0.28, 1.04)
        }
        label.position.copy(markerPosition)
        label.position.y += contact.kind === 'gps'
          ? (isSelected ? 4.5 : 3.7)
          : nonBodyVisualRadius(contact, isSelected) + (isSelected ? 2.6 : 2.1)
        disableMapPicking(label)
        markerGroup.add(label)
      }

      const hitRadius = contact.kind === 'body'
        ? Math.max(2.6, radius * 1.45)
        : contact.kind === 'custom'
          ? isSelected ? 2.1 : 1.7
          : contact.kind === 'asteroid'
            ? isSelected ? 1.8 : 1.4
            : isSelected ? 2.4 : 1.8
      const hitArea = new THREE.Mesh(
        new THREE.SphereGeometry(hitRadius, 16, 16),
        new THREE.MeshBasicMaterial({ color: contactColor, depthWrite: false, opacity: 0, transparent: true }),
      )
      hitArea.position.copy(markerPosition)
      hitArea.userData.contactId = contact.id
      markerGroup.add(hitArea)
      if (contact.kind === 'gps') gpsMarkers.push({ id: contact.id, position: markerPosition.clone(), objects: markerGroup.children.slice(firstObject), protected: isSelected || projectedContact?.id === contact.id })
    })
    if (camera && rendererRef.current) {
      gpsLayerRef.current = createGpsClusterLayer({ markers: gpsMarkers, camera, group: markerGroup, canvas: rendererRef.current.domElement,
        createMarker: count => createGpsCrosshairMarker('#3dff93', false, count),
        onGroups: groups => setGpsGroups(previous => JSON.stringify(previous) === JSON.stringify(groups) ? previous : groups),
      })
      gpsLayerRef.current.update(groupGpsRef.current)
    }
  }, [attitudeTelemetry, bodyScaleMode, cameraMode, contacts, currentPosition, currentShipContact, encounterMemory, flightRoutes, travelCorridors, rangeArc, focusContactId, focusRequestId, nonPlayerGridLabelsVisible, pinnedContactLabels, projectedContact, selectedContactId, systemBodies, telemetryTrail, preferences.labelMode, fleetContactIds])

  return (
    <>
    <div className="shipOsMapLabelControls" role="group" aria-label="Map labels">
      <strong>Labels</strong>
      {([['hover', 'On hover'], ['filtered', 'Existing filters'], ['all', 'Show all']] as [MapLabelMode, string][]).map(([mode, title]) => <button key={mode} type="button" aria-pressed={preferences.labelMode === mode} onClick={() => updatePreferences(previous => ({ ...previous, labelMode: mode }))}>{title}</button>)}
      <span><i className="shipOsFleetDot" />Fleet · hover for name · click for details</span>
      <small>{preferences.labelMode === 'filtered' ? 'Uses existing label filters, including numpad 5.' : 'Selected and pinned names stay visible.'}</small>
    </div>
    <div className="shipOsGpsGrouping">
      <label><input type="checkbox" checked={groupGps} onChange={event => { setGroupGps(event.target.checked); setOpenGpsGroup(null) }} />Group crowded GPS</label>
      <small>Visual grouping only · zoom to separate · click a numbered crosshair to choose a point</small>
      {groupGps && gpsGroups.length > 0 && <details><summary>GPS groups · {gpsGroups.length}</summary><div className="shipOsGpsGroupList">{gpsGroups.map(ids => <button type="button" key={JSON.stringify(ids)} onClick={() => setOpenGpsGroup(ids)}>{ids.length} GPS · {contacts.find(contact => contact.id === ids[0])?.name || 'Group'}</button>)}</div></details>}
      {groupGps && gpsMembers.length > 0 && <section ref={gpsPickerRef} tabIndex={-1} aria-label="Choose GPS point" className="shipOsGpsGroupPicker"><header><strong>Choose GPS point · {gpsMembers.length}</strong><button type="button" onClick={() => setOpenGpsGroup(null)}>Close group</button></header><div className="shipOsGpsGroupList">{gpsMembers.map(contact => <button type="button" key={contact.id} onClick={() => { setOpenGpsGroup(null); onSelectContact(contact.id) }}><strong>{contact.name}</strong><small>XYZ {contact.x.toFixed(2)} / {contact.y.toFixed(2)} / {contact.z.toFixed(2)} m · {formatKm(distanceMeters(currentPosition, contact))}</small></button>)}</div></section>}
    </div>
    <div
      className="shipOsMapCanvas"
      ref={mountRef}
      role="application"
      tabIndex={0}
      aria-label={cameraMode === 'forward'
        ? 'Player forward sensor view aligned to the live craft attitude.'
        : 'Interactive 3D star system map. Arrow keys pan and plus or minus zoom.'}
      onKeyDown={(event) => {
        if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing || event.code.startsWith('Numpad')) return
        const camera = cameraRef.current
        const controls = controlsRef.current
        if (!camera || !controls || cameraMode === 'forward') return
        const distance = camera.position.distanceTo(controls.target)
        const panStep = Math.max(0.8, distance * 0.045)
        const zoomFactor = event.key === '+' || event.key === '=' ? 0.86 : event.key === '-' || event.key === '_' ? 1.16 : 1
        const panOffset = new THREE.Vector3()
        if (event.key === 'ArrowLeft') panOffset.x = -panStep
        else if (event.key === 'ArrowRight') panOffset.x = panStep
        else if (event.key === 'ArrowUp') panOffset.z = -panStep
        else if (event.key === 'ArrowDown') panOffset.z = panStep
        else if (zoomFactor !== 1) {
          const offset = camera.position.clone().sub(controls.target).multiplyScalar(zoomFactor)
          camera.position.copy(controls.target).add(offset)
        } else return
        if (panOffset.lengthSq() > 0) {
          camera.position.add(panOffset)
          controls.target.add(panOffset)
        }
        event.preventDefault()
        controls.update()
      }}
    >
      {hover && <div className="shipOsMapHover" role="tooltip" style={{ left: hover.x, top: hover.y }}>{hover.name}</div>}
      {cameraMode === 'forward' && (
        <div className="shipOsForwardHud" aria-hidden="true">
          <div className="shipOsForwardHudStatus">
            <strong>INTREPID // FORWARD</strong>
            <span>TRACK ATTITUDE COURSE</span>
          </div>
          <i className="shipOsForwardReticle" />
        </div>
      )}
    </div>
    <section className="shipOsGpsChecklist" aria-label="GPS visibility">
      <header><strong>GPS points · {allGps.filter(contact => mapGpsVisible(contact.id, hiddenGpsIds, gpsVisible)).length} / {allGps.length} shown</strong><button type="button" onClick={() => setGpsShown(allGps.map(contact => contact.id), true)}>Show all GPS</button><button type="button" onClick={() => setGpsShown(allGps.map(contact => contact.id), false)}>Hide all GPS</button></header>
      {!gpsVisible && <small>GPS master visibility is off (numpad 6). Checking a point turns it back on.</small>}
      <label className="shipOsGpsSearch">Find GPS<input type="search" value={gpsSearch} onChange={event => setGpsSearch(event.target.value)} placeholder="Search GPS names" /></label>
      <div className="shipOsGpsChecklistRows">{searchedGps.map(contact => <div key={contact.id}><label><input type="checkbox" checked={mapGpsVisible(contact.id, hiddenGpsIds, gpsVisible)} onChange={event => setGpsShown([contact.id], event.target.checked)} /><span>{contact.name}</span></label><button type="button" aria-label={`Details for ${contact.name}`} onClick={() => onSelectContact(contact.id)}>Details</button></div>)}</div>
      {!searchedGps.length && <small>{allGps.length ? 'No GPS points match your search.' : 'No GPS points received yet.'}</small>}
      <small>Display only · saved on this browser for this world. Routes and GPS records are unchanged.</small>
    </section>
    </>
  )
}

function createWedgeGeometry() {
  const vertices = new Float32Array([
    -0.46, -0.46, -0.46,
    0.46, -0.46, -0.46,
    0.46, -0.46, 0.46,
    -0.46, -0.46, 0.46,
    -0.46, 0.46, -0.46,
    0.46, 0.46, -0.46,
  ])
  const indices = [
    0, 1, 2, 0, 2, 3,
    0, 4, 5, 0, 5, 1,
    1, 5, 2,
    0, 3, 4,
    3, 2, 5, 3, 5, 4,
  ]
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

function createCornerGeometry() {
  const vertices = new Float32Array([
    -0.46, -0.46, -0.46,
    0.46, -0.46, -0.46,
    -0.46, -0.46, 0.46,
    -0.46, 0.46, -0.46,
  ])
  const indices = [
    0, 1, 2,
    0, 3, 1,
    0, 2, 3,
    1, 3, 2,
  ]
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

function createBlueprintBlockGeometry(shape: BlueprintBlockShape) {
  if (shape === 'slope') return createWedgeGeometry()
  if (shape === 'corner') return createCornerGeometry()
  if (shape === 'thin') return new THREE.BoxGeometry(0.92, 0.18, 0.92)
  if (shape === 'truss') return new THREE.BoxGeometry(0.62, 0.62, 0.62)
  return new THREE.BoxGeometry(0.9, 0.9, 0.9)
}

function eulerForBlockOrientation(forward = 'Forward', up = 'Up') {
  const euler = new THREE.Euler(0, 0, 0)
  if (forward === 'Backward') euler.y = Math.PI
  if (forward === 'Left') euler.y = Math.PI / 2
  if (forward === 'Right') euler.y = -Math.PI / 2
  if (forward === 'Up') euler.x = -Math.PI / 2
  if (forward === 'Down') euler.x = Math.PI / 2

  if (up === 'Left') euler.z += Math.PI / 2
  if (up === 'Right') euler.z -= Math.PI / 2
  if (up === 'Backward') euler.z += Math.PI
  return euler
}

function BlueprintModelViewer({ snapshot, preset }: { snapshot: BlueprintSnapshot | null; preset: BlueprintViewPreset }) {
  const mountRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const mount = mountRef.current
    const blocks = snapshot?.modelBlocks ?? []
    if (!mount || blocks.length === 0) return

    const bounds = preset === 'actual'
      ? normalizeBounds(boundsForBlocks(blocks, true))
      : snapshot?.bounds ?? normalizeBounds(boundsForBlocks(blocks))
    const width = Math.max(1, bounds.maxX - bounds.minX + 1)
    const height = Math.max(1, bounds.maxY - bounds.minY + 1)
    const depth = Math.max(1, bounds.maxZ - bounds.minZ + 1)
    const maxDimension = Math.max(width, height, depth)
    const center = {
      x: (bounds.minX + bounds.maxX) / 2,
      y: (bounds.minY + bounds.maxY) / 2,
      z: (bounds.minZ + bounds.maxZ) / 2,
    }

    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#020507')

    const camera = new THREE.PerspectiveCamera(48, 1, 0.05, 1200)
    camera.position.set(maxDimension * 0.92, maxDimension * 0.55, maxDimension * 1.35)

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    mount.appendChild(renderer.domElement)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controls.enablePan = true
    controls.screenSpacePanning = true
    controls.minDistance = Math.max(8, maxDimension * 0.35)
    controls.maxDistance = Math.max(80, maxDimension * 6)
    controls.target.set(0, 0, 0)

    scene.add(new THREE.HemisphereLight('#dffdf5', '#12211f', 1.25))
    scene.add(new THREE.AmbientLight('#cde9e3', 0.78))
    const key = new THREE.DirectionalLight('#f1e2c6', 2.8)
    key.position.set(24, 34, 28)
    scene.add(key)
    const rim = new THREE.DirectionalLight('#7de8d2', 1.85)
    rim.position.set(-28, 18, -24)
    scene.add(rim)

    const grid = new THREE.GridHelper(Math.max(32, maxDimension + 10), Math.max(12, Math.ceil(maxDimension / 2)), '#31534f', '#182623')
    grid.position.y = -height / 2 - 0.58
    scene.add(grid)

    const groupedBlocks = new Map<string, BlueprintModelBlock[]>()
    blocks.forEach((block) => {
      const shape = preset === 'shape' ? block.shape ?? 'cube' : 'cube'
      const key = `${shape}|${block.category}`
      groupedBlocks.set(key, [...(groupedBlocks.get(key) ?? []), block])
    })

    const matrix = new THREE.Matrix4()
    const position = new THREE.Vector3()
    const quaternion = new THREE.Quaternion()
    const scale = new THREE.Vector3(1, 1, 1)
    groupedBlocks.forEach((items, key) => {
      const [shape, category] = key.split('|') as [BlueprintBlockShape, BlueprintBlockCategory]
      const geometry = createBlueprintBlockGeometry(shape)
      const material = new THREE.MeshStandardMaterial({
        color: blueprintCategoryColor(category),
        emissive: blueprintCategoryColor(category),
        emissiveIntensity: shape === 'thin' || shape === 'truss' ? 0.14 : 0.07,
        roughness: 0.68,
        metalness: 0.08,
      })
      const mesh = new THREE.InstancedMesh(geometry, material, items.length)
      items.forEach((block, index) => {
        const footprint = blueprintFootprintForBlock(block)
        position.set(block.x - center.x, block.y - center.y, block.z - center.z)
        quaternion.setFromEuler(eulerForBlockOrientation(block.forward, block.up))
        if (preset === 'actual') {
          scale.set(footprint.sizeX, footprint.sizeY, footprint.sizeZ)
        } else {
          scale.set(1, 1, 1)
        }
        matrix.compose(position, quaternion, scale)
        mesh.setMatrixAt(index, matrix)
      })
      mesh.instanceMatrix.needsUpdate = true
      scene.add(mesh)
    })

    const outline = new THREE.Box3(
      new THREE.Vector3(bounds.minX - center.x - 0.5, bounds.minY - center.y - 0.5, bounds.minZ - center.z - 0.5),
      new THREE.Vector3(bounds.maxX - center.x + 0.5, bounds.maxY - center.y + 0.5, bounds.maxZ - center.z + 0.5),
    )
    const helper = new THREE.Box3Helper(outline, '#f1e2c6')
    scene.add(helper)

    const resize = () => {
      const widthPx = Math.max(320, mount.clientWidth)
      const heightPx = Math.max(360, mount.clientHeight)
      renderer.setSize(widthPx, heightPx)
      camera.aspect = widthPx / heightPx
      camera.updateProjectionMatrix()
    }
    resize()

    const resizeObserver = new ResizeObserver(resize)
    resizeObserver.observe(mount)

    let animationFrame = 0
    const animate = () => {
      controls.update()
      renderer.render(scene, camera)
      animationFrame = window.requestAnimationFrame(animate)
    }
    animate()

    return () => {
      window.cancelAnimationFrame(animationFrame)
      resizeObserver.disconnect()
      controls.dispose()
      renderer.dispose()
      scene.traverse((child) => {
        const object = child as THREE.Object3D & { geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[] }
        object.geometry?.dispose()
        disposeMaterial(object.material)
      })
      if (renderer.domElement.parentElement === mount) mount.removeChild(renderer.domElement)
      scene.clear()
    }
  }, [preset, snapshot])

  return <div className="shipOsBlueprintViewerCanvas" ref={mountRef} aria-label={`${blueprintViewPresetOptions.find((option) => option.id === preset)?.label ?? 'Blueprint'} rotatable block model`}>{!snapshot?.modelBlocks?.length && <span>No parsed block model yet</span>}</div>
}

export type PublicFlightSnapshot = {
  connected: boolean
  receivedAt: string | null
  packet: TelemetryPacket | null
  course: { destination: ShipCoordinate & { id: string; name: string; kind: ShipContactKind }; cruiseSpeed: number } | null
}

// Spectators mount only these display components. No mission state, configuration,
// editing modals, AI, navigation writes, or private API hooks are initialized here.
export function PublicFlightView({ snapshot, surface = false }: { snapshot: PublicFlightSnapshot | null; surface?: boolean }) {
  const packet = snapshot?.packet ?? null
  const [selected, setSelected] = useState<string | null>(null)
  const [focusRequest, setFocusRequest] = useState(0)
  const [camera, setCamera] = useState<MapCameraMode>('overhead')
  const contacts = useMemo(() => {
    if (!packet) return []
    // The public endpoint has already selected safe labels; preserve owner aliases verbatim.
    const labels = new Map((packet.contacts || []).map(contact => [contact.id, contact.name]))
    return contactsFromTelemetryPacket(packet).map(contact => ({ ...contact, name: String(labels.get(contact.id) || contact.name), manualName: true }))
  }, [packet])
  const bodies = useMemo(() => contacts.filter(contact => contact.kind === 'body'), [contacts])
  const gpsContacts = useMemo(() => contacts.filter(contact => contact.kind === 'gps'), [contacts])
  const publicFleetIds = useMemo(() => new Set((packet?.contacts || []).filter(contact => contact.fleetMember === true && contact.id).map(contact => contact.id!)), [packet])
  const position = useMemo(() => ({ x: Number(packet?.x) || 0, y: Number(packet?.y) || 0, z: Number(packet?.z) || 0 }), [packet])
  const ship = useMemo<ShipContact>(() => ({ ...position, id: currentShipContactId, name: packet?.ship || 'Broadcast ship', className: 'Current ship', kind: 'ship', color: '#7de8d2', status: 'Broadcast position', notes: '' }), [packet, position])
  const destination = snapshot?.course?.destination
  const projected = useMemo<ShipContact | null>(() => destination ? { ...destination, className: 'Current destination', color: '#f3ce7d', status: 'Planned course', notes: '' } : null, [destination])
  const selectedContact = contacts.find(contact => contact.id === selected)
  if (surface) return <main className="shipOsFullPage shipOsPublicFlight"><SurfaceNavigation publicView packet={packet} contacts={contacts} course={snapshot?.course} connected={Boolean(snapshot?.connected)} /></main>
  return <main className="shipOsFullPage shipOsNavigationExperience shipOsPublicFlight">
    {!packet ? <p className="betaNotice">Waiting for the first broadcast. No ship position or flight readings are assumed.</p> : <>
      <section className="betaTelemetryCommandBar" aria-label="Public flight readings">
        <strong>{ship.name}</strong><span>XYZ {formatCoord(position.x)} / {formatCoord(position.y)} / {formatCoord(position.z)}</span>
        <span>{formatMetersPerSecondValue(packet.speed, 'Speed unavailable')}</span>
        <button onClick={() => { setSelected(null); setFocusRequest(value => value + 1) }}>Refocus ship</button>
        <button aria-pressed={camera === 'forward'} onClick={() => setCamera(value => value === 'overhead' ? 'forward' : 'overhead')}>{camera === 'forward' ? 'Overhead map' : 'Forward view'}</button>
      </section>
      <p className="betaNotice" aria-label="Current course">{destination && snapshot?.course ? <>Destination: <strong>{destination.name}</strong> · {formatKm(distanceMeters(position, destination))} · ETA {formatDurationFromSeconds(distanceMeters(position, destination) / snapshot.course.cruiseSpeed)} at {snapshot.course.cruiseSpeed} m/s · XYZ {formatCoord(destination.x)} / {formatCoord(destination.y)} / {formatCoord(destination.z)}</> : 'No projected destination'}</p>
      <section className="shipOsMapDeck" aria-label="Public star map">
        <ShipSystemMap contacts={contacts} gpsContacts={gpsContacts} fleetContactIds={publicFleetIds} preferenceScope={`public:${packet.surfaceScope || 'no-world'}`} encounterMemory={[]} systemBodies={bodies} currentPosition={position} currentShipContact={ship} flightRoutes={[]} travelCorridors={[]} rangeArc={null} focusContactId={selectedContact?.id || currentShipContactId} focusRequestId={focusRequest} projectedContact={projected} selectedContactId={selectedContact?.id || null} bodyScaleMode="true-scale" cameraMode={camera} attitudeTelemetry={packet} nonPlayerGridLabelsVisible pinnedContactLabels={{}} onSelectContact={setSelected} telemetryTrail={[]} />
      </section>
      {selectedContact && <p className="betaNotice">{selectedContact.name} · XYZ {formatCoord(selectedContact.x)} / {formatCoord(selectedContact.y)} / {formatCoord(selectedContact.z)} · {formatKm(distanceMeters(position, selectedContact))}</p>}
      <ShipFlightDirector packet={packet} currentPosition={position} bodies={bodies.length ? bodies : starSystemBodies} />
    </>}
  </main>
}

export function ShipOSPage({
  experience = 'console',
  configuration,
  worldId,
  readOnly = false,
  telemetrySource = 'local',
  telemetryLive = false,
}: ShipOSPageProps) {
  const isFleetExperience = experience === 'fleet'
  const isNavigationExperience = experience !== 'console'
  const isHostedTelemetry = telemetrySource === 'hosted'
  const [missionState] = usePersistentState<{ title: string; goal: string; startedAt: string }>('shipos-mission', { title: '', goal: '', startedAt: '' })
  const currentVoyageLabel = missionState.title || 'Star System · planetary start'
  const currentOperationalStatus = missionState.startedAt ? 'Player-authored mission active' : 'No mission started'
  const [activeTab, setLegacyActiveTab] = useState<ShipTabId>(isNavigationExperience ? 'navigation' : 'captain')
  const [requestedTool, setRequestedTool] = useState<{ id: ShipTabId; sequence: number } | null>(null)
  const setActiveTab = useCallback((id: ShipTabId) => { setLegacyActiveTab(id); setRequestedTool(current => ({ id, sequence: (current?.sequence || 0) + 1 })) }, [])
  const [mapDrawerOpen, setMapDrawerOpen] = useState(isNavigationExperience)
  useEffect(() => { setLegacyActiveTab(isNavigationExperience ? 'navigation' : 'captain'); setRequestedTool(null); setMapDrawerOpen(isNavigationExperience) }, [isNavigationExperience])
  useEffect(() => {
    const listener = (event: Event) => setStateSyncStatus((event as CustomEvent<string>).detail)
    window.addEventListener('shipos:sync-status', listener)
    return () => window.removeEventListener('shipos:sync-status', listener)
  }, [])
  const [mapCameraMode, setMapCameraMode] = usePersistentState<MapCameraMode>('shipos-map-camera-mode', 'overhead')
  const [masterAlarm, setMasterAlarm] = useState<MasterAlarmState>({ level: 'normal', reason: 'Systems nominal', triggeredAt: null })
  const [alarmSoundUplinkEnabled, setAlarmSoundUplinkEnabled] = usePersistentState<boolean>('shipos-alarm-sound-uplink-enabled', true)
  const [alarmAudioMuted, setAlarmAudioMuted] = usePersistentState<boolean>('shipos-alarm-audio-muted', false)
  const [currentPosition, setCurrentPosition] = usePersistentState<ShipCoordinate>('shipos-current-position', initialPosition)
  const [customContacts, setCustomContacts] = usePersistentState<ShipContact[]>('shipos-custom-contacts', [])
  const [crewMembers, setCrewMembers] = usePersistentState<CrewMember[]>('shipos-crew-roster', initialCrew)
  const [cargoItems, setCargoItems] = usePersistentState<CargoItem[]>('shipos-cargo-items', initialCargo)
  const [jobRecords, setJobRecords] = usePersistentState<JobRecord[]>('shipos-job-records', initialJobs)
  const [passengerFiles, setPassengerFiles] = usePersistentState<PassengerFile[]>('shipos-passenger-files', initialPassengerFiles)
  const [covenantState, setCovenantState] = usePersistentState<CovenantState>('shipos-covenant', createCovenantState())
  const [armadaState, setArmadaState] = usePersistentState<ArmadaState>('shipos-armada', { vessels: [] })
  const fleetFeed = useFleetTelemetry(worldId)
  const [covenantRecordError, setCovenantRecordError] = useState('')
  const updateCrewRecords: Dispatch<SetStateAction<CrewMember[]>> = action => {
    const next = typeof action === 'function' ? action(crewMembers) : action
    const linked = reconcileCrewEdit(covenantState, crewMembers, next)
    setCrewMembers(next); setCovenantState(linked); setCovenantRecordError('')
  }
  const [quarters, setQuarters] = usePersistentState<QuartersState>('shipos-quarters', { sections: [], assignments: [] })
  const [bankEntries, setBankEntries] = usePersistentState<BankEntry[]>('shipos-bank-entries', createInitialBankEntries())
  const [waves, setWaves] = usePersistentState<Wave[]>('shipos-waves', createInitialWaves())
  const [autoWaveEnabled, setAutoWaveEnabled] = usePersistentState<boolean>('shipos-auto-wave-enabled', false)
  const [shipLogs, setShipLogs] = usePersistentState<ShipLog[]>('shipos-logs', createInitialLogs())
  const [contactNotes, setContactNotes] = usePersistentState<Record<string, string>>('shipos-contact-notes', {})
  const [contactImages, setContactImages] = usePersistentState<ContactImageAttachment[]>('shipos-contact-images', [])
  const [generatedPortraits, setGeneratedPortraits] = usePersistentState<GeneratedPortrait[]>('shipos-generated-portraits', [])
  const [metagameRecords, setMetagameRecords] = usePersistentState<MetagameRecord[]>('shipos-metagame-records', initialMetagameRecords)
  const [savedLocationRecords, setSavedLocationRecords] = usePersistentState<LocationRecord[]>('shipos-location-records', initialLocationRecords)
  const [directoryEntities, setDirectoryEntities] = usePersistentState<DirectoryEntity[]>('shipos-directory-entities', initialDirectoryEntities)
  const [shipConfigurations, setShipConfigurations] = usePersistentState<ShipConfigurationRecord[]>('shipos-ship-configurations', initialShipConfigurations)
  const [squawkRecords, setSquawkRecords] = usePersistentState<SquawkRecord[]>('shipos-squawk-list', initialSquawks)
  const [commitmentRecords, setCommitmentRecords] = usePersistentState<CommitmentRecord[]>('shipos-commitments', initialCommitments)
  const [chronicleEntries, setChronicleEntries] = usePersistentState<ChronicleEntry[]>('shipos-chronicle', initialChronicle)
  const [medicalFacilities, setMedicalFacilities] = usePersistentState<MedicalFacilityRecord[]>('shipos-medical-facilities', initialMedicalFacilities)
  const [securityIncidents, setSecurityIncidents] = usePersistentState<SecurityIncidentRecord[]>('shipos-security-incidents', initialSecurityIncidents)
  const [storesRecords, setStoresRecords] = usePersistentState<StoresRecord[]>('shipos-stores-records', initialStoresRecords)
  const [lastTelemetryPacket, setLastTelemetryPacket] = usePersistentState<TelemetryPacket | null>('shipos-last-telemetry-packet', null)
  const covenantTelemetryMatches = Boolean(worldId && lastTelemetryPacket?.worldId === worldId)
  const alarmAudio = useAlarmAudio(masterAlarm.level, alarmSoundUplinkEnabled, alarmAudioMuted, lastTelemetryPacket?.stamp, masterAlarm.reason.startsWith('Manual '))
  const [liveTelemetryContacts, setLiveTelemetryContacts] = useState<ShipContact[]>(() => lastTelemetryPacket
    ? contactsFromTelemetryPacket(lastTelemetryPacket).filter((contact) => !isKnownPlanetaryChartContact(contact))
    : [])
  const [encounterMemory, setEncounterMemory] = usePersistentState<EncounterMemoryContact[]>('shipos-contact-memory', [])
  const [encounterMemoryVisible, setEncounterMemoryVisible] = usePersistentState<boolean>('shipos-contact-memory-visible', true)
  const [telemetryHistory, setTelemetryHistory] = usePersistentState<TelemetrySample[]>('shipos-telemetry-history', [])
  const [navigationDraft, setNavigationPlan] = usePersistentState<NavigationPlanDraft>('shipos-navigation-plan', createDefaultNavigationPlan())
  const sharedNavigation = useSharedNavigation(lastTelemetryPacket?.worldId)
  const [cruiseSpeedDraft, setCruiseSpeedDraft] = useState('100')
  useEffect(() => { setCruiseSpeedDraft(String(sharedNavigation.plan?.cruiseSpeed || 100)) }, [sharedNavigation.plan?.cruiseSpeed, lastTelemetryPacket?.worldId])
  const navigationPlan = { ...navigationDraft, cruiseSpeed: cruiseSpeedDraft, destinationId: sharedNavigation.plan?.destination.id || '' }
  const [planetaryChartOverrides, setPlanetaryChartOverrides] = usePersistentState<PlanetaryChartOverrides>('shipos-planetary-chart-overrides', {})
  const [bridgeConfig, setBridgeConfig] = usePersistentState<BridgeConfig>('shipos-bridge-config', createDefaultBridgeConfig())
  const [blueprintSnapshots, setBlueprintSnapshots] = usePersistentState<BlueprintSnapshot[]>('shipos-blueprint-snapshots', [])
  const [blueprintViewPreset, setBlueprintViewPreset] = usePersistentState<BlueprintViewPreset>('shipos-blueprint-view-preset', 'shape')
  const [contactFilters, setContactFilters] = usePersistentState<ContactFilterState>('shipos-contact-filters', createDefaultContactFilters())
  const [contactSearchText, setContactSearchText] = usePersistentState<string>('shipos-contact-search', '')
  const [contactSortState, setContactSortState] = usePersistentState<ContactSortState>('shipos-contact-sort', defaultContactSortState)
  const [contactDesignations, setContactDesignations] = usePersistentState<Record<string, ContactDispositionOverride>>('shipos-contact-designations', {})
  const [contactFactionAssignments, setContactFactionAssignments] = usePersistentState<Record<string, string>>('shipos-contact-factions', {})
  const [nonPlayerGridLabelsVisible, setNonPlayerGridLabelsVisible] = usePersistentState<boolean>('shipos-non-player-grid-labels-visible', true)
  const [pinnedContactLabels, setPinnedContactLabels] = usePersistentState<Record<string, boolean>>('shipos-pinned-contact-labels', {})
  const [contactColorOverrides, setContactColorOverrides] = usePersistentState<Record<string, string>>('shipos-contact-color-overrides', {})
  const [bodyScaleMode, setBodyScaleMode] = usePersistentState<BodyScaleMode>('shipos-body-scale-mode', 'true-scale')
  const [displayPreferences, setDisplayPreferences] = usePersistentState<ShipOsDisplayPreferences>('shipos-display-preferences', defaultShipOsDisplayPreferences)
  const [shipOsAiModels, setShipOsAiModels] = useState<ShipOsAiModelOption[]>([])
  const [shipOsAiModelKey, setShipOsAiModelKey] = usePersistentState<string>('shipos-ai-model', '')
  const [shipOsAiPrompt, setShipOsAiPrompt] = useState('What can I do next and why should I care? Suggest three useful missions from the known destinations, current ship needs, open jobs, and contacts. Distinguish confirmed readings, player records, and suggestions.')
  const [shipOsAiReply, setShipOsAiReply] = useState('')
  const [shipOsAiError, setShipOsAiError] = useState('')
  const [shipOsAiBusy, setShipOsAiBusy] = useState(false)
  const [stateSyncStatus, setStateSyncStatus] = useState('Local SQLite database')


  const [selectedContactId, setSelectedContactId] = useState<string | null>(null)
  const [travelCorridors, setTravelCorridors] = usePersistentState<TravelCorridor[]>('shipos-travel-corridors', [])
  const [mapMeasurement, setMapMeasurement] = usePersistentState<MapMeasurement>('shipos-map-measurement', { fromId: '', toId: '', fullSpeed: '100', visible: true })
  const [corridorDraft, setCorridorDraft] = useState<TravelPoint[]>([])
  const [mapPick, setMapPick] = useState<MapPick>(null)
  const [mapFocusContactId, setMapFocusContactId] = useState(currentShipContactId)
  const [mapFocusRequest, setMapFocusRequest] = useState(0)
  const [telemetryFocusId, setTelemetryFocusId] = useState(currentShipContactId)
  const [focusNotice, setFocusNotice] = useState('')
  const fleet = useMemo(() => isFleetExperience ? fleetFeed.observations.map(item => ({ ...item.grid, stamp: item.observedAt })) : friendlyFleet(lastTelemetryPacket), [lastTelemetryPacket, isFleetExperience, fleetFeed.observations])
  const fleetContactIds = useMemo(() => new Set(fleet.map(grid => grid.id)), [fleet])
  const focusedGrid = fleet.find(grid => grid.id === telemetryFocusId)
  const focusedFleetName = focusedGrid ? armadaDisplayName(armadaState, worldId || '', focusedGrid) : ''
  const displayTelemetry = useMemo(() => focusedTelemetry(lastTelemetryPacket, focusedGrid), [lastTelemetryPacket, focusedGrid])
  const displayPosition = focusedGrid ?? currentPosition
  useEffect(() => {
    if (telemetryFocusId === currentShipContactId || focusedGrid) return
    setTelemetryFocusId(currentShipContactId)
    setMapFocusContactId(currentShipContactId)
    setMapFocusRequest(current => current + 1)
    setFocusNotice('That grid is no longer in the tagged friendly fleet. Returned to Player. It may have been unloaded, removed, renamed, or changed ownership.')
  }, [telemetryFocusId, focusedGrid])
  const [waypointDraft, setWaypointDraft] = useState<DraftWaypoint>(createDefaultWaypointDraft())
  const [gpsImportDraft, setGpsImportDraft] = useState('')
  const [modalDraft, setModalDraft] = useState<ContactModalDraft>({ name: '', className: '', factionName: '', notes: '' })
  const [waveDraft, setWaveDraft] = useState<WaveDraft>(createDefaultWaveDraft())
  const [echoMailFolder, setEchoMailFolder] = usePersistentState<EchoMailFolder>('shipos-echomail-folder', 'inbox')
  const [echoMailSearch, setEchoMailSearch] = usePersistentState<string>('shipos-echomail-search', '')
  const [echoMailPage, setEchoMailPage] = useState(0)
  const [selectedEchoThreadKey, setSelectedEchoThreadKey] = useState('')
  const [crewDraft, setCrewDraft] = useState<CrewFormDraft>(createDefaultCrewDraft())
  const [editingCrewId, setEditingCrewId] = useState<string | null>(null)
  const [crewEditDraft, setCrewEditDraft] = useState<CrewFormDraft>(createDefaultCrewDraft())
  const [cargoDraft, setCargoDraft] = useState({ name: '', category: 'Resource', quantity: '', mass: '', bay: '' })
  const [selectedJobId, setSelectedJobId] = useState('')
  const [jobDraft, setJobDraft] = useState<JobDraft>(createDefaultJobDraft())
  const [editingJobId, setEditingJobId] = useState<string | null>(null)
  const [jobEditDraft, setJobEditDraft] = useState<JobDraft>(createDefaultJobDraft())
  const [passengerDraft, setPassengerDraft] = useState<PassengerDraft>(createDefaultPassengerDraft())
  const [editingPassengerId, setEditingPassengerId] = useState<string | null>(null)
  const [passengerEditDraft, setPassengerEditDraft] = useState<PassengerDraft>(createDefaultPassengerDraft())
  const [personnelFileSelection, setPersonnelFileSelection] = useState<PersonnelFileSelection | null>(null)
  const [bankMonth, setBankMonth] = useState(currentMonthKey())
  const [bankDraft, setBankDraft] = useState<BankDraft>({
    date: currentIsoDate(),
    kind: 'expense',
    vendor: '',
    category: 'Payroll',
    amount: '',
    recurring: false,
    notes: '',
  })
  const [portraitMakerDraft, setPortraitMakerDraft] = useState<PortraitMakerDraft>(createDefaultPortraitDraft())
  const [editingGeneratedPortraitId, setEditingGeneratedPortraitId] = useState<string | null>(null)
  const [metagameDraft, setMetagameDraft] = useState<MetagameDraft>(createDefaultMetagameDraft())
  const [editingMetagameId, setEditingMetagameId] = useState<string | null>(null)
  const [metagameKindFilter, setMetagameKindFilter] = useState<'All' | MetagameRecord['kind']>('All')
  const [telemetryDraft, setTelemetryDraft] = useState('')
  const [planetaryCalibrationDraft, setPlanetaryCalibrationDraft] = useState<PlanetaryCalibrationDraft>(createDefaultPlanetaryCalibrationDraft())
  const [planetaryCalibrationError, setPlanetaryCalibrationError] = useState('')
  const [telemetryError, setTelemetryError] = useState('')
  const [bridgeError, setBridgeError] = useState('')
  const [blueprintError, setBlueprintError] = useState('')
  const [imageryError, setImageryError] = useState('')
  const telemetryHistoryRef = useRef<TelemetrySample[]>(telemetryHistory)
  const modalDraftContactIdRef = useRef<string | null>(null)


  const masterAlarmCautionArmedRef = useRef(true)
  const masterAlarmCriticalActiveRef = useRef(false)
  const masterAlarmCriticalAcknowledgedRef = useRef(false)
  const contactModalRef = useRef<HTMLElement | null>(null)
  const contactModalReturnFocusRef = useRef<HTMLElement | null>(null)
  const personnelFileModalRef = useRef<HTMLElement | null>(null)
  const personnelFileReturnFocusRef = useRef<HTMLElement | null>(null)
  const pollTelemetryBridgeRef = useRef<(options?: { silent?: boolean }) => Promise<unknown>>(async () => undefined)
  const telemetryPollBusyRef = useRef(false)

  const displayFontSize = Math.min(18, Math.max(10, Number(displayPreferences.fontSize) || defaultShipOsDisplayPreferences.fontSize))
  const displayFontFace = shipOsFontFaceOptions.find((option) => option.id === displayPreferences.fontFace) ?? shipOsFontFaceOptions[0]
  const pageFontScale = isNavigationExperience ? 1.4 : 1
  const baseBodyFontSize = Math.max(9, displayFontSize - 1)
  const baseSmallFontSize = Math.max(8, displayFontSize - 2)
  const baseHeadingFontSize = displayFontSize + 5
  const shipOsDisplayStyle = {
    '--shipos-ui-base-font-size': `${displayFontSize}px`,
    '--shipos-ui-base-font-body': `${baseBodyFontSize}px`,
    '--shipos-ui-base-font-small': `${baseSmallFontSize}px`,
    '--shipos-ui-base-font-heading': `${baseHeadingFontSize}px`,
    '--shipos-ui-font-size': `${displayFontSize * pageFontScale}px`,
    '--shipos-ui-font-body': `${baseBodyFontSize * pageFontScale}px`,
    '--shipos-ui-font-small': `${baseSmallFontSize * pageFontScale}px`,
    '--shipos-ui-font-heading': `${baseHeadingFontSize * pageFontScale}px`,
    '--shipos-ui-font-family': displayFontFace.family,
  } as CSSProperties

  const calibratedStarSystemBodies = useMemo(
    () => applyPlanetaryChartOverrides(starSystemBodies, planetaryChartOverrides),
    [planetaryChartOverrides],
  )
  const livePlanetRegistry = useMemo(() => {
    if (!lastTelemetryPacket) return []
    return contactsFromTelemetryPacket(lastTelemetryPacket)
      .filter((contact) => contact.kind === 'body' && contact.contactSource === 'planet-registry')
      .sort((left, right) => {
        const leftKnown = Boolean(bodyIdFromContactForCalibration(left))
        const rightKnown = Boolean(bodyIdFromContactForCalibration(right))
        return Number(rightKnown) - Number(leftKnown) || left.name.localeCompare(right.name)
      })
  }, [lastTelemetryPacket])
  const unknownLivePlanetCount = livePlanetRegistry.filter((contact) => !bodyIdFromContactForCalibration(contact)).length
  const savedTelemetryContactOverrides = useMemo(
    () => new Map(customContacts.filter(isTelemetryManagedContact).map((contact) => [contact.id, contact] as const)),
    [customContacts],
  )
  const allContacts = useMemo(() => {
    const contacts = [
      ...calibratedStarSystemBodies.filter((body) => planetaryChartOverrides[body.id]),
      ...relayContacts,
      ...customContacts.filter((contact) => !isTelemetryManagedContact(contact) && !isHiddenTelemetryContact(contact) && !isKnownPlanetaryChartContact(contact)),
      ...liveTelemetryContacts
        .filter((contact) => !fleetContactIds.has(contact.id) && !isHiddenTelemetryContact(contact) && !isKnownPlanetaryChartContact(contact))
        .map((contact) => applySavedTelemetryContactOverride(contact, savedTelemetryContactOverrides.get(contact.id))),
    ]
    const fleetContacts: ShipContact[] = fleet.map(grid => {
      const observation = fleetFeed.observations.find(item => item.grid.id === grid.id)
      const stale = isFleetExperience && (Boolean(fleetFeed.error) || !observation || !fleetIsLive(observation, fleetFeed.now))
      const displayName = armadaDisplayName(armadaState, worldId || '', grid)
      return {
      id: grid.id, name: `${displayName}${stale ? ' [LAST KNOWN]' : ''}`, manualName: Boolean(armadaState.vessels.find(item => item.worldId === worldId && item.id === grid.id)?.callsign.trim()), sourceName: grid.name, kind: grid.kind,
      x: grid.x, y: grid.y, z: grid.z, velocityX: grid.velocityX, velocityY: grid.velocityY, velocityZ: grid.velocityZ, speed: grid.speed,
      className: `${grid.relationship} tagged ${grid.kind === 'station' ? 'base' : 'grid'}`, relationship: grid.relationship,
      contactSource: 'grid', telemetryManaged: true, color: '#75d69d',
      status: `${stale ? 'LAST KNOWN' : 'Tagged fleet telemetry'} · ${grid.stamp || lastTelemetryPacket?.stamp || 'unknown timestamp'}`,
      notes: 'Opted in with [ShipOS] on the grid or its radio/laser antenna. Ownership verified by the local game mod. Separate grids/subgrids require their own tag.',
    }})
    return dedupeGpsContacts([...contacts
      .map((contact) => applyContactDispositionOverride(contact, contactDesignations[contact.id]))
      .map((contact) => applyContactFactionAssignment(contact, contactFactionAssignments[contact.id]))
      .map((contact) => applyContactColorOverride(contact, contactColorOverrides[contact.id])),
    ...fleetContacts.map((contact) => applyContactColorOverride(contact, armadaState.vessels.find(item => item.id === contact.id && item.worldId === worldId)?.color || contactColorOverrides[contact.id]))])
  }, [calibratedStarSystemBodies, contactColorOverrides, contactDesignations, contactFactionAssignments, customContacts, liveTelemetryContacts, savedTelemetryContactOverrides, fleet, fleetContactIds, lastTelemetryPacket?.stamp, armadaState, worldId, isFleetExperience, fleetFeed.observations, fleetFeed.error, fleetFeed.now])
  const contactFactionOptions = useMemo(
    () => createContactFactionOptions(allContacts, metagameRecords, directoryEntities),
    [allContacts, directoryEntities, metagameRecords],
  )
  const normalizedContactFilters = useMemo(
    () => normalizeContactFilters(contactFilters, contactFactionOptions.map((option) => option.id)),
    [contactFactionOptions, contactFilters],
  )
  const normalizedContactSort = useMemo(() => normalizeContactSortState(contactSortState), [contactSortState])
  const visibleContacts = useMemo(
    () => allContacts.filter((contact) => fleetContactIds.has(contact.id) || (contactVisibleByFilters(contact, normalizedContactFilters)
      && (contactAlwaysVisible(contact) || contactMatchesSearch(contact, contactSearchText)))),
    [allContacts, contactSearchText, normalizedContactFilters, fleetContactIds],
  )
  const archivedEncounterMemory = useMemo(() => {
    const liveKeys = new Set([...liveTelemetryContacts, ...allContacts.filter(contact => fleetContactIds.has(contact.id))].map(contactMemoryKey))
    return encounterMemory.filter((contact) => !liveKeys.has(contact.key))
  }, [encounterMemory, liveTelemetryContacts, allContacts, fleetContactIds])
  const visibleEncounterMemory = useMemo(() => {
    const search = normalizeContactSearchText(contactSearchText)
    return archivedEncounterMemory.filter((contact) => {
      if (contact.kind === 'gps' && !normalizedContactFilters.classes.gpsWaypoints) return false
      if (memoryContactAlwaysVisible(contact)) return true
      if (!encounterMemoryVisible) return false
      if (!memoryContactVisibleByFilters(contact, normalizedContactFilters)) return false
      return !search || normalizeContactSearchText(`${contact.name} ${contact.kind}`).includes(search)
    })
  }, [archivedEncounterMemory, contactSearchText, encounterMemoryVisible, normalizedContactFilters])
  const locationRecords = useMemo(() => {
    const calibratedSaved = savedLocationRecords.map((location) => applyBodyCalibrationToLocation(location, calibratedStarSystemBodies))
    const savedIds = new Set(calibratedSaved.map((location) => location.id))
    const derived = allContacts
      .map((contact) => locationRecordFromContact(contact, calibratedStarSystemBodies))
      .filter((location) => !savedIds.has(location.id))
    return [...calibratedSaved, ...derived].sort((left, right) => left.name.localeCompare(right.name))
  }, [allContacts, calibratedStarSystemBodies, savedLocationRecords])
  const currentShipContact = useMemo<ShipContact>(() => applyContactColorOverride({
    id: currentShipContactId,
    name: lastTelemetryPacket?.ship || shipName,
    className: 'Current ship position',
    kind: 'ship',
    x: currentPosition.x,
    y: currentPosition.y,
    z: currentPosition.z,
    status: lastTelemetryPacket?.stamp ? `Telemetry ${lastTelemetryPacket.stamp}` : 'Manual current position',
    color: '#7de8d2',
    notes: lastTelemetryPacket
      ? `Last packet from ${lastTelemetryPacket.source || 'telemetry'} at ${lastTelemetryPacket.stamp || 'unknown time'}. Speed ${formatMetersPerSecond(lastTelemetryPacket.speed)}.`
      : 'Current map origin. Update this manually in Navigation or through the telemetry uplink.',
    faction: 'Local player',
    velocityX: lastTelemetryPacket?.velocityX,
    velocityY: lastTelemetryPacket?.velocityY,
    velocityZ: lastTelemetryPacket?.velocityZ,
    speed: lastTelemetryPacket?.speed,
  }, contactColorOverrides[currentShipContactId]), [contactColorOverrides, currentPosition, lastTelemetryPacket])
  const normalizedCrewMembers = useMemo(() => crewMembers.map(normalizeCrewMember), [crewMembers])
  const chartOrigin = isFleetExperience && !lastTelemetryPacket ? allContacts.find(contact => fleetContactIds.has(contact.id)) ?? currentShipContact : currentShipContact
  const plannerPoints = useMemo(() => [...(!isFleetExperience || lastTelemetryPacket ? [currentShipContact] : []), ...allContacts.filter(contact => contact.id !== currentShipContact.id)], [currentShipContact, allContacts, isFleetExperience, lastTelemetryPacket])
  const rangeArc = useMemo<RangeArc | null>(() => {
    const from = plannerPoints.find(point => point.id === mapMeasurement.fromId)
    const to = plannerPoints.find(point => point.id === mapMeasurement.toId)
    if (!mapMeasurement.visible || !from || !to) return null
    const meters = travelDistance([from, to])
    return { from, to, label: `${(meters / 1000).toFixed(2)} km · ${travelEstimate(meters, Number(mapMeasurement.fullSpeed))} @ ${mapMeasurement.fullSpeed} m/s` }
  }, [plannerPoints, mapMeasurement])
  const plottedCorridors = useMemo(() => corridorDraft.length > 1 ? [...travelCorridors, { id: 'draft', name: 'Unsaved corridor', color: '#ffffff', visible: true, points: corridorDraft }] : travelCorridors, [travelCorridors, corridorDraft])
  const armadaRoutes = useMemo<TravelCorridor[]>(() => fleetFeed.observations.flatMap(({ grid }) => {
    const record = armadaRecord(armadaState, worldId || '', grid)
    if (!record.course) return []
    const meters = armadaDistance([grid, ...record.course.waypoints])
    const name = armadaDisplayName(armadaState, worldId || '', grid)
    return [{ id: `armada-${grid.id}`, name: `${name} · ${(meters / 1000).toFixed(2)} km · ${armadaEta(meters, record.course.cruiseSpeed)}`, color: record.color, visible: true, points: [{ id: grid.id, name, x: grid.x, y: grid.y, z: grid.z }, ...record.course.waypoints] }]
  }), [fleetFeed.observations, armadaState, worldId])
  const focusedArmadaCourse = focusedGrid ? armadaRecord(armadaState, worldId || '', focusedGrid).course : undefined
  const focusedArmadaDistance = focusedGrid && focusedArmadaCourse ? armadaDistance([focusedGrid, ...focusedArmadaCourse.waypoints]) : null
  const sortedJobRecords = useMemo(() => [...jobRecords].sort((left, right) => {
    if (left.id === holdingJobId) return 1
    if (right.id === holdingJobId) return -1
    return jobStatusRank(left.status) - jobStatusRank(right.status)
      || left.due.localeCompare(right.due)
      || left.title.localeCompare(right.title)
  }), [jobRecords])
  const selectedJob = useMemo(() => jobRecords.find((job) => job.id === selectedJobId) ?? jobRecords.find((job) => job.id === holdingJobId) ?? jobRecords[0], [jobRecords, selectedJobId])
  const editingJob = useMemo(() => jobRecords.find((job) => job.id === editingJobId) ?? null, [editingJobId, jobRecords])
  const openPersonnelCrewMember = personnelFileSelection?.kind === 'crew'
    ? normalizedCrewMembers.find((member) => member.id === personnelFileSelection.id) ?? null
    : null
  const openPersonnelPassenger = personnelFileSelection?.kind === 'passenger'
    ? passengerFiles.find((file) => file.id === personnelFileSelection.id) ?? null
    : null
  const selectedContact = useMemo(() => selectedContactId === currentShipContactId
    ? currentShipContact
    : allContacts.find((contact) => contact.id === selectedContactId) ?? null, [allContacts, currentShipContact, selectedContactId])
  const selectedLocationRecord = useMemo(() => {
    if (!selectedContact) return null
    return locationRecords.find((location) => location.contactId === selectedContact.id || location.id === `loc-${selectedContact.id}`) ?? null
  }, [locationRecords, selectedContact])
  const mapFocusContact = useMemo(() => mapFocusContactId === currentShipContactId
    ? currentShipContact
    : allContacts.find((contact) => contact.id === mapFocusContactId) ?? currentShipContact, [allContacts, currentShipContact, mapFocusContactId])
  const mapFocusContactIsVisible = mapFocusContact.id === currentShipContactId || visibleContacts.some((contact) => contact.id === mapFocusContact.id)
  const selectedSavedContact = selectedContact ? customContacts.find((contact) => contact.id === selectedContact.id) : undefined
  const selectedIsCustom = Boolean(selectedSavedContact && !isTelemetryManagedContact(selectedSavedContact))
  const selectedIsLiveTelemetry = Boolean(selectedContact && liveTelemetryContacts.some((contact) => contact.id === selectedContact.id))
  const selectedCanEditRecord = selectedIsCustom || selectedIsLiveTelemetry
  const selectedContactTitle = selectedContact ? contactFileTitle(selectedContact) : ''
  const selectedContactOriginalName = selectedContact ? originalNameForContact(selectedContact) : ''
  const selectedDefenseEnvelope = selectedContact ? contactDefenseEnvelope(selectedContact) : null
  const selectedCanBeDesignated = Boolean(selectedContact && selectedContact.id !== currentShipContactId && selectedContact.kind !== 'body')
  const selectedCanAssignFaction = Boolean(selectedContact && selectedContact.id !== currentShipContactId)
  const selectedBodyCalibration = selectedContact ? planetaryChartOverrides[selectedContact.id] : undefined
  const selectedManualDesignation = selectedContact ? contactDesignations[selectedContact.id] : undefined
  const selectedDesignation = selectedManualDesignation ?? 'auto'
  const selectedInferredIff = selectedContact ? contactIffFilterId(selectedContact) : 'unknown'
  const selectedManualFaction = selectedContact ? normalizeFactionName(contactFactionAssignments[selectedContact.id]) : ''
  const selectedFactionName = selectedContact ? contactFactionName(selectedContact) : ''
  const selectedCanPinLabel = Boolean(selectedContact && isNonPlayerGridContact(selectedContact))
  const selectedLabelPinned = Boolean(selectedContact && pinnedContactLabels[selectedContact.id])
  const selectedContactColor = selectedContact
    ? contactColorOverrides[selectedContact.id] || displayColorForContact({ ...selectedContact, colorOverride: undefined })
    : '#7de8d2'
  const selectedContactImages = useMemo(() => selectedContact
    ? contactImages.filter((image) => image.contactId === selectedContact.id).sort((left, right) => right.createdAt - left.createdAt)
    : [], [contactImages, selectedContact])
  const recentContactImages = useMemo(() => [...contactImages].sort((left, right) => right.createdAt - left.createdAt), [contactImages])
  const contactImageTotalBytes = contactImages.reduce((total, image) => total + (image.byteSize || dataUrlByteSize(image.dataUrl)), 0)
  const editingGeneratedPortrait = useMemo(() => generatedPortraits.find((portrait) => portrait.id === editingGeneratedPortraitId) ?? null, [editingGeneratedPortraitId, generatedPortraits])
  const editingMetagameRecord = useMemo(() => metagameRecords.find((record) => record.id === editingMetagameId) ?? null, [editingMetagameId, metagameRecords])
  const sortedMetagameRecords = useMemo(() => [...metagameRecords].sort((left, right) => left.kind.localeCompare(right.kind) || left.name.localeCompare(right.name)), [metagameRecords])
  const filteredMetagameRecords = useMemo(
    () => metagameKindFilter === 'All' ? sortedMetagameRecords : sortedMetagameRecords.filter((record) => record.kind === metagameKindFilter),
    [metagameKindFilter, sortedMetagameRecords],
  )
  const nearbyContacts = useMemo(
    () => visibleContacts
      .map((contact) => ({ contact, distance: distanceMeters(currentPosition, contact) }))
      .sort((left, right) => compareContactRows(left, right, normalizedContactSort)),
    [currentPosition, normalizedContactSort, visibleContacts],
  )
  const cargoMass = cargoItems.reduce((total, item) => total + item.mass, 0)
  const awaitingResponses = waves.filter((wave) => wave.status === 'awaiting-response').length
  const personnelPayroll = normalizedCrewMembers.filter(isHiredCrew).reduce((total, member) => total + (member.rateMonthly || 0), 0)
  const activePersonnel = normalizedCrewMembers.filter(isHiredCrew).length
  const recruitingPersonnel = normalizedCrewMembers.length - activePersonnel
  const activePassengerFiles = passengerFiles.filter((file) => !['Delivered', 'Declined'].includes(file.status)).length
  const currentSoulsAboard = 1 + activePersonnel + activePassengerFiles
  const flaggedPassengerFiles = passengerFiles.filter((file) => file.status === 'Flagged' || file.risk.toLowerCase().includes('high')).length
  const passengerRevenue = passengerFiles.reduce((total, file) => total + file.fare, 0)
  const bankMonthEntries = useMemo(() => bankEntries.filter((entry) => entry.date.startsWith(bankMonth)), [bankEntries, bankMonth])
  const bankMonthIncome = bankMonthEntries.filter((entry) => entry.kind === 'income').reduce((total, entry) => total + entry.amount, 0)
  const bankMonthExpenses = bankMonthEntries.filter((entry) => entry.kind === 'expense').reduce((total, entry) => total + entry.amount, 0)
  const recurringMonthlyBurn = bankEntries.filter((entry) => entry.recurring && entry.kind === 'expense').reduce((total, entry) => total + entry.amount, 0)
  const operatingBalance = bankEntries.reduce((total, entry) => total + (entry.kind === 'income' ? entry.amount : -entry.amount), 0)
  const plannedDestination = useMemo(
    () => sharedNavigation.plan ? {
      className: 'Shared navigation target', status: 'Plotted coordinate', color: '#f3ce7d', notes: 'Shared flight path destination snapshot.',
      ...sharedNavigation.plan.destination,
    } as ShipContact : selectedContact ?? currentShipContact,
    [currentShipContact, sharedNavigation.plan, selectedContact],
  )
  const routeDistance = useMemo(() => distanceMeters(currentPosition, plannedDestination), [currentPosition, plannedDestination])
  const cruiseSpeed = sharedNavigation.plan?.cruiseSpeed || Math.max(1, Number(navigationPlan.cruiseSpeed) || 100)
  const routeEta = formatDurationFromSeconds(routeDistance / cruiseSpeed)
  const telemetryAlerts = useMemo(() => buildTelemetryAlerts(lastTelemetryPacket, telemetryHistory), [lastTelemetryPacket, telemetryHistory])
  const blockDamage = useMemo(() => blockDamageReport(lastTelemetryPacket), [lastTelemetryPacket])
  const missionOpportunities = buildMissionOpportunities({ stamp: lastTelemetryPacket?.stamp, position: currentPosition, contacts: allContacts, jobs: jobRecords, crew: normalizedCrewMembers, alerts: telemetryAlerts, supplies: storesRecords })
  const alarmFlightDirector = useMemo(
    () => flightDirectorReading(lastTelemetryPacket, currentPosition, calibratedStarSystemBodies),
    [calibratedStarSystemBodies, currentPosition, lastTelemetryPacket],
  )
  const nearestAsteroidRange = useMemo(() => {
    const ranges = allContacts
      .filter((contact) => contact.kind === 'asteroid')
      .map((contact) => distanceMeters(currentPosition, contact))
    return ranges.length > 0 ? Math.min(...ranges) : null
  }, [allContacts, currentPosition])
  const terrainMinimumClearance = lastTelemetryPacket?.terrainScan?.length
    ? Math.min(...lastTelemetryPacket.terrainScan.map((sample) => sample.clearance))
    : null
  const terrainCriticalFloor = 45 + Math.max(0, Number(lastTelemetryPacket?.speed) || 0) * 1.2
  const onFoot = lastTelemetryPacket?.controlMode === 'character'
  const flightAlarmsEnabled = !onFoot && (Number(lastTelemetryPacket?.speed) || 0) > 1
  const terrainCritical = flightAlarmsEnabled && terrainMinimumClearance !== null && terrainMinimumClearance <= terrainCriticalFloor
  const criticalTelemetryAlert = telemetryAlerts.find((alert) => alert.level === 'Critical')
  const masterAlarmCriticalReason = terrainCritical
    ? `Terrain clearance ${formatAltitude(terrainMinimumClearance)}`
    : flightAlarmsEnabled && alarmFlightDirector.state === 'critical'
    ? alarmFlightDirector.status
    : criticalTelemetryAlert
      ? `${criticalTelemetryAlert.label}: ${criticalTelemetryAlert.detail}`
      : ''
  const masterAlarmCautionReasons = [
    flightAlarmsEnabled && alarmFlightDirector.surfaceAltitude !== null && alarmFlightDirector.surfaceAltitude < masterAlarmAltitudeCautionMeters
      ? `Radar altitude ${formatAltitude(alarmFlightDirector.surfaceAltitude)}`
      : '',
    flightAlarmsEnabled && nearestAsteroidRange !== null && nearestAsteroidRange < asteroidCautionEnvelopeMeters
      ? `Asteroid range ${formatAltitude(nearestAsteroidRange)}`
      : '',
  ].filter(Boolean)
  const masterAlarmCautionReason = masterAlarmCautionReasons.join(' / ')
  const masterAlarmCautionActive = Boolean(masterAlarmCautionReason)
  const masterAlarmCautionClear = !flightAlarmsEnabled || (alarmFlightDirector.surfaceAltitude === null || alarmFlightDirector.surfaceAltitude >= 1200)
    && (nearestAsteroidRange === null || nearestAsteroidRange >= 2400)
  const telemetryDistance = useMemo(() => telemetryPathDistance(telemetryHistory), [telemetryHistory])
  const averageTelemetrySpeed = telemetryHistory.length
    ? telemetryHistory.reduce((total, sample) => total + (Number.isFinite(sample.speed) ? Number(sample.speed) : 0), 0) / telemetryHistory.length
    : 0
  const velocityTelemetryRows = useMemo(
    () => createVelocityTelemetryRows(visibleContacts, currentShipContact, currentPosition, selectedContactId),
    [currentPosition, currentShipContact, selectedContactId, visibleContacts],
  )
  const selectedVelocityTelemetry = velocityTelemetryRows.find((row) => row.selected) ?? velocityTelemetryRows[0] ?? null
  const liveVectorContacts = velocityTelemetryRows.filter((row) => row.source === 'Live vector').length
  const calibratedBodyCount = Object.keys(planetaryChartOverrides).filter((bodyId) => starSystemBodies.some((body) => body.id === bodyId)).length
  const activeJobs = useMemo(() => jobRecords.filter((job) => !['Complete', 'On Hold'].includes(job.status)), [jobRecords])
  const jobRelationshipRows = useMemo(() => sortedJobRecords.map((job) => ({
    job,
    locationIds: Array.from(new Set([...linkedLocationIdsForJob(job, locationRecords), ...locationRecords.filter((location) => location.relatedJobIds.includes(job.id)).map((location) => location.id)])),
    entityIds: Array.from(new Set([...linkedEntityIdsForJob(job, directoryEntities), ...directoryEntities.filter((entity) => entity.jobIds.includes(job.id)).map((entity) => entity.id)])),
    transactionCount: bankEntries.filter((entry) => {
      const haystack = `${entry.vendor} ${entry.category} ${entry.notes}`.toLowerCase()
      return haystack.includes(job.title.toLowerCase()) || haystack.includes(job.client.toLowerCase())
    }).length,
    communicationCount: waves.filter((wave) => {
      const haystack = `${wave.network} ${wave.from} ${wave.to} ${wave.subject} ${wave.body}`.toLowerCase()
      return haystack.includes(job.client.toLowerCase()) || haystack.includes(job.title.toLowerCase())
    }).length,
  })), [bankEntries, directoryEntities, locationRecords, sortedJobRecords, waves])
  const openSquawks = useMemo(() => squawkRecords.filter((squawk) => squawk.state !== 'CLOSED'), [squawkRecords])
  const engineeringOpenSquawkCount = squawkRecords.filter((squawk) => squawk.state === 'OPEN').length
  const engineeringWatchSquawkCount = squawkRecords.filter((squawk) => squawk.state === 'WATCH').length
  const groundingSquawkCount = squawkRecords.filter((squawk) => squawk.state === 'GROUNDING').length
  const shoppingList = useMemo(() => storesRecords.filter((item) => item.quantity < item.desiredMinimum), [storesRecords])
  const openCommitments = useMemo(() => commitmentRecords.filter((commitment) => commitment.status !== 'Fulfilled'), [commitmentRecords])
  const timelineReplayEvents = useMemo(() => [
    ...chronicleEntries.map((entry) => ({ id: entry.id, stamp: entry.stamp, label: entry.title, source: `Chronicle / ${entry.source}`, detail: entry.notes })),
    ...shipLogs.map((log) => ({ id: log.id, stamp: log.stamp, label: log.system, source: 'Ship Log', detail: log.entry })),
    ...jobRecords.map((job) => ({ id: job.id, stamp: job.createdAt, label: job.title, source: `Job / ${job.status}`, detail: job.notes })),
    ...bankEntries.map((entry) => ({ id: entry.id, stamp: new Date(entry.date).getTime() || Date.now(), label: entry.vendor, source: `Bank / ${entry.category}`, detail: `${entry.kind === 'income' ? '+' : '-'}${formatCredits(entry.amount)} ${entry.notes}` })),
  ].sort((left, right) => right.stamp - left.stamp), [bankEntries, chronicleEntries, jobRecords, shipLogs])
  const jobOpsRows = useMemo(() => sortedJobRecords.map((job) => {
    const passengers = passengerFiles.filter((file) => file.jobId === job.id)
    const fareTotal = passengers.reduce((total, file) => total + file.fare, 0)
    const destinationContact = findJobDestinationContact(allContacts, job)
    return { job, passengers, fareTotal, destinationContact }
  }), [allContacts, passengerFiles, sortedJobRecords])
  const flightRoutes = useMemo(() => jobOpsRows
    .filter(({ job }) => job.id !== holdingJobId && !['Complete', 'On Hold'].includes(job.status))
    .map(({ job, passengers }, index) => buildFlightRoutePlan(job, allContacts, currentPosition, cruiseSpeed, passengers.length, index))
    .filter((route): route is FlightRoutePlan => Boolean(route)), [allContacts, cruiseSpeed, currentPosition, jobOpsRows])
  const echoMailCounts = useMemo(() => echoMailFolderCounts(waves), [waves])
  const echoMailThreads = useMemo(() => createEchoMailThreads(waves, echoMailFolder, echoMailSearch), [echoMailFolder, echoMailSearch, waves])
  const echoMailPageCount = Math.max(1, Math.ceil(echoMailThreads.length / 20))
  const displayedEchoMailThreads = useMemo(() => echoMailThreads.slice(echoMailPage * 20, echoMailPage * 20 + 20), [echoMailPage, echoMailThreads])
  const selectedEchoThread = useMemo(
    () => echoMailThreads.find((thread) => thread.key === selectedEchoThreadKey) ?? displayedEchoMailThreads[0] ?? null,
    [displayedEchoMailThreads, echoMailThreads, selectedEchoThreadKey],
  )
  const pendingEchoWave = selectedEchoThread?.waves.find((wave) => wave.status === 'awaiting-response' && wave.direction === 'outgoing') ?? null
  const hailableTargets = useMemo(
    () => allContacts
      .filter(hailableContact)
      .map((contact) => ({ contact, distance: distanceMeters(currentPosition, contact) }))
      .sort((left, right) => {
        const leftPriority = left.contact.kind === 'station' ? 0 : left.contact.kind === 'body' ? 1 : left.contact.kind === 'relay' ? 2 : 3
        const rightPriority = right.contact.kind === 'station' ? 0 : right.contact.kind === 'body' ? 1 : right.contact.kind === 'relay' ? 2 : 3
        return leftPriority - rightPriority || left.distance - right.distance
      })
      .slice(0, 8),
    [allContacts, currentPosition],
  )
  const commandActionCount = telemetryAlerts.length + openSquawks.length + openCommitments.length + awaitingResponses
  const selectedShipOsAiModel = shipOsAiModels.find((model) => `${model.providerName}|${model.modelName}` === shipOsAiModelKey)
    ?? shipOsAiModels.find((model) => model.isDefault)
    ?? shipOsAiModels[0]
  const waveDraftActionCount = waveDraft.subject.trim() || waveDraft.body.trim() ? 1 : 0
  const crewByShift = useMemo(() => {
    const shifts = new Map<string, CrewMember[]>()
    normalizedCrewMembers.forEach((member) => {
      const shift = member.shift || 'Reserve'
      shifts.set(shift, [...(shifts.get(shift) ?? []), member])
    })
    return Array.from(shifts.entries()).sort(([left], [right]) => left.localeCompare(right))
  }, [normalizedCrewMembers])
  const departmentReadiness = useMemo(() => {
    const departments = new Map<string, CrewMember[]>()
    normalizedCrewMembers.forEach((member) => {
      const department = member.department || departmentFromRole(member.role)
      departments.set(department, [...(departments.get(department) ?? []), member])
    })
    return Array.from(departments.entries()).sort(([left], [right]) => left.localeCompare(right))
  }, [normalizedCrewMembers])
  const latestBlueprint = blueprintSnapshots[0] ?? null
  const bridgePollSeconds = isHostedTelemetry ? 2 : normalizeBridgePollSeconds(bridgeConfig.pollSeconds)
  const telemetryAutoPoll = isHostedTelemetry || Boolean(bridgeConfig.autoPoll)
  const hostedMapLive = isHostedTelemetry && telemetryLive && !bridgeError
    && (telemetryPacketAge(lastTelemetryPacket?.stamp) ?? Infinity) < 30_000
  const displayedShipSystemRows = useMemo(() => {
        if (!lastTelemetryPacket) return shipSystemRows
        return ([['Battery charge','batteryPercent'],['Hydrogen reserve','hydrogenPercent'],['Oxygen reserve','oxygenPercent'],['Jump charge','jumpPercent'],['Cargo volume','cargoPercent']] as const)
          .filter(([, key]) => Number.isFinite(lastTelemetryPacket[key]))
          .map(([name,key]) => ({ name, value: Number(lastTelemetryPacket[key]), note: 'Reported by the local game packet.' }))
      }, [lastTelemetryPacket])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])

  useEffect(() => {
    let cancelled = false
    const loadAiModels = async () => {
      try {
        const response = await fetch('/api/ai/models', {
          cache: 'no-store',
          headers: {
            Accept: 'application/json',
          },
        })
        if (!response.ok) throw new Error(`Model catalog returned HTTP ${response.status}.`)
        const models = await response.json() as ShipOsAiModelOption[]
        if (cancelled) return
        setShipOsAiModels(models)
        if (!models.length) return
        setShipOsAiModelKey((current) => {
          if (models.some((model) => `${model.providerName}|${model.modelName}` === current)) return current
          const preferred = models.find((model) => model.isDefault) ?? models[0]
          return `${preferred.providerName}|${preferred.modelName}`
        })
      } catch (error) {
        if (!cancelled) setShipOsAiError(error instanceof Error ? error.message : 'Unable to load the AI model catalog.')
      }
    }
    void loadAiModels()
    window.addEventListener('shipos:ai-settings', loadAiModels)
    return () => { cancelled = true; window.removeEventListener('shipos:ai-settings', loadAiModels) }
  }, [setShipOsAiModelKey])

  useEffect(() => {
    const reportPersistenceError = (event: Event) => {
      const key = (event as CustomEvent<{ key?: string }>).detail?.key
      setStateSyncStatus(`Storage error${key ? ` in ${key}` : ''}`)
    }
    window.addEventListener(shipOsPersistenceErrorEvent, reportPersistenceError)
    return () => window.removeEventListener(shipOsPersistenceErrorEvent, reportPersistenceError)
  }, [])



  useEffect(() => {
    telemetryHistoryRef.current = telemetryHistory
  }, [telemetryHistory])

  useEffect(() => {
    if (!Array.isArray(lastTelemetryPacket?.contacts)) return
    const contacts = contactsFromTelemetryPacket(lastTelemetryPacket)
      .filter((contact) => !isKnownPlanetaryChartContact(contact))
      .map((contact) => applyContactDispositionOverride(contact, contactDesignations[contact.id]))
      .map((contact) => applyContactFactionAssignment(contact, contactFactionAssignments[contact.id]))
    const seenAt = Number.isFinite(Date.parse(lastTelemetryPacket.stamp || '')) ? Date.parse(lastTelemetryPacket.stamp || '') : Date.now()
    setEncounterMemory((current) => mergeEncounterMemory(current, contacts, seenAt))
  }, [contactDesignations, contactFactionAssignments, lastTelemetryPacket, setEncounterMemory])





  useEffect(() => {
    setCustomContacts((current) => {
      let changed = false
      const visibleContacts = current
        .filter((contact) => {
          const retainTelemetryOverride = !isTelemetryManagedContact(contact) || Boolean(contact.manualName || contact.manualRecord)
          const retain = !isHiddenTelemetryContact(contact) && retainTelemetryOverride
          if (!retain) changed = true
          return retain
        })
        .map((contact) => {
          if (contact.kind === 'asteroid' || contact.manualName) return contact
          const cleanName = cleanTelemetryContactName(contact.name)
          if (!cleanName || cleanName === contact.name) return contact
          changed = true
          return { ...contact, name: cleanName, sourceName: contact.sourceName || contact.name }
        })
      return changed ? visibleContacts : current
    })
  }, [customContacts, setCustomContacts])

  useEffect(() => {
    if (jobRecords.some((job) => job.id === selectedJobId)) return
    setSelectedJobId(jobRecords[0]?.id ?? holdingJobId)
  }, [jobRecords, selectedJobId])

  useEffect(() => {
    setEchoMailPage((current) => Math.min(current, echoMailPageCount - 1))
  }, [echoMailPageCount])

  const appendLog = useCallback((system: string, entry: string) => {
    // The server retains packet history. Do not turn every sensor tick into a shared story edit.
    if (system === 'TELEMETRY' || system === 'MASTER ALARM') return
    setShipLogs((current) => [
      { id: `log-${Date.now()}-${Math.round(Math.random() * 10000)}`, stamp: Date.now(), system, entry },
      ...current,
    ].slice(0, 100))
  }, [setShipLogs])

  const triggerMasterCaution = useCallback((reason: string) => {
    setMasterAlarm((current) => current.level === 'critical'
      ? current
      : { level: 'caution', reason, triggeredAt: Date.now() })
    appendLog('MASTER ALARM', `CAUTION: ${reason}. Five-second automatic pulse.`)
  }, [appendLog])

  const triggerMasterWarning = useCallback((reason: string) => {
    setMasterAlarm({ level: 'critical', reason, triggeredAt: Date.now() })
    appendLog('MASTER ALARM', `WARNING: ${reason}. Alarm latched pending manual reset.`)
  }, [appendLog])

  const resetMasterAlarm = useCallback(() => {
    masterAlarmCriticalAcknowledgedRef.current = masterAlarmCriticalActiveRef.current
    setMasterAlarm({ level: 'normal', reason: 'Alarm acknowledged / systems under watch', triggeredAt: null })
    appendLog('MASTER ALARM', 'Latched warning acknowledged and reset from the tactical control panel.')
  }, [appendLog])

  const toggleAlarmSoundUplink = useCallback(() => {
    const enabled = !alarmSoundUplinkEnabled
    if (enabled) alarmAudio.unlock()
    else alarmAudio.silence()
    setAlarmSoundUplinkEnabled(enabled)
  }, [alarmSoundUplinkEnabled, alarmAudio.unlock, alarmAudio.silence, setAlarmSoundUplinkEnabled])

  const toggleAlarmMute = () => {
    if (!alarmAudioMuted) alarmAudio.silence()
    else alarmAudio.unlock()
    setAlarmAudioMuted(!alarmAudioMuted)
  }

  useEffect(() => {
    if (masterAlarmCriticalReason) {
      if (!masterAlarmCriticalActiveRef.current && !masterAlarmCriticalAcknowledgedRef.current) {
        triggerMasterWarning(masterAlarmCriticalReason)
      }
      masterAlarmCriticalActiveRef.current = true
      return
    }

    masterAlarmCriticalActiveRef.current = false
    masterAlarmCriticalAcknowledgedRef.current = false
  }, [masterAlarmCriticalReason, triggerMasterWarning])

  useEffect(() => {
    if (!masterAlarmCriticalReason && masterAlarmCautionActive && masterAlarmCautionArmedRef.current) {
      masterAlarmCautionArmedRef.current = false
      triggerMasterCaution(masterAlarmCautionReason)
    } else if (masterAlarmCautionClear) {
      masterAlarmCautionArmedRef.current = true
    }
  }, [masterAlarmCautionActive, masterAlarmCautionClear, masterAlarmCautionReason, masterAlarmCriticalReason, triggerMasterCaution])

  useEffect(() => {
    if (masterAlarm.level !== 'caution') return undefined
    const timer = window.setTimeout(() => {
      setMasterAlarm((current) => current.level === 'caution'
        ? { level: 'normal', reason: 'Caution pulse complete', triggeredAt: null }
        : current)
    }, masterAlarmCautionDurationMs)
    return () => window.clearTimeout(timer)
  }, [masterAlarm.level, masterAlarm.triggeredAt])

  const ingestTelemetryPacket = (packet: TelemetryPacket, importedBy: TelemetrySample['importedBy']) => {
    // A local profile is bound to one save and must never ingest a different
    // world's packet. The hosted profile is intentionally a shared shell: its
    // latest relay packet keeps the real Space Engineers world identity.
    if (importedBy === 'bridge' && telemetrySource === 'local' && worldId && (packet.worldId || 'unassigned-world') !== worldId) throw new Error('World changed. Reload to open the correct local profile.')
    const sample = createTelemetrySample(packet, importedBy)
    const identity = telemetryPacketIdentity(sample)
    const currentHistory = telemetryHistoryRef.current
    const isDuplicate = Boolean(identity && currentHistory.some((historySample) => telemetryPacketIdentity(historySample) === identity))

    setLastTelemetryPacket(packet)
    if (!isDuplicate) {
      const nextHistory = [sample, ...currentHistory].slice(0, telemetryHistoryLimit)
      telemetryHistoryRef.current = nextHistory
      setTelemetryHistory(nextHistory)
    }
    const coordinate = coordinateFromTelemetry(packet)
    if (coordinate) setCurrentPosition(coordinate)
    const telemetryContacts = contactsFromTelemetryPacket(packet)
    const planetaryOverrides = planetaryOverridesFromTelemetryContacts(telemetryContacts)
    if (planetaryOverrides.length) {
      setPlanetaryChartOverrides((current) => {
        const next = { ...current }
        let changed = false
        planetaryOverrides.forEach(({ bodyId, override }) => {
          if (planetaryChartOverrideMatches(current[bodyId], override)) return
          next[bodyId] = override
          changed = true
        })
        return changed ? next : current
      })
    }
    const nonBodyContacts = telemetryContacts.filter((contact) => !isKnownPlanetaryChartContact(contact))
    if (Array.isArray(packet.contacts)) {
      setLiveTelemetryContacts(nonBodyContacts)
      const seenAt = Number.isFinite(Date.parse(packet.stamp || '')) ? Date.parse(packet.stamp || '') : Date.now()
      const memoryContacts = nonBodyContacts
        .map((contact) => applyContactDispositionOverride(contact, contactDesignations[contact.id]))
        .map((contact) => applyContactFactionAssignment(contact, contactFactionAssignments[contact.id]))
      setEncounterMemory((current) => mergeEncounterMemory(current, memoryContacts, seenAt))
    }
    if (isDuplicate) return false

    const alertText = buildTelemetryAlerts(packet, [sample, ...currentHistory]).map((alert) => `${alert.level} ${alert.label}`).join(', ')
    appendLog('TELEMETRY', `${importedBy === 'bridge' ? 'Bridge' : 'Manual'} uplink packet from ${packet.ship || packet.grid || 'unknown grid'}${coordinate ? ` at ${formatCoord(coordinate.x)}:${formatCoord(coordinate.y)}:${formatCoord(coordinate.z)}` : ''}.${nonBodyContacts.length ? ` Contacts: ${nonBodyContacts.length}.` : ''}${planetaryOverrides.length ? ` Chart bodies calibrated: ${planetaryOverrides.length}.` : ''}${alertText ? ` Alerts: ${alertText}.` : ''}`)
    return true
  }

  const clearTelemetryTrail = () => {
    setTelemetryHistory([])
    appendLog('TELEMETRY', 'Cleared live telemetry trail history.')
  }

  const resetBridgeEndpoint = () => {
    setBridgeError('')
    setBridgeConfig((current) => ({
      ...current,
      endpoint: defaultBridgeEndpoint,
      status: 'Local bridge endpoint reset',
      consecutiveFailures: 0,
    }))
  }





  const pollTelemetryBridge = async (options: { silent?: boolean } = {}) => {
    if (telemetryPollBusyRef.current) return
    const endpoint = bridgeConfig.endpoint.trim()
    if (!endpoint) {
      setBridgeError('Bridge endpoint is empty.')
      return
    }
    telemetryPollBusyRef.current = true
    setBridgeError('')
    setBridgeConfig((current) => ({ ...current, status: options.silent ? current.status : 'Polling bridge...', lastAttemptAt: Date.now() }))
    try {
      const result = await fetchBridgeWithFallback(endpoint, false)
      const payload = result.payload
      const packet = parseBridgePacket(payload)
      const didImport = ingestTelemetryPacket(packet, 'bridge')
      const recovered = result.endpoint !== endpoint
      setBridgeConfig((current) => ({
        ...current,
        endpoint: result.endpoint,
        status: recovered ? 'Live packet received via local bridge fallback' : bridgePacketStatus(packet.stamp, didImport),
        lastAttemptAt: Date.now(),
        lastSuccessAt: Date.now(),
        consecutiveFailures: 0,
        latestStamp: packet.stamp || current.latestStamp,
      }))
      if (recovered) setBridgeError(`Configured endpoint failed; using ${result.endpoint}.`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Bridge polling failed.'
      setBridgeError(message)
      setBridgeConfig((current) => ({
        ...current,
        endpoint,
        status: 'Bridge offline or unreachable',
        lastAttemptAt: Date.now(),
        consecutiveFailures: (current.consecutiveFailures ?? 0) + 1,
      }))
    } finally {
      telemetryPollBusyRef.current = false
    }
  }

  const checkTelemetryBridgeHealth = async () => {
    const endpoint = bridgeConfig.endpoint.trim()
    setBridgeError('')
    setBridgeConfig((current) => ({ ...current, status: 'Checking bridge health...', lastAttemptAt: Date.now() }))
    try {
      const result = await fetchBridgeWithFallback(endpoint, true)
      const payload = result.payload
      const health = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {}
      const telemetryHealth = health.telemetry && typeof health.telemetry === 'object' ? health.telemetry as Record<string, unknown> : {}
      const healthStamp = typeof telemetryHealth.stamp === 'string' ? telemetryHealth.stamp : undefined
      const healthPacketAge = telemetryPacketAge(healthStamp)
      const recoveredEndpoint = bridgeTelemetryEndpointFromHealth()
      const recovered = recoveredEndpoint !== endpoint
      setBridgeConfig((current) => ({
        ...current,
        endpoint: recoveredEndpoint,
        status: healthPacketAge !== null && healthPacketAge > 30000
          ? 'Game packet stale — last known position'
          : typeof health.status === 'string' ? `Bridge ${health.status}` : 'Bridge online',
        lastAttemptAt: Date.now(),
        lastHealthAt: Date.now(),
        consecutiveFailures: 0,
        packetCount: coerceTelemetryNumber(telemetryHealth.accepted) ?? current.packetCount,
        latestStamp: healthStamp ?? current.latestStamp,
        bridgeUptimeSeconds: coerceTelemetryNumber(health.uptimeSeconds) ?? current.bridgeUptimeSeconds,
      }))
      if (recovered) setBridgeError(`Configured endpoint failed; using ${recoveredEndpoint}.`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Bridge health check failed.'
      setBridgeError(message)
      setBridgeConfig((current) => ({
        ...current,
        status: 'Bridge health check failed',
        lastAttemptAt: Date.now(),
        consecutiveFailures: (current.consecutiveFailures ?? 0) + 1,
      }))
    }
  }





  pollTelemetryBridgeRef.current = pollTelemetryBridge

  useEffect(() => {
    if (!isNavigationExperience || bridgeConfig.autoPoll) return
    setBridgeConfig((current) => ({
      ...current,
      autoPoll: true,
      status: isHostedTelemetry ? 'Loading the latest hosted telemetry snapshot' : 'Connecting to local telemetry',
    }))
  }, [isHostedTelemetry, isNavigationExperience, bridgeConfig.autoPoll, setBridgeConfig])

  useEffect(() => {
    if (!telemetryAutoPoll) return
    void pollTelemetryBridgeRef.current({ silent: true })
    const resume = () => { if (document.visibilityState === 'visible') void pollTelemetryBridgeRef.current({ silent: true }) }
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('online', resume)
    const timer = window.setInterval(() => {
      void pollTelemetryBridgeRef.current({ silent: true })
    }, bridgePollSeconds * 1000)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('online', resume)
    }
  }, [telemetryAutoPoll, bridgeConfig.endpoint, bridgePollSeconds])

  const setNavigationDestination = async (contact: ShipContact) => {
    const { id, name, kind, x, y, z } = contact
    if (isFleetExperience) {
      if (readOnly || !worldId || !focusedGrid) { setFocusNotice('Select an armada vessel first. The flagship route was not changed.'); return }
      setArmadaState(current => putArmadaRecord(current, { ...armadaRecord(current, worldId, focusedGrid), course: { waypoints: [{ id, name: name.slice(0, 120), x, y, z }], cruiseSpeed: Math.min(10000, Math.max(1, Number(cruiseSpeedDraft) || 100)), updatedAt: new Date().toISOString() } }))
      setFocusNotice(`Course recorded for ${focusedFleetName} → ${name}. Planning only; flagship navigation unchanged.`)
      setSelectedContactId(null)
      return
    }
    if (!await sharedNavigation.publish({ destination: { id, name, kind, x, y, z }, cruiseSpeed: Number(cruiseSpeedDraft) })) return
    setSelectedContactId(contact.id)
    setMapFocusContactId(contact.id)
    setMapFocusRequest((current) => current + 1)
    setActiveTab('flight')
    appendLog('NAV', `Navigation target set to ${contact.name}.`)
  }

  const selectNavigationDestinationById = (contactId: string) => {
    if (!contactId) { void sharedNavigation.publish(null); return }
    const contact = allContacts.find((item) => item.id === contactId)
    if (!contact) return
    void setNavigationDestination(contact)
  }

  const focusLocationRecord = (location: LocationRecord) => {
    const existingContact = (location.contactId ? allContacts.find((contact) => contact.id === location.contactId) : null)
      ?? allContacts.find((contact) => contact.id === `loc-contact-${location.id}`)
    if (existingContact) {
      handleSelectContact(existingContact.id)
      return
    }

    const lowerClass = location.className.toLowerCase()
    const kind: ShipContactKind = lowerClass.includes('station') || lowerClass.includes('port') || lowerClass.includes('facility') ? 'station' : 'waypoint'
    const point: ShipContact = {
      id: `loc-contact-${location.id}`,
      name: location.name,
      className: location.className || 'Location record',
      kind,
      x: location.x,
      y: location.y,
      z: location.z,
      status: `${location.knowledgeState} location record`,
      color: kind === 'station' ? '#f6b94d' : '#ffdf8d',
      notes: `${location.whyHere} ${location.approachNotes}`.trim(),
    }

    setCustomContacts((current) => {
      const exists = current.some((contact) => contact.id === point.id)
      return exists ? current.map((contact) => contact.id === point.id ? point : contact) : [point, ...current]
    })
    setSelectedContactId(point.id)
    setMapFocusContactId(point.id)
    setMapFocusRequest((current) => current + 1)
    appendLog('NAV', `Location record focused: ${location.name}.`)
  }

  const focusLocationById = (locationId?: string) => {
    if (!locationId) return
    if (locationId === 'ship-current-position' || locationId === currentShipContactId) {
      handleSelectContact(currentShipContactId)
      return
    }
    const location = locationRecords.find((record) => record.id === locationId || record.contactId === locationId)
    if (location) focusLocationRecord(location)
  }

  const openJobPacket = (jobId?: string) => {
    if (!jobId || !jobRecords.some((job) => job.id === jobId)) return
    setSelectedJobId(jobId)
    setActiveTab('firstOfficer')
  }

  const setJobAsNavigationTarget = (job: JobRecord) => {
    const contact = findJobDestinationContact(allContacts, job)
    if (contact) {
      setNavigationDestination(contact)
      setFocusNotice(`Navigation target: ${contact.name}. Open Telemetry to view the route.`)
      return
    }
    setFocusNotice(`No known GPS for ${job.destination || job.title}. Add an exact map location before setting a route.`)
  }

  const advanceJobStatus = (job: JobRecord, status: JobRecord['status']) => {
    setJobRecords((current) => current.map((item) => item.id === job.id ? { ...item, status } : item))
    appendLog('JOBS', `${job.title} moved to ${status}.`)
  }

  const settleJobToBank = (job: JobRecord) => {
    if (jobRecords.find(item => item.id === job.id)?.settledAt) return
    const passengers = passengerFiles.filter((file) => file.jobId === job.id)
    const fareTotal = passengers.reduce((total, file) => total + file.fare, 0)
    const total = job.payout + fareTotal
    if (total <= 0) return
    const entry: BankEntry = {
      id: `bank-job-${Date.now()}-${Math.round(Math.random() * 10000)}`,
      date: currentIsoDate(),
      kind: 'income',
      vendor: job.client,
      category: 'Job Settlement',
      amount: total,
      recurring: false,
      notes: `${job.title}: ${formatCredits(job.payout)} contract payout plus ${formatCredits(fareTotal)} passenger fares.`,
    }
    setBankEntries((current) => [entry, ...current])
    setJobRecords((current) => current.map((item) => item.id === job.id ? { ...item, status: 'Complete', settledAt: Date.now() } : item))
    setPassengerFiles((current) => current.map((file) => file.jobId === job.id ? { ...file, status: 'Delivered' } : file))
    appendLog('BANK', `Settled ${job.title} into operating bank for ${formatCredits(total)}.`)
  }

  const sendJobOpsWave = (job: JobRecord) => {
    const contact = findJobDestinationContact(allContacts, job)
    const wave: Wave = {
      id: `wave-job-${Date.now()}-${Math.round(Math.random() * 10000)}`,
      direction: 'outgoing',
      network: job.client.includes('Medical') ? 'Passenger Exchange' : 'Local Flight Guild',
      from: shipName,
      to: job.client,
      subject: `Ops update: ${job.title}`,
      body: `Current status ${job.status}. Destination ${job.destination}. ${contact ? `Nav target resolved as ${contact.name}.` : 'Exact GPS still pending.'}`,
      createdAt: Date.now(),
      status: 'awaiting-response',
      responseDueAt: Date.now() + 10 * 60 * 1000,
      priority: job.status === 'In Transit' ? 'priority' : 'routine',
      channel: contact?.kind === 'station' ? 'docking' : contact?.kind === 'body' ? 'ship-to-shore' : 'wave',
      contactId: contact?.id,
      contactName: contact ? contactFileTitle(contact) : undefined,
      clearanceStatus: contact ? 'Requested' : undefined,
    }
    setWaves((current) => [wave, ...current])
    appendLog('COMMS', `Ops wave sent for ${job.title}; response due in 10 minutes.`)
  }

  const postPayrollRun = () => {
    if (personnelPayroll <= 0) return
    const entry: BankEntry = {
      id: `bank-payroll-${Date.now()}-${Math.round(Math.random() * 10000)}`,
      date: currentIsoDate(),
      kind: 'expense',
      vendor: 'Local player Crew',
      category: 'Payroll',
      amount: personnelPayroll,
      recurring: false,
      notes: `Monthly payroll run for ${activePersonnel} active personnel.`,
    }
    setBankEntries((current) => [entry, ...current])
    appendLog('PERSONNEL', `Posted crew payroll run for ${formatCredits(personnelPayroll)}.`)
  }

  const importBlueprintFile = async (event: ChangeEvent<HTMLInputElement>) => {
    setBlueprintError('')
    const file = event.currentTarget.files?.[0]
    if (!file) return
    try {
      const text = await file.text()
      const snapshot = parseBlueprintSnapshot(text, file.name)
      setBlueprintSnapshots((current) => [snapshot, ...current].slice(0, 4))
      appendLog('METAGAME', `Imported blueprint snapshot ${snapshot.name}: ${snapshot.blockCount.toLocaleString()} blocks across ${snapshot.gridCount} grid(s).`)
    } catch (error) {
      setBlueprintError(error instanceof Error ? error.message : 'Blueprint could not be parsed.')
    }
  }

  const handleSelectContact = useCallback((id: string) => {
    if (mapPick && !readOnly) {
      if (mapPick === 'corridor') {
        const point = plannerPoints.find(item => item.id === id)
        if (!point || point.kind !== 'gps') { setFocusNotice('Select a GPS crosshair to add a corridor waypoint.'); return }
        setCorridorDraft(current => current.length < 64 && current.at(-1)?.id !== id ? [...current, { id, name: point.name, x: point.x, y: point.y, z: point.z }] : current)
      } else {
        setMapMeasurement(current => ({ ...current, [mapPick === 'from' ? 'fromId' : 'toId']: id, visible: true }))
        setMapPick(null)
      }
      return
    }
    contactModalReturnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setSelectedContactId(id)
    if (isFleetExperience && !focusedGrid && fleetContactIds.has(id)) setTelemetryFocusId(id)
    setMapFocusContactId(id)
    setMapFocusRequest((current) => current + 1)
  }, [mapPick, plannerPoints, readOnly, setMapMeasurement, isFleetExperience, fleetContactIds, focusedGrid])

  const focusplayerOnMap = useCallback(() => {
    setTelemetryFocusId(currentShipContactId)
    setFocusNotice('')
    setMapCameraMode('overhead')
    setMapFocusContactId(currentShipContactId)
    setMapFocusRequest((current) => current + 1)
  }, [])

  const refocusTelemetry = (id = telemetryFocusId) => {
    const target = fleetContactIds.has(id) ? id : currentShipContactId
    setTelemetryFocusId(target)
    setMapFocusContactId(target)
    setMapFocusRequest(current => current + 1)
    setMapCameraMode('overhead')
    setFocusNotice('')
  }

  const showForwardMapView = useCallback(() => {
    setMapCameraMode('forward')
    setMapFocusContactId(currentShipContactId)
  }, [])

  const setSelectedContactDesignation = (disposition: ContactDispositionId) => {
    if (!selectedContact || !selectedCanBeDesignated) return
    const previous = contactDesignations[selectedContact.id] ?? 'auto'
    if (previous === disposition) return
    setContactDesignations((current) => {
      const next = { ...current }
      if (disposition === 'auto') delete next[selectedContact.id]
      else next[selectedContact.id] = disposition
      return next
    })
    appendLog('SENSORS', `${contactFileTitle(selectedContact)} IFF designation set to ${contactDispositionLabel(disposition)}.`)
  }

  const ensureMetagameFactionRecord = (factionName: string, contact: ShipContact) => {
    const clean = normalizeFactionName(factionName)
    if (!clean) return
    setMetagameRecords((current) => {
      const exists = current.some((record) => record.kind === 'Faction' && factionKey(record.name) === factionKey(clean))
      if (exists) return current
      return [{
        id: `meta-faction-${Date.now()}-${Math.round(Math.random() * 10000)}`,
        kind: 'Faction',
        name: clean,
        visibility: 'Not Yet Established',
        status: 'Identified from sensor contact',
        tags: ['contact-faction', contact.kind],
        notes: `Created from contact file for ${contactFileTitle(contact)}.`,
        createdAt: Date.now(),
      }, ...current]
    })
  }

  const setSelectedContactFaction = (factionName: string) => {
    if (!selectedContact || !selectedCanAssignFaction) return
    const clean = normalizeFactionName(factionName)
    setModalDraft((current) => ({ ...current, factionName: clean }))
    setContactFactionAssignments((current) => {
      const next = { ...current }
      if (clean) next[selectedContact.id] = clean
      else delete next[selectedContact.id]
      return next
    })
    if (clean) ensureMetagameFactionRecord(clean, selectedContact)
    appendLog('SENSORS', `${contactFileTitle(selectedContact)} faction ${clean ? `assigned to ${clean}` : 'returned to automatic classification'}.`)
  }

  const attachImagesToSelectedContact = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []).filter((file) => file.type.startsWith('image/'))
    event.currentTarget.value = ''
    if (!selectedContact || !files.length) return

    setImageryError('')
    try {
      const prepared = await Promise.all(files.map((file) => prepareContactImageAttachment(file, selectedContact)))
      let projectedBytes = contactImageTotalBytes
      const accepted: ContactImageAttachment[] = []
      prepared.forEach((image) => {
        if (contactImages.length + accepted.length >= contactImageLibraryLimit) return
        if (projectedBytes + image.byteSize > contactImageStorageSoftLimit) return
        projectedBytes += image.byteSize
        accepted.push(image)
      })

      if (!accepted.length) {
        setImageryError(`Image library is near its local limit (${formatByteSize(contactImageTotalBytes)} stored). Delete older images before adding more.`)
        return
      }

      setContactImages((current) => [...accepted, ...current].slice(0, contactImageLibraryLimit))
      if (accepted.length < prepared.length) {
        setImageryError(`Attached ${accepted.length} of ${prepared.length}; local image storage is near ${formatByteSize(contactImageStorageSoftLimit)}.`)
      }
      appendLog('SENSORS', `Attached ${accepted.length} image${accepted.length === 1 ? '' : 's'} to ${contactFileTitle(selectedContact)}.`)
    } catch (error) {
      setImageryError(error instanceof Error ? error.message : 'Image attachment failed.')
    }
  }

  const updateContactImageCaption = (imageId: string, caption: string) => {
    setContactImages((current) => current.map((image) => image.id === imageId ? { ...image, caption } : image))
  }

  const deleteContactImage = (imageId: string) => {
    setContactImages((current) => current.filter((image) => image.id !== imageId))
  }

  const openImageContact = (contactId: string) => {
    handleSelectContact(contactId)
    setActiveTab('flight')
  }

  const setContactClassFilter = useCallback((id: ContactClassFilterId, enabled: boolean) => {
    setContactFilters((current) => {
      const normalized = normalizeContactFilters(current)
      return {
        ...normalized,
        classes: { ...normalized.classes, [id]: enabled },
      }
    })
  }, [setContactFilters])

  const setContactIffFilter = useCallback((id: ContactIffFilterId, enabled: boolean) => {
    setContactFilters((current) => {
      const normalized = normalizeContactFilters(current)
      return {
        ...normalized,
        iff: { ...normalized.iff, [id]: enabled },
      }
    })
  }, [setContactFilters])

  const setContactFactionFilter = useCallback((id: string, enabled: boolean) => {
    setContactFilters((current) => {
      const normalized = normalizeContactFilters(current, contactFactionOptions.map((option) => option.id))
      return {
        ...normalized,
        factions: { ...normalized.factions, [id]: enabled },
      }
    })
  }, [contactFactionOptions, setContactFilters])

  const setAllContactFilters = useCallback((enabled: boolean) => {
    const nextClasses = contactClassFilterOptions.reduce((filters, option) => {
      filters[option.id] = enabled
      return filters
    }, {} as Record<ContactClassFilterId, boolean>)
    const nextIff = contactIffFilterOptions.reduce((filters, option) => {
      filters[option.id] = enabled
      return filters
    }, {} as Record<ContactIffFilterId, boolean>)
    const nextFactions = contactFactionOptions.reduce((filters, option) => {
      filters[option.id] = enabled
      return filters
    }, {} as Record<string, boolean>)
    setContactFilters({ classes: nextClasses, iff: nextIff, factions: nextFactions })
  }, [contactFactionOptions, setContactFilters])

  const toggleContactVisibilityShortcut = useCallback((id: ContactVisibilityShortcutId) => {
    if (id === 'nonPlayerLabels') {
      setNonPlayerGridLabelsVisible((current) => !current)
      return
    }
    setContactFilters((current) => {
      const normalized = normalizeContactFilters(current, contactFactionOptions.map((option) => option.id))
      if (id === 'neutral' || id === 'hostile') {
        return {
          ...normalized,
          iff: { ...normalized.iff, [id]: !normalized.iff[id] },
        }
      }
      return {
        ...normalized,
        classes: { ...normalized.classes, [id]: !normalized.classes[id] },
      }
    })
  }, [contactFactionOptions, setContactFilters, setNonPlayerGridLabelsVisible])

  useEffect(() => {
    const shortcuts: Partial<Record<string, ContactVisibilityShortcutId>> = {
      Numpad9: 'asteroids',
      Numpad8: 'neutral',
      Numpad7: 'hostile',
      Numpad6: 'gpsWaypoints',
      Numpad5: 'nonPlayerLabels',
    }
    const handleVisibilityShortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]')) return
      if (document.querySelector('.shipOsModalBackdrop, .betaDialog[open]')) return
      const shortcut = shortcuts[event.code]
      if (!shortcut) return
      event.preventDefault()
      toggleContactVisibilityShortcut(shortcut)
    }
    window.addEventListener('keydown', handleVisibilityShortcut)
    return () => window.removeEventListener('keydown', handleVisibilityShortcut)
  }, [toggleContactVisibilityShortcut])

  useEffect(() => {
    if (!selectedContact) {
      modalDraftContactIdRef.current = null
      return
    }
    if (modalDraftContactIdRef.current === selectedContact.id) return
    modalDraftContactIdRef.current = selectedContact.id
    setModalDraft({
      name: contactFileTitle(selectedContact),
      className: selectedContact.className,
      factionName: contactFactionAssignments[selectedContact.id] ?? contactFactionName(selectedContact),
      notes: contactNotes[selectedContact.id] || selectedContact.notes,
    })
  }, [contactFactionAssignments, contactNotes, selectedContact])

  useEffect(() => {
    if (!selectedContactId) {
      const returnFocus = contactModalReturnFocusRef.current
      contactModalReturnFocusRef.current = null
      returnFocus?.focus()
      return
    }

    const modal = contactModalRef.current
    if (!modal) return
    const focusableSelector = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]'
    const firstFocusable = modal.querySelector<HTMLElement>(focusableSelector)
    ;(firstFocusable ?? modal).focus()

    const handleModalKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setSelectedContactId(null)
        return
      }
      if (event.key !== 'Tab') return
      const focusable = Array.from(modal.querySelectorAll<HTMLElement>(focusableSelector))
      if (!focusable.length) {
        event.preventDefault()
        modal.focus()
        return
      }
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    window.addEventListener('keydown', handleModalKeyDown)
    return () => window.removeEventListener('keydown', handleModalKeyDown)
  }, [selectedContactId])

  useEffect(() => {
    if (!personnelFileSelection) {
      const returnFocus = personnelFileReturnFocusRef.current
      personnelFileReturnFocusRef.current = null
      returnFocus?.focus()
      return
    }

    const modal = personnelFileModalRef.current
    if (!modal) return
    const focusableSelector = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]'
    const firstFocusable = modal.querySelector<HTMLElement>(focusableSelector)
    ;(firstFocusable ?? modal).focus()

    const handlePersonnelModalKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setPersonnelFileSelection(null)
        setEditingCrewId(null)
        setEditingPassengerId(null)
        return
      }
      if (event.key !== 'Tab') return
      const focusable = Array.from(modal.querySelectorAll<HTMLElement>(focusableSelector))
      if (!focusable.length) {
        event.preventDefault()
        modal.focus()
        return
      }
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    window.addEventListener('keydown', handlePersonnelModalKeyDown)
    return () => window.removeEventListener('keydown', handlePersonnelModalKeyDown)
  }, [personnelFileSelection])

  useEffect(() => {
    const checkResponses = window.setInterval(() => {
      setWaves((current) => {
        const replies: Wave[] = []
        const updated = current.map((wave) => {
          if (wave.status === 'awaiting-response' && wave.responseDueAt && wave.responseDueAt <= Date.now()) {
            replies.push(generateRelayReply(wave))
            return { ...wave, status: 'responded' as const }
          }
          return wave
        })
        return replies.length ? [...replies, ...updated] : current
      })
    }, 15000)

    return () => window.clearInterval(checkResponses)
  }, [setWaves])

  useEffect(() => {
    if (!autoWaveEnabled) return
    const randomWave = window.setInterval(() => {
      setWaves((current) => [createRandomWave(crewMembers), ...current])
    }, 600000)

    return () => window.clearInterval(randomWave)
  }, [autoWaveEnabled, crewMembers, setWaves])

  const plotWaypoint = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const x = Number(waypointDraft.x)
    const y = Number(waypointDraft.y)
    const z = Number(waypointDraft.z)
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return

    const point: ShipContact = {
      id: `${waypointDraft.kind}-${Date.now()}-${Math.round(Math.random() * 10000)}`,
      name: waypointDraft.name.trim() || 'Unlabeled Plot',
      className: waypointDraft.className.trim() || defaultClassForContactKind(waypointDraft.kind),
      kind: waypointDraft.kind,
      x,
      y,
      z,
      status: statusForContactKind(waypointDraft.kind),
      color: colorForContactKind(waypointDraft.kind),
      notes: waypointDraft.notes.trim(),
    }

    setCustomContacts((current) => [point, ...current])
    setSelectedContactId(point.id)
    setMapFocusContactId(point.id)
    setMapFocusRequest((current) => current + 1)
    setWaypointDraft(createDefaultWaypointDraft(waypointDraft.kind))
    appendLog('SENSORS', `Plotted point ${point.name} at GPS ${formatCoord(x)}:${formatCoord(y)}:${formatCoord(z)}.`)
  }

  const importGpsPoints = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const contacts = parseSpaceEngineersGpsLines(gpsImportDraft)
    if (!contacts.length) return
    setCustomContacts((current) => [...contacts, ...current])
    setSelectedContactId(contacts[0].id)
    setMapFocusContactId(contacts[0].id)
    setMapFocusRequest((current) => current + 1)
    setGpsImportDraft('')
    appendLog('SENSORS', `Imported ${contacts.length} GPS point${contacts.length === 1 ? '' : 's'} into the sensor map.`)
  }

  const simulateSensorSweep = () => {
    const contactSpecs: Array<{ kind: ShipContactKind; name: string; range: number }> = [
      { kind: 'asteroid', name: 'Asteroid Return', range: 65000 },
      { kind: 'radar', name: 'Radar Contact', range: 118000 },
      { kind: 'signal', name: 'Unidentified Signal', range: 184000 },
    ]
    const contacts = contactSpecs.map((spec, index): ShipContact => {
      const angle = Math.random() * Math.PI * 2
      const vertical = (Math.random() - 0.5) * spec.range * 0.36
      const distance = spec.range * (0.65 + Math.random() * 0.85)
      return {
        id: `${spec.kind}-${Date.now()}-${index}-${Math.round(Math.random() * 10000)}`,
        name: `${spec.name} ${Math.round(Math.random() * 900 + 100)}`,
        className: defaultClassForContactKind(spec.kind),
        kind: spec.kind,
        x: currentPosition.x + Math.cos(angle) * distance,
        y: currentPosition.y + vertical,
        z: currentPosition.z + Math.sin(angle) * distance,
        status: statusForContactKind(spec.kind),
        color: colorForContactKind(spec.kind),
        notes: 'Generated by ShipOS simulated sensor sweep. Replace with live sensor/bridge data when available.',
      }
    })
    setCustomContacts((current) => [...contacts, ...current])
    setSelectedContactId(contacts[0].id)
    setMapFocusContactId(contacts[0].id)
    setMapFocusRequest((current) => current + 1)
    appendLog('SENSORS', `Simulated sensor sweep resolved ${contacts.length} contacts.`)
  }

  const saveContactModal = () => {
    if (!selectedContact) return
    const factionName = normalizeFactionName(modalDraft.factionName)
    setContactNotes((current) => ({ ...current, [selectedContact.id]: modalDraft.notes }))
    if (selectedCanAssignFaction) {
      setContactFactionAssignments((current) => {
        const next = { ...current }
        if (factionName) next[selectedContact.id] = factionName
        else delete next[selectedContact.id]
        return next
      })
      if (factionName) ensureMetagameFactionRecord(factionName, selectedContact)
    }
    if (selectedIsCustom) {
      const manualName = modalDraft.name.trim()
      setCustomContacts((current) => current.map((contact) => contact.id === selectedContact.id
        ? { ...contact, name: manualName || contact.name, manualName: Boolean(manualName), manualRecord: true, className: modalDraft.className.trim() || contact.className, notes: modalDraft.notes }
        : contact))
    } else if (selectedIsLiveTelemetry) {
      const manualName = modalDraft.name.trim()
      const savedOverride: ShipContact = {
        ...selectedContact,
        name: manualName || selectedContact.name,
        manualName: Boolean(manualName),
        manualRecord: true,
        telemetryManaged: true,
        className: modalDraft.className.trim() || selectedContact.className,
        notes: modalDraft.notes,
      }
      setCustomContacts((current) => [savedOverride, ...current.filter((contact) => contact.id !== selectedContact.id)])
    }
    appendLog('SENSORS', `Updated contact file for ${modalDraft.name || selectedContact.name}.`)
  }

  const deleteSelectedContact = () => {
    if (!selectedContact || !selectedIsCustom) return
    setCustomContacts((current) => current.filter((contact) => contact.id !== selectedContact.id))
    setContactDesignations((current) => {
      const next = { ...current }
      delete next[selectedContact.id]
      return next
    })
    setContactFactionAssignments((current) => {
      const next = { ...current }
      delete next[selectedContact.id]
      return next
    })
    setPinnedContactLabels((current) => {
      const next = { ...current }
      delete next[selectedContact.id]
      return next
    })
    setContactColorOverrides((current) => {
      const next = { ...current }
      delete next[selectedContact.id]
      return next
    })
    setSelectedContactId(null)
    appendLog('SENSORS', `Deleted plotted point ${selectedContact.name}.`)
  }

  const updateCurrentFromContact = () => {
    if (!selectedContact) return
    setCurrentPosition({ x: selectedContact.x, y: selectedContact.y, z: selectedContact.z })
    setSelectedContactId(currentShipContactId)
    setMapFocusContactId(currentShipContactId)
    setMapFocusRequest((current) => current + 1)
    appendLog('NAV', `Current position updated to ${selectedContact.name}.`)
  }

  const sendWave = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!waveDraft.subject.trim() || !waveDraft.body.trim()) return
    const dueAt = Date.now() + 10 * 60 * 1000
    const linkedContact = allContacts.find((contact) => contact.id === waveDraft.contactId)
    const fee = waveDraft.channel === 'docking' || waveDraft.channel === 'ship-to-shore'
      ? dockingFeeForWave({
        id: waveDraft.contactId || waveDraft.subject,
        direction: 'outgoing',
        network: waveDraft.network,
        from: shipName,
        to: waveDraft.to,
        subject: waveDraft.subject,
        body: waveDraft.body,
        createdAt: Date.now(),
        status: 'awaiting-response',
        channel: waveDraft.channel,
      })
      : 0
    const wave: Wave = {
      id: `wave-${Date.now()}-${Math.round(Math.random() * 10000)}`,
      direction: 'outgoing',
      network: waveDraft.network,
      from: shipName,
      to: waveDraft.to.trim() || waveDraft.network,
      subject: waveDraft.subject.trim(),
      body: waveDraft.body.trim(),
      createdAt: Date.now(),
      status: 'awaiting-response',
      responseDueAt: dueAt,
      crewTarget: waveDraft.crewTarget || undefined,
      priority: waveDraft.priority,
      channel: waveDraft.channel,
      contactId: linkedContact?.id,
      contactName: linkedContact ? contactFileTitle(linkedContact) : undefined,
      clearanceStatus: isHailChannel(waveDraft.channel) ? 'Requested' : undefined,
      feesCredits: fee || undefined,
    }
    setWaves((current) => [wave, ...current])
    setWaveDraft((current) => ({ ...current, subject: '', body: '' }))
    setEchoMailFolder(isHailChannel(wave.channel) ? 'hails' : 'sent')
    setSelectedEchoThreadKey(waveThreadKey(wave))
    appendLog('COMMS', `Wave sent on ${wave.network}; response due in 10 minutes.`)
  }

  const requestShipOsAiBrief = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!shipOsAiPrompt.trim() || !selectedShipOsAiModel || shipOsAiBusy) return

    setShipOsAiBusy(true)
    setShipOsAiError('')
    try {
      const operationalContext = {
        ship: lastTelemetryPacket?.ship || 'Engineer (no vessel identified)',
        mission: missionState,
        shipTime: currentShipTime,
        voyage: currentVoyageLabel,
        operationalStatus: currentOperationalStatus,
        position: lastTelemetryPacket ? currentPosition : null,
        destination: navigationPlan.destinationId ? {
          name: plannedDestination.name,
          range: formatKm(routeDistance),
          eta: routeEta,
        } : null,
        telemetry: {
          packetStamp: lastTelemetryPacket?.stamp ?? null,
          packetAgeMs: telemetryPacketAge(lastTelemetryPacket?.stamp),
          speed: lastTelemetryPacket?.speed ?? null,
          batteryPercent: lastTelemetryPacket?.batteryPercent ?? null,
          hydrogenPercent: lastTelemetryPacket?.hydrogenPercent ?? null,
          oxygenPercent: lastTelemetryPacket?.oxygenPercent ?? null,
          jumpPercent: lastTelemetryPacket?.jumpPercent ?? null,
          alerts: telemetryAlerts,
        },
        command: {
          actionItems: commandActionCount,
          openSquawks: openSquawks.slice(0, 8),
          openCommitments: openCommitments.slice(0, 8),
          awaitingResponses,
          activeIncidents: securityIncidents.slice(0, 8),
        },
        crew: {
          active: activePersonnel,
          recruiting: recruitingPersonnel,
          passengers: activePassengerFiles,
          soulsAboard: currentSoulsAboard,
        },
        finance: {
          operatingBalance,
          recurringMonthlyBurn,
        },
        selectedEchoMail: selectedEchoThread ? {
          subject: baseWaveSubject(selectedEchoThread.latest.subject),
          from: selectedEchoThread.latest.from,
          to: selectedEchoThread.latest.to,
          network: selectedEchoThread.latest.network,
          body: selectedEchoThread.latest.body,
          pending: selectedEchoThread.pendingCount,
        } : null,
      }
      const response = await fetch('/api/ai/brief', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'X-ShipOS-Client': 'local-beta',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          providerName: selectedShipOsAiModel.providerName,
          modelName: selectedShipOsAiModel.modelName,
          content: shipOsAiPrompt.trim(),
          context: JSON.stringify(operationalContext),
        }),
      })
      const payload = await response.json().catch(() => null) as ShipOsAiResponse | { error?: string } | null
      if (!response.ok) throw new Error(payload && 'error' in payload && payload.error ? payload.error : `ABIGAIL returned HTTP ${response.status}.`)
      const result = payload as ShipOsAiResponse
      setShipOsAiReply(result.reply)
      appendLog('ABIGAIL', `Command analysis completed with ${result.providerName} / ${result.modelName}.`)
    } catch (error) {
      setShipOsAiError(error instanceof Error ? error.message : 'ABIGAIL command analysis failed.')
    } finally {
      setShipOsAiBusy(false)
    }
  }

  const useShipOsAiReplyAsWave = () => {
    if (!shipOsAiReply.trim()) return
    setWaveDraft((current) => ({
      ...current,
      subject: current.subject || 'ABIGAIL operational advisory',
      body: shipOsAiReply.trim(),
    }))
  }

  const generateImmediateWave = () => {
    const wave = createRandomWave(crewMembers)
    setWaves((current) => [wave, ...current])
    appendLog('COMMS', `Incoming wave received from ${wave.from}.`)
  }

  const prepareHailDraft = (contact: ShipContact) => {
    const draft = createHailDraftForContact(contact, currentPosition)
    setWaveDraft(draft)
    setEchoMailFolder('hails')
    setActiveTab('captain')
    appendLog('COMMS', `Prepared ${waveChannelLabel(draft.channel)} draft for ${contactFileTitle(contact)}.`)
  }

  const resolveSelectedEchoThreadNow = () => {
    if (!pendingEchoWave) return
    const reply = generateRelayReply(pendingEchoWave)
    setWaves((current) => [
      reply,
      ...current.map((wave) => wave.id === pendingEchoWave.id ? { ...wave, status: 'responded' as const } : wave),
    ])
    setEchoMailFolder(isHailChannel(reply.channel) ? 'hails' : 'inbox')
    setSelectedEchoThreadKey(waveThreadKey(reply))
    appendLog('COMMS', `${reply.from} replied to ${baseWaveSubject(reply.subject)}.`)
  }

  const deleteWave = (wave: Wave) => {
    if (!window.confirm(`Delete wave "${baseWaveSubject(wave.subject)}"?`)) return
    const threadKey = waveThreadKey(wave)
    const threadHasRemainingWaves = waves.some((item) => item.id !== wave.id && waveThreadKey(item) === threadKey)
    setWaves((current) => current.filter((item) => item.id !== wave.id))
    if (selectedEchoThreadKey === threadKey && !threadHasRemainingWaves) setSelectedEchoThreadKey('')
    appendLog('COMMS', `Deleted wave ${baseWaveSubject(wave.subject)} from ${wave.network}.`)
  }

  const deleteEchoMailThread = (thread: EchoMailThread) => {
    if (!window.confirm(`Delete EchoMail thread "${baseWaveSubject(thread.latest.subject)}" and ${thread.waves.length} wave${thread.waves.length === 1 ? '' : 's'}?`)) return
    const waveIds = new Set(thread.waves.map((wave) => wave.id))
    setWaves((current) => current.filter((wave) => !waveIds.has(wave.id)))
    if (selectedEchoThreadKey === thread.key) setSelectedEchoThreadKey('')
    appendLog('COMMS', `Deleted EchoMail thread ${baseWaveSubject(thread.latest.subject)} with ${thread.waves.length} wave${thread.waves.length === 1 ? '' : 's'}.`)
  }

  const addCrewMember = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!crewDraft.name.trim() || !crewDraft.role.trim()) return
    const member = crewMemberFromDraft(crewDraft)
    setCrewMembers((current) => [member, ...current])
    setCrewDraft(createDefaultCrewDraft())
    appendLog('PERSONNEL', `Added ${member.name} to the personnel system as ${member.billet}.`)
  }

  const startEditingCrewMember = (member: CrewMember) => {
    personnelFileReturnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setEditingCrewId(member.id)
    setCrewEditDraft(crewDraftFromMember(member))
    setPersonnelFileSelection({ kind: 'crew', id: member.id })
  }

  const cancelEditingCrewMember = () => {
    setEditingCrewId(null)
    setCrewEditDraft(createDefaultCrewDraft())
    if (personnelFileSelection?.kind === 'crew') setPersonnelFileSelection(null)
  }

  const saveCrewMember = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!editingCrewId || !crewEditDraft.name.trim() || !crewEditDraft.role.trim()) return
    const existing = normalizedCrewMembers.find((member) => member.id === editingCrewId)
    if (!existing) return
    const updated = crewMemberFromDraft(crewEditDraft, existing)
    try { updateCrewRecords(current => current.map(member => member.id === editingCrewId ? updated : member)) }
    catch (error) { setCovenantRecordError((error as Error).message); return }
    appendLog('PERSONNEL', `Updated personnel record for ${updated.name}.`)
    cancelEditingCrewMember()
  }

  const removeCrewMember = (member: CrewMember) => {
    if (covenantState.people.some(person => person.crewId === member.id)) { setFocusNotice('This person has a Covenant profile. Manage their availability in Covenant → People; their contact and voyage history are retained.'); return }
    setCrewMembers((current) => current.filter((item) => item.id !== member.id))
    if (editingCrewId === member.id) cancelEditingCrewMember()
    appendLog('PERSONNEL', `Removed personnel record for ${member.name}.`)
  }

  const updateSquawkState = (squawk: SquawkRecord, state: SquawkState) => {
    setSquawkRecords((current) => current.map((item) => item.id === squawk.id ? { ...item, state } : item))
    appendLog('ENGINEERING', `Squawk ${squawk.title} moved to ${state}.`)
  }

  const setCommitmentStatus = (commitment: CommitmentRecord, status: CommitmentRecord['status']) => {
    setCommitmentRecords((current) => current.map((item) => item.id === commitment.id ? { ...item, status } : item))
    appendLog('COMMITMENTS', `${commitment.person}: ${commitment.promise} marked ${status}.`)
  }

  const recordChronicleEntry = (entry: ChronicleEntry) => {
    setChronicleEntries((current) => current.map((item) => item.id === entry.id ? { ...item, status: 'Recorded', stamp: Date.now() } : item))
    appendLog('CHRONICLE', `Recorded milestone: ${entry.title}.`)
  }

  const addJobRecord = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!jobDraft.title.trim()) return
    const job = jobRecordFromDraft(jobDraft)
    setJobRecords((current) => [job, ...current])
    setSelectedJobId(job.id)
    setPassengerDraft(createDefaultPassengerDraft(job.id))
    setJobDraft(createDefaultJobDraft())
    appendLog('JOBS', `Created job packet ${job.title}.`)
  }

  const startEditingJob = (job: JobRecord) => {
    setEditingJobId(job.id)
    setJobEditDraft(jobDraftFromRecord(job))
  }

  const cancelEditingJob = () => {
    setEditingJobId(null)
    setJobEditDraft(createDefaultJobDraft())
  }

  const saveJobRecord = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!editingJobId || !jobEditDraft.title.trim()) return
    const existing = jobRecords.find((job) => job.id === editingJobId)
    if (!existing) return
    const updated = jobRecordFromDraft(jobEditDraft, existing)
    setJobRecords((current) => current.map((job) => job.id === editingJobId ? updated : job))
    appendLog('JOBS', `Updated job packet ${updated.title}.`)
    cancelEditingJob()
  }

  const deleteJobRecord = (job: JobRecord) => {
    if (job.id === holdingJobId) return
    setJobRecords((current) => current.filter((item) => item.id !== job.id))
    setPassengerFiles((current) => current.map((file) => file.jobId === job.id ? { ...file, jobId: holdingJobId } : file))
    if (selectedJobId === job.id) setSelectedJobId(holdingJobId)
    if (editingJobId === job.id) cancelEditingJob()
    appendLog('JOBS', `Deleted job packet ${job.title}; attached passenger files moved to holding.`)
  }

  const appendPassengerToJob = (job: JobRecord) => {
    setSelectedJobId(job.id)
    setPassengerDraft((current) => ({
      ...current,
      jobId: job.id,
      destination: current.destination || job.destination,
      origin: current.origin || '',
    }))
  }

  const addPassengerFile = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!passengerDraft.name.trim()) return
    const file = passengerFileFromDraft(passengerDraft)
    setPassengerFiles((current) => [file, ...current])
    setSelectedJobId(file.jobId)
    setPassengerDraft(createDefaultPassengerDraft(file.jobId))
    appendLog('JOBS', `Added passenger file ${file.name} to ${jobRecords.find((job) => job.id === file.jobId)?.title ?? 'holding'}.`)
  }

  const startEditingPassengerFile = (file: PassengerFile) => {
    personnelFileReturnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setEditingPassengerId(file.id)
    setPassengerEditDraft(passengerDraftFromFile(file))
    setPersonnelFileSelection({ kind: 'passenger', id: file.id })
  }

  const cancelEditingPassengerFile = () => {
    setEditingPassengerId(null)
    setPassengerEditDraft(createDefaultPassengerDraft(selectedJobId))
    if (personnelFileSelection?.kind === 'passenger') setPersonnelFileSelection(null)
  }

  const closePersonnelFile = () => {
    if (personnelFileSelection?.kind === 'crew') cancelEditingCrewMember()
    else if (personnelFileSelection?.kind === 'passenger') cancelEditingPassengerFile()
    else setPersonnelFileSelection(null)
  }

  const savePassengerFile = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!editingPassengerId || !passengerEditDraft.name.trim()) return
    const existing = passengerFiles.find((file) => file.id === editingPassengerId)
    if (!existing) return
    const updated = passengerFileFromDraft(passengerEditDraft, existing)
    const linked = { ...covenantState, people: covenantState.people.map(person => person.passengerId === updated.id ? { ...person, name: updated.name, biography: updated.notes, portraitId: updated.portraitId } : person) }
    const issues = validateCovenantState(linked)
    if (issues.length) { setCovenantRecordError(issues[0]); return }
    setPassengerFiles((current) => current.map((file) => file.id === editingPassengerId ? updated : file))
    setCovenantState(linked); setCovenantRecordError('')
    setSelectedJobId(updated.jobId)
    appendLog('JOBS', `Updated passenger file ${updated.name}.`)
    cancelEditingPassengerFile()
  }

  const deletePassengerFile = (file: PassengerFile) => {
    if (covenantState.people.some(person => person.passengerId === file.id)) { setFocusNotice('This passenger has Covenant contract history. Complete or cancel the booking in Covenant → Manifest; their contact history is retained.'); return }
    setPassengerFiles((current) => current.filter((item) => item.id !== file.id))
    if (editingPassengerId === file.id) cancelEditingPassengerFile()
    appendLog('JOBS', `Deleted passenger file ${file.name}.`)
  }

  const addCargoItem = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const quantity = Number(cargoDraft.quantity)
    const mass = Number(cargoDraft.mass)
    if (!cargoDraft.name.trim() || !Number.isFinite(quantity) || !Number.isFinite(mass)) return
    const item: CargoItem = {
      id: `cargo-${Date.now()}-${Math.round(Math.random() * 10000)}`,
      name: cargoDraft.name.trim(),
      category: cargoDraft.category.trim() || 'Cargo',
      quantity,
      mass,
      bay: cargoDraft.bay.trim() || 'Unassigned',
    }
    setCargoItems((current) => [item, ...current])
    setCargoDraft({ name: '', category: 'Resource', quantity: '', mass: '', bay: '' })
    appendLog('CARGO', `Cargo manifest added ${item.name}.`)
  }

  const importTelemetryPacket = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setTelemetryError('')
    try {
      const trimmedPacket = telemetryDraft.trim()
      if (!trimmedPacket) throw new Error('Paste a telemetry JSON packet first.')
      const packet = parseTelemetryPacket(trimmedPacket)
      ingestTelemetryPacket(packet, 'manual')
      setTelemetryDraft('')
    } catch (error) {
      setTelemetryError(error instanceof Error ? error.message : 'Telemetry packet could not be parsed.')
    }
  }

  const selectPlanetaryCalibrationBody = (bodyId: string) => {
    const body = calibratedStarSystemBodies.find((item) => item.id === bodyId) ?? calibratedStarSystemBodies[0]
    if (!body) return
    setPlanetaryCalibrationError('')
    setPlanetaryCalibrationDraft(planetaryCalibrationDraftFromBody(body))
  }

  const savePlanetaryCalibration = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setPlanetaryCalibrationError('')
    const body = calibratedStarSystemBodies.find((item) => item.id === planetaryCalibrationDraft.bodyId)
    const x = Number(planetaryCalibrationDraft.x)
    const y = Number(planetaryCalibrationDraft.y)
    const z = Number(planetaryCalibrationDraft.z)
    if (!body || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      setPlanetaryCalibrationError('Choose a body and enter valid X/Y/Z center coordinates.')
      return
    }
    const override: PlanetaryChartOverride = {
      x,
      y,
      z,
      source: 'Manual chart calibration',
      updatedAt: Date.now(),
    }
    setPlanetaryChartOverrides((current) => ({ ...current, [body.id]: override }))
    setPlanetaryCalibrationDraft((current) => ({ ...current, x: String(Math.round(x)), y: String(Math.round(y)), z: String(Math.round(z)) }))
    appendLog('NAV', `${body.name} chart center calibrated to ${formatCoord(x)}:${formatCoord(y)}:${formatCoord(z)}.`)
  }

  const importPlanetaryCalibrationGps = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setPlanetaryCalibrationError('')
    const parsed = parsePlanetCalibrationGpsLines(planetaryCalibrationDraft.gpsLines)
    if (!parsed.length) {
      setPlanetaryCalibrationError('Paste GPS center lines named for known bodies, for example GPS:Helena:x:y:z:.')
      return
    }
    setPlanetaryChartOverrides((current) => {
      const next = { ...current }
      parsed.forEach(({ bodyId, coordinate, name }) => {
        next[bodyId] = {
          ...coordinate,
          source: `GPS chart calibration (${name})`,
          originalName: name,
          updatedAt: Date.now(),
        }
      })
      return next
    })
    const firstBody = calibratedStarSystemBodies.find((body) => body.id === parsed[0].bodyId) ?? starSystemBodies.find((body) => body.id === parsed[0].bodyId)
    if (firstBody) {
      setPlanetaryCalibrationDraft({
        bodyId: firstBody.id,
        x: String(Math.round(parsed[0].coordinate.x)),
        y: String(Math.round(parsed[0].coordinate.y)),
        z: String(Math.round(parsed[0].coordinate.z)),
        gpsLines: '',
      })
    } else {
      setPlanetaryCalibrationDraft((current) => ({ ...current, gpsLines: '' }))
    }
    appendLog('NAV', `Imported ${parsed.length} planetary chart calibration point${parsed.length === 1 ? '' : 's'}.`)
  }

  const resetSelectedPlanetaryCalibration = () => {
    const body = starSystemBodies.find((item) => item.id === planetaryCalibrationDraft.bodyId)
    if (!body) return
    setPlanetaryChartOverrides((current) => {
      const next = { ...current }
      delete next[body.id]
      return next
    })
    setPlanetaryCalibrationError('')
    setPlanetaryCalibrationDraft(planetaryCalibrationDraftFromBody(body))
    appendLog('NAV', `${body.name} chart center reset to Star System preset.`)
  }

  const resetAllPlanetaryCalibrations = () => {
    setPlanetaryChartOverrides({})
    setPlanetaryCalibrationError('')
    setPlanetaryCalibrationDraft(createDefaultPlanetaryCalibrationDraft(planetaryCalibrationDraft.bodyId))
    appendLog('NAV', 'Planetary chart calibration reset to Star System preset.')
  }

  const loadSelectedBodyIntoCalibration = () => {
    if (!selectedContact || selectedContact.kind !== 'body') return
    setPlanetaryCalibrationDraft(planetaryCalibrationDraftFromBody(selectedContact))
    appendLog('NAV', `${selectedContact.name} loaded into planetary chart calibration.`)
  }

  const addBankEntry = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const amount = Math.abs(Number(bankDraft.amount))
    if (!bankDraft.vendor.trim() || !bankDraft.category.trim() || !Number.isFinite(amount) || amount <= 0) return
    const entry: BankEntry = {
      id: `bank-${Date.now()}-${Math.round(Math.random() * 10000)}`,
      date: bankDraft.date || currentIsoDate(),
      kind: bankDraft.kind,
      vendor: bankDraft.vendor.trim(),
      category: bankDraft.category.trim(),
      amount,
      recurring: bankDraft.recurring,
      notes: bankDraft.notes.trim(),
    }
    setBankEntries((current) => [entry, ...current])
    setBankDraft((current) => ({ ...current, vendor: '', amount: '', notes: '', recurring: false }))
    appendLog('BANK', `${entry.kind === 'income' ? 'Logged income' : 'Logged expense'} ${formatCredits(entry.amount)} for ${entry.vendor}.`)
  }

  const saveGeneratedPortrait = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const existing = editingGeneratedPortraitId ? generatedPortraits.find((portrait) => portrait.id === editingGeneratedPortraitId) : undefined
    const portrait = portraitFromDraft(portraitMakerDraft, existing)
    setGeneratedPortraits((current) => existing
      ? current.map((item) => item.id === existing.id ? portrait : item)
      : [portrait, ...current])
    setPortraitMakerDraft(createDefaultPortraitDraft())
    setEditingGeneratedPortraitId(null)
    appendLog('METAGAME', `${existing ? 'Updated' : 'Created'} metagame portrait ${portrait.name}.`)
  }

  const startEditingGeneratedPortrait = (portrait: GeneratedPortrait) => {
    setEditingGeneratedPortraitId(portrait.id)
    setPortraitMakerDraft(portraitDraftFromGenerated(portrait))
  }

  const cancelEditingGeneratedPortrait = () => {
    setEditingGeneratedPortraitId(null)
    setPortraitMakerDraft(createDefaultPortraitDraft())
  }

  const deleteGeneratedPortrait = (portrait: GeneratedPortrait) => {
    setGeneratedPortraits((current) => current.filter((item) => item.id !== portrait.id))
    setCrewMembers((current) => current.map((member) => member.portraitId === portrait.id ? { ...member, portraitId: defaultPortraitIdForRecord(member.name, member.role) } : member))
    setPassengerFiles((current) => current.map((file) => file.portraitId === portrait.id ? { ...file, portraitId: defaultPortraitIdForRecord(file.name, `Passenger ${file.status}`) } : file))
    if (editingGeneratedPortraitId === portrait.id) cancelEditingGeneratedPortrait()
    appendLog('METAGAME', `Deleted metagame portrait ${portrait.name}.`)
  }

  const applyPortraitToCrewIntake = (portrait: GeneratedPortrait) => {
    const id = `crew-${portrait.id}`
    setCrewMembers(current => current.some(member => member.id === id) ? current : [...current, { id, name: portrait.name, role: 'Unassigned specialty', shift: 'Unassigned', status: 'Available for hire', clearance: 'Candidate', employment: 'available', rateMonthly: 0, credentials: [], notes: portrait.notes, portraitId: portrait.id, npcRole: 'CREW', npcModel: 'Default_Astronaut', suitColor: portrait.uniformColor }])
    setActiveTab('crew')
    appendLog('CONTACTS', `Opened hireable contact from portrait ${portrait.name}. Game model and behavior can be edited in Contacts & crew.`)
  }

  const makeProfileHireable = (record: MetagameRecord) => {
    const id = `crew-${record.id}`
    setCrewMembers(current => current.some(member => member.id === id) ? current : [...current, { id, name: record.name, role: 'Unassigned specialty', shift: 'Unassigned', status: 'Available for hire', clearance: 'Candidate', employment: 'available', rateMonthly: 0, credentials: [], notes: record.notes, npcRole: 'CREW', npcModel: 'Default_Astronaut', suitColor: '#75d69d' }])
    setActiveTab('crew')
    appendLog('CONTACTS', `Opened hireable contact from character profile ${record.name}.`)
  }

  const applyPortraitToPassengerIntake = (portrait: GeneratedPortrait) => {
    setPassengerDraft((current) => ({ ...current, portraitId: portrait.id }))
    setActiveTab('firstOfficer')
    appendLog('METAGAME', `Assigned ${portrait.name} to the passenger intake portrait field.`)
  }

  const saveMetagameRecord = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!metagameDraft.name.trim()) return
    const existing = editingMetagameId ? metagameRecords.find((record) => record.id === editingMetagameId) : undefined
    const record = metagameRecordFromDraft(metagameDraft, existing)
    setMetagameRecords((current) => existing
      ? current.map((item) => item.id === existing.id ? record : item)
      : [record, ...current])
    setMetagameDraft(createDefaultMetagameDraft())
    setEditingMetagameId(null)
    appendLog('METAGAME', `${existing ? 'Updated' : 'Created'} backstage record ${record.name}.`)
  }

  const startEditingMetagameRecord = (record: MetagameRecord) => {
    setEditingMetagameId(record.id)
    setMetagameDraft(metagameDraftFromRecord(record))
  }

  const cancelEditingMetagameRecord = () => {
    setEditingMetagameId(null)
    setMetagameDraft(createDefaultMetagameDraft())
  }

  const deleteMetagameRecord = (record: MetagameRecord) => {
    setMetagameRecords((current) => current.filter((item) => item.id !== record.id))
    if (editingMetagameId === record.id) cancelEditingMetagameRecord()
    appendLog('METAGAME', `Deleted backstage record ${record.name}.`)
  }

  const exportCampaignBackup = () => { window.location.assign('/api/admin/backup') }

  const importCampaignBackup = async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (!file) return
      try {
        if (file.size > 13_000_000) throw new Error('Backup is too large.')
        const backup = JSON.parse(await file.text())
        if (!window.confirm('Replace this world’s story from backup? A snapshot will be kept.')) return
        const state = await localApi<{worldId: string; revision: number}>('/api/state')
        await localApi('/api/admin/restore', { backup, worldId: state.worldId, expectedRevision: state.revision })
        window.location.reload()
      } catch(error) { setStateSyncStatus((error as Error).message) }
    }

  const renderJobForm = (
    draft: JobDraft,
    setDraft: Dispatch<SetStateAction<JobDraft>>,
    onSubmit: (event: FormEvent<HTMLFormElement>) => void,
    title: string,
    meta: string,
    submitLabel: string,
    onCancel?: () => void,
  ) => (
    <form className="shipOsPanel shipOsJobForm" onSubmit={onSubmit}>
      <header><span>{title}</span><strong>{meta}</strong></header>
      <label><span>Job Title</span><input value={draft.title} onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))} /></label>
      <div className="shipOsCoordInputs">
        <label><span>Client</span><input value={draft.client} onChange={(event) => setDraft((current) => ({ ...current, client: event.target.value }))} /></label>
        <label><span>Status</span><select value={draft.status} onChange={(event) => setDraft((current) => ({ ...current, status: event.target.value as JobRecord['status'] }))}>
          <option>Prospect</option>
          <option>Booked</option>
          <option>Boarding</option>
          <option>In Transit</option>
          <option>Complete</option>
          <option>On Hold</option>
        </select></label>
        <label><span>Payout</span><input value={draft.payout} onChange={(event) => setDraft((current) => ({ ...current, payout: event.target.value }))} inputMode="decimal" /></label>
      </div>
      <label><span>Route</span><input value={draft.route} onChange={(event) => setDraft((current) => ({ ...current, route: event.target.value }))} /></label>
      <label><span>Destination</span><input value={draft.destination} onChange={(event) => setDraft((current) => ({ ...current, destination: event.target.value }))} /></label>
      <div className="shipOsCoordInputs">
        <label><span>Departure</span><input type="date" value={draft.departure} onChange={(event) => setDraft((current) => ({ ...current, departure: event.target.value }))} /></label>
        <label><span>Due</span><input type="date" value={draft.due} onChange={(event) => setDraft((current) => ({ ...current, due: event.target.value }))} /></label>
      </div>
      <label><span>Notes</span><textarea value={draft.notes} onChange={(event) => setDraft((current) => ({ ...current, notes: event.target.value }))} /></label>
      <div className="shipOsActionRow">
        <button type="submit">{submitLabel}</button>
        {onCancel && <button type="button" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  )

  const renderPassengerForm = (
    draft: PassengerDraft,
    setDraft: Dispatch<SetStateAction<PassengerDraft>>,
    onSubmit: (event: FormEvent<HTMLFormElement>) => void,
    title: string,
    meta: string,
    submitLabel: string,
    onCancel?: () => void,
  ) => (
    <form className="shipOsPanel shipOsPassengerForm" onSubmit={onSubmit}>
      <header><span>{title}</span><strong>{meta}</strong></header>
      <PortraitSelector value={draft.portraitId} customPortraits={generatedPortraits} onChange={(portraitId) => setDraft((current) => ({ ...current, portraitId }))} />
      <label><span>Passenger Name</span><input value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} /></label>
      <div className="shipOsCoordInputs">
        <label><span>Job</span><select value={draft.jobId} onChange={(event) => setDraft((current) => ({ ...current, jobId: event.target.value }))}>{sortedJobRecords.map((job) => <option key={job.id} value={job.id}>{job.title}</option>)}</select></label>
        <label><span>Manifest ID</span><input value={draft.manifestId} onChange={(event) => setDraft((current) => ({ ...current, manifestId: event.target.value }))} placeholder="Auto if blank" /></label>
        <label><span>Status</span><select value={draft.status} onChange={(event) => setDraft((current) => ({ ...current, status: event.target.value as PassengerFile['status'] }))}>
          <option>Prospect</option>
          <option>Booked</option>
          <option>Boarded</option>
          <option>In Transit</option>
          <option>Delivered</option>
          <option>Flagged</option>
          <option>Declined</option>
        </select></label>
      </div>
      <div className="shipOsCoordInputs">
        <label><span>Origin</span><input value={draft.origin} onChange={(event) => setDraft((current) => ({ ...current, origin: event.target.value }))} /></label>
        <label><span>Destination</span><input value={draft.destination} onChange={(event) => setDraft((current) => ({ ...current, destination: event.target.value }))} /></label>
        <label><span>Cabin / Berth</span><input value={draft.cabin} onChange={(event) => setDraft((current) => ({ ...current, cabin: event.target.value }))} /></label>
      </div>
      <div className="shipOsCoordInputs">
        <label><span>Fare</span><input value={draft.fare} onChange={(event) => setDraft((current) => ({ ...current, fare: event.target.value }))} inputMode="decimal" /></label>
        <label><span>Baggage kg</span><input value={draft.baggageKg} onChange={(event) => setDraft((current) => ({ ...current, baggageKg: event.target.value }))} inputMode="decimal" /></label>
        <label><span>Risk</span><input value={draft.risk} onChange={(event) => setDraft((current) => ({ ...current, risk: event.target.value }))} /></label>
      </div>
      <label><span>Clearance</span><input value={draft.clearance} onChange={(event) => setDraft((current) => ({ ...current, clearance: event.target.value }))} /></label>
      <label><span>Contact</span><input value={draft.contact} onChange={(event) => setDraft((current) => ({ ...current, contact: event.target.value }))} /></label>
      <label><span>Medical</span><input value={draft.medical} onChange={(event) => setDraft((current) => ({ ...current, medical: event.target.value }))} /></label>
      <label><span>Notes</span><textarea value={draft.notes} onChange={(event) => setDraft((current) => ({ ...current, notes: event.target.value }))} /></label>
      <div className="shipOsActionRow">
        <button type="submit">{submitLabel}</button>
        {onCancel && <button type="button" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  )

  const renderCrewForm = (
    draft: CrewFormDraft,
    setDraft: Dispatch<SetStateAction<CrewFormDraft>>,
    onSubmit: (event: FormEvent<HTMLFormElement>) => void,
    title: string,
    meta: string,
    submitLabel: string,
    onCancel?: () => void,
  ) => (
    <form className="shipOsPanel shipOsPersonnelForm shipOsPersonnelEditForm" onSubmit={onSubmit}>
      <header><span>{title}</span><strong>{meta}</strong></header>
      <PortraitSelector value={draft.portraitId} customPortraits={generatedPortraits} onChange={(portraitId) => setDraft((current) => ({ ...current, portraitId }))} />
      <label><span>Name</span><input value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} /></label>
      <label><span>Role</span><input value={draft.role} onChange={(event) => setDraft((current) => ({ ...current, role: event.target.value }))} /></label>
      <div className="shipOsCoordInputs">
        <label><span>Department</span><input value={draft.department} onChange={(event) => setDraft((current) => ({ ...current, department: event.target.value }))} /></label>
        <label><span>Service No.</span><input value={draft.serviceNumber} onChange={(event) => setDraft((current) => ({ ...current, serviceNumber: event.target.value }))} /></label>
        <label><span>Monthly Rate</span><input value={draft.rateMonthly} onChange={(event) => setDraft((current) => ({ ...current, rateMonthly: event.target.value }))} inputMode="numeric" /></label>
      </div>
      <label><span>Billet</span><input value={draft.billet} onChange={(event) => setDraft((current) => ({ ...current, billet: event.target.value }))} /></label>
      <label><span>Contract</span><input value={draft.contractStatus} onChange={(event) => setDraft((current) => ({ ...current, contractStatus: event.target.value }))} /></label>
      <div className="shipOsCoordInputs">
        <label><span>Registry</span><input value={draft.registryStanding} onChange={(event) => setDraft((current) => ({ ...current, registryStanding: event.target.value }))} /></label>
        <label><span>Quarters</span><input value={draft.quarters} onChange={(event) => setDraft((current) => ({ ...current, quarters: event.target.value }))} /></label>
        <label><span>Medical</span><input value={draft.medicalStatus} onChange={(event) => setDraft((current) => ({ ...current, medicalStatus: event.target.value }))} /></label>
      </div>
      <label><span>Shift</span><input value={draft.shift} onChange={(event) => setDraft((current) => ({ ...current, shift: event.target.value }))} /></label>
      <label><span>Status</span><input value={draft.status} onChange={(event) => setDraft((current) => ({ ...current, status: event.target.value }))} /></label>
      <label><span>Clearance</span><input value={draft.clearance} onChange={(event) => setDraft((current) => ({ ...current, clearance: event.target.value }))} /></label>
      <label><span>Credentials</span><input value={draft.credentials} onChange={(event) => setDraft((current) => ({ ...current, credentials: event.target.value }))} /></label>
      <label><span>Notes</span><textarea value={draft.notes} onChange={(event) => setDraft((current) => ({ ...current, notes: event.target.value }))} /></label>
      <div className="shipOsActionRow">
        <button type="submit">{submitLabel}</button>
        {onCancel && <button type="button" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  )

  const renderTab = (tab: ShipTabId = activeTab) => {
    if (tab === 'telemetry') {
      return (
        <section className="shipOsTelemetryWorkspace" aria-label="ShipOS telemetry workspace">
          <section className="shipOsPanel shipOsTelemetryCommand">
            <header><span>Telemetry / Live Operations</span><strong>{bridgeConfig.status}</strong></header>
            <dl className="shipOsTelemetryKpis">
              <div><dt>Packet Age</dt><dd>{telemetryPacketAgeLabel(lastTelemetryPacket?.stamp)}</dd></div>
              <div><dt>Source</dt><dd>{lastTelemetryPacket?.source || 'No uplink'}</dd></div>
              <div><dt>Speed</dt><dd>{formatMetersPerSecond(lastTelemetryPacket?.speed)}</dd></div>
              <div><dt>Altitude AGL</dt><dd>{formatAltitude(lastTelemetryPacket?.surfaceAltitude)}</dd></div>
              <div><dt>Vertical</dt><dd>{formatSignedSpeed(lastTelemetryPacket?.verticalSpeed)}</dd></div>
              <div><dt>Alerts</dt><dd>{telemetryAlerts.length}</dd></div>
            </dl>
            <div className="shipOsActionRow shipOsTelemetryPrimaryActions">
              <button type="button" onClick={() => pollTelemetryBridge()}>Poll now</button>
              <button type="button" onClick={checkTelemetryBridgeHealth}>Check health</button>
              <button type="button" onClick={resetBridgeEndpoint}>Use local bridge</button>
            </div>
          </section>

          <section className="shipOsPanel shipOsTelemetryVitals">
            <header><span>Flight, Motion & Integrity</span><strong>{telemetryHistory.length} packets retained</strong></header>
            <dl className="shipOsDataList shipOsTelemetryDataGrid">
              <div><dt>Velocity</dt><dd>{formatVector3(lastTelemetryPacket?.velocityX, lastTelemetryPacket?.velocityY, lastTelemetryPacket?.velocityZ, 'm/s')}</dd></div>
              <div><dt>Horizontal Speed</dt><dd>{formatMetersPerSecond(lastTelemetryPacket?.horizontalSpeed)}</dd></div>
              <div><dt>Vertical Speed</dt><dd>{formatSignedSpeed(lastTelemetryPacket?.verticalSpeed)}</dd></div>
              <div><dt>Surface Altitude</dt><dd>{formatAltitude(lastTelemetryPacket?.surfaceAltitude)}</dd></div>
              <div><dt>Sea-Level Altitude</dt><dd>{formatAltitude(lastTelemetryPacket?.seaLevelAltitude)}</dd></div>
              <div><dt>Gravity</dt><dd>{Number.isFinite(lastTelemetryPacket?.naturalGravity) ? `${Number(lastTelemetryPacket?.naturalGravity).toFixed(2)} g` : 'No packet'}</dd></div>
              <div><dt>Dampeners</dt><dd>{formatTelemetryFlag(lastTelemetryPacket?.dampeners, 'Enabled', 'Disabled')}</dd></div>
              <div><dt>Ship Mass</dt><dd>{formatMass(lastTelemetryPacket?.mass)}</dd></div>
              <div><dt>Trail Distance</dt><dd>{formatKm(telemetryDistance)}</dd></div>
              <div><dt>Average Speed</dt><dd>{formatMetersPerSecond(averageTelemetrySpeed)}</dd></div>
              <div><dt>Block Watch</dt><dd>{Number.isFinite(lastTelemetryPacket?.terminalBlockCount) ? `${Number(lastTelemetryPacket?.terminalBlockCount).toLocaleString()} total / ${Number(lastTelemetryPacket?.nonFunctionalBlockCount ?? 0).toLocaleString()} damaged` : 'No packet'}</dd></div>
              <div><dt>Route</dt><dd>{plannedDestination.name} / {routeEta}</dd></div>
            </dl>
            <div className="shipOsAlertList shipOsTelemetryAlerts">
              {telemetryAlerts.length === 0 ? (
                <article>
                  <span>Clear</span>
                  <strong>No alerts from available readings</strong>
                  <p>Missing readings are unknown, not a confirmation that systems are safe.</p>
                </article>
              ) : telemetryAlerts.map((alert) => (
                <article key={`${alert.level}-${alert.label}`} className={alert.level.toLowerCase()}>
                  <span>{alert.level}</span>
                  <strong>{alert.label}</strong>
                  <p>{alert.detail}</p>
                </article>
              ))}
            </div>
          </section>

          <section className="shipOsPanel shipOsTelemetryStatus">
            <header><span>Latest Packet Diagnostics</span><strong>{lastTelemetryPacket?.stamp ?? 'No packet'}</strong></header>
            {lastTelemetryPacket ? (
              <dl className="shipOsDataList shipOsTelemetryPacketGrid">
                <div><dt>Ship / Grid</dt><dd>{lastTelemetryPacket.ship || lastTelemetryPacket.grid || 'Unknown'}</dd></div>
                <div><dt>Protocol</dt><dd>{lastTelemetryPacket.protocol || 'Legacy/manual'}</dd></div>
                <div><dt>Source</dt><dd>{lastTelemetryPacket.source || 'Unknown'}{lastTelemetryPacket.modVersion ? ` v${lastTelemetryPacket.modVersion}` : ''}</dd></div>
                <div><dt>Controller</dt><dd>{lastTelemetryPacket.controller || 'Unlisted'}</dd></div>
                <div><dt>Packet</dt><dd>{lastTelemetryPacket.sequence !== undefined ? `#${lastTelemetryPacket.sequence}` : lastTelemetryPacket.packetId || 'Unsequenced'}</dd></div>
                <div><dt>Position</dt><dd>{formatCoord(currentPosition.x)}:{formatCoord(currentPosition.y)}:{formatCoord(currentPosition.z)}</dd></div>
                <div><dt>Cargo</dt><dd>{Number.isFinite(lastTelemetryPacket.cargoPercent) ? `${Number(lastTelemetryPacket.cargoPercent).toFixed(1)}%` : 'No packet'}</dd></div>
                <div><dt>Docking</dt><dd>{Number.isFinite(lastTelemetryPacket.connectedConnectorCount) ? `${Number(lastTelemetryPacket.connectedConnectorCount).toLocaleString()} / ${Number(lastTelemetryPacket.connectorCount ?? 0).toLocaleString()} connectors` : 'No packet'}</dd></div>
                <div><dt>Landing Gear</dt><dd>{Number.isFinite(lastTelemetryPacket.lockedLandingGearCount) ? `${Number(lastTelemetryPacket.lockedLandingGearCount).toLocaleString()} / ${Number(lastTelemetryPacket.landingGearCount ?? 0).toLocaleString()} locked` : 'No packet'}</dd></div>
                <div><dt>Vents</dt><dd>{Number.isFinite(lastTelemetryPacket.pressurizedVentCount) ? `${Number(lastTelemetryPacket.pressurizedVentCount).toLocaleString()} / ${Number(lastTelemetryPacket.airVentCount ?? 0).toLocaleString()} pressurized` : 'No packet'}</dd></div>
                <div><dt>Weapons / Tools</dt><dd>{Number.isFinite(lastTelemetryPacket.weaponCount) ? `${Number(lastTelemetryPacket.weaponCount).toLocaleString()} / ${Number(lastTelemetryPacket.toolCount ?? 0).toLocaleString()}` : 'No packet'}</dd></div>
                <div><dt>Received By</dt><dd>{telemetryHistory[0]?.importedBy || 'Unknown'}</dd></div>
              </dl>
            ) : (
              <article className="shipOsEmptyState"><strong>No live packet</strong><span>Start the local helper or import a packet manually below.</span></article>
            )}
          </section>

          <section className="shipOsPanel shipOsSystems shipOsTelemetrySystems">
            <header><span>Live Ship Systems</span><strong>{lastTelemetryPacket ? 'Packet driven' : 'Awaiting live readings'}</strong></header>
            {displayedShipSystemRows.map((system) => (
              <div key={system.name} className="shipOsMeter">
                <div><span>{system.name}</span><strong>{system.value}%</strong></div>
                <i style={{ width: `${system.value}%` }} />
                <small>{system.note}</small>
              </div>
            ))}
          </section>

          <section className="shipOsPanel shipOsBridgeConsole shipOsTelemetryBridge">
            <header><span>{isHostedTelemetry ? 'Live website broadcast' : 'Local telemetry reader'}</span><strong>{bridgeConfig.status}</strong></header>
            <div className="shipOsBridgeEndpointRow">
              <label><span>Bridge Endpoint</span><input value={defaultBridgeEndpoint} readOnly /></label>
              <label className="shipOsCheckRow"><input type="checkbox" checked={telemetryAutoPoll} disabled={isHostedTelemetry} onChange={(event) => setBridgeConfig((current) => ({ ...current, autoPoll: event.target.checked }))} /><span>Auto poll</span></label>
              <label><span>Seconds</span><input type="number" min="2" max="120" value={bridgePollSeconds} disabled={isHostedTelemetry} onChange={(event) => setBridgeConfig((current) => ({ ...current, pollSeconds: normalizeBridgePollSeconds(Number(event.target.value)) }))} /></label>
            </div>
            <div className="shipOsActionRow">
              <button type="button" onClick={() => pollTelemetryBridge()}>Poll once</button>
              <button type="button" onClick={checkTelemetryBridgeHealth}>Health check</button>

            </div>
            {bridgeError && <small className="shipOsTelemetryError">{bridgeError}</small>}
            <dl className="shipOsDataList shipOsBridgeDiagnostics">
              <div><dt>Last Success</dt><dd>{bridgeConfig.lastSuccessAt ? new Date(bridgeConfig.lastSuccessAt).toLocaleTimeString() : 'None'}</dd></div>
              <div><dt>Failures</dt><dd>{(bridgeConfig.consecutiveFailures ?? 0).toLocaleString()}</dd></div>
              <div><dt>Bridge Packets</dt><dd>{bridgeConfig.packetCount !== undefined ? bridgeConfig.packetCount.toLocaleString() : 'Unknown'}</dd></div>
              <div><dt>Uptime</dt><dd>{bridgeConfig.bridgeUptimeSeconds ? formatDurationFromSeconds(bridgeConfig.bridgeUptimeSeconds) : 'Unknown'}</dd></div>
              <div><dt>Latest Stamp</dt><dd>{bridgeConfig.latestStamp || 'None'}</dd></div>
              <div><dt>Packet Age</dt><dd>{telemetryPacketAgeLabel(bridgeConfig.latestStamp)}</dd></div>
            </dl>
          </section>

          <details className="shipOsPanel shipOsTelemetryAdapters">
            <summary>
              <span>Adapters, Downloads & Manual Intake</span>
              <strong>Open when configuring the uplink</strong>
            </summary>
            <form className="shipOsTelemetryManualForm" onSubmit={importTelemetryPacket}>
              <label><span>Telemetry Packet JSON</span><textarea value={telemetryDraft} onChange={(event) => setTelemetryDraft(event.target.value)} placeholder='Paste a captured local telemetry packet, including its timestamp.' /></label>
              {telemetryError && <small className="shipOsTelemetryError">{telemetryError}</small>}
              <div className="shipOsActionRow">
                <button type="submit">Import packet</button>
                <button type="button" onClick={clearTelemetryTrail}>Clear trail</button>
                <a href="/shipos/addons/shipos-local-telemetry-mod.zip" download>Local mod</a>
                <a href="/shipos/addons/shipos-uplink-readme.md" download>Uplink notes</a>
              </div>
            </form>
          </details>
        </section>
      )
    }

    if (tab === 'flight') {
      return (
        <section className="shipOsTabGrid">
          <div className="shipOsPanel shipOsOfficerBriefing">
            <header><span>Flight notes</span><strong>Persistent flight memory</strong></header>
            <dl className="shipOsDataList">
              <div><dt>Current GPS</dt><dd>{formatCoord(currentPosition.x)}:{formatCoord(currentPosition.y)}:{formatCoord(currentPosition.z)}</dd></div>
              <div><dt>Destination</dt><dd>{plannedDestination.name}</dd></div>
              <div><dt>Route</dt><dd>{navigationPlan.destinationId ? formatKm(routeDistance) : 'Not plotted'}</dd></div>
              <div><dt>ETA</dt><dd>{navigationPlan.destinationId ? routeEta : '—'}</dd></div>
              <div><dt>Known Locations</dt><dd>{locationRecords.length}</dd></div>
              <div><dt>Flight Trail</dt><dd>{telemetryHistory.length} packets</dd></div>
            </dl>
            <p>Flight owns navigation, known approach data, GPS intake, contact imagery, plotted routes, and repeat-approach memory. The global map above remains the shared tactical display.</p>
          </div>
          <div className="shipOsPanel">
            <header><span>Route Planner</span><strong>{plannedDestination.name}</strong></header>
            <dl className="shipOsDataList">
              <div><dt>Distance</dt><dd>{(routeDistance / 1000).toFixed(1)} km</dd></div>
              <div><dt>Cruise ETA</dt><dd>{routeEta}</dd></div>
              <div><dt>Target GPS</dt><dd>{formatCoord(plannedDestination.x)}:{formatCoord(plannedDestination.y)}:{formatCoord(plannedDestination.z)}</dd></div>
              <div><dt>Last Speed</dt><dd>{formatMetersPerSecond(lastTelemetryPacket?.speed)}</dd></div>
            </dl>
            <label><span>Destination</span><select value={navigationPlan.destinationId} onChange={(event) => selectNavigationDestinationById(event.target.value)}>
              <option value="">No active flight path</option>
              {sharedNavigation.plan && !allContacts.some(contact => contact.id === plannedDestination.id) && <option value={plannedDestination.id}>{plannedDestination.name} | Shared target</option>}
              {allContacts.map((contact) => <option key={contact.id} value={contact.id}>{contact.name} | {contact.className}</option>)}
            </select></label>
            <div className="shipOsCoordInputs">
              <label><span>Draft cruise m/s · active: {cruiseSpeed}</span><input value={navigationPlan.cruiseSpeed} onChange={(event) => setCruiseSpeedDraft(event.target.value)} inputMode="decimal" /></label>
              <button disabled={readOnly || !sharedNavigation.ready || !sharedNavigation.plan} onClick={() => sharedNavigation.plan && void sharedNavigation.publish({ ...sharedNavigation.plan, cruiseSpeed: Number(cruiseSpeedDraft) })}>Apply cruise speed</button>
              <label><span>Fuel reserve %</span><input value={navigationPlan.fuelReserve} onChange={(event) => setNavigationPlan((current) => ({ ...current, fuelReserve: event.target.value }))} inputMode="decimal" /></label>
            </div>
            <label><span>Route Notes</span><textarea value={navigationPlan.notes} onChange={(event) => setNavigationPlan((current) => ({ ...current, notes: event.target.value }))} /></label>
            <div className="shipOsActionRow">
              <button type="button" disabled={!selectedContact || selectedContact.id === currentShipContactId} onClick={updateCurrentFromContact}>Use selected position as manual map origin</button>
              {selectedContact && selectedContact.id !== currentShipContactId && <button type="button" onClick={() => setNavigationDestination(selectedContact)}>Project path to selected contact</button>}
            </div>
          </div>
          <div className="shipOsPanel">
            <header><span>Relative Contacts</span><strong>{nearbyContacts.length} / {allContacts.length}</strong></header>
            <button type="button" className={selectedContactId === currentShipContactId ? 'shipOsCurrentPositionButton active' : 'shipOsCurrentPositionButton'} aria-pressed={selectedContactId === currentShipContactId} onClick={() => handleSelectContact(currentShipContactId)}>
              <span>You are here</span>
              <strong>{currentShipContact.name}</strong>
              <small>{formatCoord(currentPosition.x)}:{formatCoord(currentPosition.y)}:{formatCoord(currentPosition.z)}</small>
            </button>
            <div className="shipOsContactSearchBar">
              <label>
                <span>Search Contacts</span>
                <input value={contactSearchText} onChange={(event) => setContactSearchText(event.target.value)} placeholder="Name, faction, IFF, GPS, source..." />
              </label>
              {contactSearchText && <button type="button" onClick={() => setContactSearchText('')}>Clear</button>}
            </div>
            <div className="shipOsContactSortBar" aria-label="Contact sort controls">
              {contactSortOptions.map((option) => {
                const active = normalizedContactSort.key === option.id
                return (
                  <button
                    type="button"
                    key={option.id}
                    className={active ? 'active' : ''}
                    aria-pressed={active}
                    onClick={() => setContactSortState((current) => nextContactSortState(current, option.id))}
                    title={`Sort contacts by ${option.label}`}
                  >
                    <span>{option.label}</span>
                    <strong aria-hidden="true">{contactSortArrow(normalizedContactSort, option.id)}</strong>
                  </button>
                )
              })}
            </div>
            <div className="shipOsContactList">
              {nearbyContacts.map(({ contact, distance }) => (
                <button type="button" key={contact.id} className={contact.id === selectedContactId ? 'active' : ''} aria-pressed={contact.id === selectedContactId} onClick={() => handleSelectContact(contact.id)}>
                  <span>{contactKindLabel(contact.kind)} | {contactFactionName(contact) ? `${contactFactionName(contact)} | ` : ''}{contact.relationship ? `${contact.relationship} | ` : ''}{contact.contactSource ? `${contact.contactSource} | ` : ''}{contact.className}</span>
                  <strong>{mapLabelForContact(contact)}</strong>
                  <small>{contact.kind === 'asteroid' ? `${contact.name} | ` : ''}{(distance / 1000).toFixed(1)} km relative | {contact.status}</small>
                </button>
              ))}
              {!nearbyContacts.length && (
                <article className="shipOsEmptyState">
                  <strong>No contacts visible</strong>
                  <span>Adjust Sensor Layer Filters or clear contact search to restore hidden contacts.</span>
                </article>
              )}
            </div>
            {selectedLocationRecord && (
              <article className="shipOsSimulatedRecord">
                <span>{selectedLocationRecord.knowledgeState} | {selectedLocationRecord.confidence}</span>
                <strong>{selectedLocationRecord.name}</strong>
                <p>{selectedLocationRecord.whyHere}</p>
                <small>{selectedLocationRecord.body} | {selectedLocationRecord.landingSuitability}</small>
              </article>
            )}
            <button type="button" onClick={simulateSensorSweep}>Simulate sensor sweep</button>
          </div>
          <form className="shipOsPanel shipOsPlotForm" onSubmit={plotWaypoint}>
            <header><span>Plot Coordinate</span><strong>{contactKindLabel(waypointDraft.kind)}</strong></header>
            <label><span>Name</span><input value={waypointDraft.name} onChange={(event) => setWaypointDraft((current) => ({ ...current, name: event.target.value }))} /></label>
            <label><span>Contact Type</span><select value={waypointDraft.kind} onChange={(event) => {
              const kind = event.target.value as ShipContactKind
              setWaypointDraft((current) => ({
                ...current,
                kind,
                className: !current.className || plottedContactKinds.some((item) => item.className === current.className)
                  ? defaultClassForContactKind(kind)
                  : current.className,
              }))
            }}>{plottedContactKinds.map((kind) => <option key={kind.id} value={kind.id}>{kind.label}</option>)}</select></label>
            <label><span>Class</span><input value={waypointDraft.className} onChange={(event) => setWaypointDraft((current) => ({ ...current, className: event.target.value }))} /></label>
            <div className="shipOsCoordInputs">
              <label><span>X</span><input value={waypointDraft.x} onChange={(event) => setWaypointDraft((current) => ({ ...current, x: event.target.value }))} inputMode="decimal" /></label>
              <label><span>Y</span><input value={waypointDraft.y} onChange={(event) => setWaypointDraft((current) => ({ ...current, y: event.target.value }))} inputMode="decimal" /></label>
              <label><span>Z</span><input value={waypointDraft.z} onChange={(event) => setWaypointDraft((current) => ({ ...current, z: event.target.value }))} inputMode="decimal" /></label>
            </div>
            <label><span>Notes</span><textarea value={waypointDraft.notes} onChange={(event) => setWaypointDraft((current) => ({ ...current, notes: event.target.value }))} /></label>
            <button type="submit">Plot point</button>
          </form>
          <form className="shipOsPanel shipOsGpsImportForm" onSubmit={importGpsPoints}>
            <header><span>GPS Intake</span><strong>Space Engineers</strong></header>
            <label><span>GPS Lines</span><textarea value={gpsImportDraft} onChange={(event) => setGpsImportDraft(event.target.value)} placeholder="GPS:Asteroid Claim:12345.67:-890.12:45678.9:#FF75D69D:" /></label>
            <button type="submit">Import GPS points</button>
          </form>
          <section className="shipOsPanel shipOsPlanetCalibrationPanel">
            <header><span>Planetary Chart Calibration</span><strong>{livePlanetRegistry.length ? `${livePlanetRegistry.length} live${unknownLivePlanetCount ? ` / ${unknownLivePlanetCount} new` : ''}` : calibratedBodyCount ? `${calibratedBodyCount} calibrated` : 'Preset chart'}</strong></header>
            <div className="shipOsPlanetRegistryStatus">
              <span>{livePlanetRegistry.length ? 'Authoritative in-game registry' : 'Awaiting planet-registry telemetry'}</span>
              <strong>{livePlanetRegistry.length ? `${livePlanetRegistry.length} bodies tracked by stable SE identity` : 'Preset coordinates remain active'}</strong>
            </div>
            {livePlanetRegistry.length > 0 && (
              <div className="shipOsPlanetRegistryTable" role="region" aria-label="Live Space Engineers planet registry">
                <table>
                  <thead><tr><th>Chart / SE name</th><th>Center XYZ</th><th>Radius</th><th>Entity ID</th></tr></thead>
                  <tbody>
                    {livePlanetRegistry.map((planet) => {
                      const bodyId = bodyIdFromContactForCalibration(planet)
                      const chartBody = starSystemBodies.find((body) => body.id === bodyId)
                      return (
                        <tr key={planet.id}>
                          <td><strong>{chartBody?.name ?? planet.name}</strong><span>{chartBody && chartBody.name !== planet.name ? planet.name : planet.generatorName || 'New chart body'}</span></td>
                          <td>{formatCoord(planet.x)}:{formatCoord(planet.y)}:{formatCoord(planet.z)}</td>
                          <td>{planet.radiusMeters ? formatKm(planet.radiusMeters) : 'Unknown'}</td>
                          <td>{planet.entityId || 'No stable ID'}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <form onSubmit={savePlanetaryCalibration}>
              <label><span>Body</span><select value={planetaryCalibrationDraft.bodyId} onChange={(event) => selectPlanetaryCalibrationBody(event.target.value)}>
                {calibratedStarSystemBodies.map((body) => <option key={body.id} value={body.id}>{body.name}</option>)}
              </select></label>
              <div className="shipOsCoordInputs">
                <label><span>Center X</span><input value={planetaryCalibrationDraft.x} onChange={(event) => setPlanetaryCalibrationDraft((current) => ({ ...current, x: event.target.value }))} inputMode="decimal" /></label>
                <label><span>Center Y</span><input value={planetaryCalibrationDraft.y} onChange={(event) => setPlanetaryCalibrationDraft((current) => ({ ...current, y: event.target.value }))} inputMode="decimal" /></label>
                <label><span>Center Z</span><input value={planetaryCalibrationDraft.z} onChange={(event) => setPlanetaryCalibrationDraft((current) => ({ ...current, z: event.target.value }))} inputMode="decimal" /></label>
              </div>
              <dl className="shipOsDataList">
                {calibratedStarSystemBodies.map((body) => (
                  <div key={body.id}><dt>{body.name}</dt><dd>{formatCoord(body.x)}:{formatCoord(body.y)}:{formatCoord(body.z)} | {calibrationSummaryForBody(body, planetaryChartOverrides)}</dd></div>
                ))}
              </dl>
              {planetaryCalibrationError && <small className="shipOsTelemetryError">{planetaryCalibrationError}</small>}
              <div className="shipOsActionRow">
                <button type="submit">Save body center</button>
                <button type="button" onClick={resetSelectedPlanetaryCalibration}>Reset body</button>
                <button type="button" onClick={resetAllPlanetaryCalibrations}>Reset all</button>
                <button type="button" disabled={!selectedContact || selectedContact.kind !== 'body'} onClick={loadSelectedBodyIntoCalibration}>Load selected body</button>
              </div>
            </form>
            <form onSubmit={importPlanetaryCalibrationGps}>
              <label><span>Body Center GPS Lines</span><textarea value={planetaryCalibrationDraft.gpsLines} onChange={(event) => setPlanetaryCalibrationDraft((current) => ({ ...current, gpsLines: event.target.value }))} placeholder="GPS:Helena:0:0:0:\nGPS:Ares:1031072:131072:1631072:" /></label>
              <button type="submit">Import body centers</button>
            </form>
          </section>
          <div className="shipOsPanel shipOsImageryPanel">
            <header><span>Contact Imagery</span><strong>{recentContactImages.length} files</strong></header>
            <dl className="shipOsDataList">
              <div><dt>Stored</dt><dd>{formatByteSize(contactImageTotalBytes)}</dd></div>
              <div><dt>Limit</dt><dd>{formatByteSize(contactImageStorageSoftLimit)}</dd></div>
            </dl>
            <div className="shipOsImageGrid">
              {recentContactImages.slice(0, 12).map((image) => (
                <article key={image.id}>
                  <img src={image.dataUrl} alt={image.caption || `${image.contactName} screenshot`} />
                  <span>{new Date(image.createdAt).toLocaleString()} | {formatByteSize(image.byteSize)}</span>
                  <strong>{image.contactName}</strong>
                  {image.caption && <p>{image.caption}</p>}
                  <button type="button" onClick={() => openImageContact(image.contactId)}>Open contact</button>
                </article>
              ))}
              {!recentContactImages.length && (
                <article className="shipOsEmptyState">
                  <strong>No contact images</strong>
                  <span>Sensor archive awaiting imagery.</span>
                </article>
              )}
            </div>
          </div>
        </section>
      )
    }

    if (tab === 'captain') {
      return (
        <section className="shipOsCaptainStack" aria-label="Captain command console">
          <details className="shipOsPanel shipOsCaptainDrawer shipOsOfficerBriefing shipOsCaptainBriefing">
            <summary><span>Player / Story overview</span><strong>{commandActionCount} action items</strong></summary>
            <div className="shipOsCaptainDrawerBody">
            <dl className="shipOsDataList">
              <div><dt>Ship Time</dt><dd>{currentShipTime}</dd></div>
              <div><dt>Voyage</dt><dd>{currentVoyageLabel}</dd></div>
              <div><dt>Location</dt><dd>{formatCoord(currentPosition.x)}:{formatCoord(currentPosition.y)}:{formatCoord(currentPosition.z)}</dd></div>
              <div><dt>Destination</dt><dd>{plannedDestination.name}</dd></div>
              <div><dt>ETA</dt><dd>{navigationPlan.destinationId ? routeEta : '—'}</dd></div>
              <div><dt>Current Job</dt><dd>{activeJobs[0]?.title ?? 'No active contract'}</dd></div>
              <div><dt>Operational Status</dt><dd>{telemetryAlerts.length ? `${currentOperationalStatus}; ${telemetryAlerts.length} telemetry alert${telemetryAlerts.length === 1 ? '' : 's'}` : currentOperationalStatus}</dd></div>
              <div><dt>Recorded complement</dt><dd>{currentSoulsAboard} / {activePersonnel} crew / {activePassengerFiles} passengers</dd></div>
              <div><dt>Operating Bank</dt><dd>{formatCredits(operatingBalance)}</dd></div>
              <div><dt>Crew</dt><dd>{activePersonnel} active / {recruitingPersonnel} pipeline</dd></div>
              <div><dt>Open Commitments</dt><dd>{openCommitments.length}</dd></div>
              <div><dt>Active Incidents</dt><dd>{securityIncidents.length}</dd></div>
              <div><dt>Pending Waves</dt><dd>{awaitingResponses}</dd></div>
            </dl>
            <p>Command sees the shared operational truth: not a separate captain database, but a stitched view over navigation, jobs, comms, finance, people, incidents, ship condition, and promises.</p>
            </div>
          </details>
          <details className="shipOsPanel shipOsCaptainDrawer shipOsOfficerBriefing">
            <summary><span>Command Alerts</span><strong>{commandActionCount} action items</strong></summary>
            <div className="shipOsCaptainDrawerBody">
            <div className="shipOsMemoryList">
              {telemetryAlerts.slice(0, 3).map((alert) => (
                <article key={`${alert.level}-${alert.label}`}>
                  <span>{alert.level}</span>
                  <strong>{alert.label}</strong>
                  <p>{alert.detail}</p>
                </article>
              ))}
              {openSquawks.slice(0, 3).map((squawk) => (
                <article key={squawk.id}>
                  <span>{squawk.state} | {squawk.system}</span>
                  <strong>{squawk.title}</strong>
                  <p>{squawk.condition}</p>
                </article>
              ))}
              {openCommitments.slice(0, 3).map((commitment) => (
                <article key={commitment.id}>
                  <span>{commitment.status} | {commitment.location}</span>
                  <strong>{commitment.person}</strong>
                  <p>{commitment.promise}</p>
                </article>
              ))}
              {!telemetryAlerts.length && !openSquawks.length && !openCommitments.length && !awaitingResponses && (
                <article className="shipOsEmptyState">
                  <strong>No command alerts</strong>
                  <span>Nothing urgent is currently pinned to command.</span>
                </article>
              )}
            </div>
            </div>
          </details>

          <details className="shipOsPanel shipOsCaptainDrawer shipOsAiCommandPanel">
            <summary><span>ShipOS · mission-planning AI</span><strong>{shipOsAiBusy ? '1 task running' : '0 active tasks'}</strong></summary>
            {!shipOsAiModels.length && <p className="betaNotice">AI is optional and currently unconfigured. Set your installed local model in Configuration. All manual mission tools work without it.</p>}
            <form className="shipOsCaptainDrawerBody shipOsAiCommandForm" onSubmit={requestShipOsAiBrief}>
              <div className="shipOsAiCommandControls">
                <label>
                  <span>Decision Model</span>
                  <select value={shipOsAiModelKey || (selectedShipOsAiModel ? `${selectedShipOsAiModel.providerName}|${selectedShipOsAiModel.modelName}` : '')} onChange={(event) => setShipOsAiModelKey(event.target.value)}>
                    {shipOsAiModels.map((model) => <option key={`${model.providerName}|${model.modelName}`} value={`${model.providerName}|${model.modelName}`}>{model.displayName}</option>)}
                  </select>
                </label>
                <div className="shipOsActionRow shipOsAiQuickPrompts">
                  <button type="button" onClick={() => setShipOsAiPrompt('Prepare a concise captain\'s brief. Prioritize immediate hazards, navigation decisions, open commitments, and communications requiring action.')}>Command brief</button>
                  <button type="button" onClick={() => setShipOsAiPrompt('Evaluate the current planetary approach or departure profile. Identify telemetry gaps, unsafe trends, and the next three flight decisions without inventing readings.')}>Flight risk</button>
                  <button type="button" onClick={() => setShipOsAiPrompt('Review the selected EchoMail thread and draft a concise, professional in-universe reply. State any clearance, fee, or authority information that still needs confirmation.')}>Draft reply</button>
                </div>
              </div>
              <label><span>Command Request</span><textarea value={shipOsAiPrompt} onChange={(event) => setShipOsAiPrompt(event.target.value)} /></label>
              <div className="shipOsActionRow">
                <button type="submit" disabled={!shipOsAiModels.length || shipOsAiBusy || !shipOsAiPrompt.trim()}>{shipOsAiBusy ? 'Analyzing...' : 'Run command analysis'}</button>
                {shipOsAiReply && <button type="button" onClick={useShipOsAiReplyAsWave}>Use as EchoMail draft</button>}
              </div>
              {shipOsAiError && <p className="shipOsInlineError" role="alert">{shipOsAiError}</p>}
              {shipOsAiReply && <article className="shipOsAiCommandReply"><span>ABIGAIL / {selectedShipOsAiModel?.displayName ?? 'configured model'}</span><p>{shipOsAiReply}</p></article>}
            </form>
          </details>

          <details className="shipOsPanel shipOsCaptainDrawer shipOsEchoMailSidebar">
            <summary><span>EchoMail</span><strong>{awaitingResponses} action items</strong></summary>
            <div className="shipOsCaptainDrawerBody">
            <div className="shipOsEchoMailFolders" role="list" aria-label="EchoMail folders">
              {echoMailFolders.map((folder) => (
                <button
                  type="button"
                  key={folder.id}
                  className={echoMailFolder === folder.id ? 'active' : ''}
                  aria-pressed={echoMailFolder === folder.id}
                  onClick={() => {
                    setEchoMailFolder(folder.id)
                    setEchoMailPage(0)
                  }}
                >
                  <span>{folder.label}</span>
                  <strong>{echoMailCounts[folder.id] ?? 0}</strong>
                </button>
              ))}
            </div>
            <div className="shipOsRelayList shipOsEchoRelayList">
              {relayNetworks.map((network) => (
                <article key={network}>
                  <span>{network}</span>
                  <strong>Fictional</strong>
                  <p>Round trip response window: 10 minutes outside game time.</p>
                </article>
              ))}
            </div>
            <label className="shipOsCheckRow">
              <input type="checkbox" checked={autoWaveEnabled} onChange={(event) => setAutoWaveEnabled(event.target.checked)} />
              <span>Automatic simulated waves</span>
            </label>
            <div className="shipOsActionRow">
              <button type="button" onClick={generateImmediateWave}>Simulate incoming wave</button>
            </div>
            </div>
          </details>

          <details className="shipOsPanel shipOsCaptainDrawer shipOsEchoMailListPanel">
            <summary><span>EchoMail Threads</span><strong>{awaitingResponses} action items</strong></summary>
            <div className="shipOsCaptainDrawerBody">
            <label className="shipOsEchoMailSearch"><span>Search EchoMail</span><input value={echoMailSearch} onChange={(event) => { setEchoMailSearch(event.target.value); setEchoMailPage(0) }} placeholder="network, subject, crew, clearance, contact" /></label>
            <div className="shipOsEchoMailThreadList">
              {displayedEchoMailThreads.map((thread) => (
                <article
                  key={thread.key}
                  className={`shipOsEchoMailThreadCard${selectedEchoThread?.key === thread.key ? ' active' : ''}`}
                >
                  <button
                    type="button"
                    className="shipOsEchoMailThreadSelect"
                    aria-pressed={selectedEchoThread?.key === thread.key}
                    onClick={() => setSelectedEchoThreadKey(thread.key)}
                  >
                    <span>{thread.latest.network} | {waveChannelLabel(thread.channel)} | {thread.pendingCount ? `${thread.pendingCount} pending` : thread.latest.status}</span>
                    <strong>{baseWaveSubject(thread.latest.subject)}</strong>
                    <p>{thread.latest.from} to {thread.latest.to}: {waveSnippet(thread.latest.body)}</p>
                    <small>{wavePriorityLabel(thread.priority)} | {thread.waves.length} wave{thread.waves.length === 1 ? '' : 's'} | {waveTimeLabel(thread.latest.createdAt)}</small>
                  </button>
                  <button
                    type="button"
                    className="shipOsDangerButton shipOsEchoMailThreadDelete"
                    aria-label={`Delete EchoMail thread ${baseWaveSubject(thread.latest.subject)}`}
                    onClick={() => deleteEchoMailThread(thread)}
                  >
                    Delete
                  </button>
                </article>
              ))}
              {!echoMailThreads.length && (
                <article className="shipOsEmptyState">
                  <strong>No matching waves</strong>
                  <span>{echoMailSearch ? 'Search returned no thread traffic.' : 'Folder is clear.'}</span>
                </article>
              )}
            </div>
            <div className="shipOsActionRow shipOsPagination" aria-label="EchoMail pages">
              <button type="button" disabled={echoMailPage === 0} onClick={() => { setSelectedEchoThreadKey(''); setEchoMailPage((current) => Math.max(0, current - 1)) }}>Previous</button>
              <span>Page {echoMailPage + 1} / {echoMailPageCount}</span>
              <button type="button" disabled={echoMailPage + 1 >= echoMailPageCount} onClick={() => { setSelectedEchoThreadKey(''); setEchoMailPage((current) => Math.min(echoMailPageCount - 1, current + 1)) }}>Next</button>
            </div>
            </div>
          </details>

          <details className="shipOsPanel shipOsCaptainDrawer shipOsEchoMailReader">
            <summary><span>Selected EchoMail</span><strong>{selectedEchoThread?.pendingCount ?? 0} action items</strong></summary>
            <div className="shipOsCaptainDrawerBody">
            {selectedEchoThread ? (
              <>
                <header>
                  <div>
                    <span>{waveChannelLabel(selectedEchoThread.channel)} / {wavePriorityLabel(selectedEchoThread.priority)}</span>
                    <strong>{baseWaveSubject(selectedEchoThread.latest.subject)}</strong>
                  </div>
                  <div className="shipOsEchoMailReaderActions">
                    {pendingEchoWave && <button type="button" onClick={resolveSelectedEchoThreadNow}>Resolve now</button>}
                    <button type="button" className="shipOsDangerButton" onClick={() => deleteEchoMailThread(selectedEchoThread)}>Delete thread</button>
                  </div>
                </header>
                <dl className="shipOsEchoMailMeta">
                  <div><dt>Network</dt><dd>{selectedEchoThread.latest.network}</dd></div>
                  <div><dt>Contact</dt><dd>{selectedEchoThread.contactName ?? 'Ship inbox'}</dd></div>
                  <div><dt>Clearance</dt><dd>{selectedEchoThread.latest.clearanceStatus ?? 'No clearance state'}</dd></div>
                  <div><dt>Fees</dt><dd>{selectedEchoThread.latest.feesCredits ? formatCredits(selectedEchoThread.latest.feesCredits) : 'No fee table'}</dd></div>
                </dl>
                <div className="shipOsEchoMailMessages">
                  {[...selectedEchoThread.waves].reverse().map((wave) => (
                    <article key={wave.id} className={wave.direction}>
                      <span>{waveTimeLabel(wave.createdAt)} | {wave.from} to {wave.to}</span>
                      <strong>{wave.subject}</strong>
                      <p>{wave.body}</p>
                      <small>{wave.network} | {waveChannelLabel(wave.channel)} | {wavePriorityLabel(wave.priority)} | {wave.status === 'awaiting-response' ? `reply in ${minutesUntil(wave.responseDueAt)}` : wave.status}</small>
                      <div className="shipOsActionRow shipOsEchoMailMessageActions">
                        <button type="button" className="shipOsDangerButton" onClick={() => deleteWave(wave)}>Delete wave</button>
                      </div>
                    </article>
                  ))}
                </div>
              </>
            ) : (
              <article className="shipOsEmptyState">
                <strong>No EchoMail thread selected</strong>
                <span>Inbox idle.</span>
              </article>
            )}
            </div>
          </details>

          <details className="shipOsPanel shipOsCaptainDrawer shipOsWaveForm shipOsEchoMailCompose">
            <summary><span>Compose EchoMail</span><strong>{waveDraftActionCount} draft actions</strong></summary>
            <form className="shipOsCaptainDrawerBody" onSubmit={sendWave}>
            <div className="shipOsCoordInputs">
              <label><span>Relay Network</span><select value={waveDraft.network} onChange={(event) => setWaveDraft((current) => ({ ...current, network: event.target.value }))}>{relayNetworks.map((network) => <option key={network}>{network}</option>)}</select></label>
              <label><span>Channel</span><select value={waveDraft.channel} onChange={(event) => setWaveDraft((current) => ({ ...current, channel: event.target.value as WaveChannel }))}>{waveChannelOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>
              <label><span>Priority</span><select value={waveDraft.priority} onChange={(event) => setWaveDraft((current) => ({ ...current, priority: event.target.value as WavePriority }))}>{wavePriorityOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>
            </div>
            <div className="shipOsCoordInputs">
              <label><span>To</span><input value={waveDraft.to} onChange={(event) => setWaveDraft((current) => ({ ...current, to: event.target.value }))} /></label>
              <label><span>Crew copy</span><select value={waveDraft.crewTarget} onChange={(event) => setWaveDraft((current) => ({ ...current, crewTarget: event.target.value }))}><option value="">Ship inbox</option>{crewMembers.map((member) => <option key={member.id} value={member.name}>{member.name}</option>)}</select></label>
              <label><span>Simulated contact</span><select value={waveDraft.contactId} onChange={(event) => setWaveDraft((current) => ({ ...current, contactId: event.target.value }))}><option value="">None</option>{allContacts.filter(hailableContact).map((contact) => <option key={contact.id} value={contact.id}>{contactFileTitle(contact)} | {contactKindLabel(contact.kind)}</option>)}</select></label>
            </div>
            <label><span>Subject</span><input value={waveDraft.subject} onChange={(event) => setWaveDraft((current) => ({ ...current, subject: event.target.value }))} /></label>
            <label><span>Message</span><textarea value={waveDraft.body} onChange={(event) => setWaveDraft((current) => ({ ...current, body: event.target.value }))} /></label>
            <div className="shipOsActionRow">
              <button type="submit">Send wave</button>
              <button type="button" onClick={() => setWaveDraft(createDefaultWaveDraft())}>Clear draft</button>
            </div>
            </form>
          </details>

          <details className="shipOsPanel shipOsCaptainDrawer shipOsHailTargets">
            <summary><span>Traffic Hails</span><strong>{hailableTargets.length} action items</strong></summary>
            <div className="shipOsCaptainDrawerBody">
            <div className="shipOsHailTargetGrid">
              {hailableTargets.map(({ contact, distance }) => (
                <button type="button" key={contact.id} onClick={() => prepareHailDraft(contact)}>
                  <span>{contactKindLabel(contact.kind)} | {hailRangeState(distance)}</span>
                  <strong>{contactFileTitle(contact)}</strong>
                  <p>{formatKm(distance)} | {contactFactionName(contact) || 'Unassigned / Unknown'}</p>
                </button>
              ))}
            </div>
            </div>
          </details>
        </section>
      )
    }

    if (tab === 'navigation') {
      const jumpCount = Math.max(1, Math.ceil(routeDistance / 2000000))
      const reservePercent = Math.max(0, Number(navigationPlan.fuelReserve) || 0)
      return (
        <section className="shipOsTabGrid">
          <div className="shipOsPanel">
            <header><span>Route Planner</span><strong>{plannedDestination.name}</strong></header>
            <dl className="shipOsDataList">
              <div><dt>Distance</dt><dd>{(routeDistance / 1000).toFixed(1)} km</dd></div>
              <div><dt>Jump segments</dt><dd>{jumpCount}</dd></div>
              <div><dt>Cruise ETA</dt><dd>{routeEta}</dd></div>
              <div><dt>Reserve</dt><dd>{reservePercent.toLocaleString()}%</dd></div>
              <div><dt>Target GPS</dt><dd>{formatCoord(plannedDestination.x)}:{formatCoord(plannedDestination.y)}:{formatCoord(plannedDestination.z)}</dd></div>
              <div><dt>Last Speed</dt><dd>{formatMetersPerSecond(lastTelemetryPacket?.speed)}</dd></div>
            </dl>
            <label><span>Destination</span><select value={navigationPlan.destinationId} onChange={(event) => selectNavigationDestinationById(event.target.value)}>
              <option value="">No active flight path</option>
              {sharedNavigation.plan && !allContacts.some(contact => contact.id === plannedDestination.id) && <option value={plannedDestination.id}>{plannedDestination.name} | Shared target</option>}
              {allContacts.map((contact) => <option key={contact.id} value={contact.id}>{contact.name} | {contact.className}</option>)}
            </select></label>
            <div className="shipOsCoordInputs">
              <label><span>Draft cruise m/s · active: {cruiseSpeed}</span><input value={navigationPlan.cruiseSpeed} onChange={(event) => setCruiseSpeedDraft(event.target.value)} inputMode="decimal" /></label>
              <button disabled={readOnly || !sharedNavigation.ready || !sharedNavigation.plan} onClick={() => sharedNavigation.plan && void sharedNavigation.publish({ ...sharedNavigation.plan, cruiseSpeed: Number(cruiseSpeedDraft) })}>Apply cruise speed</button>
              <label><span>Fuel reserve %</span><input value={navigationPlan.fuelReserve} onChange={(event) => setNavigationPlan((current) => ({ ...current, fuelReserve: event.target.value }))} inputMode="decimal" /></label>
            </div>
            <label><span>Route Notes</span><textarea value={navigationPlan.notes} onChange={(event) => setNavigationPlan((current) => ({ ...current, notes: event.target.value }))} /></label>
            <div className="shipOsActionRow">
              <button type="button" disabled={!selectedContact || selectedContact.id === currentShipContactId} onClick={updateCurrentFromContact}>Use selected position as manual map origin</button>
              {selectedContact && selectedContact.id !== currentShipContactId && <button type="button" onClick={() => setNavigationDestination(selectedContact)}>Project path to selected contact</button>}
            </div>
          </div>
          <div className="shipOsPanel">
            <header><span>Current Position</span><strong>{shipName}</strong></header>
            <div className="shipOsCoordInputs">
              <label><span>X</span><input value={currentPosition.x} onChange={(event) => setCurrentPosition((current) => ({ ...current, x: Number(event.target.value) || 0 }))} inputMode="decimal" /></label>
              <label><span>Y</span><input value={currentPosition.y} onChange={(event) => setCurrentPosition((current) => ({ ...current, y: Number(event.target.value) || 0 }))} inputMode="decimal" /></label>
              <label><span>Z</span><input value={currentPosition.z} onChange={(event) => setCurrentPosition((current) => ({ ...current, z: Number(event.target.value) || 0 }))} inputMode="decimal" /></label>
            </div>
            <p>All sensor contacts are rendered relative to this coordinate.</p>
          </div>
          <div className="shipOsPanel shipOsLocationDatabase">
            <header><span>Universal Location Records</span><strong>{locationRecords.length} IDs</strong></header>
            <div className="shipOsMemoryList">
              {locationRecords.slice(0, 12).map((location) => (
                <article key={location.id} className={location.contactId === selectedContactId ? 'active' : ''}>
                  <span>{location.id} | {location.knowledgeState} | {location.confidence}</span>
                  <strong>{location.name}</strong>
                  <dl className="shipOsPersonnelStats">
                    <div><dt>GPS</dt><dd>{formatCoord(location.x)}:{formatCoord(location.y)}:{formatCoord(location.z)}</dd></div>
                    <div><dt>Body</dt><dd>{location.body}</dd></div>
                    <div><dt>Landing</dt><dd>{location.landingSuitability}</dd></div>
                    <div><dt>Visits</dt><dd>{location.previousVisits.length}</dd></div>
                  </dl>
                  <p>{location.whyHere}</p>
                  <small>{location.approachNotes}</small>
                  <button type="button" onClick={() => focusLocationRecord(location)}>Focus location on map</button>
                </article>
              ))}
            </div>
          </div>
          <div className="shipOsPanel shipOsFlightPlanPanel">
            <header><span>Flight Operations</span><strong>{flightRoutes.length} plotted</strong></header>
            <div className="shipOsFlightPlanList">
              {flightRoutes.map((flightRoute) => {
                const job = jobRecords.find((item) => item.id === flightRoute.id)
                return (
                  <article key={flightRoute.id} style={{ '--route-color': flightRoute.color } as CSSProperties}>
                    <span>{flightRoute.status} | {flightRoute.passengerCount} manifest file{flightRoute.passengerCount === 1 ? '' : 's'}</span>
                    <strong>{flightRoute.label}</strong>
                    <p>{flightRoute.pointLabels.join(' -> ')}</p>
                    <dl>
                      <div><dt>Distance</dt><dd>{formatKm(flightRoute.distanceMeters)}</dd></div>
                      <div><dt>ETA</dt><dd>{flightRoute.eta}</dd></div>
                      <div><dt>Destination</dt><dd>{flightRoute.destinationName}</dd></div>
                    </dl>
                    {job && (
                      <div className="shipOsActionRow">
                        <button type="button" onClick={() => setJobAsNavigationTarget(job)}>Project job route</button>
                        {job.status !== 'In Transit' && <button type="button" onClick={() => advanceJobStatus(job, 'In Transit')}>Mark in transit</button>}
                      </div>
                    )}
                  </article>
                )
              })}
              {!flightRoutes.length && <article><span>No active routes</span><strong>No plotted flights</strong><p>Booked, boarding, in-transit, or prospect jobs with known destinations appear here.</p></article>}
            </div>
          </div>
          <div className="shipOsPanel shipOsRoutePanel">
            <header><span>Flight Trail</span><strong>{telemetryHistory.length} packets</strong></header>
            <dl className="shipOsDataList">
              <div><dt>Trail Distance</dt><dd>{formatKm(telemetryDistance)}</dd></div>
              <div><dt>Average Speed</dt><dd>{formatMetersPerSecond(averageTelemetrySpeed)}</dd></div>
              <div><dt>Last Packet</dt><dd>{lastTelemetryPacket?.stamp ?? (telemetryHistory[0] ? new Date(telemetryHistory[0].receivedAt).toLocaleString() : 'No packet')}</dd></div>
              <div><dt>Bridge</dt><dd>{bridgeConfig.status}</dd></div>
            </dl>
            <div className="shipOsRouteLegs">
              {telemetryHistory.slice(0, 8).map((sample) => (
                <article key={sample.id}>
                  <span>{sample.importedBy} | {new Date(sample.receivedAt).toLocaleTimeString()}</span>
                  <strong>{coordinateFromTelemetry(sample) ? `${formatCoord(Number(sample.x))}:${formatCoord(Number(sample.y))}:${formatCoord(Number(sample.z))}` : 'No coordinate'}</strong>
                  <p>{formatMetersPerSecond(sample.speed)} | Battery {telemetryPercent(sample.batteryPercent, 0).toFixed(1)}% | H2 {telemetryPercent(sample.hydrogenPercent, 0).toFixed(1)}%</p>
                </article>
              ))}
            </div>
          </div>
        </section>
      )
    }

    if (tab === 'chronicle') {
      return (
        <section className="shipOsTabGrid">
          <div className="shipOsPanel shipOsOfficerBriefing">
            <header><span>Ship Chronicle</span><strong>Promises, logs, and remembered history</strong></header>
            <dl className="shipOsDataList">
              <div><dt>Logs</dt><dd>{shipLogs.length}</dd></div>
              <div><dt>Timeline Events</dt><dd>{timelineReplayEvents.length}</dd></div>
              <div><dt>Commitments</dt><dd>{openCommitments.length} open</dd></div>
              <div><dt>Milestones</dt><dd>{chronicleEntries.filter((entry) => entry.status === 'Recorded').length} recorded</dd></div>
              <div><dt>Personal Waves</dt><dd>{waves.filter((wave) => wave.crewTarget).length}</dd></div>
              <div><dt>Latest Event</dt><dd>{timelineReplayEvents[0] ? new Date(timelineReplayEvents[0].stamp).toLocaleString() : 'None'}</dd></div>
            </dl>
            <p>Mission history combines logs, commitments, correspondence, and recorded events.</p>
          </div>
          <div className="shipOsPanel">
            <header><span>Personal Waves</span><strong>{waves.filter((wave) => wave.crewTarget).length}</strong></header>
            <div className="shipOsInbox">
              {waves.filter((wave) => wave.crewTarget).map((wave) => (
                <article key={wave.id}>
                  <span>{wave.crewTarget} | {wave.network}</span>
                  <strong>{wave.subject}</strong>
                  <p>{wave.body}</p>
                  <div className="shipOsActionRow">
                    <button type="button" className="shipOsDangerButton" onClick={() => deleteWave(wave)}>Delete wave</button>
                  </div>
                </article>
              ))}
            </div>
          </div>
          <div className="shipOsPanel">
            <header><span>Open Commitments</span><strong>{openCommitments.length} active</strong></header>
            <div className="shipOsMemoryList">
              {commitmentRecords.map((commitment) => (
                <article key={commitment.id} className={commitment.status.toLowerCase()}>
                  <span>{commitment.status} | {commitment.date} | {commitment.location}</span>
                  <strong>{commitment.person}</strong>
                  <p>{commitment.promise}</p>
                  <small>{commitment.timeframe} | {commitment.notes}</small>
                  <div className="shipOsActionRow">
                    {commitment.status === 'Fulfilled'
                      ? <button type="button" onClick={() => setCommitmentStatus(commitment, 'Open')}>Reopen</button>
                      : <button type="button" onClick={() => setCommitmentStatus(commitment, 'Fulfilled')}>Mark fulfilled</button>}
                    {commitment.status !== 'Watching' && commitment.status !== 'Fulfilled' && <button type="button" onClick={() => setCommitmentStatus(commitment, 'Watching')}>Watch</button>}
                  </div>
                </article>
              ))}
            </div>
          </div>
          <div className="shipOsPanel">
            <header><span>Ship Chronicle</span><strong>{chronicleEntries.filter((entry) => entry.status === 'Recorded').length} recorded</strong></header>
            <div className="shipOsMemoryList">
              {chronicleEntries.map((entry) => (
                <article key={entry.id} className={entry.status.toLowerCase()}>
                  <span>{entry.status} | {entry.source}</span>
                  <strong>{entry.title}</strong>
                  <p>{entry.notes}</p>
                  <small>{new Date(entry.stamp).toLocaleString()}</small>
                  {entry.status !== 'Recorded' && <button type="button" onClick={() => recordChronicleEntry(entry)}>Record milestone</button>}
                </article>
              ))}
            </div>
          </div>
          <div className="shipOsPanel">
            <header><span>Ship Logs</span><strong>{shipLogs.length}</strong></header>
            <div className="shipOsLogs">
              {shipLogs.map((log) => (
                <article key={log.id}>
                  <span>{new Date(log.stamp).toLocaleString()} | {log.system}</span>
                  <p>{log.entry}</p>
                </article>
              ))}
            </div>
          </div>
          <div className="shipOsPanel">
            <header><span>Timeline Replay Feed</span><strong>{timelineReplayEvents.length} events</strong></header>
            <div className="shipOsMemoryList">
              {timelineReplayEvents.slice(0, 18).map((event) => (
                <article key={`${event.source}-${event.id}`}>
                  <span>{new Date(event.stamp).toLocaleString()} | {event.source}</span>
                  <strong>{event.label}</strong>
                  <p>{event.detail}</p>
                </article>
              ))}
            </div>
          </div>
        </section>
      )
    }

    if (tab === 'crew') {
      const flightCrewCount = normalizedCrewMembers.filter((member) => member.department === 'Flight' && isHiredCrew(member)).length
      const engineeringCrewCount = normalizedCrewMembers.filter((member) => member.department === 'Engineering' && isHiredCrew(member)).length
      const medicalCrewCount = normalizedCrewMembers.filter((member) => member.department === 'Medical' && isHiredCrew(member)).length
      const billetRows = [
        { billet: 'Pilot / Flight Officer', department: 'Flight', status: flightCrewCount > 0 ? `${flightCrewCount} assigned` : 'Recruiting', target: 'No named pilot assigned', note: 'Flight authority includes stopping unsafe approaches and preserving escape geometry.' },
        { billet: 'Chief Engineer', department: 'Engineering', status: engineeringCrewCount > 0 ? `${engineeringCrewCount} assigned` : 'Recruiting', target: 'No named engineer assigned', note: 'Record your own engineering observations. No readiness is assumed.' },
        { billet: 'Ship Doctor', department: 'Medical', status: medicalCrewCount > 0 ? `${medicalCrewCount} assigned` : 'Candidate review', target: 'No named doctor assigned', note: 'Medical authority governs patient movement, landing acceptability, and transfer abort decisions.' },
      ]
      return (
        <section className="shipOsTabGrid">
          <div className="shipOsPanel shipOsPersonnelCommand">
            <header><span>Naval Personnel System</span><strong>{activePersonnel} active / {recruitingPersonnel} pipeline</strong></header>
            <dl className="shipOsDataList">
              <div><dt>Monthly Payroll</dt><dd>{formatCredits(personnelPayroll)}</dd></div>
              <div><dt>Passenger Cabins</dt><dd>{activePassengerFiles} recorded passengers</dd></div>
              <div><dt>Bed assignments</dt><dd>Manage in Quarters</dd></div>
              <div><dt>Authority</dt><dd>Unassigned</dd></div>
            </dl>
            <p>Personnel records track billets, clearances, registry standing, medical readiness, quarters, credentials, payroll, and contract status for the player.</p>
          </div>
          <div className="shipOsPanel">
            <header><span>People / Organizations</span><strong>{directoryEntities.length} entities</strong></header>
            <div className="shipOsMemoryList">
              {directoryEntities.map((entity) => {
                const linkedJob = jobRecords.find((job) => entity.jobIds.includes(job.id))
                const linkedLocation = locationRecords.find((location) => entity.locationIds.includes(location.id) || Boolean(location.contactId && entity.locationIds.includes(location.contactId)))
                return (
                  <article key={entity.id} className={entity.privacy.toLowerCase()}>
                    <span>{entity.kind} | {entity.relationship} | {entity.privacy}</span>
                    <strong>{entity.name}</strong>
                    <dl className="shipOsPersonnelStats">
                      <div><dt>Role</dt><dd>{entity.role}</dd></div>
                      <div><dt>Standing</dt><dd>{entity.standing}</dd></div>
                      <div><dt>Jobs</dt><dd>{entity.jobIds.length}</dd></div>
                      <div><dt>Locations</dt><dd>{entity.locationIds.length}</dd></div>
                    </dl>
                    <p>{entity.notes}</p>
                    {(linkedJob || linkedLocation) && (
                      <div className="shipOsActionRow">
                        {linkedJob && <button type="button" onClick={() => openJobPacket(linkedJob.id)}>Open linked job</button>}
                        {linkedLocation && <button type="button" onClick={() => focusLocationRecord(linkedLocation)}>Focus linked location</button>}
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          </div>
          <div className="shipOsPanel shipOsWatchPanel">
            <header><span>Watch Rotation</span><strong>{crewByShift.length} watches</strong></header>
            <div className="shipOsWatchGrid">
              {crewByShift.map(([shift, members]) => (
                <article key={shift}>
                  <span>{shift}</span>
                  <strong>{members.length} assigned</strong>
                  <p>{members.map((member) => member.name).join(' | ')}</p>
                </article>
              ))}
            </div>
            <button type="button" onClick={postPayrollRun}>Post monthly payroll</button>
          </div>
          <div className="shipOsPanel shipOsReadinessPanel">
            <header><span>Department Readiness</span><strong>{departmentReadiness.length} departments</strong></header>
            <div className="shipOsReadinessGrid">
              {departmentReadiness.map(([department, members]) => {
                const medicallyReady = members.filter((member) => !member.medicalStatus?.toLowerCase().includes('needed')).length
                return (
                  <article key={department}>
                    <span>{department}</span>
                    <strong>{members.length} personnel</strong>
                    <dl className="shipOsPersonnelStats">
                      <div><dt>Medical Ready</dt><dd>{medicallyReady} / {members.length}</dd></div>
                      <div><dt>Payroll</dt><dd>{formatCredits(members.reduce((total, member) => total + (member.rateMonthly || 0), 0))} / mo</dd></div>
                    </dl>
                  </article>
                )
              })}
            </div>
          </div>
          <div className="shipOsPanel">
            <header><span>Personnel Records</span><strong>{normalizedCrewMembers.length}</strong></header>
            <div className="shipOsRoster">
              {normalizedCrewMembers.map((member) => (
                <article key={member.id} className={member.id === editingCrewId ? 'active' : ''}>
                  <button
                    type="button"
                    className="shipOsRecordIntro shipOsPersonnelFileTrigger"
                    onClick={() => startEditingCrewMember(member)}
                    aria-label={`Open editable personnel file for ${member.name}`}
                  >
                    <PortraitTile portraitId={member.portraitId} customPortraits={generatedPortraits} />
                    <div>
                      <span>{member.serviceNumber} | {member.department}</span>
                      <strong>{member.name}</strong>
                    </div>
                  </button>
                  <dl className="shipOsPersonnelStats">
                    <div><dt>Billet</dt><dd>{member.billet}</dd></div>
                    <div><dt>Shift</dt><dd>{member.shift}</dd></div>
                    <div><dt>Rate</dt><dd>{formatCredits(member.rateMonthly || 0)} / mo</dd></div>
                    <div><dt>Standing</dt><dd>{member.registryStanding}</dd></div>
                    <div><dt>Quarters</dt><dd>{member.quarters}</dd></div>
                    <div><dt>Medical</dt><dd>{member.medicalStatus}</dd></div>
                  </dl>
                  <p>{member.role} - {member.status}</p>
                  <small>{member.contractStatus} | {member.credentials?.join(' | ')}</small>
                  {member.notes && <p>{member.notes}</p>}
                  <div className="shipOsActionRow">
                    <button type="button" onClick={() => startEditingCrewMember(member)}>{member.id === editingCrewId ? 'File open' : 'Open file'}</button>
                    <button type="button" onClick={() => removeCrewMember(member)}>Remove record</button>
                  </div>
                </article>
              ))}
            </div>
          </div>
          <form className="shipOsPanel shipOsPersonnelForm" onSubmit={addCrewMember}>
            <header><span>New Hire Intake</span><strong>Personnel File</strong></header>
            <PortraitSelector value={crewDraft.portraitId} customPortraits={generatedPortraits} onChange={(portraitId) => setCrewDraft((current) => ({ ...current, portraitId }))} />
            <label><span>Name</span><input value={crewDraft.name} onChange={(event) => setCrewDraft((current) => ({ ...current, name: event.target.value }))} /></label>
            <label><span>Role</span><input value={crewDraft.role} onChange={(event) => setCrewDraft((current) => ({ ...current, role: event.target.value }))} /></label>
            <div className="shipOsCoordInputs">
              <label><span>Department</span><input value={crewDraft.department} onChange={(event) => setCrewDraft((current) => ({ ...current, department: event.target.value }))} /></label>
              <label><span>Service No.</span><input value={crewDraft.serviceNumber} onChange={(event) => setCrewDraft((current) => ({ ...current, serviceNumber: event.target.value }))} placeholder="Auto if blank" /></label>
              <label><span>Monthly Rate</span><input value={crewDraft.rateMonthly} onChange={(event) => setCrewDraft((current) => ({ ...current, rateMonthly: event.target.value }))} inputMode="numeric" /></label>
            </div>
            <label><span>Billet</span><input value={crewDraft.billet} onChange={(event) => setCrewDraft((current) => ({ ...current, billet: event.target.value }))} /></label>
            <label><span>Contract</span><input value={crewDraft.contractStatus} onChange={(event) => setCrewDraft((current) => ({ ...current, contractStatus: event.target.value }))} /></label>
            <div className="shipOsCoordInputs">
              <label><span>Registry</span><input value={crewDraft.registryStanding} onChange={(event) => setCrewDraft((current) => ({ ...current, registryStanding: event.target.value }))} /></label>
              <label><span>Quarters</span><input value={crewDraft.quarters} onChange={(event) => setCrewDraft((current) => ({ ...current, quarters: event.target.value }))} /></label>
              <label><span>Medical</span><input value={crewDraft.medicalStatus} onChange={(event) => setCrewDraft((current) => ({ ...current, medicalStatus: event.target.value }))} /></label>
            </div>
            <label><span>Shift</span><input value={crewDraft.shift} onChange={(event) => setCrewDraft((current) => ({ ...current, shift: event.target.value }))} /></label>
            <label><span>Status</span><input value={crewDraft.status} onChange={(event) => setCrewDraft((current) => ({ ...current, status: event.target.value }))} /></label>
            <label><span>Clearance</span><input value={crewDraft.clearance} onChange={(event) => setCrewDraft((current) => ({ ...current, clearance: event.target.value }))} /></label>
            <label><span>Credentials</span><input value={crewDraft.credentials} onChange={(event) => setCrewDraft((current) => ({ ...current, credentials: event.target.value }))} /></label>
            <label><span>Notes</span><textarea value={crewDraft.notes} onChange={(event) => setCrewDraft((current) => ({ ...current, notes: event.target.value }))} /></label>
            <button type="submit">Create personnel record</button>
          </form>
          <div className="shipOsPanel">
            <header><span>Billet Watch</span><strong>Recruiting</strong></header>
            <div className="shipOsBilletBoard">
              {billetRows.map((row) => (
                <article key={row.billet}>
                  <span>{row.department}</span>
                  <strong>{row.billet}</strong>
                  <dl className="shipOsPersonnelStats">
                    <div><dt>Status</dt><dd>{row.status}</dd></div>
                    <div><dt>Target</dt><dd>{row.target}</dd></div>
                  </dl>
                  <p>{row.note}</p>
                </article>
              ))}
            </div>
          </div>
          <div className="shipOsPanel">
            <header><span>Venture Profile</span><strong>5M operating account</strong></header>
            <dl className="shipOsDataList">
              <div><dt>Captain</dt><dd>{captainName}</dd></div>
              <div><dt>First Officer</dt><dd>Unassigned</dd></div>
              <div><dt>Cabins & beds</dt><dd>Detected beds and assigned sections in Quarters</dd></div>
              <div><dt>Last Port</dt><dd>Not recorded</dd></div>
              <div><dt>Current Leg</dt><dd>{currentVoyageLabel}</dd></div>
              <div><dt>Recorded complement</dt><dd>{currentSoulsAboard}: {activePersonnel} crew / {activePassengerFiles} passengers (records)</dd></div>
            </dl>
            <p>Manage recorded contracts, manifests, procurement, and payroll. Entries here do not move in-game credits.</p>
          </div>
        </section>
      )
    }

    if (tab === 'firstOfficer') {
      const firstOfficerBilletRows = [
        { billet: 'Pilot / Flight Officer', department: 'Flight', status: normalizedCrewMembers.some((member) => member.department === 'Flight' && isHiredCrew(member)) ? 'Assigned' : 'Recruiting', target: 'No named pilot assigned' },
        { billet: 'Chief Engineer', department: 'Engineering', status: normalizedCrewMembers.some((member) => member.department === 'Engineering' && isHiredCrew(member)) ? 'Assigned' : 'Recruiting', target: 'No named engineer assigned' },
        { billet: 'Ship Doctor', department: 'Medical', status: normalizedCrewMembers.some((member) => member.department === 'Medical' && isHiredCrew(member)) ? 'Assigned' : 'Candidate review', target: 'No named doctor assigned' },
      ]

      return (
        <section className="shipOsTabGrid">
          <div className="shipOsPanel shipOsOfficerBriefing">
            <header><span>Operations</span><strong>Operations and commercial control</strong></header>
            <dl className="shipOsDataList">
              <div><dt>Active Jobs</dt><dd>{activeJobs.length}</dd></div>
              <div><dt>Active Passengers</dt><dd>{activePassengerFiles}</dd></div>
              <div><dt>Flagged Files</dt><dd>{flaggedPassengerFiles}</dd></div>
              <div><dt>Payroll Burn</dt><dd>{formatCredits(personnelPayroll)} / mo</dd></div>
              <div><dt>Operating Bank</dt><dd>{formatCredits(operatingBalance)}</dd></div>
              <div><dt>Recurring Burn</dt><dd>{formatCredits(recurringMonthlyBurn)} / mo</dd></div>
            </dl>
            <p>Detailed mission and personnel tools share the same records as Mission control.</p>
          </div>
          <div className="shipOsPanel shipOsPersonnelCommand">
            <header><span>Naval Personnel System</span><strong>{activePersonnel} active / {recruitingPersonnel} pipeline</strong></header>
            <dl className="shipOsDataList">
              <div><dt>Monthly Payroll</dt><dd>{formatCredits(personnelPayroll)}</dd></div>
              <div><dt>Passenger Cabins</dt><dd>{activePassengerFiles} recorded passengers</dd></div>
              <div><dt>Bed assignments</dt><dd>Manage in Quarters</dd></div>
              <div><dt>Authority</dt><dd>Unassigned</dd></div>
            </dl>
            <p>Personnel records track billets, clearances, registry standing, medical readiness, quarters, credentials, payroll, and contract status for the player.</p>
          </div>
          <div className="shipOsPanel shipOsBankCommand">
            <header><span>Operating Bank</span><strong>{formatCredits(operatingBalance)}</strong></header>
            <dl className="shipOsDataList">
              <div><dt>Month Income</dt><dd>{formatCredits(bankMonthIncome)}</dd></div>
              <div><dt>Month Expenses</dt><dd>{formatCredits(bankMonthExpenses)}</dd></div>
              <div><dt>Net This Month</dt><dd>{formatCredits(bankMonthIncome - bankMonthExpenses)}</dd></div>
              <div><dt>Recurring Burn</dt><dd>{formatCredits(recurringMonthlyBurn)} / mo</dd></div>
            </dl>
            <label><span>Ledger Month</span><input type="month" value={bankMonth} onChange={(event) => setBankMonth(event.target.value || currentMonthKey())} /></label>
            <p>Tracks venture cash, payroll, docking costs, passenger income, cargo revenue, refits, invoices, and recurring obligations.</p>
          </div>
          <div className="shipOsPanel shipOsWatchPanel">
            <header><span>Watch Rotation</span><strong>{crewByShift.length} watches</strong></header>
            <div className="shipOsWatchGrid">
              {crewByShift.map(([shift, members]) => (
                <article key={shift}>
                  <span>{shift}</span>
                  <strong>{members.length} assigned</strong>
                  <p>{members.map((member) => member.name).join(' | ')}</p>
                </article>
              ))}
            </div>
            <button type="button" onClick={postPayrollRun}>Post monthly payroll</button>
          </div>
          <div className="shipOsPanel shipOsReadinessPanel">
            <header><span>Department Readiness</span><strong>{departmentReadiness.length} departments</strong></header>
            <div className="shipOsReadinessGrid">
              {departmentReadiness.map(([department, members]) => {
                const medicallyReady = members.filter((member) => !member.medicalStatus?.toLowerCase().includes('needed')).length
                return (
                  <article key={department}>
                    <span>{department}</span>
                    <strong>{members.length} personnel</strong>
                    <dl className="shipOsPersonnelStats">
                      <div><dt>Medical Ready</dt><dd>{medicallyReady} / {members.length}</dd></div>
                      <div><dt>Payroll</dt><dd>{formatCredits(members.reduce((total, member) => total + (member.rateMonthly || 0), 0))} / mo</dd></div>
                    </dl>
                  </article>
                )
              })}
            </div>
          </div>
          <div className="shipOsPanel">
            <header><span>Personnel Records</span><strong>{normalizedCrewMembers.length}</strong></header>
            <div className="shipOsRoster">
              {normalizedCrewMembers.map((member) => (
                <article key={member.id} className={member.id === editingCrewId ? 'active' : ''}>
                  <button
                    type="button"
                    className="shipOsRecordIntro shipOsPersonnelFileTrigger"
                    onClick={() => startEditingCrewMember(member)}
                    aria-label={`Open editable personnel file for ${member.name}`}
                  >
                    <PortraitTile portraitId={member.portraitId} customPortraits={generatedPortraits} />
                    <div>
                      <span>{member.serviceNumber} | {member.department}</span>
                      <strong>{member.name}</strong>
                    </div>
                  </button>
                  <dl className="shipOsPersonnelStats">
                    <div><dt>Billet</dt><dd>{member.billet}</dd></div>
                    <div><dt>Shift</dt><dd>{member.shift}</dd></div>
                    <div><dt>Rate</dt><dd>{formatCredits(member.rateMonthly || 0)} / mo</dd></div>
                    <div><dt>Standing</dt><dd>{member.registryStanding}</dd></div>
                    <div><dt>Medical</dt><dd>{member.medicalStatus}</dd></div>
                  </dl>
                  <p>{member.role} - {member.status}</p>
                  <small>{member.contractStatus} | {member.credentials?.join(' | ')}</small>
                  <div className="shipOsActionRow">
                    <button type="button" onClick={() => startEditingCrewMember(member)}>{member.id === editingCrewId ? 'File open' : 'Open file'}</button>
                    <button type="button" onClick={() => removeCrewMember(member)}>Remove record</button>
                  </div>
                </article>
              ))}
            </div>
          </div>
          <form className="shipOsPanel shipOsPersonnelForm" onSubmit={addCrewMember}>
            <header><span>New Hire Intake</span><strong>Personnel File</strong></header>
            <PortraitSelector value={crewDraft.portraitId} customPortraits={generatedPortraits} onChange={(portraitId) => setCrewDraft((current) => ({ ...current, portraitId }))} />
            <label><span>Name</span><input value={crewDraft.name} onChange={(event) => setCrewDraft((current) => ({ ...current, name: event.target.value }))} /></label>
            <label><span>Role</span><input value={crewDraft.role} onChange={(event) => setCrewDraft((current) => ({ ...current, role: event.target.value }))} /></label>
            <div className="shipOsCoordInputs">
              <label><span>Department</span><input value={crewDraft.department} onChange={(event) => setCrewDraft((current) => ({ ...current, department: event.target.value }))} /></label>
              <label><span>Service No.</span><input value={crewDraft.serviceNumber} onChange={(event) => setCrewDraft((current) => ({ ...current, serviceNumber: event.target.value }))} placeholder="Auto if blank" /></label>
              <label><span>Monthly Rate</span><input value={crewDraft.rateMonthly} onChange={(event) => setCrewDraft((current) => ({ ...current, rateMonthly: event.target.value }))} inputMode="numeric" /></label>
            </div>
            <label><span>Billet</span><input value={crewDraft.billet} onChange={(event) => setCrewDraft((current) => ({ ...current, billet: event.target.value }))} /></label>
            <label><span>Contract</span><input value={crewDraft.contractStatus} onChange={(event) => setCrewDraft((current) => ({ ...current, contractStatus: event.target.value }))} /></label>
            <div className="shipOsCoordInputs">
              <label><span>Registry</span><input value={crewDraft.registryStanding} onChange={(event) => setCrewDraft((current) => ({ ...current, registryStanding: event.target.value }))} /></label>
              <label><span>Quarters</span><input value={crewDraft.quarters} onChange={(event) => setCrewDraft((current) => ({ ...current, quarters: event.target.value }))} /></label>
              <label><span>Medical</span><input value={crewDraft.medicalStatus} onChange={(event) => setCrewDraft((current) => ({ ...current, medicalStatus: event.target.value }))} /></label>
            </div>
            <label><span>Shift</span><input value={crewDraft.shift} onChange={(event) => setCrewDraft((current) => ({ ...current, shift: event.target.value }))} /></label>
            <label><span>Status</span><input value={crewDraft.status} onChange={(event) => setCrewDraft((current) => ({ ...current, status: event.target.value }))} /></label>
            <label><span>Clearance</span><input value={crewDraft.clearance} onChange={(event) => setCrewDraft((current) => ({ ...current, clearance: event.target.value }))} /></label>
            <label><span>Credentials</span><input value={crewDraft.credentials} onChange={(event) => setCrewDraft((current) => ({ ...current, credentials: event.target.value }))} /></label>
            <label><span>Notes</span><textarea value={crewDraft.notes} onChange={(event) => setCrewDraft((current) => ({ ...current, notes: event.target.value }))} /></label>
            <button type="submit">Create personnel record</button>
          </form>
          <div className="shipOsPanel">
            <header><span>Billet Watch</span><strong>Recruiting</strong></header>
            <div className="shipOsBilletBoard">
              {firstOfficerBilletRows.map((row) => (
                <article key={row.billet}>
                  <span>{row.department}</span>
                  <strong>{row.billet}</strong>
                  <dl className="shipOsPersonnelStats">
                    <div><dt>Status</dt><dd>{row.status}</dd></div>
                    <div><dt>Target</dt><dd>{row.target}</dd></div>
                  </dl>
                </article>
              ))}
            </div>
          </div>
          <div className="shipOsPanel">
            <header><span>Monthly Ledger</span><strong>{bankMonthEntries.length} entries</strong></header>
            <div className="shipOsBankLedger">
              {bankMonthEntries.length === 0 ? (
                <article>
                  <span>No entries</span>
                  <strong>{bankMonth}</strong>
                  <p>No income or expense records logged for this month.</p>
                </article>
              ) : bankMonthEntries.map((entry) => (
                <article key={entry.id} className={entry.kind}>
                  <span>{entry.date} | {entry.category} | {entry.recurring ? 'Recurring' : 'One-time'}</span>
                  <strong>{entry.vendor}</strong>
                  <p>{entry.kind === 'income' ? '+' : '-'}{formatCredits(entry.amount)} {entry.notes && `| ${entry.notes}`}</p>
                  <button type="button" onClick={() => setBankEntries((current) => current.filter((item) => item.id !== entry.id))}>Delete entry</button>
                </article>
              ))}
            </div>
          </div>
          <form className="shipOsPanel shipOsBankForm" onSubmit={addBankEntry}>
            <header><span>Post Transaction</span><strong>Ledger</strong></header>
            <div className="shipOsCoordInputs">
              <label><span>Date</span><input type="date" value={bankDraft.date} onChange={(event) => setBankDraft((current) => ({ ...current, date: event.target.value }))} /></label>
              <label><span>Type</span><select value={bankDraft.kind} onChange={(event) => setBankDraft((current) => ({ ...current, kind: event.target.value as BankEntry['kind'] }))}><option value="expense">Expense</option><option value="income">Income</option></select></label>
              <label><span>Amount</span><input value={bankDraft.amount} onChange={(event) => setBankDraft((current) => ({ ...current, amount: event.target.value }))} inputMode="decimal" /></label>
            </div>
            <label><span>Vendor / Account</span><input value={bankDraft.vendor} onChange={(event) => setBankDraft((current) => ({ ...current, vendor: event.target.value }))} /></label>
            <label><span>Category</span><input value={bankDraft.category} onChange={(event) => setBankDraft((current) => ({ ...current, category: event.target.value }))} /></label>
            <label className="shipOsCheckRow"><input type="checkbox" checked={bankDraft.recurring} onChange={(event) => setBankDraft((current) => ({ ...current, recurring: event.target.checked }))} /><span>Recurring monthly obligation</span></label>
            <label><span>Notes</span><textarea value={bankDraft.notes} onChange={(event) => setBankDraft((current) => ({ ...current, notes: event.target.value }))} /></label>
            <button type="submit">Post transaction</button>
          </form>
          <div className="shipOsPanel shipOsJobsCommand">
            <header><span>Operations Board</span><strong>{jobRecords.length} packets / {passengerFiles.length} files</strong></header>
            <dl className="shipOsDataList">
              <div><dt>Selected Job</dt><dd>{selectedJob?.title ?? 'No job selected'}</dd></div>
              <div><dt>Active Passengers</dt><dd>{activePassengerFiles}</dd></div>
              <div><dt>Flagged Files</dt><dd>{flaggedPassengerFiles}</dd></div>
              <div><dt>Manifest Revenue</dt><dd>{formatCredits(passengerRevenue)}</dd></div>
              <div><dt>Active Jobs</dt><dd>{activeJobs.length}</dd></div>
              <div><dt>Nav Target</dt><dd>{plannedDestination.name}</dd></div>
            </dl>
            <p>Passenger files are grouped by job packet. Use Append Passenger to add a new file directly to a job, or edit a file to move it between jobs.</p>
          </div>
          <div className="shipOsPanel">
            <header><span>Relational Contract Map</span><strong>{jobRelationshipRows.length} jobs</strong></header>
            <div className="shipOsMemoryList">
              {jobRelationshipRows.filter(({ job }) => job.id !== holdingJobId).map(({ job, locationIds, entityIds, transactionCount, communicationCount }) => {
                const locationNames = locationRecords.filter((location) => locationIds.includes(location.id)).map((location) => location.name)
                const entityNames = directoryEntities.filter((entity) => entityIds.includes(entity.id)).map((entity) => entity.name)
                const linkedLocation = locationRecords.find((location) => locationIds.includes(location.id))
                return (
                  <article key={job.id} className={job.id === selectedJobId ? 'active' : ''}>
                    <span>{job.status} | {job.client}</span>
                    <strong>{job.title}</strong>
                    <dl className="shipOsPersonnelStats">
                      <div><dt>Locations</dt><dd>{locationNames.slice(0, 3).join(' | ') || 'Unlinked'}</dd></div>
                      <div><dt>Entities</dt><dd>{entityNames.slice(0, 3).join(' | ') || 'Unlinked'}</dd></div>
                      <div><dt>Transactions</dt><dd>{transactionCount}</dd></div>
                      <div><dt>Comms</dt><dd>{communicationCount}</dd></div>
                    </dl>
                    <p>{job.notes}</p>
                    <div className="shipOsActionRow">
                      <button type="button" aria-pressed={job.id === selectedJobId} onClick={() => setSelectedJobId(job.id)}>{job.id === selectedJobId ? 'Selected job' : 'Select job'}</button>
                      <button type="button" onClick={() => setJobAsNavigationTarget(job)}>Project route</button>
                      {linkedLocation && <button type="button" onClick={() => focusLocationRecord(linkedLocation)}>Focus first location</button>}
                    </div>
                  </article>
                )
              })}
            </div>
          </div>

          <div className="shipOsPanel shipOsJobsOpsPanel">
            <header><span>Mission Ops Board</span><strong>{activeJobs.length} active</strong></header>
            <div className="shipOsMissionRows">
              {jobOpsRows.filter(({ job }) => job.id !== holdingJobId).slice(0, 8).map(({ job, passengers, fareTotal, destinationContact }) => (
                <article key={job.id}>
                  <span>{job.status} | {destinationContact ? `Nav: ${destinationContact.name}` : 'GPS pending'}</span>
                  <strong>{job.title}</strong>
                  <dl className="shipOsPersonnelStats">
                    <div><dt>Passengers</dt><dd>{passengers.length}</dd></div>
                    <div><dt>Total Value</dt><dd>{formatCredits(job.payout + fareTotal)}</dd></div>
                  </dl>
                  <div className="shipOsActionRow">
                    <button type="button" onClick={() => setJobAsNavigationTarget(job)}>Project job route</button>
                    <button type="button" onClick={() => sendJobOpsWave(job)}>Send ops wave</button>
                    <button type="button" onClick={() => advanceJobStatus(job, job.status === 'Boarding' ? 'In Transit' : job.status === 'In Transit' ? 'Complete' : 'Boarding')}>Advance status</button>
                    <button type="button" onClick={() => settleJobToBank(job)}>Settle to bank</button>
                  </div>
                </article>
              ))}
            </div>
          </div>

          <div className="shipOsPanel">
            <header><span>Job Directory</span><strong>{sortedJobRecords.length}</strong></header>
            <div className="shipOsJobDirectory">
              {sortedJobRecords.map((job) => {
                const files = passengerFiles.filter((file) => file.jobId === job.id)
                const jobRevenue = files.reduce((total, file) => total + file.fare, 0)
                return (
                  <article key={job.id} className={job.id === selectedJobId ? 'active' : ''}>
                    <span>{job.status} | due {job.due || 'TBD'}</span>
                    <strong>{job.title}</strong>
                    <dl className="shipOsPersonnelStats">
                      <div><dt>Client</dt><dd>{job.client}</dd></div>
                      <div><dt>Pax Files</dt><dd>{files.length}</dd></div>
                      <div><dt>Payout</dt><dd>{formatCredits(job.payout)}</dd></div>
                      <div><dt>Fare Ledger</dt><dd>{formatCredits(jobRevenue)}</dd></div>
                    </dl>
                    <p>{job.route} | {job.destination}</p>
                    {job.notes && <small>{job.notes}</small>}
                    <div className="shipOsActionRow">
                      <button type="button" aria-pressed={job.id === selectedJobId} onClick={() => setSelectedJobId(job.id)}>{job.id === selectedJobId ? 'Selected job' : 'Select job'}</button>
                      <button type="button" onClick={() => appendPassengerToJob(job)}>Append passenger</button>
                      <button type="button" onClick={() => startEditingJob(job)}>Edit job</button>
                      {job.id !== holdingJobId && <button type="button" onClick={() => deleteJobRecord(job)}>Delete job</button>}
                    </div>
                  </article>
                )
              })}
            </div>
          </div>

          <div className="shipOsJobTools">
            {renderJobForm(jobDraft, setJobDraft, addJobRecord, 'Create Job Packet', 'Contract', 'Create job')}
            {editingJob && renderJobForm(jobEditDraft, setJobEditDraft, saveJobRecord, 'Edit Job Packet', editingJob.title, 'Save job', cancelEditingJob)}
            {renderPassengerForm(passengerDraft, setPassengerDraft, addPassengerFile, 'Append Passenger File', selectedJob?.title ?? 'Manifest', 'Create passenger file')}
          </div>

          <div className="shipOsPanel shipOsPassengerManifest">
            <header><span>Passenger Files By Job</span><strong>{passengerFiles.length}</strong></header>
            <div className="shipOsPassengerGroups">
              {sortedJobRecords.map((job) => {
                const files = passengerFiles
                  .filter((file) => file.jobId === job.id)
                  .sort((left, right) => left.name.localeCompare(right.name) || left.manifestId.localeCompare(right.manifestId))
                return (
                  <section className="shipOsPassengerGroup" key={job.id}>
                    <header>
                      <span>{job.status}</span>
                      <strong>{job.title}</strong>
                      <small>{files.length} passenger file{files.length === 1 ? '' : 's'}</small>
                    </header>
                    {files.length === 0 ? (
                      <p>No passenger files assigned to this job.</p>
                    ) : (
                      <div className="shipOsPassengerCards">
                        {files.map((file) => (
                          <article key={file.id} className={file.id === editingPassengerId ? 'active' : ''}>
                            <button
                              type="button"
                              className="shipOsRecordIntro shipOsPersonnelFileTrigger"
                              onClick={() => startEditingPassengerFile(file)}
                              aria-label={`Open editable passenger file for ${file.name}`}
                            >
                              <PortraitTile portraitId={passengerPortraitId(file)} customPortraits={generatedPortraits} />
                              <div>
                                <span>{file.manifestId} | {file.status} | {file.risk}</span>
                                <strong>{file.name}</strong>
                              </div>
                            </button>
                            <dl className="shipOsPersonnelStats">
                              <div><dt>Route</dt><dd>{file.origin} to {file.destination}</dd></div>
                              <div><dt>Cabin</dt><dd>{file.cabin}</dd></div>
                              <div><dt>Fare</dt><dd>{formatCredits(file.fare)}</dd></div>
                              <div><dt>Baggage</dt><dd>{file.baggageKg.toLocaleString()} kg</dd></div>
                              <div><dt>Clearance</dt><dd>{file.clearance}</dd></div>
                              <div><dt>Medical</dt><dd>{file.medical}</dd></div>
                            </dl>
                            <p>{file.contact}</p>
                            {file.notes && <small>{file.notes}</small>}
                            <div className="shipOsActionRow">
                              <button type="button" onClick={() => startEditingPassengerFile(file)}>{file.id === editingPassengerId ? 'Editing file' : 'Edit file'}</button>
                              <button type="button" onClick={() => deletePassengerFile(file)}>Delete file</button>
                            </div>
                          </article>
                        ))}
                      </div>
                    )}
                  </section>
                )
              })}
            </div>
          </div>
        </section>
      )
    }

    if (tab === 'medical') {
      const medicalJobRows = jobOpsRows.filter(({ job }) => /medical|clinic|patient|trauma|hospital/i.test(`${job.title} ${job.client} ${job.notes}`))
      const medicalPassengerRows = passengerFiles.filter((file) => file.medical && !/no flag|no personal flag/i.test(file.medical))
      return (
        <section className="shipOsTabGrid">
          <div className="shipOsPanel shipOsOfficerBriefing">
            <header><span>Medical notes</span><strong>Facility capability directory</strong></header>
            <dl className="shipOsDataList">
              <div><dt>Known Facilities</dt><dd>{medicalFacilities.length}</dd></div>
              <div><dt>Medical Jobs</dt><dd>{medicalJobRows.length}</dd></div>
              <div><dt>Flagged Pax</dt><dd>{medicalPassengerRows.length}</dd></div>
              <div><dt>Current Destination</dt><dd>{plannedDestination.name}</dd></div>
              <div><dt>ETA</dt><dd>{navigationPlan.destinationId ? routeEta : '—'}</dd></div>
              <div><dt>Authority</dt><dd>Medical may abort unsafe transfer</dd></div>
            </dl>
            <p>Medical starts as a facility-capability directory, not a shipwide patient chart. Sensitive patient data stays summarized unless a later permission layer exposes it.</p>
          </div>
          <div className="shipOsPanel">
            <header><span>Where Can I Take This Person?</span><strong>{medicalFacilities.length} options</strong></header>
            <div className="shipOsMemoryList">
              {medicalFacilities.map((facility) => {
                const location = locationRecords.find((record) => record.id === facility.locationId || record.contactId === facility.locationId)
                return (
                  <article key={facility.id}>
                    <span>{facility.access}</span>
                    <strong>{facility.name}</strong>
                    <p>{facility.capabilities.join(' | ')}</p>
                    <small>{location?.name ?? facility.locationId} | {facility.travelNote} | {facility.notes}</small>
                    <div className="shipOsActionRow">
                      <button type="button" onClick={() => focusLocationById(facility.locationId)}>Focus facility location</button>
                    </div>
                  </article>
                )
              })}
            </div>
          </div>
          <div className="shipOsPanel">
            <header><span>Medical Movement Board</span><strong>{medicalJobRows.length} jobs</strong></header>
            <div className="shipOsMissionRows">
              {medicalJobRows.map(({ job, passengers, fareTotal, destinationContact }) => (
                <article key={job.id}>
                  <span>{job.status} | {destinationContact ? `Nav: ${destinationContact.name}` : 'GPS pending'}</span>
                  <strong>{job.title}</strong>
                  <dl className="shipOsPersonnelStats">
                    <div><dt>Passengers</dt><dd>{passengers.length}</dd></div>
                    <div><dt>Value</dt><dd>{formatCredits(job.payout + fareTotal)}</dd></div>
                  </dl>
                  <p>{job.notes}</p>
                  <div className="shipOsActionRow">
                    <button type="button" onClick={() => setJobAsNavigationTarget(job)}>Project medical route</button>
                    <button type="button" onClick={() => openJobPacket(job.id)}>Open ops packet</button>
                  </div>
                </article>
              ))}
              {!medicalJobRows.length && <article><span>Clear</span><strong>No medical jobs found</strong><p>Jobs with medical, clinic, patient, trauma, or hospital language will appear here.</p></article>}
            </div>
          </div>
          <div className="shipOsPanel">
            <header><span>Medical Flags</span><strong>{medicalPassengerRows.length}</strong></header>
            <div className="shipOsPassengerCards">
              {medicalPassengerRows.map((file) => (
                <article key={file.id}>
                  <button
                    type="button"
                    className="shipOsRecordIntro shipOsPersonnelFileTrigger"
                    onClick={() => startEditingPassengerFile(file)}
                    aria-label={`Open editable passenger file for ${file.name}`}
                  >
                    <PortraitTile portraitId={passengerPortraitId(file)} customPortraits={generatedPortraits} />
                    <div>
                      <span>{file.manifestId} | {file.status}</span>
                      <strong>{file.name}</strong>
                    </div>
                  </button>
                  <p>{file.medical}</p>
                  <small>{file.origin} to {file.destination} | {file.cabin}</small>
                </article>
              ))}
              {!medicalPassengerRows.length && <article className="shipOsEmptyState"><strong>No passenger medical flags</strong><span>Passenger manifest currently exposes no special medical handling notes.</span></article>}
            </div>
          </div>
        </section>
      )
    }

    if (tab === 'security') {
      const threatContacts = nearbyContacts.filter(({ contact }) => isHostileContact(contact) || contactIffFilterId(contact) === 'unknown').slice(0, 12)
      return (
        <section className="shipOsTabGrid">
          <div className="shipOsPanel shipOsOfficerBriefing">
            <header><span>Garran Vex / Security</span><strong>Incidents separate from places</strong></header>
            <dl className="shipOsDataList">
              <div><dt>Incidents</dt><dd>{securityIncidents.length}</dd></div>
              <div><dt>Threat Contacts</dt><dd>{threatContacts.length}</dd></div>
              <div><dt>Flagged Pax</dt><dd>{flaggedPassengerFiles}</dd></div>
              <div><dt>Defense Envelopes</dt><dd>{allContacts.filter((contact) => contact.id !== currentShipContactId && contactDefenseEnvelope(contact)).length + 1}</dd></div>
              <div><dt>Open Squawks</dt><dd>{openSquawks.filter((squawk) => /security|damage|weapon|boarding|muster/i.test(`${squawk.system} ${squawk.title}`)).length}</dd></div>
              <div><dt>Permission</dt><dd>Threat intel is not passenger-facing</dd></div>
            </dl>
            <p>Security records events, evidence, confidence, involved people, and outcomes without permanently branding every nearby location as hostile.</p>
          </div>
          <div className="shipOsPanel">
            <header><span>Emergency Muster</span><strong>Log action</strong></header>
            <div className="shipOsActionRow shipOsEmergencyActions">
              {['GENERAL QUARTERS', 'MEDICAL EMERGENCY', 'BOARDING', 'FIRE', 'ATMOSPHERE LOSS', 'ABANDON SHIP'].map((action) => (
                <button type="button" key={action} onClick={() => appendLog('SECURITY', `${action} drill/action logged from Garran Vex security workstation.`)}>{action}</button>
              ))}
            </div>
          </div>
          <div className="shipOsPanel">
            <header><span>Incident Intelligence</span><strong>{securityIncidents.length}</strong></header>
            <div className="shipOsMemoryList">
              {securityIncidents.map((incident) => {
                const location = locationRecords.find((record) => record.id === incident.locationId)
                return (
                  <article key={incident.id} className={incident.permission.toLowerCase()}>
                    <span>{incident.confidence} | {incident.permission}</span>
                    <strong>{incident.title}</strong>
                    <p>{incident.outcome}. {incident.notes}</p>
                    <small>{location?.name ?? incident.locationId} | {incident.involved.join(' | ')}</small>
                    <div className="shipOsActionRow">
                      <button type="button" onClick={() => focusLocationById(incident.locationId)}>Focus incident location</button>
                    </div>
                  </article>
                )
              })}
            </div>
          </div>
          <div className="shipOsPanel">
            <header><span>Threat / Unknown Contacts</span><strong>{threatContacts.length}</strong></header>
            <div className="shipOsContactList">
              {threatContacts.map(({ contact, distance }) => (
                <button type="button" key={contact.id} className={contact.id === selectedContactId ? 'active' : ''} aria-pressed={contact.id === selectedContactId} onClick={() => handleSelectContact(contact.id)}>
                  <span>{contactDispositionLabel(contactIffFilterId(contact))} | {contactKindLabel(contact.kind)} | {contactFactionName(contact) || 'Unassigned'}</span>
                  <strong>{mapLabelForContact(contact)}</strong>
                  <small>{formatKm(distance)} | {contact.status}</small>
                </button>
              ))}
            </div>
          </div>
        </section>
      )
    }

    if (tab === 'steward') {
      return (
        <section className="shipOsTabGrid">
          <div className="shipOsPanel shipOsOfficerBriefing">
            <header><span>Cargo & supplies</span><strong>Stores, cargo, and passenger endurance</strong></header>
            <dl className="shipOsDataList">
              <div><dt>Cargo Mass</dt><dd>{(cargoMass / 1000).toFixed(1)} t</dd></div>
              <div><dt>Store Items</dt><dd>{storesRecords.length}</dd></div>
              <div><dt>Shopping List</dt><dd>{shoppingList.length}</dd></div>
              <div><dt>Passengers</dt><dd>{activePassengerFiles}</dd></div>
              <div><dt>Passenger Cabins</dt><dd>{activePassengerFiles} recorded passengers</dd></div>
              <div><dt>Galley Scope</dt><dd>{currentSoulsAboard} souls currently supported</dd></div>
            </dl>
            <p>Track food, supplies, cargo, and passenger needs. Manual records are separate from live game inventory.</p>
          </div>
          <div className="shipOsPanel">
            <header><span>Stores / Shopping List</span><strong>{shoppingList.length} low</strong></header>
            <div className="shipOsMemoryList">
              {storesRecords.map((item) => (
                <article key={item.id} className={item.quantity < item.desiredMinimum ? 'watch' : 'nominal'}>
                  <span>{item.storage} | {item.purchaseLocation}</span>
                  <strong>{item.item}</strong>
                  <dl className="shipOsPersonnelStats">
                    <div><dt>On Hand</dt><dd>{item.quantity.toLocaleString()} {item.unit}</dd></div>
                    <div><dt>Minimum</dt><dd>{item.desiredMinimum.toLocaleString()} {item.unit}</dd></div>
                    <div><dt>Last Price</dt><dd>{formatCredits(item.lastPrice)}</dd></div>
                    <div><dt>Expires</dt><dd>{item.expiration ?? 'N/A'}</dd></div>
                  </dl>
                  <p>{item.notes}</p>
                </article>
              ))}
            </div>
          </div>
          <div className="shipOsPanel">
            <header><span>Cargo Manifest</span><strong>{(cargoMass / 1000).toFixed(1)} t</strong></header>
            <div className="shipOsCargoList">
              {cargoItems.map((item) => (
                <article key={item.id}>
                  <span>{item.category} | Bay {item.bay}</span>
                  <strong>{item.name}</strong>
                  <p>{item.quantity.toLocaleString()} units | {item.mass.toLocaleString()} kg</p>
                  <button type="button" onClick={() => setCargoItems((current) => current.filter((cargo) => cargo.id !== item.id))}>Remove</button>
                </article>
              ))}
            </div>
          </div>
          <form className="shipOsPanel shipOsPlotForm" onSubmit={addCargoItem}>
            <header><span>Add Cargo</span><strong>Manifest</strong></header>
            <label><span>Name</span><input value={cargoDraft.name} onChange={(event) => setCargoDraft((current) => ({ ...current, name: event.target.value }))} /></label>
            <label><span>Category</span><input value={cargoDraft.category} onChange={(event) => setCargoDraft((current) => ({ ...current, category: event.target.value }))} /></label>
            <label><span>Quantity</span><input value={cargoDraft.quantity} onChange={(event) => setCargoDraft((current) => ({ ...current, quantity: event.target.value }))} inputMode="numeric" /></label>
            <label><span>Mass kg</span><input value={cargoDraft.mass} onChange={(event) => setCargoDraft((current) => ({ ...current, mass: event.target.value }))} inputMode="decimal" /></label>
            <label><span>Bay</span><input value={cargoDraft.bay} onChange={(event) => setCargoDraft((current) => ({ ...current, bay: event.target.value }))} /></label>
            <button type="submit">Add cargo</button>
          </form>
        </section>
      )
    }

    if (tab === 'surveyAid') {
      return (
        <section className="shipOsTabGrid">
          <div className="shipOsPanel shipOsOfficerBriefing">
            <header><span>Survey & Aid</span><strong>Star System field verification</strong></header>
            <dl className="shipOsDataList">
              <div><dt>Relief Authority</dt><dd>{formatCredits(reliefAuthorityBudget)}</dd></div>
              <div><dt>Volunteers</dt><dd>{reliefVolunteerBreakdown.reduce((total, row) => total + row.count, 0)}</dd></div>
              <div><dt>Volunteer Vessels</dt><dd>{reliefVolunteerVesselCount}</dd></div>
              <div><dt>Funds Spent</dt><dd>{formatCredits(0)}</dd></div>
              <div><dt>Deployments</dt><dd>0</dd></div>
              <div><dt>Known Locations</dt><dd>{locationRecords.length}</dd></div>
              <div><dt>Verified Locations</dt><dd>{locationRecords.filter((location) => /verified|surveyed/i.test(`${location.knowledgeState} ${location.confidence}`)).length}</dd></div>
              <div><dt>Ship Operating Funds</dt><dd>{formatCredits(operatingBalance)}</dd></div>
            </dl>
            <p>Record aid objectives, resources, and volunteers when known. Distinguish observed needs from proposed missions.</p>
          </div>
          <div className="shipOsPanel">
            <header><span>Crew Liaison Credential</span><strong>{rennHarrowCrewProfile.name}</strong></header>
            <dl className="shipOsDataList">
              <div><dt>Billet</dt><dd>{rennHarrowCrewProfile.billet}</dd></div>
              <div><dt>Monthly Rate</dt><dd>{formatCredits(rennHarrowCrewProfile.rateMonthly)}</dd></div>
              <div><dt>Credential</dt><dd>{rennHarrowCrewProfile.credential}</dd></div>
              <div><dt>Quarters</dt><dd>{rennHarrowCrewProfile.quarters}</dd></div>
            </dl>
            <p>{rennHarrowCrewProfile.authority}</p>
          </div>
          <div className="shipOsPanel">
            <header><span>Volunteer pool (not established)</span><strong>{reliefVolunteerBreakdown.reduce((total, row) => total + row.count, 0)}</strong></header>
            <div className="shipOsMemoryList">
              {reliefVolunteerBreakdown.map((row) => (
                <article key={row.specialty}>
                  <span>Registered</span>
                  <strong>{row.specialty}</strong>
                  <p>{row.count} volunteer{row.count === 1 ? '' : 's'} awaiting verified dispatch criteria.</p>
                </article>
              ))}
            </div>
          </div>
          <div className="shipOsPanel">
            <header><span>Field Assessment Schema</span><strong>Required evidence</strong></header>
            <div className="shipOsMemoryList">
              {['Population served', 'Local authority', 'Water', 'Food', 'Power', 'Atmosphere', 'Medical', 'Transport', 'Fabrication', 'Communications', 'Maintenance capacity', 'Employment', 'Shortages', 'Requested aid', 'Verification status', 'Evidence'].map((field) => (
                <article key={field}>
                  <span>Survey Field</span>
                  <strong>{field}</strong>
                  <p>Add observed evidence to your own survey notes.</p>
                </article>
              ))}
            </div>
          </div>
          <div className="shipOsPanel">
            <header><span>Known Location Survey Queue</span><strong>{locationRecords.length}</strong></header>
            <div className="shipOsMemoryList">
              {locationRecords.slice(0, 14).map((location) => (
                <article key={location.id}>
                  <span>{location.knowledgeState} | {location.confidence}</span>
                  <strong>{location.name}</strong>
                  <p>{location.whyHere}</p>
                  <small>{location.body} | landing: {location.landingSuitability}</small>
                  <div className="shipOsActionRow">
                    <button type="button" onClick={() => focusLocationRecord(location)}>Focus location</button>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>
      )
    }

    if (tab === 'metagame') {
      const previewPortrait: GeneratedPortrait = {
        id: editingGeneratedPortraitId ?? 'portrait-maker-preview',
        name: portraitMakerDraft.name.trim() || 'Portrait Preview',
        skinTone: portraitMakerDraft.skinTone,
        hairColor: portraitMakerDraft.hairColor,
        eyeColor: portraitMakerDraft.eyeColor,
        uniformColor: portraitMakerDraft.uniformColor,
        accentColor: portraitMakerDraft.accentColor,
        hairStyle: portraitMakerDraft.hairStyle,
        notes: portraitMakerDraft.notes,
        createdAt: Date.now(),
      }

      return (
        <section className="shipOsTabGrid shipOsMetagameGrid">
          <div className="shipOsPanel shipOsMetagameCommand">
            <header><span>Profiles & planning</span><strong>Portraits and reference records</strong></header>
            <dl className="shipOsDataList">
              <div><dt>Portrait Library</dt><dd>{portraitOptions.length + generatedPortraits.length}</dd></div>
              <div><dt>Maker Portraits</dt><dd>{generatedPortraits.length}</dd></div>
              <div><dt>Backstage Records</dt><dd>{metagameRecords.length}</dd></div>
              <div><dt>Storage</dt><dd>{stateSyncStatus}</dd></div>
            </dl>
            <div className="shipOsActionRow">
              <button type="button" onClick={exportCampaignBackup}>Download backup</button>
              <label className="shipOsFileAction"><span>Restore backup</span><input type="file" accept="application/json,.json" onChange={importCampaignBackup} /></label>
            </div>
            <p>Keep reference notes, prospective missions, and reusable portrait identities here. Turn a character profile or portrait into a hireable contact without deleting the original record.</p>
          </div>

          <form className="shipOsPanel shipOsPortraitMakerForm" onSubmit={saveGeneratedPortrait}>
            <header><span>Portrait Maker</span><strong>{editingGeneratedPortrait ? 'Editing' : 'New portrait'}</strong></header>
            <div className="shipOsPortraitMakerStage">
              <GeneratedPortraitPreview portrait={previewPortrait} className="shipOsPortraitMakerPreview" />
              <dl className="shipOsDataList">
                <div><dt>Hair</dt><dd>{portraitMakerDraft.hairColor}</dd></div>
                <div><dt>Eyes</dt><dd>{portraitMakerDraft.eyeColor}</dd></div>
                <div><dt>Uniform</dt><dd>{portraitMakerDraft.uniformColor}</dd></div>
                <div><dt>Accent</dt><dd>{portraitMakerDraft.accentColor}</dd></div>
              </dl>
            </div>
            <label><span>Portrait Name</span><input value={portraitMakerDraft.name} onChange={(event) => setPortraitMakerDraft((current) => ({ ...current, name: event.target.value }))} placeholder="Example: settlement medic" /></label>
            <div className="shipOsCoordInputs">
              <label><span>Hair Style</span><select value={portraitMakerDraft.hairStyle} onChange={(event) => setPortraitMakerDraft((current) => ({ ...current, hairStyle: event.target.value as GeneratedPortrait['hairStyle'] }))}>
                <option value="swept">Swept</option>
                <option value="cropped">Cropped</option>
                <option value="long">Long</option>
                <option value="buzz">Buzz</option>
              </select></label>
              <label><span>Notes</span><input value={portraitMakerDraft.notes} onChange={(event) => setPortraitMakerDraft((current) => ({ ...current, notes: event.target.value }))} /></label>
            </div>
            <div className="shipOsColorControls">
              <div className="shipOsColorControl">
                <label><span>Skin Tone</span><input type="color" value={portraitMakerDraft.skinTone} onChange={(event) => setPortraitMakerDraft((current) => ({ ...current, skinTone: event.target.value }))} /></label>
                <ColorSwatches label="Skin tone swatches" colors={skinTonePresets} value={portraitMakerDraft.skinTone} onChange={(skinTone) => setPortraitMakerDraft((current) => ({ ...current, skinTone }))} />
              </div>
              <div className="shipOsColorControl">
                <label><span>Hair Color</span><input type="color" value={portraitMakerDraft.hairColor} onChange={(event) => setPortraitMakerDraft((current) => ({ ...current, hairColor: event.target.value }))} /></label>
                <ColorSwatches label="Hair color swatches" colors={hairColorPresets} value={portraitMakerDraft.hairColor} onChange={(hairColor) => setPortraitMakerDraft((current) => ({ ...current, hairColor }))} />
              </div>
              <div className="shipOsColorControl">
                <label><span>Eye Color</span><input type="color" value={portraitMakerDraft.eyeColor} onChange={(event) => setPortraitMakerDraft((current) => ({ ...current, eyeColor: event.target.value }))} /></label>
                <ColorSwatches label="Eye color swatches" colors={eyeColorPresets} value={portraitMakerDraft.eyeColor} onChange={(eyeColor) => setPortraitMakerDraft((current) => ({ ...current, eyeColor }))} />
              </div>
              <div className="shipOsColorControl">
                <label><span>Uniform</span><input type="color" value={portraitMakerDraft.uniformColor} onChange={(event) => setPortraitMakerDraft((current) => ({ ...current, uniformColor: event.target.value }))} /></label>
                <ColorSwatches label="Uniform color swatches" colors={uniformColorPresets} value={portraitMakerDraft.uniformColor} onChange={(uniformColor) => setPortraitMakerDraft((current) => ({ ...current, uniformColor }))} />
              </div>
              <div className="shipOsColorControl">
                <label><span>Trim</span><input type="color" value={portraitMakerDraft.accentColor} onChange={(event) => setPortraitMakerDraft((current) => ({ ...current, accentColor: event.target.value }))} /></label>
                <ColorSwatches label="Uniform trim swatches" colors={accentColorPresets} value={portraitMakerDraft.accentColor} onChange={(accentColor) => setPortraitMakerDraft((current) => ({ ...current, accentColor }))} />
              </div>
            </div>
            <div className="shipOsActionRow">
              <button type="submit">{editingGeneratedPortrait ? 'Save portrait' : 'Create portrait'}</button>
              {editingGeneratedPortrait && <button type="button" onClick={cancelEditingGeneratedPortrait}>Cancel</button>}
            </div>
          </form>

          <div className="shipOsPanel shipOsGeneratedPortraitPanel">
            <header><span>Saved Portraits</span><strong>{generatedPortraits.length}</strong></header>
            <div className="shipOsGeneratedPortraitList">
              {generatedPortraits.length === 0 ? (
                <article>
                  <strong>No maker portraits saved yet</strong>
                  <p>Create one in the portrait maker, then it will appear at the front of crew and passenger portrait selectors.</p>
                </article>
              ) : generatedPortraits.map((portrait) => (
                <article key={portrait.id}>
                  <GeneratedPortraitPreview portrait={portrait} className="shipOsGeneratedPortraitCardPreview" />
                  <div>
                    <span>{portrait.hairStyle} | {portrait.notes || 'No notes'}</span>
                    <strong>{portrait.name}</strong>
                    <p>Hair {portrait.hairColor} | Eyes {portrait.eyeColor} | Uniform {portrait.uniformColor}</p>
                    <div className="shipOsActionRow">
                      <button type="button" onClick={() => startEditingGeneratedPortrait(portrait)}>Edit</button>
                      <button type="button" onClick={() => applyPortraitToCrewIntake(portrait)}>Make hireable contact</button>
                      <button type="button" onClick={() => applyPortraitToPassengerIntake(portrait)}>Use for passenger intake</button>
                      <button type="button" onClick={() => deleteGeneratedPortrait(portrait)}>Delete</button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </div>

          <form className="shipOsPanel shipOsMetagameForm" onSubmit={saveMetagameRecord}>
            <header><span>Behind Scenes Record</span><strong>{editingMetagameRecord ? 'Editing' : 'New file'}</strong></header>
            <label><span>Name</span><input value={metagameDraft.name} onChange={(event) => setMetagameDraft((current) => ({ ...current, name: event.target.value }))} placeholder="Example: settlement rumor source" /></label>
            <div className="shipOsCoordInputs">
              <label><span>Kind</span><select value={metagameDraft.kind} onChange={(event) => setMetagameDraft((current) => ({ ...current, kind: event.target.value as MetagameRecord['kind'] }))}>{metagameKinds.map((kind) => <option key={kind}>{kind}</option>)}</select></label>
              <label><span>Visibility</span><select value={metagameDraft.visibility} onChange={(event) => setMetagameDraft((current) => ({ ...current, visibility: event.target.value as MetagameRecord['visibility'] }))}>{metagameVisibilities.map((visibility) => <option key={visibility}>{visibility}</option>)}</select></label>
              <label><span>Status</span><input value={metagameDraft.status} onChange={(event) => setMetagameDraft((current) => ({ ...current, status: event.target.value }))} /></label>
            </div>
            <label><span>Tags</span><input value={metagameDraft.tags} onChange={(event) => setMetagameDraft((current) => ({ ...current, tags: event.target.value }))} placeholder="comma, separated, tags" /></label>
            <label><span>Notes</span><textarea value={metagameDraft.notes} onChange={(event) => setMetagameDraft((current) => ({ ...current, notes: event.target.value }))} /></label>
            <div className="shipOsActionRow">
              <button type="submit">{editingMetagameRecord ? 'Save record' : 'Create record'}</button>
              {editingMetagameRecord && <button type="button" onClick={cancelEditingMetagameRecord}>Cancel</button>}
            </div>
          </form>

          <div className="shipOsPanel shipOsMetagameRecordsPanel">
            <header>
              <span>Backstage Database</span>
              <strong>{filteredMetagameRecords.length} / {metagameRecords.length}</strong>
            </header>
            <label className="shipOsMetagameFilter"><span>Filter</span><select value={metagameKindFilter} onChange={(event) => setMetagameKindFilter(event.target.value as 'All' | MetagameRecord['kind'])}>
              <option>All</option>
              {metagameKinds.map((kind) => <option key={kind}>{kind}</option>)}
            </select></label>
            <div className="shipOsMetagameRecordList">
              {filteredMetagameRecords.map((record) => (
                <article key={record.id}>
                  <span>{record.kind} | {record.visibility} | {record.status}</span>
                  <strong>{record.name}</strong>
                  <p>{record.notes}</p>
                  <small>{record.tags.length ? record.tags.join(' | ') : 'No tags'}</small>
                  <div className="shipOsActionRow">
                    <button type="button" onClick={() => startEditingMetagameRecord(record)}>Edit</button>
                    {record.kind === 'Character' && <button type="button" onClick={() => makeProfileHireable(record)}>Make hireable contact</button>}
                    <button type="button" onClick={() => deleteMetagameRecord(record)}>Delete</button>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>
      )
    }

    if (tab === 'logs') {
      return (
        <section className="shipOsTabGrid">
          <div className="shipOsPanel">
            <header><span>Ship Logs</span><strong>{shipLogs.length}</strong></header>
            <div className="shipOsLogs">
              {shipLogs.map((log) => (
                <article key={log.id}>
                  <span>{new Date(log.stamp).toLocaleString()} | {log.system}</span>
                  <p>{log.entry}</p>
                </article>
              ))}
            </div>
          </div>
          <div className="shipOsPanel">
            <header><span>Timeline Replay Feed</span><strong>{timelineReplayEvents.length} events</strong></header>
            <div className="shipOsMemoryList">
              {timelineReplayEvents.slice(0, 18).map((event) => (
                <article key={`${event.source}-${event.id}`}>
                  <span>{new Date(event.stamp).toLocaleString()} | {event.source}</span>
                  <strong>{event.label}</strong>
                  <p>{event.detail}</p>
                </article>
              ))}
            </div>
          </div>
        </section>
      )
    }

    if (tab === 'bank') {
      return (
        <section className="shipOsTabGrid">
          <div className="shipOsPanel shipOsBankCommand">
            <header><span>Operating Bank</span><strong>{formatCredits(operatingBalance)}</strong></header>
            <dl className="shipOsDataList">
              <div><dt>Month Income</dt><dd>{formatCredits(bankMonthIncome)}</dd></div>
              <div><dt>Month Expenses</dt><dd>{formatCredits(bankMonthExpenses)}</dd></div>
              <div><dt>Net This Month</dt><dd>{formatCredits(bankMonthIncome - bankMonthExpenses)}</dd></div>
              <div><dt>Recurring Burn</dt><dd>{formatCredits(recurringMonthlyBurn)} / mo</dd></div>
            </dl>
            <label><span>Ledger Month</span><input type="month" value={bankMonth} onChange={(event) => setBankMonth(event.target.value || currentMonthKey())} /></label>
            <p>Tracks the player venture account, monthly payroll, docking costs, passenger income, cargo revenue, refit spending, and recurring obligations.</p>
          </div>
          <div className="shipOsPanel">
            <header><span>Operational Money Links</span><strong>{jobRelationshipRows.reduce((total, row) => total + row.transactionCount, 0)} linked</strong></header>
            <div className="shipOsMemoryList">
              {jobRelationshipRows.filter((row) => row.transactionCount > 0 || row.job.payout > 0).map(({ job, transactionCount }) => (
                <article key={job.id}>
                  <span>{job.status} | {job.client}</span>
                  <strong>{job.title}</strong>
                  <dl className="shipOsPersonnelStats">
                    <div><dt>Contract</dt><dd>{formatCredits(job.payout)}</dd></div>
                    <div><dt>Ledger Links</dt><dd>{transactionCount}</dd></div>
                  </dl>
                  <p>{job.notes}</p>
                  <div className="shipOsActionRow">
                    <button type="button" onClick={() => openJobPacket(job.id)}>Open job packet</button>
                    <button type="button" onClick={() => setJobAsNavigationTarget(job)}>Project job route</button>
                  </div>
                </article>
              ))}
            </div>
          </div>
          <div className="shipOsPanel">
            <header><span>Monthly Ledger</span><strong>{bankMonthEntries.length} entries</strong></header>
            <div className="shipOsBankLedger">
              {bankMonthEntries.length === 0 ? (
                <article>
                  <span>No entries</span>
                  <strong>{bankMonth}</strong>
                  <p>No income or expense records logged for this month.</p>
                </article>
              ) : bankMonthEntries.map((entry) => (
                <article key={entry.id} className={entry.kind}>
                  <span>{entry.date} | {entry.category} | {entry.recurring ? 'Recurring' : 'One-time'}</span>
                  <strong>{entry.vendor}</strong>
                  <p>{entry.kind === 'income' ? '+' : '-'}{formatCredits(entry.amount)} {entry.notes && `| ${entry.notes}`}</p>
                  <button type="button" onClick={() => setBankEntries((current) => current.filter((item) => item.id !== entry.id))}>Delete entry</button>
                </article>
              ))}
            </div>
          </div>
          <form className="shipOsPanel shipOsBankForm" onSubmit={addBankEntry}>
            <header><span>Post Transaction</span><strong>Ledger</strong></header>
            <div className="shipOsCoordInputs">
              <label><span>Date</span><input type="date" value={bankDraft.date} onChange={(event) => setBankDraft((current) => ({ ...current, date: event.target.value }))} /></label>
              <label><span>Type</span><select value={bankDraft.kind} onChange={(event) => setBankDraft((current) => ({ ...current, kind: event.target.value as BankEntry['kind'] }))}><option value="expense">Expense</option><option value="income">Income</option></select></label>
              <label><span>Amount</span><input value={bankDraft.amount} onChange={(event) => setBankDraft((current) => ({ ...current, amount: event.target.value }))} inputMode="decimal" /></label>
            </div>
            <label><span>Vendor / Account</span><input value={bankDraft.vendor} onChange={(event) => setBankDraft((current) => ({ ...current, vendor: event.target.value }))} /></label>
            <label><span>Category</span><input value={bankDraft.category} onChange={(event) => setBankDraft((current) => ({ ...current, category: event.target.value }))} /></label>
            <label className="shipOsCheckRow"><input type="checkbox" checked={bankDraft.recurring} onChange={(event) => setBankDraft((current) => ({ ...current, recurring: event.target.checked }))} /><span>Recurring monthly obligation</span></label>
            <label><span>Notes</span><textarea value={bankDraft.notes} onChange={(event) => setBankDraft((current) => ({ ...current, notes: event.target.value }))} /></label>
            <button type="submit">Post transaction</button>
          </form>
          <div className="shipOsPanel">
            <header><span>Recurring Watch</span><strong>{formatCredits(recurringMonthlyBurn)} / mo</strong></header>
            <div className="shipOsBankLedger">
              {bankEntries.filter((entry) => entry.recurring).map((entry) => (
                <article key={entry.id} className={entry.kind}>
                  <span>{entry.category} | {entry.kind}</span>
                  <strong>{entry.vendor}</strong>
                  <p>{formatCredits(entry.amount)} monthly. {entry.notes}</p>
                </article>
              ))}
            </div>
          </div>
        </section>
      )
    }

    return (
      <section className="shipOsTabGrid">
        <div className="shipOsPanel shipOsOfficerBriefing">
          <header><span>Engineering</span><strong>Configuration control and material readiness</strong></header>
          <dl className="shipOsDataList">
            <div><dt>Configurations</dt><dd>{shipConfigurations.length}</dd></div>
            <div><dt>Squawks</dt><dd>{engineeringOpenSquawkCount} open / {engineeringWatchSquawkCount} watch / {groundingSquawkCount} grounding</dd></div>
            <div><dt>Blueprints</dt><dd>{blueprintSnapshots.length}</dd></div>
            <div><dt>Latest Revision</dt><dd>{shipConfigurations[shipConfigurations.length - 1]?.version ?? 'No configuration recorded'}</dd></div>
          </dl>
          <p>Engineering retains the ship's technical memory: approved configurations, unresolved squawks, refit history, and blueprint structure. Live operations and bridge diagnostics are isolated in Telemetry.</p>
          <div className="shipOsActionRow">
            <button type="button" onClick={() => setActiveTab('telemetry')}>Open live telemetry</button>
          </div>
        </div>
        <div className="shipOsPanel">
          <header><span>Ship Configuration</span><strong>{shipConfigurations[shipConfigurations.length - 1]?.version ?? 'No configuration recorded'}</strong></header>
          <div className="shipOsMemoryList">
            {shipConfigurations.map((config) => (
              <article key={config.id}>
                <span>{config.version} | {config.date} | {config.engineer}</span>
                <strong>{config.change}</strong>
                <dl className="shipOsPersonnelStats">
                  <div><dt>Reason</dt><dd>{config.reason}</dd></div>
                  <div><dt>Yard</dt><dd>{config.shipyard}</dd></div>
                  <div><dt>Cost</dt><dd>{formatCredits(config.cost)}</dd></div>
                  <div><dt>Previous</dt><dd>{config.previousVersion ?? 'None'}</dd></div>
                </dl>
                <p>{config.notes}</p>
              </article>
            ))}
          </div>
        </div>
        <div className="shipOsPanel">
          <header><span>Squawk List</span><strong>{engineeringOpenSquawkCount} open / {engineeringWatchSquawkCount} watch</strong></header>
          <div className="shipOsMemoryList">
            {squawkRecords.map((squawk) => (
              <article key={squawk.id} className={squawk.state.toLowerCase()}>
                <span>{squawk.state} | {squawk.system} | due {squawk.inspectionDue}</span>
                <strong>{squawk.title}</strong>
                <p>{squawk.condition}. {squawk.notes}</p>
                <small>Responsible: {squawk.responsible}</small>
                <div className="shipOsActionRow">
                  {(['OPEN', 'WATCH', 'DEFERRED', 'GROUNDING', 'CLOSED'] as SquawkState[]).map((state) => (
                    <button key={state} type="button" className={squawk.state === state ? 'active' : ''} aria-pressed={squawk.state === state} onClick={() => updateSquawkState(squawk, state)}>{state}</button>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </div>
        <div className="shipOsPanel shipOsBlueprintIntake">
          <header><span>Blueprint Intake Bay</span><strong>{latestBlueprint ? latestBlueprint.name : 'Awaiting upload'}</strong></header>
          <label><span>Upload Blueprint XML / SBC</span><input type="file" accept=".sbc,.xml,.txt" onClick={(event) => { event.currentTarget.value = '' }} onChange={importBlueprintFile} /></label>
          {latestBlueprint && <p className="shipOsBlueprintLoaded">Loaded model: {latestBlueprint.fileName} | {latestBlueprint.blockCount.toLocaleString()} parsed blocks</p>}
          {blueprintError && <small className="shipOsTelemetryError">{blueprintError}</small>}
          <div className="shipOsBlueprintViewerPanel">
            <BlueprintModelViewer snapshot={latestBlueprint} preset={blueprintViewPreset} />
            <div className="shipOsBlueprintPresetControls" role="group" aria-label="Blueprint viewer preset">
              {blueprintViewPresetOptions.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className={blueprintViewPreset === option.id ? 'active' : ''}
                  aria-pressed={blueprintViewPreset === option.id}
                  onClick={() => setBlueprintViewPreset(option.id)}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <div className="shipOsBlueprintLegend">
              {(['armor', 'propulsion', 'power', 'cargo', 'control', 'weapon', 'life', 'utility', 'interior'] as BlueprintBlockCategory[]).map((category) => (
                <span key={category}><i style={{ backgroundColor: blueprintCategoryColor(category) }} />{category}</span>
              ))}
            </div>
          </div>
          {latestBlueprint ? (
            <dl className="shipOsDataList">
              <div><dt>File</dt><dd>{latestBlueprint.fileName}</dd></div>
              <div><dt>Grids</dt><dd>{latestBlueprint.gridCount}</dd></div>
              <div><dt>Blocks</dt><dd>{latestBlueprint.blockCount.toLocaleString()}</dd></div>
              <div><dt>Rendered</dt><dd>{(latestBlueprint.renderedBlockCount ?? latestBlueprint.modelBlocks?.length ?? 0).toLocaleString()} blocks</dd></div>
              <div><dt>Dimensions</dt><dd>{latestBlueprint.bounds ? `${latestBlueprint.bounds.maxX - latestBlueprint.bounds.minX + 1} x ${latestBlueprint.bounds.maxY - latestBlueprint.bounds.minY + 1} x ${latestBlueprint.bounds.maxZ - latestBlueprint.bounds.minZ + 1}` : 'No model bounds'}</dd></div>
              <div><dt>Cockpits</dt><dd>{latestBlueprint.cockpitCount}</dd></div>
              <div><dt>Thrusters</dt><dd>{latestBlueprint.thrusterCount}</dd></div>
              <div><dt>Gyros</dt><dd>{latestBlueprint.gyroCount}</dd></div>
              <div><dt>Cargo</dt><dd>{latestBlueprint.cargoCount}</dd></div>
              <div><dt>Power</dt><dd>{latestBlueprint.batteryCount} batteries / {latestBlueprint.reactorCount} reactors</dd></div>
              <div><dt>Jump Drives</dt><dd>{latestBlueprint.jumpDriveCount}</dd></div>
            </dl>
          ) : (
            <p>When you upload the player blueprint, ShipOS will extract grid count, block count, control seats, thrusters, gyros, cargo, power, connectors, and jump drives.</p>
          )}
          <div className="shipOsBlueprintList">
            {blueprintSnapshots.slice(0, 4).map((snapshot) => (
              <article key={snapshot.id}>
                <span>{new Date(snapshot.importedAt).toLocaleString()} | {snapshot.fileName}</span>
                <strong>{snapshot.name}</strong>
                <p>{snapshot.blockCount.toLocaleString()} blocks | {snapshot.gridCount} grid(s) | {snapshot.notes}</p>
                <button type="button" className="shipOsDangerButton" onClick={() => setBlueprintSnapshots((current) => current.filter((item) => item.id !== snapshot.id))}>Delete snapshot</button>
              </article>
            ))}
          </div>
        </div>
      </section>
    )
  }

  const mapShortcutLegend = (
    <div className="shipOsMapShortcutLegend" role="group" aria-label="Numpad visibility shortcuts">
      <b>Numpad visibility</b>
      <button type="button" className={normalizedContactFilters.classes.asteroids ? 'active' : ''} aria-pressed={normalizedContactFilters.classes.asteroids} onClick={() => toggleContactVisibilityShortcut('asteroids')}><kbd>9</kbd> Asteroids</button>
      <button type="button" className={normalizedContactFilters.iff.neutral ? 'active' : ''} aria-pressed={normalizedContactFilters.iff.neutral} onClick={() => toggleContactVisibilityShortcut('neutral')}><kbd>8</kbd> Neutral</button>
      <button type="button" className={normalizedContactFilters.iff.hostile ? 'active' : ''} aria-pressed={normalizedContactFilters.iff.hostile} onClick={() => toggleContactVisibilityShortcut('hostile')}><kbd>7</kbd> Hostile</button>
      <button type="button" className={normalizedContactFilters.classes.gpsWaypoints ? 'active' : ''} aria-pressed={normalizedContactFilters.classes.gpsWaypoints} onClick={() => toggleContactVisibilityShortcut('gpsWaypoints')}><kbd>6</kbd> GPS</button>
      <button type="button" className={nonPlayerGridLabelsVisible ? 'active' : ''} aria-pressed={nonPlayerGridLabelsVisible} onClick={() => toggleContactVisibilityShortcut('nonPlayerLabels')}><kbd>5</kbd> Non-player labels</button>
    </div>
  )
  const mapControls = (<>          <div className="shipOsMapHeader">
            <div className="shipOsMapTitleBlock">
              <h2>{mapCameraMode === 'forward' ? 'Forward Sensor View' : 'Orbital Sensor Map'}</h2>
              <div className="shipOsMapFocusControls">
                <div className="shipOsMapControlRow">
                  <button type="button" onClick={focusplayerOnMap}>{isNavigationExperience ? 'Return to player' : 'Return to player'}</button>
                  <div className="shipOsMapScaleControls shipOsMapViewControls" role="group" aria-label="Map camera view">
                    <b>Camera</b>
                    <button type="button" className={mapCameraMode === 'overhead' ? 'active' : ''} aria-pressed={mapCameraMode === 'overhead'} onClick={focusplayerOnMap}>Overhead</button>
                    <button type="button" className={mapCameraMode === 'forward' ? 'active' : ''} aria-pressed={mapCameraMode === 'forward'} onClick={showForwardMapView}>Forward</button>
                  </div>
                  <div className="shipOsMapScaleControls" aria-label="Planet scale mode">
                    <b>Planet Scale</b>
                    <button type="button" className={bodyScaleMode === 'true-scale' ? 'active' : ''} aria-pressed={bodyScaleMode === 'true-scale'} onClick={() => setBodyScaleMode('true-scale')}>True SE</button>
                    <button type="button" className={bodyScaleMode === 'tactical' ? 'active' : ''} aria-pressed={bodyScaleMode === 'tactical'} onClick={() => setBodyScaleMode('tactical')}>Tactical</button>
                  </div>
                </div>
                <span className="shipOsMapFocusStatus">{mapCameraMode === 'forward'
                  ? `Attitude course: ${headingLabel(alarmFlightDirector.headingDegrees)}`
                  : `Pivot: ${mapFocusContactIsVisible ? mapLabelForContact(mapFocusContact) : `${mapLabelForContact(mapFocusContact)} hidden`}`}</span>
              </div>
            </div>
            <dl>
              <div><dt>Current X</dt><dd>{formatCoord(currentPosition.x)}</dd></div>
              <div><dt>Current Y</dt><dd>{formatCoord(currentPosition.y)}</dd></div>
              <div><dt>Current Z</dt><dd>{formatCoord(currentPosition.z)}</dd></div>
              <div><dt>Projected Path</dt><dd>{plannedDestination.name}</dd></div>
              <div><dt>Range</dt><dd>{formatKm(routeDistance)}</dd></div>
              <div><dt>ETA</dt><dd>{navigationPlan.destinationId ? routeEta : '—'}</dd></div>
              <div><dt>Chart</dt><dd>{calibratedBodyCount ? `${calibratedBodyCount} calibrated` : 'Preset'} / {bodyScaleMode === 'true-scale' ? 'True SE' : 'Tactical'}</dd></div>
            </dl>
          </div>
          <ContactFilterChecklist
            contacts={allContacts}
            filters={normalizedContactFilters}
            factionOptions={contactFactionOptions}
            visibleCount={visibleContacts.length}
            memoryCount={archivedEncounterMemory.length}
            memoryVisible={encounterMemoryVisible}
            onToggleClass={setContactClassFilter}
            onToggleIff={setContactIffFilter}
            onToggleFaction={setContactFactionFilter}
            onSetAll={setAllContactFilters}
            onToggleMemory={setEncounterMemoryVisible}
          />
</>)
  const alarmControls = (<>          <section className="shipOsTacticalCommandBar" aria-label="Tactical alarm controls">
            <button
              type="button"
              className={`shipOsMasterAlarm shipOsMasterAlarm-${masterAlarm.level}`}
              disabled={masterAlarm.level !== 'critical'}
              onClick={resetMasterAlarm}
              aria-label={`Master Alarm ${masterAlarm.level}${masterAlarm.level === 'critical' ? ', press to reset' : ''}`}
            >
              <span>Master</span>
              <strong>Alarm</strong>
            </button>
            <button type="button" onClick={() => { alarmAudio.unlock(); triggerMasterCaution('Manual caution test') }}>
              <span>Master Alarm</span>
              <strong>Caution Test</strong>
            </button>
            <button type="button" onClick={() => { alarmAudio.unlock(); triggerMasterWarning('Manual warning test') }}>
              <span>Master Alarm</span>
              <strong>Warning Test</strong>
            </button>
            <button
              type="button"
              className={`shipOsAlarmSoundUplink ${alarmSoundUplinkEnabled ? 'active' : ''}`}
              aria-pressed={alarmSoundUplinkEnabled}
              onClick={toggleAlarmSoundUplink}
              title="Enable or disable browser alarm tones. Applies only to this browser profile, not game sound blocks."
            >
              <span>Local Alarm Preference</span>
              <strong>Preference {alarmSoundUplinkEnabled ? 'Enabled' : 'Disabled'}</strong>
            </button>
            <button
              type="button"
              className={`shipOsAlarmMute ${alarmAudioMuted ? 'active' : ''}`}
              aria-label="Mute browser alarm tones"
              aria-pressed={alarmAudioMuted}
              onClick={toggleAlarmMute}
              title="Mute both browser tones without acknowledging or clearing visual alarms. Your choice is remembered in this browser profile."
            >
              <span>Browser tones</span>
              <strong>{alarmAudioMuted ? 'Unmute' : 'Mute'}</strong>
              <small>{alarmAudioMuted ? 'Muted' : !alarmSoundUplinkEnabled ? 'Preference disabled' : alarmAudio.status === 'ready' ? 'Audio ready' : alarmAudio.status === 'unavailable' ? 'Audio unavailable' : 'Click a test to arm'}</small>
            </button>
            <output aria-live="polite">
              <span>{masterAlarm.level === 'critical' ? 'Warning' : masterAlarm.level === 'caution' ? 'Caution' : 'Watch'}</span>
              <strong>{masterAlarm.level === 'critical' && masterAlarmCriticalReason ? masterAlarmCriticalReason : masterAlarm.reason}</strong>
              <small>AGL {formatAltitude(alarmFlightDirector.surfaceAltitude)} / nearest asteroid {formatAltitude(nearestAsteroidRange)}</small>
            </output>
            {blockDamage.count > 0 && <div className="shipOsBlockDamage" aria-label="Non-functional block details">
              <strong>Block damage · {lastTelemetryPacket?.grid || lastTelemetryPacket?.ship || 'Current ship'}</strong>
              <span>{blockDamage.count.toLocaleString()} non-functional {blockDamage.count === 1 ? 'block' : 'blocks'}{telemetryPacketAge(lastTelemetryPacket?.stamp) === null || Number(telemetryPacketAge(lastTelemetryPacket?.stamp)) > 30000 ? ' · Last known reading (telemetry stale)' : ''}</span>
              {blockDamage.blocks.length > 0 && <ul>{blockDamage.blocks.map(block => <li key={block.id}>{block.name} <small>({block.id})</small></li>)}</ul>}
              {blockDamage.missing > 0 && <p>{blockDamage.missing.toLocaleString()} block {blockDamage.missing === 1 ? 'name was' : 'names were'} not included in this packet.{!blockDamage.blocks.length ? ' Update the Windows telemetry mod and reload the world to report names.' : ' Up to 64 names are reported per grid.'}</p>}
            </div>}
          </section>
</>)
  const displayControls = (<>      <details className="shipOsPanel shipOsUtilityDrawer shipOsDisplayPanel" aria-label="Visibility and typography settings">
        <summary><span>Visibility & Typography</span><strong>{displayFontSize}px / {displayFontFace.label}</strong></summary>
        <div className="shipOsUtilityDrawerBody">
        <div className="shipOsDisplayControls">
          <label className="shipOsFontSizeControl">
            <span>Interface Text Size</span>
            <div>
              <button type="button" aria-label="Decrease interface text size" disabled={displayFontSize <= 10} onClick={() => setDisplayPreferences((current) => ({ ...current, fontSize: Math.max(10, displayFontSize - 1) }))}>-</button>
              <input type="range" min="10" max="18" step="1" value={displayFontSize} onChange={(event) => setDisplayPreferences((current) => ({ ...current, fontSize: Number(event.target.value) }))} />
              <output aria-live="polite">{displayFontSize}px</output>
              <button type="button" aria-label="Increase interface text size" disabled={displayFontSize >= 18} onClick={() => setDisplayPreferences((current) => ({ ...current, fontSize: Math.min(18, displayFontSize + 1) }))}>+</button>
            </div>
          </label>
          <fieldset className="shipOsFontFaceControl">
            <legend>Typeface</legend>
            <div>
              {shipOsFontFaceOptions.map((option) => (
                <button key={option.id} type="button" className={displayFontFace.id === option.id ? 'active' : ''} aria-pressed={displayFontFace.id === option.id} onClick={() => setDisplayPreferences((current) => ({ ...current, fontFace: option.id }))}>{option.label}</button>
              ))}
            </div>
          </fieldset>
          <button type="button" className="shipOsDisplayReset" onClick={() => setDisplayPreferences(defaultShipOsDisplayPreferences)}>Reset display</button>
        </div>
        </div>
      </details></>)
  const telemetryFocusControls = <>
    <label htmlFor="telemetry-focus">Focus<select id="telemetry-focus" value={focusedGrid?.id ?? currentShipContactId} onChange={event => refocusTelemetry(event.target.value)}>
      <option value={currentShipContactId}>Player{lastTelemetryPacket?.controlMode === 'character' ? ' — on foot' : lastTelemetryPacket?.grid ? ` — ${lastTelemetryPacket.grid}` : ''}</option>
      {fleet.map(grid => <option key={grid.id} value={grid.id}>{fleetLabel({ ...grid, name: armadaDisplayName(armadaState, worldId || '', grid) })}</option>)}
    </select></label>
    <button type="button" className="betaPrimary" onClick={() => refocusTelemetry()} disabled={!lastTelemetryPacket}>Refocus</button>
    <span>{fleet.length} tagged friendly {fleet.length === 1 ? 'grid' : 'grids'} · <code>[ShipOS]</code></span>
  </>
  const signalFleetVessel = (id: string) => window.dispatchEvent(new CustomEvent('shipos:open-comms', { detail: { recipientId: id } }))
  const renderArmada = (management = false) => <ArmadaPanel worldId={worldId || ''} observations={fleetFeed.observations} now={fleetFeed.now} error={fleetFeed.error} eligibleCount={fleetFeed.snapshot?.eligibleCount} state={armadaState} setState={setArmadaState} people={covenantState.people} quarters={quarters} selectedId={management ? undefined : telemetryFocusId} onSelect={management ? undefined : refocusTelemetry} points={plannerPoints} readOnly={readOnly || !worldId || (Boolean(lastTelemetryPacket?.worldId) && lastTelemetryPacket?.worldId !== worldId)} management={management} onHail={isHostedTelemetry ? undefined : signalFleetVessel} />
  return (
    <main className={`shipOsFullPage${isNavigationExperience ? ' shipOsNavigationExperience' : ''}`} style={shipOsDisplayStyle}>
      {experience === 'surface' && <SurfaceNavigation packet={lastTelemetryPacket} contacts={visibleContacts} course={sharedNavigation.plan} connected={isHostedTelemetry ? telemetryLive && !bridgeError : !bridgeError} />}
      {isNavigationExperience && experience !== 'surface' && <>
      {isFleetExperience && renderArmada()}
      {!isNavigationExperience && <header className="shipOsTopBar">
        <div>
          <span>Local single-player beta</span>
          <h1>Mission control</h1>
          <p>Plan the next voyage, manage contacts and crew, and keep the ship ready.</p>
        </div>
        <div className="shipOsTopBarStatus">
          <strong>{lastTelemetryPacket?.ship || "Awaiting game telemetry"}</strong>
        </div>
      </header>}

      {isNavigationExperience ? <section className="betaTelemetryCommandBar" aria-label="Telemetry focus and readings">
        <div className="betaTelemetryFocus">{telemetryFocusControls}</div>
        <dl className="betaTelemetryStrip" aria-label={`Readings for ${focusedFleetName || 'Player'}`}>
          <div><dt>Packet</dt><dd>{telemetryPacketAgeLabel(displayTelemetry?.stamp)}</dd></div>
          <div><dt>Speed</dt><dd>{formatMetersPerSecond(displayTelemetry?.speed)}</dd></div>
          <div><dt>Altitude AGL</dt><dd>{formatAltitude(displayTelemetry?.surfaceAltitude)}</dd></div>
          <div><dt>Vertical</dt><dd>{formatSignedSpeed(displayTelemetry?.verticalSpeed)}</dd></div>
          <div><dt>Gravity</dt><dd>{Number.isFinite(displayTelemetry?.naturalGravity) ? Number(displayTelemetry?.naturalGravity).toFixed(2) + ' g' : 'Unknown'}</dd></div>
          <div><dt>Contacts</dt><dd>{lastTelemetryPacket ? visibleContacts.length : '—'}</dd></div>
        </dl>
      </section> : <section className="betaFocusBar" aria-label="Telemetry focus">{telemetryFocusControls}</section>}
      {focusNotice && <p role="status" className="betaNotice">{focusNotice}</p>}
      {!isFleetExperience && <section className="betaNavigationBar" aria-label="Shared flight path">
        <div><strong>{sharedNavigation.plan ? `Destination: ${plannedDestination.name}` : 'No active flight path'}</strong>
          {sharedNavigation.plan && <span>{formatKm(routeDistance)} · Cruise ETA {routeEta} at {cruiseSpeed} m/s</span>}
          {sharedNavigation.status && <small role="status">{sharedNavigation.status}</small>}
        </div>
        <button disabled={readOnly || !sharedNavigation.ready || !sharedNavigation.plan} onClick={() => void sharedNavigation.publish(null)}>Clear flight path</button>
        {lastTelemetryPacket && lastTelemetryPacket.navigationProtocol !== 1 && <small>Update the Windows collector and bundled mod for navigation LCD support.</small>}
      </section>}
      {lastTelemetryPacket && !lastTelemetryPacket.fleet && <p className="betaMuted">Fleet telemetry needs the updated local mod. Save and reload your world after installing it.</p>}
      {Number(lastTelemetryPacket?.fleetEligibleCount) > fleet.length && <p className="betaNotice">Showing the nearest {fleet.length} of {lastTelemetryPacket?.fleetEligibleCount} eligible grids (beta limit: 128).</p>}
      {focusedGrid && <dl className="betaFleetReadings" aria-label="Selected grid systems">
        <div><dt>Battery</dt><dd>{Number.isFinite(focusedGrid.batteryPercent) ? focusedGrid.batteryPercent!.toFixed(1) + '%' : 'Not reported'}</dd></div>
        <div><dt>Cargo containers</dt><dd>{Number.isFinite(focusedGrid.cargoPercent) ? focusedGrid.cargoPercent!.toFixed(1) + '%' : 'Not reported'}</dd></div>
        <div><dt>Non-functional blocks</dt><dd>{focusedGrid.nonFunctionalBlockCount ?? 'Unknown'}</dd></div>
        <div><dt>Position XYZ · m</dt><dd>{formatCoord(focusedGrid.x)} / {formatCoord(focusedGrid.y)} / {formatCoord(focusedGrid.z)}</dd></div>
      </dl>}
      <details
        className="shipOsMapDeck shipOsMapDrawer"
        aria-label="ShipOS star map and velocity telemetry"
        open={isNavigationExperience || mapDrawerOpen}
        onToggle={(event) => {
          if (!isNavigationExperience) setMapDrawerOpen(event.currentTarget.open)
        }}
      >
        <summary className="shipOsMapDrawerSummary" aria-label="Star map">
          <dl className="shipOsMapDrawerStatus" aria-label="Current navigation summary">
            <div><dt>Contacts</dt><dd>{visibleContacts.length} / {allContacts.length}</dd></div>
            <div><dt>Range</dt><dd>{isFleetExperience ? focusedArmadaDistance === null ? '—' : formatKm(focusedArmadaDistance) : formatKm(routeDistance)}</dd></div>
            <div><dt>ETA</dt><dd>{isFleetExperience ? focusedArmadaCourse && focusedArmadaDistance !== null ? armadaEta(focusedArmadaDistance, focusedArmadaCourse.cruiseSpeed) : '—' : navigationPlan.destinationId ? routeEta : '—'}</dd></div>
          </dl>
          <b className="shipOsMapDrawerCue" aria-hidden="true">
            <span className="shipOsMapDrawerClosed">Open Drawer</span>
            <span className="shipOsMapDrawerOpen">Close Drawer</span>
          </b>
        </summary>
        {(mapDrawerOpen || isNavigationExperience) && <div className="shipOsMapDrawerBody">
          {mapShortcutLegend}
          {alarmControls}
          {!lastTelemetryPacket && <p className="betaNotice">{isHostedTelemetry ? 'Waiting for the first hosted telemetry snapshot. Once received, the map will retain and display the last known location and contacts.' : 'Waiting for game telemetry. No position, vessel, or sensor readings are assumed.'}</p>}
          {isHostedTelemetry && lastTelemetryPacket && <p className={`betaNotice shipOsLastKnownNotice${hostedMapLive ? ' live' : ''}`} title={hostedMapLive ? 'Live telemetry' : `Last known position · ${telemetryPacketAgeLabel(lastTelemetryPacket.stamp)}`}>XYZ {formatCoord(currentPosition.x)} / {formatCoord(currentPosition.y)} / {formatCoord(currentPosition.z)}</p>}
          {isFleetExperience && !lastTelemetryPacket && fleet.length > 0 && <p className="betaNotice">Last-known fleet chart. Origin: {chartOrigin.name}; current player position is unavailable.</p>}
          {(lastTelemetryPacket || (isFleetExperience && fleet.length > 0)) && <ShipSystemMap contacts={chartOrigin.id === currentShipContactId ? visibleContacts : visibleContacts.filter(contact => contact.id !== chartOrigin.id)} gpsContacts={allContacts.filter(contact => contact.kind === 'gps')} fleetContactIds={fleetContactIds} preferenceScope={`owner:${worldId}`} gpsVisible={normalizedContactFilters.classes.gpsWaypoints} onEnableGps={() => setContactFilters(previous => ({ ...previous, classes: { ...previous.classes, gpsWaypoints: true } }))} encounterMemory={visibleEncounterMemory} systemBodies={calibratedStarSystemBodies.filter(body => planetaryChartOverrides[body.id])} currentPosition={chartOrigin} currentShipContact={chartOrigin} flightRoutes={isFleetExperience ? [] : flightRoutes} travelCorridors={isFleetExperience ? [...plottedCorridors, ...armadaRoutes] : plottedCorridors} rangeArc={rangeArc} focusContactId={mapFocusContactIsVisible && mapFocusContact.id !== currentShipContactId ? mapFocusContact.id : chartOrigin.id} focusRequestId={mapFocusRequest} projectedContact={!isFleetExperience && navigationPlan.destinationId ? plannedDestination : null} selectedContactId={selectedContactId} bodyScaleMode={bodyScaleMode} cameraMode={mapCameraMode} attitudeTelemetry={lastTelemetryPacket} nonPlayerGridLabelsVisible={nonPlayerGridLabelsVisible} pinnedContactLabels={pinnedContactLabels} onSelectContact={handleSelectContact} telemetryTrail={telemetryHistory} />}
          <MapPlanner points={plannerPoints} corridors={travelCorridors} setCorridors={setTravelCorridors} measurement={mapMeasurement} setMeasurement={setMapMeasurement} draft={corridorDraft} setDraft={setCorridorDraft} pick={mapPick} setPick={setMapPick} readOnly={readOnly} />
          {rangeArc && <output className="mapMeasurementReadout">{rangeArc.from.name} → {rangeArc.to.name}: {rangeArc.label} · last reported positions</output>}
          {lastTelemetryPacket && <>
          <details className="betaFlightDetail"><summary>Flight instruments & contact detail</summary>
          <ShipFlightDirector packet={displayTelemetry} currentPosition={displayPosition} bodies={calibratedStarSystemBodies} />
          <section className="shipOsVelocityTelemetry" aria-label="Relative and absolute velocity telemetry">
            <header>
              <div>
                <span>Velocity Telemetry</span>
                <strong>{liveVectorContacts} live vectors / {velocityTelemetryRows.length} tracked objects</strong>
              </div>
              <small>{lastTelemetryPacket?.stamp ? `Last packet ${lastTelemetryPacket.stamp}` : 'Awaiting live motion packet'}</small>
            </header>
            <dl className="shipOsVelocitySummary">
              <div><dt>Ownship Absolute</dt><dd>{formatMetersPerSecondValue(velocityTelemetryRows[0]?.absoluteSpeed, 'No ownship vector')}</dd></div>
              <div><dt>Ownship Vector</dt><dd>{formatVelocityVector(velocityTelemetryRows[0]?.vector ?? null)}</dd></div>
              <div><dt>Selected</dt><dd>{selectedVelocityTelemetry?.label ?? 'No target'}</dd></div>
              <div><dt>Selected Absolute</dt><dd>{formatMetersPerSecondValue(selectedVelocityTelemetry?.absoluteSpeed)}</dd></div>
              <div><dt>Selected Relative</dt><dd>{formatMetersPerSecondValue(selectedVelocityTelemetry?.relativeSpeed)}</dd></div>
              <div><dt>Range Rate</dt><dd>{formatRangeRate(selectedVelocityTelemetry?.rangeRate)}</dd></div>
            </dl>
            <div className="shipOsVelocityTableWrap">
              <table className="shipOsVelocityTable">
                <thead>
                  <tr>
                    <th scope="col">Object</th>
                    <th scope="col">Class</th>
                    <th scope="col">Range</th>
                    <th scope="col">Absolute</th>
                    <th scope="col">Relative</th>
                    <th scope="col">Range Rate</th>
                    <th scope="col">Bearing</th>
                    <th scope="col">Elevation</th>
                    <th scope="col">Vector</th>
                    <th scope="col">Source</th>
                  </tr>
                </thead>
                <tbody>
                  {velocityTelemetryRows.map((row) => (
                    <tr
                      key={row.id}
                      className={row.selected ? 'selected' : ''}
                      role="button"
                      tabIndex={0}
                      onClick={() => handleSelectContact(row.contactId)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          handleSelectContact(row.contactId)
                        }
                      }}
                    >
                      <th scope="row">{row.label}</th>
                      <td>{row.kind}</td>
                      <td>{row.rangeMeters === null ? 'No range' : formatKm(row.rangeMeters)}</td>
                      <td>{formatMetersPerSecondValue(row.absoluteSpeed)}</td>
                      <td>{formatMetersPerSecondValue(row.relativeSpeed)}</td>
                      <td>{formatRangeRate(row.rangeRate)}</td>
                      <td>{formatDegrees(row.bearingDegrees)}</td>
                      <td>{formatDegrees(row.elevationDegrees)}</td>
                      <td>{formatVelocityVector(row.vector)}</td>
                      <td>{row.source}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>Absolute speed is each object relative to the game world. Relative speed and range rate are calculated against the current vessel; negative range rate is closing, positive range rate is opening.</p>
          </section>
          </details></>}
        </div>}
      </details>

      </>}
      {!isNavigationExperience && focusNotice && <p role="status" className="betaNotice">{focusNotice}</p>}
      {!isNavigationExperience && covenantRecordError && <p className="betaNotice" role="alert">Personnel changes were not saved: {covenantRecordError}</p>}
      {!isNavigationExperience && <fieldset className="betaStoryFields"><MissionWorkspace requestedTool={requestedTool}
        worldId={worldId || 'unassigned-world'} hosted={isHostedTelemetry} readOnly={readOnly}
        jobs={jobRecords} setJobs={setJobRecords} crew={normalizedCrewMembers} setCrew={updateCrewRecords}
        dispatch={(_openCrew, initialTab) => <CovenantConsole
          armada={renderArmada(true)}
          state={covenantState} setState={setCovenantState} worldId={worldId || 'unassigned-world'} readOnly={readOnly} hosted={isHostedTelemetry}
          crew={crewMembers} setCrew={setCrewMembers} passengers={passengerFiles} setPassengers={setPassengerFiles} quarters={quarters} setQuarters={setQuarters} initialTab={initialTab}
          contacts={covenantTelemetryMatches ? allContacts.filter(contact => !/hostile|enemy/i.test(contact.relationship || '')) : []}
          position={covenantTelemetryMatches && lastTelemetryPacket && Date.now() - Date.parse(lastTelemetryPacket.stamp || '') < 30000 ? currentPosition : null}
          shipName={covenantTelemetryMatches ? lastTelemetryPacket?.bedScan?.shipName || lastTelemetryPacket?.ship : undefined} shipId={covenantTelemetryMatches ? lastTelemetryPacket?.bedScan?.shipId : undefined} cruiseSpeed={Number(cruiseSpeedDraft) || 100}
          portraits={[...portraitOptions.map(option => ({ id: option.id, label: option.label })), ...generatedPortraits.map(option => ({ id: option.id, label: option.name }))]}
          portrait={id => <PortraitTile portraitId={id} customPortraits={generatedPortraits} />}
          onNavigate={async stop => {
            if (readOnly || !covenantTelemetryMatches) return false
            const ok = await sharedNavigation.publish({ destination: { id: stop.contactId || stop.id, name: stop.name, kind: 'gps', x: stop.x, y: stop.y, z: stop.z }, cruiseSpeed: Number(cruiseSpeedDraft) || 100 })
            if (ok) appendLog('COVENANT', `Projected itinerary stop ${stop.name}. Shared destination updated; no autopilot action.`)
            return ok
          }}
          onRecordPayout={contract => {
            const id = `bank-covenant-${contract.id}`
            setBankEntries(current => current.some(entry => entry.id === id) ? current : [{ id, date: currentIsoDate(), kind: 'income', vendor: 'Covenant Space Flight Control', category: 'Charter settlement', amount: contract.payout, recurring: false, notes: `${contract.title} · ${contract.originName} → ${contract.destinationName}. Simulated contract; ShipOS ledger only. No game credits moved.` }, ...current])
            appendLog('COVENANT', `Recorded ${contract.payout.toLocaleString()} cr for ${contract.title}. ShipOS ledger only.`)
          }}
          onOpenRecord={(person, kind) => {
            if (readOnly) return
            if (kind === 'crew') {
              const member = normalizedCrewMembers.find(item => item.id === person.crewId)
              if (!member) throw Error('The linked crew file is no longer available.')
              startEditingCrewMember(member)
            } else {
              const passenger = passengerFiles.find(item => item.id === person.passengerId)
              if (!passenger) throw Error('The linked passenger or care file is no longer available.')
              startEditingPassengerFile(passenger)
            }
          }} log={appendLog}
        />}
        opportunities={missionOpportunities} balance={operatingBalance} payroll={personnelPayroll}
        portraits={[...portraitOptions.map(option => ({ id: option.id, label: option.label })), ...generatedPortraits.map(option => ({ id: option.id, label: option.name }))]}
        portrait={id => <PortraitTile portraitId={id} customPortraits={generatedPortraits} />}
        renderTool={renderTab} route={setJobAsNavigationTarget} settle={settleJobToBank}
        openProfile={member => startEditingCrewMember(member)} log={appendLog}
        recordEditors={<details className="betaConfiguration"><summary>Detailed records <small>Locations · directory · ship configuration · medical · security · supplies</small></summary>
        <RecordEditor title="Locations" records={savedLocationRecords} setRecords={setSavedLocationRecords} template={{ id: '', name: '', body: '', className: '', x: 0, y: 0, z: 0, knowledgeState: 'OBSERVED', confidence: 'PROBABLE', altitude: '', gravity: '', atmosphere: '', landingSuitability: '', approachNotes: '', hazards: '', previousVisits: [], knownRoutes: [], pilotAnnotations: '', whyHere: '', relatedJobIds: [], relatedEntityIds: [], updatedAt: Date.now() } satisfies LocationRecord} choices={{ knowledgeState: ['DETECTED','OBSERVED','SURVEYED','VERIFIED','DISPUTED','OBSOLETE','DESTROYED'], confidence: ['CONFIRMED','PROBABLE','RUMOR','DISPUTED'] }} />
        <RecordEditor title="People & organizations" records={directoryEntities} setRecords={setDirectoryEntities} template={{ id: '', kind: 'Person', name: '', role: '', relationship: '', standing: 'PROBABLE', privacy: 'Shipboard', locationIds: [], jobIds: [], notes: '' } satisfies DirectoryEntity} choices={{ kind: ['Person','Organization','Ship','Faction'], standing: ['CONFIRMED','PROBABLE','RUMOR','DISPUTED'], privacy: ['Public','Shipboard','Sensitive'] }} />
        <RecordEditor title="Ship configuration history" records={shipConfigurations} setRecords={setShipConfigurations} template={{ id: '', version: '', date: currentIsoDate(), change: '', reason: '', shipyard: '', engineer: '', cost: 0, notes: '' } satisfies ShipConfigurationRecord} />
        <RecordEditor title="Medical facilities" records={medicalFacilities} setRecords={setMedicalFacilities} template={{ id: '', name: '', locationId: '', access: '', capabilities: [], travelNote: '', notes: '' } satisfies MedicalFacilityRecord} />
        <RecordEditor title="Security incidents" records={securityIncidents} setRecords={setSecurityIncidents} template={{ id: '', title: '', locationId: '', confidence: 'PROBABLE', permission: 'Shipboard', involved: [], outcome: '', notes: '' } satisfies SecurityIncidentRecord} choices={{ confidence: ['CONFIRMED','PROBABLE','RUMOR','DISPUTED'], permission: ['Public','Shipboard','Sensitive'] }} />
        <RecordEditor title="Supplies" records={storesRecords} setRecords={setStoresRecords} template={{ id: '', item: '', quantity: 0, unit: '', storage: '', desiredMinimum: 0, purchaseLocation: '', lastPrice: 0, expiration: '', notes: '' } satisfies StoresRecord} />
      </details>} /></fieldset>}
      <details className="betaConfiguration" open={new URLSearchParams(window.location.search).get('share') === 'ipad' ? true : undefined}>
        <summary>Configuration <small>Commands · cheats · sharing · local AI · backups · map · diagnostics · display</small></summary>
        <CommandReference />
        <CheatSettings worldId={worldId || 'unassigned-world'} hosted={isHostedTelemetry} readOnly={readOnly} balance={operatingBalance} addLedger={amount => { setBankEntries(current => [cheatCredit(amount), ...current]); appendLog('CHEATS', `Added ${amount.toLocaleString()} sandbox credits to the ShipOS ledger only.`) }} />
        {configuration}
        <details><summary>Map options & contact filters</summary>{mapControls}</details>
        <details><summary>Telemetry diagnostics & manual tools</summary>{renderTab('telemetry')}</details>
        <details><summary>Navigation, GPS & route planning</summary>{renderTab('navigation')}</details>
        {displayControls}
      </details>

      <aside className="shipOsStorageStatus" role="status" aria-live="polite" aria-atomic="true">
        <span>Storage</span>
        <strong>{stateSyncStatus}</strong>
      </aside>

      {personnelFileSelection && (openPersonnelCrewMember || openPersonnelPassenger) && (
        <div className="shipOsModalBackdrop" role="presentation" onMouseDown={closePersonnelFile}>
          <section
            ref={personnelFileModalRef}
            className="shipOsModal shipOsPersonnelFileModal"
            role="dialog"
            aria-modal="true"
            aria-label={`Editable ${personnelFileSelection.kind} file`}
            tabIndex={-1}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header>
              <span>{personnelFileSelection.kind === 'crew' ? 'Naval Personnel File' : 'Passenger Manifest File'}</span>
              <h2>{openPersonnelCrewMember?.name ?? openPersonnelPassenger?.name}</h2>
              <button type="button" aria-label="Close personnel file" onClick={closePersonnelFile}>Close</button>
            </header>
            {covenantRecordError && <p className="betaNotice" role="alert">Changes were not saved: {covenantRecordError}</p>}
            {openPersonnelCrewMember && renderCrewForm(
              crewEditDraft,
              setCrewEditDraft,
              saveCrewMember,
              'Personnel Record',
              openPersonnelCrewMember.serviceNumber || 'Unfiled',
              'Save personnel file',
              closePersonnelFile,
            )}
            {openPersonnelPassenger && renderPassengerForm(
              passengerEditDraft,
              setPassengerEditDraft,
              savePassengerFile,
              'Passenger Record',
              openPersonnelPassenger.manifestId,
              'Save passenger file',
              closePersonnelFile,
            )}
          </section>
        </div>
      )}

      {selectedContact && (
        <div className="shipOsModalBackdrop" role="presentation" onMouseDown={() => setSelectedContactId(null)}>
          <section ref={contactModalRef} className="shipOsModal" role="dialog" aria-modal="true" aria-label={`${selectedContactTitle} contact file`} tabIndex={-1} onMouseDown={(event) => event.stopPropagation()}>
            <header>
              <span>{selectedContact.kind}</span>
              <h2>{selectedContactTitle}</h2>
              <button type="button" aria-label={`Close ${selectedContactTitle} contact file`} onClick={() => setSelectedContactId(null)}>Close</button>
            </header>
            <dl className="shipOsDataList">
              <div><dt>Type</dt><dd>{contactKindLabel(selectedContact.kind)}</dd></div>
              <div><dt>Faction</dt><dd>{selectedFactionName || 'Unassigned / Unknown'}</dd></div>
              <div><dt>Status</dt><dd>{selectedContact.status}</dd></div>
              <div><dt>X</dt><dd>{formatCoord(selectedContact.x)}</dd></div>
              <div><dt>Y</dt><dd>{formatCoord(selectedContact.y)}</dd></div>
              <div><dt>Z</dt><dd>{formatCoord(selectedContact.z)}</dd></div>
              <div><dt>Relative</dt><dd>{(distanceMeters(currentPosition, selectedContact) / 1000).toFixed(1)} km</dd></div>
              <div><dt>Absolute Speed</dt><dd>{formatMetersPerSecondValue(selectedVelocityTelemetry?.absoluteSpeed)}</dd></div>
              <div><dt>Relative Speed</dt><dd>{formatMetersPerSecondValue(selectedVelocityTelemetry?.relativeSpeed)}</dd></div>
              <div><dt>Range Rate</dt><dd>{formatRangeRate(selectedVelocityTelemetry?.rangeRate)}</dd></div>
              <div><dt>Velocity Vector</dt><dd>{formatVelocityVector(selectedVelocityTelemetry?.vector ?? null)}</dd></div>
              {selectedDefenseEnvelope && <div><dt>Defense Envelope</dt><dd>{selectedDefenseEnvelope.label}</dd></div>}
              {selectedContact.kind === 'body' && selectedContact.radiusMeters && <div><dt>Radius</dt><dd>{formatKm(selectedContact.radiusMeters)}</dd></div>}
              {selectedContact.kind === 'body' && selectedContact.radiusMeters && <div><dt>Diameter</dt><dd>{formatKm(selectedContact.radiusMeters * 2)}</dd></div>}
              {selectedContact.kind === 'body' && selectedContact.generatorName && <div><dt>SE Generator</dt><dd>{selectedContact.generatorName}</dd></div>}
              {selectedContact.kind === 'body' && selectedContact.entityId && <div><dt>SE Entity ID</dt><dd>{selectedContact.entityId}</dd></div>}
              {selectedContact.kind === 'body' && selectedContact.storageName && <div><dt>Voxel Storage</dt><dd>{selectedContact.storageName}</dd></div>}
              {selectedContact.kind === 'body' && selectedContact.hasAtmosphere !== undefined && <div><dt>Atmosphere</dt><dd>{selectedContact.hasAtmosphere ? 'Present' : 'None'}</dd></div>}
              {selectedContact.kind === 'body' && selectedContact.surfaceGravity !== undefined && <div><dt>Surface Gravity</dt><dd>{selectedContact.surfaceGravity.toFixed(2)} g</dd></div>}
              {selectedContact.relationship && <div><dt>Relationship</dt><dd>{selectedContact.relationship}</dd></div>}
              {selectedContact.relationshipSource && <div><dt>IFF Basis</dt><dd>{selectedContact.relationshipSource}</dd></div>}
              {selectedContact.relationshipSource === 'block-ownership' && selectedContact.relationshipBlockCount !== undefined && <div><dt>IFF Blocks</dt><dd>{selectedContact.hostileBlockCount ?? 0} hostile / {selectedContact.ownedBlockCount ?? 0} owned / {selectedContact.friendlyBlockCount ?? 0} friendly / {selectedContact.neutralBlockCount ?? 0} neutral ({selectedContact.relationshipBlockCount} sampled)</dd></div>}
              {selectedContact.relationshipSource === 'owner-faction' && selectedContact.ownerCount !== undefined && <div><dt>IFF Owners</dt><dd>{selectedContact.ownerCount} major grid owner{selectedContact.ownerCount === 1 ? '' : 's'} evaluated</dd></div>}
              {selectedContact.contactSource && <div><dt>Source</dt><dd>{selectedContact.contactSource === 'planet-registry' ? 'Live in-game planet registry' : selectedContact.contactSource}</dd></div>}
              {selectedContact.antennaName && <div><dt>Antenna</dt><dd>{selectedContact.antennaName}</dd></div>}
              {selectedContactOriginalName && <div><dt>Original Name</dt><dd>{selectedContactOriginalName}</dd></div>}
              {selectedBodyCalibration && <div><dt>Chart Source</dt><dd>{calibrationSummaryForBody(selectedContact, planetaryChartOverrides)}</dd></div>}
              {selectedContact.kind === 'asteroid' && <div><dt>Map Label</dt><dd>{asteroidShortLabel(selectedContact)}</dd></div>}
              {selectedContact.rangeMeters !== undefined && <div><dt>Sensor Range</dt><dd>{formatKm(selectedContact.rangeMeters)}</dd></div>}
              <div><dt>GPS</dt><dd>GPS:{selectedContactTitle}:{Math.round(selectedContact.x)}:{Math.round(selectedContact.y)}:{Math.round(selectedContact.z)}:</dd></div>
            </dl>
            <section className="shipOsDesignationPanel shipOsContactAppearancePanel" aria-label={`${selectedContactTitle} map appearance`}>
              <header>
                <span>Map Appearance</span>
                <strong>{contactColorOverrides[selectedContact.id] ? 'Color override' : 'Automatic IFF color'}</strong>
              </header>
              <div className="shipOsContactAppearanceControls">
                <label>
                  <span>{fleetContactIds.has(selectedContact.id) ? 'Sphere / defense envelope color' : 'Marker, label & sphere color'}</span>
                  <input
                    type="color"
                    value={selectedContactColor}
                    aria-label={`${selectedContactTitle} map color`}
                    onChange={(event) => setContactColorOverrides((current) => ({ ...current, [selectedContact.id]: event.target.value }))}
                  />
                </label>
                <button
                  type="button"
                  disabled={!contactColorOverrides[selectedContact.id]}
                  onClick={() => setContactColorOverrides((current) => {
                    const next = { ...current }
                    delete next[selectedContact.id]
                    return next
                  })}
                >Use automatic color</button>
              </div>
              {selectedCanPinLabel && (
                <label className="shipOsMapLabelPin">
                  <input
                    type="checkbox"
                    checked={selectedLabelPinned}
                    onChange={(event) => setPinnedContactLabels((current) => ({ ...current, [selectedContact.id]: event.target.checked }))}
                  />
                  <span>Keep this non-player grid label visible when labels are toggled off</span>
                </label>
              )}
              <small>{fleetContactIds.has(selectedContact.id) && 'Fleet dots and map names stay purple. '}Color is a visual map override only. IFF filtering, threat alarms, and the game-reported relationship do not change.</small>
            </section>
            <section className="shipOsDesignationPanel" aria-label={`${selectedContactTitle} IFF designation`}>
              <header>
                <span>IFF Designation</span>
                <strong>{selectedManualDesignation ? contactDispositionLabel(selectedManualDesignation) : `Auto: ${contactDispositionLabel(selectedInferredIff)}`}</strong>
              </header>
              <div className="shipOsDesignationGrid">
                {contactDispositionOptions.map((option) => (
                  <button
                    type="button"
                    key={option.id}
                    className={`shipOsDesignationButton disposition-${option.id}${selectedDesignation === option.id ? ' active' : ''}`}
                    aria-pressed={selectedDesignation === option.id}
                    disabled={!selectedCanBeDesignated}
                    onClick={() => setSelectedContactDesignation(option.id)}
                  >
                    <span>{option.label}</span>
                    <small>{option.note}</small>
                  </button>
                ))}
              </div>
              <small>{selectedCanBeDesignated ? 'Owned grids receive 4 km / 8 km defense envelopes (green by default). Neutral contacts receive a 4 km traffic envelope (white by default). Color overrides also tint these spheres and range rings. Hostile contacts and asteroids use markers only; asteroid proximity still drives the 2 km caution alarm.' : 'Ownship and planetary body disposition is locked by the system chart.'}</small>
            </section>
            <section className="shipOsDesignationPanel shipOsFactionPanel" aria-label={`${selectedContactTitle} faction assignment`}>
              <header>
                <span>Faction Assignment</span>
                <strong>{selectedManualFaction ? selectedManualFaction : selectedFactionName ? `Auto: ${selectedFactionName}` : 'Unassigned'}</strong>
              </header>
              <label>
                <span>Faction</span>
                <input
                  value={modalDraft.factionName}
                  disabled={!selectedCanAssignFaction}
                  list="shipOsFactionOptions"
                  onChange={(event) => setModalDraft((current) => ({ ...current, factionName: event.target.value }))}
                  placeholder="Type or select a faction"
                />
              </label>
              <datalist id="shipOsFactionOptions">
                {contactFactionOptions.filter((option) => option.id !== unassignedFactionFilterId).map((option) => (
                  <option key={option.id} value={option.label} />
                ))}
              </datalist>
              <div className="shipOsFactionQuickGrid">
                {contactFactionOptions.filter((option) => option.id !== unassignedFactionFilterId).slice(0, 9).map((option) => (
                  <button
                    type="button"
                    key={option.id}
                    className={selectedFactionName === option.label ? 'active' : ''}
                    aria-pressed={selectedFactionName === option.label}
                    disabled={!selectedCanAssignFaction}
                    onClick={() => setSelectedContactFaction(option.label)}
                  >
                    <span>{option.label}</span>
                    <small>{option.source}</small>
                  </button>
                ))}
                <button type="button" disabled={!selectedCanAssignFaction} onClick={() => setSelectedContactFaction('')}>
                  <span>Auto / Clear</span>
                  <small>Use telemetry or inference</small>
                </button>
              </div>
              <small>{selectedCanAssignFaction ? 'Typing a new faction and saving creates a backstage Faction record for future contact assignments.' : 'Ownship faction is fixed to Local player.'}</small>
            </section>
            <label><span>Name</span><input value={modalDraft.name} disabled={!selectedCanEditRecord} onChange={(event) => setModalDraft((current) => ({ ...current, name: event.target.value }))} /></label>
            <label><span>Classification</span><input value={modalDraft.className} disabled={!selectedCanEditRecord} onChange={(event) => setModalDraft((current) => ({ ...current, className: event.target.value }))} /></label>
            <label><span>Information</span><textarea value={modalDraft.notes} onChange={(event) => setModalDraft((current) => ({ ...current, notes: event.target.value }))} /></label>
            <section className="shipOsContactImageSection" aria-label={`${selectedContactTitle} attached imagery`}>
              <header>
                <span>Attached Imagery</span>
                <strong>{selectedContactImages.length} files</strong>
              </header>
              <label><span>Attach Screenshot</span><input type="file" accept="image/*" multiple onClick={(event) => { event.currentTarget.value = '' }} onChange={attachImagesToSelectedContact} /></label>
              {imageryError && <small className="shipOsTelemetryError">{imageryError}</small>}
              <div className="shipOsImageGrid shipOsModalImageGrid">
                {selectedContactImages.map((image) => (
                  <article key={image.id}>
                    <img src={image.dataUrl} alt={image.caption || `${selectedContactTitle} screenshot`} />
                    <span>{new Date(image.createdAt).toLocaleString()} | {image.width} x {image.height} | {formatByteSize(image.byteSize)}</span>
                    <label><span>Caption</span><input value={image.caption} onChange={(event) => updateContactImageCaption(image.id, event.target.value)} /></label>
                    <div className="shipOsActionRow">
                      <a href={image.dataUrl} download={image.fileName || `${selectedContactTitle}.jpg`}>Download image</a>
                      <button type="button" onClick={() => deleteContactImage(image.id)}>Delete image</button>
                    </div>
                  </article>
                ))}
                {!selectedContactImages.length && (
                  <article className="shipOsEmptyState">
                    <strong>No archived imagery</strong>
                    <span>{selectedContactTitle}</span>
                  </article>
                )}
              </div>
            </section>
            <div className="shipOsModalActions">
              {isFleetExperience && fleetContactIds.has(selectedContact.id) && selectedContact.id !== focusedGrid?.id && <button type="button" onClick={() => refocusTelemetry(selectedContact.id)}>Focus this vessel</button>}
              {selectedContact.id !== currentShipContactId && <button type="button" disabled={readOnly || (isFleetExperience ? !focusedGrid || selectedContact.id === focusedGrid.id : !sharedNavigation.ready)} onClick={() => void setNavigationDestination(selectedContact)}>{isFleetExperience ? `Plot course for ${focusedFleetName || 'selected vessel'}` : 'Project flight path'}</button>}
              {isFleetExperience && fleetContactIds.has(selectedContact.id) && !isHostedTelemetry && <button type="button" onClick={() => { signalFleetVessel(selectedContact.id); setSelectedContactId(null) }}>Signal vessel / AI</button>}
              {selectedContact.id !== currentShipContactId && hailableContact(selectedContact) && <button type="button" onClick={() => prepareHailDraft(selectedContact)}>Prepare hail</button>}
              {selectedContact.id !== currentShipContactId && <button type="button" onClick={updateCurrentFromContact}>Use as manual map origin</button>}
              <button type="button" onClick={saveContactModal}>Save file</button>
              {selectedIsCustom && <button type="button" onClick={deleteSelectedContact}>Delete contact</button>}
            </div>
          </section>
        </div>
      )}
    </main>
  )
}

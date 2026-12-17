import type { CrewMember, JobRecord } from './ShipOSPage'

export type MissionOpportunity = {
  id: string
  title: string
  reason: string
  evidence: string
  benefit: string
  action: 'mission' | 'review' | 'hire' | 'ship' | 'telemetry'
  targetId?: string
  destination?: string
  criteria?: string
}

export function isHiredCrew(member: Pick<CrewMember, 'employment' | 'clearance'>) {
  // Preserve existing rosters; new profiles are explicitly available until hired.
  return member.employment ? member.employment === 'hired' : !['Applicant', 'Candidate'].includes(member.clearance)
}

export function hireContact(member: CrewMember, now = Date.now()): CrewMember {
  if (isHiredCrew(member)) return member
  return { ...member, employment: 'hired', hiredAt: now, clearance: 'Crew', contractStatus: 'Hired', status: 'Hired · NPC not yet requested' }
}

export function buildMissionOpportunities(input: {
  now?: number
  stamp?: string
  position: { x: number; y: number; z: number }
  contacts: { id: string; name: string; kind: string; x: number; y: number; z: number; relationship?: string }[]
  jobs: JobRecord[]
  crew: CrewMember[]
  alerts: { level: string; label: string; detail: string }[]
  supplies: { id: string; item: string; quantity: number; desiredMinimum: number; unit: string }[]
}): MissionOpportunity[] {
  const now = input.now ?? Date.now()
  const age = now - Date.parse(input.stamp || '')
  const fresh = Number.isFinite(age) && age >= -5000 && age < 30000
  const opportunities: MissionOpportunity[] = []
  if (!fresh) opportunities.push({ id: 'telemetry', title: 'Restore the live game connection', reason: 'Fresh readings are needed before acting on ship conditions or nearby destinations.', evidence: input.stamp ? `Last packet: ${input.stamp}` : 'No game packet received', benefit: 'Make decisions from current information.', action: 'telemetry' })
  if (fresh) input.alerts.slice(0, 2).forEach(alert => opportunities.push({ id: `alert-${alert.label}`, title: alert.label, reason: alert.detail, evidence: `${alert.level} telemetry alert`, benefit: 'Resolve the ship condition before committing to a voyage.', action: 'ship' }))
  input.jobs.filter(job => !['Complete', 'On Hold'].includes(job.status)).slice(0, 3).forEach(job => opportunities.push({
    id: `job-${job.id}`, title: `Continue: ${job.title}`, reason: job.motivation || job.notes || 'An open mission is awaiting your next action.',
    evidence: `${job.status}${job.due ? ` · due ${job.due}` : ''}`, benefit: job.payout > 0 ? `${job.payout.toLocaleString()} cr recorded payout (ShipOS ledger)` : job.successCriteria || 'Complete the recorded objective.', action: 'review', targetId: job.id,
  }))
  input.supplies.filter(item => item.quantity < item.desiredMinimum).slice(0, 2).forEach(item => opportunities.push({
    id: `supply-${item.id}`, title: `Replenish ${item.item}`, reason: `${item.quantity} ${item.unit} recorded; minimum ${item.desiredMinimum}.`, evidence: 'Your supply records—not live inventory', benefit: 'Restore the reserve you set for the ship.', action: 'mission', criteria: `Record at least ${item.desiredMinimum} ${item.unit} of ${item.item} after resupply.`,
  }))
  const neededRoles = new Set(input.crew.filter(isHiredCrew).map(member => member.npcRole || 'CREW'))
  input.crew.filter(member => !isHiredCrew(member)).sort((a, b) => Number(neededRoles.has(a.npcRole || 'CREW')) - Number(neededRoles.has(b.npcRole || 'CREW'))).slice(0, 2).forEach(member => opportunities.push({
    id: `hire-${member.id}`, title: `Consider hiring ${member.name}`, reason: `${member.role}${member.credentials?.length ? ` · ${member.credentials.join(', ')}` : ''}`, evidence: 'Available contact profile', benefit: `${member.npcRole || 'CREW'} helper role · ${(member.rateMonthly || 0).toLocaleString()} cr/month recorded wage. Actual work depends on AiEnabled.`, action: 'hire', targetId: member.id,
  }))
  if (fresh) input.contacts.filter(contact => ['asteroid', 'station', 'body', 'gps'].includes(contact.kind) && !/hostile|enemy/i.test(contact.relationship || ''))
    .map(contact => ({ contact, range: Math.hypot(contact.x - input.position.x, contact.y - input.position.y, contact.z - input.position.z) }))
    .filter(({ range }) => Number.isFinite(range)).sort((a, b) => a.range - b.range).slice(0, 3)
    .forEach(({ contact, range }) => opportunities.push({ id: `survey-${contact.id}`, title: `${contact.kind === 'asteroid' ? 'Survey' : 'Reconnoiter'} ${contact.name}`, reason: `A known ${contact.kind} is ${(range / 1000).toFixed(1)} km from the latest position.`, evidence: 'Known map contact; services, ores, and safety are unverified', benefit: contact.kind === 'asteroid' ? 'Find out whether this location can supply future builds.' : 'Establish a useful destination and record what is actually there.', action: 'mission', targetId: contact.id, destination: contact.name, criteria: 'Reach a safe observation distance, inspect the location, and record findings. Do not assume it is safe to dock or land.' }))
  return opportunities.filter(item => !input.jobs.some(job => job.sourceOpportunityId === item.id)).slice(0, 9)
}

export function missionFromOpportunity(item: MissionOpportunity, now = Date.now()): JobRecord {
  return { id: `mission-${crypto.randomUUID()}`, title: item.title, client: 'Self-directed', route: '', destination: item.destination || '', destinationContactId: item.targetId, status: 'Prospect', payout: 0, departure: '', due: '', notes: item.evidence, motivation: item.reason, successCriteria: item.criteria || item.benefit, sourceOpportunityId: item.id, createdAt: now }
}

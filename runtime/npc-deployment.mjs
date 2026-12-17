import { createHash } from 'node:crypto'

// A deployment plan is read-only. Only the durable crew queue can issue commands.
export function npcProfile(member) {
  if (!member || (member.employment ? member.employment !== 'hired' : ['Applicant', 'Candidate'].includes(member.clearance))) throw Error('Save this contact and hire them before requesting an NPC.')
  const profile = { id: member.id, name: String(member.name || '').trim(), role: member.npcRole || 'CREW', model: member.npcModel || 'Default_Astronaut', color: member.suitColor || '#75d69d' }
  if (!/^[a-zA-Z0-9_-]{8,100}$/.test(profile.id || '') || !profile.name || profile.name.length > 80 || /[\x00-\x1f\x7f]/.test(profile.name) || !['CREW', 'REPAIR', 'COMBAT', 'SCAVENGER'].includes(profile.role) || !['Default_Astronaut', 'Default_Astronaut_Female'].includes(profile.model) || !/^#[a-fA-F0-9]{6}$/.test(profile.color)) throw Error('Check the contact name, helper role, model, and suit color.')
  return profile
}

export function buildNpcDeploymentPlan(current, crewId, readiness, previous, pending) {
  const member = current.state['shipos-crew-roster']?.find(item => item.id === crewId)
  let profile = null
  const blockers = []
  try { profile = npcProfile(member) } catch (error) { blockers.push(error.message) }
  if (!readiness.available) blockers.push(readiness.reason)
  if (previous && previous.status !== 'failed') blockers.push(previous.status === 'confirmed' ? 'A creation receipt already exists. It does not prove this NPC is still alive; automatic respawn is disabled.' : previous.status === 'unconfirmed' ? 'The previous spawn may have executed. Check in game; duplicate spawning is blocked.' : 'This crew member already has a pending deployment.')
  else if (pending) blockers.push('Finish or cancel the pending game action first.')
  const quarters = current.state['shipos-quarters']
  const assignment = quarters?.assignments?.find(item => item.worldId === current.worldId && item.owner?.kind === 'crew' && item.owner.id === crewId)
  const section = assignment && quarters.sections?.find(item => item.worldId === current.worldId && item.shipId === assignment.shipId && item.id === assignment.sectionId)
  const berth = assignment ? { bedId: assignment.bed.id, shipId: assignment.shipId, label: assignment.label || assignment.bed.name, sectionId: assignment.sectionId || null, sectionLabel: section?.label || 'Unassigned', designation: assignment.designation || null } : null
  const warnings = ['The NPC appears near the approving player, not at the assigned bed. Stand on foot on a safe stationary deck or ground.', 'Berths, wages, portraits and qualifications are planning records, not NPC orders or abilities.']
  if (!berth) warnings.push('No berth assigned. You can assign one in Quarters; this does not prevent deployment.')
  if (berth?.designation === 'medical') warnings.push('This crew member has a Medical berth. It does not provide NPC treatment or bed interaction.')
  // Stable across telemetry ticks; changes to the reviewed profile, berth, world,
  // game session or bridge invalidate the review before a new command is queued.
  const fingerprint = createHash('sha256').update(JSON.stringify({ worldId: current.worldId, sessionId: current.packet?.sessionId || null, deviceId: current.deviceId || null, profile, berth })).digest('hex')
  return { version: 1, worldId: current.worldId, crewId, profile, berth, fingerprint, canRequest: blockers.length === 0, readiness, blockers, warnings, previous: previous || null }
}

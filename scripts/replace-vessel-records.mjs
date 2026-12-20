// Explicit maintenance command. Preview first; --apply requires a backup directory.
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { planVesselReplacement } from '../runtime/vessel-replacement.mjs'

const { values } = parseArgs({ options: { source: { type: 'string' }, target: { type: 'string' }, world: { type: 'string' }, apply: { type: 'boolean', default: false }, 'backup-dir': { type: 'string' } } })
if (!values.source || !values.target || !values.world || (values.apply && !values['backup-dir'])) throw Error('Use --source <ship-id> --target <ship-id> --world <world-id>; to save add --apply --backup-dir <directory>.')
const origin = 'http://127.0.0.1:5174'
const session = await fetch(origin + '/api/session')
if (!session.ok) throw Error('Local admin session unavailable.')
const cookie = session.headers.get('set-cookie')?.split(';')[0]
if (!cookie || (await session.json()).role !== 'admin') throw Error('This maintenance command requires the local owner session.')
const headers = { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json', 'X-ShipOS-Client': 'local-beta' }
async function api(route, options = {}) {
  const response = await fetch(origin + route, { ...options, headers })
  const value = await response.json()
  if (!response.ok) throw Error(value.error || `HTTP ${response.status}`)
  return value
}
const before = await api('/api/state')
if (before.worldId !== values.world) throw Error('The active world differs from the requested world.')
const { scans } = await api('/api/quarters/beds?worldId=' + encodeURIComponent(before.worldId))
let planned = planVesselReplacement({ worldId: before.worldId, state: before.state, scans, sourceShipId: values.source, targetShipId: values.target })
console.log(JSON.stringify({ mode: values.apply ? 'apply' : 'preview', revision: before.revision, ...planned.receipt }, null, 2))
if (values.apply) {
  const directory = path.resolve(values['backup-dir'])
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const stamp = new Date().toISOString().replaceAll(':', '-')
  const backupPath = path.join(directory, `vessel-replacement-${stamp}.json`)
  await writeFile(backupPath, JSON.stringify({ format: 'shipos-local-backup-v1', ...before, replacementReceipt: planned.receipt, scans }, null, 2), { flag: 'wx', mode: 0o600 })
  const refreshed = await api('/api/quarters/beds?worldId=' + encodeURIComponent(before.worldId))
  const checked = planVesselReplacement({ worldId: before.worldId, state: before.state, scans: refreshed.scans, sourceShipId: values.source, targetShipId: values.target })
  if (JSON.stringify(checked.receipt.beds) !== JSON.stringify(planned.receipt.beds)) throw Error('The observed bed catalog changed during review. No records were saved; preview again.')
  planned = checked
  const saved = await api('/api/state', { method: 'PUT', body: JSON.stringify({ worldId: before.worldId, expectedRevision: before.revision, state: planned.state }) })
  console.log(JSON.stringify({ savedRevision: saved.revision, backupPath }))
}

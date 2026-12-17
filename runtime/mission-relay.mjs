import { createHash, randomBytes } from 'node:crypto'
import { readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { missionRecords, applyMissionRecords, mergeMissionRecords } from './mission-sync.mjs'
import { validNavigationWorld } from './navigation.mjs'

const fail = (status, message) => Object.assign(new Error(message), { status })
const equal = isDeepStrictEqual
const clone = value => structuredClone(value)
const relayUrl = 'https://shipos.echoboardhq.com/api/relay/state'

/** Private, opt-in, world-bound replication. This service never issues game commands.
 * The durable journal distinguishes an unacknowledged upload from local catch-up.
 * In particular, a lost HTTP reply is NOT permission to overwrite a newer remote
 * revision or to pretend a snapshot was already applied to the local database.
 */
export function createMissionRelay({ getSetting, setSetting, readLocal, writeLocal, relaySettings, fetch: relayFetch, validateState, dataDir }) {
  let generation = 0, closed = false, busy = false, nextPoll = 0
  let lastSuccessAt = null, error = '', conflict = false, remoteRevision = null
  const controllers = new Set()
  const config = () => {
    const saved = getSetting('missionSync', {})
    return { enabled: saved.enabled === true, worldId: validNavigationWorld(saved.worldId) ? saved.worldId : null }
  }
  const invalidate = () => {
    generation++
    for (const controller of controllers) controller.abort()
    nextPoll = 0; lastSuccessAt = null; error = ''; conflict = false; remoteRevision = null
  }
  const context = () => {
    if (closed) throw fail(409, 'Mission synchronization has stopped.')
    const settings = config(), local = readLocal(), relay = relaySettings()
    if (!settings.enabled) throw fail(409, 'Private mission synchronization is paused.')
    if (!settings.worldId || local.worldId !== settings.worldId) throw fail(409, 'Private mission synchronization is bound to a different world. Select its world before synchronizing.')
    if (!relay.enabled) throw fail(409, 'Enable the Echoboard relay before synchronizing private mission records.')
    const tokenHash = createHash('sha256').update(relay.token).digest('hex')
    return { worldId: settings.worldId, token: relay.token, generation, journalKey: `missionSyncJournal:${settings.worldId}:${tokenHash}` }
  }
  const current = ctx => {
    if (closed || ctx.generation !== generation) return false
    const settings = config(), relay = relaySettings()
    return settings.enabled && settings.worldId === ctx.worldId && readLocal().worldId === ctx.worldId && relay.enabled && relay.token === ctx.token
  }
  const guard = ctx => { if (!current(ctx)) throw fail(409, 'The world or synchronization configuration changed. No local records were replaced.') }
  const status = () => {
    const settings = config(), local = closed ? null : readLocal()
    const active = settings.enabled && settings.worldId === local?.worldId && relaySettings().enabled
    return {
      ...settings,
      connected: Boolean(active && !error && lastSuccessAt && Date.now() - Date.parse(lastSuccessAt) < 15000),
      lastSuccessAt, error: settings.enabled && !active ? (settings.worldId !== local?.worldId ? 'Synchronization paused: the active world differs from the bound world.' : 'Synchronization paused: enable the Echoboard relay.') : error,
      conflict, localRevision: settings.worldId === local?.worldId ? local.revision : null, remoteRevision,
    }
  }
  const validateRemote = (value, ctx) => {
    if (!value || value.worldId !== ctx.worldId || !Number.isSafeInteger(value.revision) || value.revision < 0 || typeof value.name !== 'string' || typeof value.updatedAt !== 'string' || !Number.isFinite(Date.parse(value.updatedAt))) throw fail(503, 'Invalid private mission relay response.')
    validateState(value.state)
    if (!equal(missionRecords(value.state), value.state)) throw fail(503, 'Private mission relay returned unsupported records.')
    return value
  }
  const exchange = async (ctx, body) => {
    guard(ctx)
    const controller = new AbortController()
    controllers.add(controller)
    try {
      const response = await relayFetch(relayUrl, {
        method: 'POST', redirect: 'error', headers: { Authorization: `Bearer ${ctx.token}`, 'Content-Type': 'application/json', 'X-ShipOS-Relay': 'mission-state-v1' },
        body: JSON.stringify(body), signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
      })
      const value = await response.json().catch(() => ({}))
      guard(ctx)
      if (!response.ok) throw fail(response.status === 409 ? 409 : 503, typeof value.error === 'string' ? value.error : 'Private mission synchronization is unavailable.')
      return validateRemote(value, ctx)
    } catch (cause) {
      if (cause.status) throw cause
      throw fail(503, 'Private mission synchronization is unreachable. Local edits remain saved and will retry when connected.')
    } finally { controllers.delete(controller) }
  }
  const snapshot = (side, value, reason) => {
    const filename = `mission-${Date.now()}-${randomBytes(4).toString('hex')}-${reason}-${side}.json`
    const directory = path.join(dataDir, 'backups')
    writeFileSync(path.join(directory, filename), JSON.stringify({ format: 'shipos-mission-backup-v1', side, ...value }, null, 2), { mode: 0o600 })
    // Only rotate this component's automatic recovery snapshots. Manual local
    // backups, restore/reset backups and downloaded files are not candidates.
    // Always keep this exact new snapshot, even within a same-millisecond burst.
    const old = readdirSync(directory).filter(name => name !== filename && /^mission-\d+-[a-f0-9]{8}-(?:before-pull|resolve)-(?:local|hosted)\.json$/.test(name)).sort().slice(0, -59)
    for (const name of old) unlinkSync(path.join(directory, name))
    return filename
  }
  const journal = ctx => getSetting(ctx.journalKey, {})
  const saveJournal = (ctx, value) => { guard(ctx); setSetting(ctx.journalKey, value) }
  const setConflict = message => { conflict = true; throw fail(409, message) }
  const applyCatchup = (ctx, saved) => {
    if (!saved.catchup) return saved
    guard(ctx)
    const local = readLocal(), records = missionRecords(local.state)
    const merged = mergeMissionRecords(saved.catchup.localBefore, records, saved.catchup.remoteAfter)
    if (merged.conflicts.length) setConflict('Local records changed while synchronizing. Both copies are preserved; review the conflict and choose which copy to keep.')
    if (!equal(records, merged.state)) {
      const full = applyMissionRecords(local.state, merged.state)
      validateState(full)
      snapshot('local', local, 'before-pull')
      writeLocal({ worldId: ctx.worldId, expectedRevision: local.revision, state: full })
    }
    const next = { common: saved.catchup.remoteAfter }
    saveJournal(ctx, next)
    return next
  }
  const acknowledge = (ctx, saved, localBefore, remoteAfter) => {
    const next = { ...saved, pending: undefined, catchup: { localBefore, remoteAfter } }
    saveJournal(ctx, next)
    return applyCatchup(ctx, next)
  }
  const push = async (ctx, saved, localBefore, remote, target) => {
    // Journal before sending: a process restart or lost reply must not turn this
    // into a blind retry against an unrelated hosted revision.
    const next = { ...saved, pending: { expectedRevision: remote.revision, remoteBefore: remote.state, localBefore, after: target } }
    saveJournal(ctx, next)
    let response
    try { response = await exchange(ctx, { worldId: ctx.worldId, expectedRevision: remote.revision, state: target }) }
    catch (cause) {
      // An explicit CAS rejection proves this attempt did not write. It is safe
      // to rebase on the next poll; an unreachable/lost response is ambiguous.
      if (cause.status === 409 && current(ctx)) saveJournal(ctx, saved)
      throw cause
    }
    if (response.revision <= remote.revision || !equal(response.state, target)) throw fail(503, 'The relay did not acknowledge the proposed mission records. Both copies are preserved.')
    remoteRevision = response.revision
    return acknowledge(ctx, next, localBefore, target)
  }
  const synchronize = async ctx => {
    const remote = await exchange(ctx, { worldId: ctx.worldId })
    remoteRevision = remote.revision
    let saved = journal(ctx)
    if (saved.pending) {
      if (equal(remote.state, saved.pending.after)) saved = acknowledge(ctx, saved, saved.pending.localBefore, saved.pending.after)
      else if (remote.revision === saved.pending.expectedRevision && equal(remote.state, saved.pending.remoteBefore)) {
        saved = { ...saved, pending: undefined }
        saveJournal(ctx, saved)
      } else setConflict('A previous upload was interrupted and the hosted copy changed. Both copies are preserved; review and resolve the synchronization conflict.')
    }
    saved = applyCatchup(ctx, saved)
    const local = readLocal(), records = missionRecords(local.state)
    let target
    if (saved.common === undefined) {
      if (equal(records, remote.state)) target = records
      else if (!Object.keys(remote.state).length) target = records
      else if (!Object.keys(records).length) target = remote.state
      else setConflict('Both copies already contain different mission records. Download backups and choose the local or hosted copy to begin synchronization.')
    } else {
      const merged = mergeMissionRecords(saved.common, records, remote.state)
      if (merged.conflicts.length) setConflict('The same mission records changed on both copies. Neither copy was overwritten; download backups and choose which copy to keep.')
      target = merged.state
    }
    validateState(target)
    if (!equal(target, remote.state)) await push(ctx, saved, records, remote, target)
    else if (!equal(records, target) || !equal(saved.common, target)) acknowledge(ctx, saved, records, target)
    guard(ctx)
    lastSuccessAt = new Date().toISOString(); error = ''; conflict = false
  }
  const poll = async ({ force = false } = {}) => {
    if (closed || busy || !config().enabled || (!force && Date.now() < nextPoll)) return status()
    let ctx
    try { ctx = context() } catch (cause) { error = cause.message; return status() }
    busy = true; nextPoll = Date.now() + 2500
    try { await synchronize(ctx) } catch (cause) { if (current(ctx)) error = cause.message }
    finally { busy = false }
    return closed ? null : status()
  }
  const configure = async body => {
    if (body?.resolve !== undefined) return resolve(body)
    if (typeof body?.enabled !== 'boolean') throw fail(400, 'Choose whether to enable private mission synchronization.')
    if (body.enabled) {
      if (!validNavigationWorld(body.worldId) || body.worldId !== readLocal().worldId) throw fail(409, 'Choose the active world with a stable game identity.')
      if (!relaySettings().enabled) throw fail(409, 'Configure the Echoboard relay before enabling private mission synchronization.')
    }
    invalidate()
    setSetting('missionSync', { enabled: body.enabled, worldId: body.enabled ? body.worldId : config().worldId })
    if (body.enabled) await poll({ force: true })
    if (closed) throw fail(409, 'Mission synchronization has stopped.')
    return status()
  }
  const resolve = async body => {
    if (!['local', 'hosted'].includes(body.resolve) || !Number.isSafeInteger(body.localRevision) || !Number.isSafeInteger(body.remoteRevision)) throw fail(400, 'Choose a copy and include both current revision numbers.')
    if (busy) throw fail(409, 'A synchronization check is still running. Refresh its status before resolving the conflict.')
    const ctx = context()
    if (body.worldId !== ctx.worldId) throw fail(409, 'The synchronization world changed. Refresh before resolving.')
    busy = true
    try {
      const remote = await exchange(ctx, { worldId: ctx.worldId })
      remoteRevision = remote.revision
      const local = readLocal()
      if (body.localRevision !== local.revision || body.remoteRevision !== remote.revision) throw fail(409, 'One of the copies changed. Refresh, review the newest backups, and confirm again.')
      snapshot('local', local, 'resolve')
      snapshot('hosted', remote, 'resolve')
      const records = missionRecords(local.state)
      if (body.resolve === 'local' && !equal(records, remote.state)) await push(ctx, {}, records, remote, records)
      else acknowledge(ctx, {}, records, remote.state)
      guard(ctx)
      conflict = false; error = ''; lastSuccessAt = new Date().toISOString(); nextPoll = 0
      return status()
    } catch (cause) { if (current(ctx)) error = cause.message; throw cause }
    finally { busy = false }
  }
  const backup = async side => {
    if (!['local', 'hosted'].includes(side)) throw fail(400, 'Choose the local or hosted backup.')
    const settings = config(), local = readLocal()
    if (!settings.worldId || settings.worldId !== local.worldId) throw fail(409, 'Select the synchronized world before downloading its backup.')
    const value = side === 'local' ? local : await exchange(context(), { worldId: settings.worldId })
    return { format: 'shipos-mission-backup-v1', side, ...value }
  }
  const close = () => { closed = true; invalidate() }
  return { status, configure, poll, backup, invalidate, close }
}

import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createMissionRelay } from '../runtime/mission-relay.mjs'
import { createShipOsServer, validateState } from '../runtime/server.mjs'

const worldId = 'mission-world-01'
const token = `shipos_relay_${'a'.repeat(43)}`
const mission = title => ({ 'shipos-mission': { title, goal: '', startedAt: '' } })
const notes = text => ({ 'shipos-contact-notes': { dock: text } })
const clone = value => JSON.parse(JSON.stringify(value))
const response = (value, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => clone(value) })
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done }); return { promise, resolve } }

async function fixture(t, { localState = {}, remoteState = {}, enabled = true } = {}) {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'shipos-mission-sync-'))
  await mkdir(path.join(dataDir, 'backups'))
  const settings = new Map()
  let settingsWrites = 0
  let local = { worldId, name: 'Test voyage', state: clone(localState), revision: 0, updatedAt: new Date().toISOString() }
  let remote = { worldId, name: 'Test voyage', state: clone(remoteState), revision: 0, updatedAt: new Date().toISOString() }
  let relay = { enabled, token }, hook = null, offline = false, helper
  const calls = []
  const editLocal = state => { local = { ...local, state: clone(state), revision: local.revision + 1, updatedAt: new Date().toISOString() } }
  const editRemote = state => { remote = { ...remote, state: clone(state), revision: remote.revision + 1, updatedAt: new Date().toISOString() } }
  const options = {
    dataDir, validateState,
    getSetting: (key, fallback) => settings.has(key) ? clone(settings.get(key)) : fallback,
    setSetting: (key, value) => { settingsWrites++; settings.set(key, clone(value)) },
    readLocal: () => clone(local), relaySettings: () => clone(relay),
    writeLocal: body => {
      assert.equal(body.worldId, local.worldId)
      assert.equal(body.expectedRevision, local.revision)
      editLocal(body.state)
      return clone(local)
    },
    fetch: async (url, options) => {
      assert.equal(url, 'https://shipos.echoboardhq.com/api/relay/state')
      assert.equal(options.headers['X-ShipOS-Relay'], 'mission-state-v1')
      assert.equal(options.headers.Authorization, `Bearer ${relay.token}`)
      assert.equal(options.redirect, 'error')
      const body = JSON.parse(options.body)
      calls.push(body)
      if (offline) throw Error('offline')
      const override = await hook?.(body, 'before')
      if (override) return override
      if (body.state !== undefined) {
        if (body.expectedRevision !== remote.revision) return response({ error: 'Hosted revision changed.' }, 409)
        editRemote(body.state)
        await hook?.(body, 'after')
      }
      return response(remote)
    },
  }
  helper = createMissionRelay(options)
  t.after(async () => { helper.close(); await rm(dataDir, { recursive: true, force: true }) })
  return {
    get helper() { return helper }, get local() { return clone(local) }, get remote() { return clone(remote) },
    get settingsWrites() { return settingsWrites },
    calls, settings, dataDir, editLocal, editRemote,
    setOffline: value => { offline = value }, setHook: value => { hook = value },
    setRelay: value => { relay = value; helper.invalidate() },
    switchWorld: value => { helper.invalidate(); local = { ...local, worldId: value } },
    restart: () => { helper.close(); helper = createMissionRelay(options) },
    enable: () => helper.configure({ enabled: true, worldId }),
    poll: () => helper.poll({ force: true }),
  }
}

test('private replication is opt-in, stable-world bound, and requires the existing relay', async t => {
  const f = await fixture(t, { localState: mission('Local'), enabled: false })
  await f.poll()
  assert.equal(f.calls.length, 0)
  assert.equal(f.helper.status().enabled, false)
  await assert.rejects(f.enable(), /relay/)
  f.setRelay({ enabled: true, token })
  await assert.rejects(f.helper.configure({ enabled: true, worldId: 'unassigned-world' }), /stable/)
  await assert.rejects(f.helper.configure({ enabled: true, worldId: 'different-world' }), /active world/)
  await f.enable()
  assert.deepEqual(f.remote.state, mission('Local'))
  assert.equal(f.helper.status().connected, true)
  assert.doesNotMatch(JSON.stringify(f.helper.status()), /shipos_relay_|Local|Test voyage/)
})

test('first pairing seeds empty hosted records but never uploads local browser preferences', async t => {
  const f = await fixture(t, { localState: { ...mission('Local'), 'shipos-alarm-audio-muted': true, 'shipos-current-position': { x: 1, y: 2, z: 3 } } })
  await f.enable()
  assert.deepEqual(f.remote.state, mission('Local'))
  assert.equal(f.local.state['shipos-alarm-audio-muted'], true)
  assert.equal(f.calls.filter(call => call.state).length, 1)
  const writesBeforeIdlePoll = f.settingsWrites
  await f.poll()
  assert.equal(f.calls.filter(call => call.state).length, 1)
  assert.equal(f.settingsWrites, writesBeforeIdlePoll, 'unchanged records do not rewrite the large durable journal every poll')
})

test('first pairing pulls an existing hosted operation, keeps local-only fields, and saves a recovery snapshot', async t => {
  const f = await fixture(t, { localState: { 'shipos-alarm-audio-muted': true }, remoteState: mission('Hosted vessel') })
  await f.enable()
  assert.deepEqual(f.local.state, { ...mission('Hosted vessel'), 'shipos-alarm-audio-muted': true })
  assert.equal(f.calls.filter(call => call.state).length, 0)
  const files = await readdir(path.join(f.dataDir, 'backups'))
  assert.equal(files.length, 1)
  assert.deepEqual(JSON.parse(await readFile(path.join(f.dataDir, 'backups', files[0]), 'utf8')).state, { 'shipos-alarm-audio-muted': true })
})

test('different nonempty initial copies require an explicit choice and fresh matching revisions', async t => {
  const f = await fixture(t, { localState: mission('Local'), remoteState: mission('Hosted') })
  await f.enable()
  assert.equal(f.helper.status().conflict, true)
  assert.deepEqual(f.local.state, mission('Local'))
  assert.deepEqual(f.remote.state, mission('Hosted'))
  f.editRemote(mission('Hosted newer'))
  await assert.rejects(f.helper.configure({ resolve: 'local', worldId, localRevision: 0, remoteRevision: 0 }), /copies changed/)
  assert.equal(f.calls.filter(call => call.state).length, 0)
  await f.helper.configure({ resolve: 'local', worldId, localRevision: 0, remoteRevision: 1 })
  assert.deepEqual(f.remote.state, mission('Local'))
  assert.equal(f.helper.status().conflict, false)
  const files = await readdir(path.join(f.dataDir, 'backups'))
  assert.equal(files.filter(file => file.includes('-resolve-')).length, 2)
})

test('choosing hosted records backs up both copies and preserves local-only configuration', async t => {
  const f = await fixture(t, { localState: { ...mission('Local'), 'shipos-alarm-audio-muted': true }, remoteState: mission('Hosted') })
  await f.enable()
  await f.helper.configure({ resolve: 'hosted', worldId, localRevision: 0, remoteRevision: 0 })
  assert.deepEqual(f.local.state, { ...mission('Hosted'), 'shipos-alarm-audio-muted': true })
  assert.equal(f.calls.filter(call => call.state).length, 0)
  const backups = await readdir(path.join(f.dataDir, 'backups'))
  assert.ok(backups.some(file => file.endsWith('resolve-hosted.json')))
  assert.ok(backups.some(file => file.endsWith('resolve-local.json')))
})

test('existing ancestry merges independent edits in both directions and pauses overlapping edits', async t => {
  const f = await fixture(t, { localState: { ...mission('Base'), ...notes('Base') } })
  await f.enable()
  f.editLocal({ ...f.local.state, ...mission('Local edit') })
  f.editRemote({ ...f.remote.state, ...notes('Hosted note') })
  await f.poll()
  assert.deepEqual(f.local.state, { ...mission('Local edit'), ...notes('Hosted note') })
  assert.deepEqual(f.remote.state, f.local.state)
  f.editLocal({ ...f.local.state, ...mission('Local conflict') })
  f.editRemote({ ...f.remote.state, ...mission('Hosted conflict') })
  await f.poll()
  assert.equal(f.helper.status().conflict, true)
  assert.equal(f.local.state['shipos-mission'].title, 'Local conflict')
  assert.equal(f.remote.state['shipos-mission'].title, 'Hosted conflict')
})

test('offline local edits remain writable and synchronize after reconnection without game telemetry', async t => {
  const f = await fixture(t, { localState: mission('Base') })
  await f.enable()
  f.setOffline(true)
  f.editLocal(mission('Offline change'))
  await f.poll()
  assert.equal(f.helper.status().connected, false)
  assert.match(f.helper.status().error, /remain saved/)
  f.setOffline(false)
  await f.poll()
  assert.deepEqual(f.remote.state, mission('Offline change'))
  assert.equal(f.helper.status().connected, true)
})

test('new local edits during an upload are retained and subsequently uploaded', async t => {
  const f = await fixture(t, { localState: { ...mission('Base'), ...notes('Base') } })
  await f.enable()
  f.editLocal({ ...f.local.state, ...mission('First edit') })
  f.setHook((body, phase) => { if (body.state && phase === 'before') f.editLocal({ ...f.local.state, ...mission('Newest local edit') }) })
  await f.poll()
  assert.equal(f.local.state['shipos-mission'].title, 'Newest local edit')
  assert.equal(f.remote.state['shipos-mission'].title, 'First edit')
  f.setHook(null)
  await f.poll()
  assert.equal(f.remote.state['shipos-mission'].title, 'Newest local edit')
})

test('local edits overlapping inbound changes during upload stay conflicted across subsequent polls', async t => {
  const f = await fixture(t, { localState: { ...mission('Base'), ...notes('Base') } })
  await f.enable()
  f.editLocal({ ...f.local.state, ...mission('Local edit') })
  f.editRemote({ ...f.remote.state, ...notes('Hosted note') })
  f.setHook((body, phase) => { if (body.state && phase === 'before') f.editLocal({ ...f.local.state, ...notes('New competing local note') }) })
  await f.poll()
  assert.equal(f.helper.status().conflict, true)
  assert.equal(f.local.state['shipos-contact-notes'].dock, 'New competing local note')
  assert.equal(f.remote.state['shipos-contact-notes'].dock, 'Hosted note')
  f.setHook(null)
  await f.poll()
  assert.equal(f.helper.status().conflict, true)
  assert.equal(f.local.state['shipos-contact-notes'].dock, 'New competing local note')
  assert.equal(f.remote.state['shipos-contact-notes'].dock, 'Hosted note')
})

test('a lost upload response survives restart and acknowledges only its exact snapshot', async t => {
  const f = await fixture(t, { localState: mission('Base') })
  await f.enable()
  f.editLocal(mission('Sent once'))
  f.setHook((body, phase) => { if (body.state && phase === 'after') throw Error('reply lost') })
  await f.poll()
  assert.equal(f.remote.state['shipos-mission'].title, 'Sent once')
  f.editLocal(mission('Newer local edit'))
  f.restart()
  f.setHook(null)
  await f.poll()
  assert.equal(f.helper.status().conflict, false)
  assert.deepEqual(f.remote.state, mission('Newer local edit'))
  assert.deepEqual(f.local.state, f.remote.state)
})

test('an ambiguous lost upload followed by a different hosted edit preserves both copies', async t => {
  const f = await fixture(t, { localState: mission('Base') })
  await f.enable()
  f.editLocal(mission('Sent once'))
  f.setHook((body, phase) => { if (body.state && phase === 'after') throw Error('reply lost') })
  await f.poll()
  f.editRemote(mission('New hosted change'))
  f.restart(); f.setHook(null)
  await f.poll()
  assert.equal(f.helper.status().conflict, true)
  assert.deepEqual(f.local.state, mission('Sent once'))
  assert.deepEqual(f.remote.state, mission('New hosted change'))
})

test('a definite remote CAS race rebases independent edits on the next poll', async t => {
  const f = await fixture(t, { localState: { ...mission('Base'), ...notes('Base') } })
  await f.enable()
  f.editLocal({ ...f.local.state, ...mission('Local change') })
  f.setHook((body, phase) => { if (body.state && phase === 'before') f.editRemote({ ...f.remote.state, ...notes('Concurrent hosted note') }) })
  await f.poll()
  f.setHook(null)
  await f.poll()
  assert.equal(f.helper.status().conflict, false)
  assert.deepEqual(f.local.state, { ...mission('Local change'), ...notes('Concurrent hosted note') })
  assert.deepEqual(f.local.state, f.remote.state)
})

test('pausing, switching worlds, and rotating relay credentials cancel in-flight local application', async t => {
  for (const action of ['pause', 'world', 'token']) {
    await t.test(action, async t => {
      const f = await fixture(t, { remoteState: mission('Hosted secret') })
      const started = deferred(), release = deferred()
      f.setHook(async (_body, phase) => { if (phase === 'before') { started.resolve(); await release.promise } })
      const pending = f.enable()
      await started.promise
      if (action === 'pause') await f.helper.configure({ enabled: false })
      else if (action === 'world') f.switchWorld('another-world-01')
      else f.setRelay({ enabled: true, token: `shipos_relay_${'b'.repeat(43)}` })
      release.resolve()
      await pending
      assert.deepEqual(f.local.state, {})
      assert.equal(f.helper.status().connected, false)
    })
  }
})

test('invalid or cross-world remote responses never replace local records', async t => {
  const f = await fixture(t)
  f.setHook(() => response({ ...f.remote, worldId: 'wrong-world-01', state: mission('Wrong world') }))
  await f.enable()
  assert.deepEqual(f.local.state, {})
  assert.match(f.helper.status().error, /Invalid private mission/)
  f.setHook(() => response({ ...f.remote, state: { 'shipos-alarm-audio-muted': true } }))
  await f.poll()
  assert.deepEqual(f.local.state, {})
  assert.match(f.helper.status().error, /unsupported records/)
})

test('backup downloads are explicit, fresh, and bound to the configured world', async t => {
  const f = await fixture(t, { localState: mission('Base') })
  await f.enable()
  f.editRemote(mission('Newest hosted snapshot'))
  assert.deepEqual((await f.helper.backup('hosted')).state, mission('Newest hosted snapshot'))
  assert.deepEqual((await f.helper.backup('local')).state, mission('Base'))
  await assert.rejects(f.helper.backup('anything'), /Choose/)
  f.switchWorld('wrong-world-02')
  await assert.rejects(f.helper.backup('hosted'), /Select the synchronized world/)
})

test('automatic recovery snapshots are bounded without deleting manual or unrelated backups', async t => {
  const f = await fixture(t, { remoteState: mission('Hosted 0') })
  const directory = path.join(f.dataDir, 'backups')
  await writeFile(path.join(directory, '123-abcdef-manual.json'), 'manual backup')
  await writeFile(path.join(directory, 'mission-personal-backup.json'), 'user backup')
  await f.enable()
  for (let index = 1; index < 64; index++) {
    f.editRemote(mission(`Hosted ${index}`))
    await f.poll()
  }
  const files = await readdir(directory)
  assert.equal(files.filter(name => /^mission-\d+-/.test(name)).length, 60)
  assert.equal(await readFile(path.join(directory, '123-abcdef-manual.json'), 'utf8'), 'manual backup')
  assert.equal(await readFile(path.join(directory, 'mission-personal-backup.json'), 'utf8'), 'user backup')
  const snapshots = await Promise.all(files.filter(name => /^mission-\d+-/.test(name)).map(async name => JSON.parse(await readFile(path.join(directory, name), 'utf8'))))
  assert.ok(snapshots.some(snapshot => snapshot.state['shipos-mission']?.title === 'Hosted 62'))
})

test('local HTTP integration persists opt-in, protects admin controls, and syncs after restart without a game', async t => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'shipos-mission-http-'))
  let remote = { worldId, name: 'Hosted test', state: {}, revision: 0, updatedAt: new Date().toISOString() }
  let app
  const options = {
    dataDir, port: 0, watchFile: '', networkAddresses: () => [],
    relayFetch: async (url, options) => {
      if (!url.endsWith('/state')) return response({ error: 'No game or navigation in this test' }, 503)
      const body = JSON.parse(options.body)
      if (body.state !== undefined) {
        if (body.expectedRevision !== remote.revision) return response({ error: 'conflict' }, 409)
        remote = { ...remote, state: body.state, revision: remote.revision + 1 }
      }
      return response(remote)
    },
  }
  app = await createShipOsServer(options)
  t.after(async () => { await app?.close(); await rm(dataDir, { recursive: true, force: true }) })
  let cookie = (await fetch(app.url + '/api/session')).headers.get('set-cookie').split(';')[0]
  const request = (route, body, method = 'POST') => fetch(app.url + route, { headers: { Cookie: cookie, ...(body === undefined ? {} : { 'Content-Type': 'application/json', 'X-ShipOS-Client': 'local-beta' }) }, ...(body === undefined ? {} : { method, body: JSON.stringify(body) }) })
  assert.equal((await fetch(app.url + '/api/admin/mission-sync')).status, 401)
  app.ingest({ worldId, worldName: 'Test', x: 1, y: 2, z: 3, stamp: new Date().toISOString() })
  assert.equal((await request('/api/admin/relay', { enabled: true, token })).status, 200)
  assert.equal((await request('/api/state', { worldId, expectedRevision: 0, state: mission('Real SQLite vessel') }, 'PUT')).status, 200)
  assert.equal((await request('/api/admin/mission-sync', { enabled: true, worldId })).status, 200)
  assert.deepEqual(remote.state, mission('Real SQLite vessel'))
  await app.close(); app = undefined
  remote = { ...remote, state: mission('Changed while game is off'), revision: remote.revision + 1 }
  app = await createShipOsServer(options)
  cookie = (await fetch(app.url + '/api/session')).headers.get('set-cookie').split(';')[0]
  await app.syncMissionRecords()
  const saved = await (await request('/api/state')).json()
  assert.deepEqual(saved.state, remote.state)
  assert.equal(app.status().missionSync.enabled, true)
  assert.equal(app.status().missionSync.connected, true)
  assert.equal(app.status().telemetry.connected, false)
  const downloaded = await (await request('/api/admin/mission-sync/backup?side=hosted')).json()
  assert.deepEqual(downloaded.state, remote.state)
})

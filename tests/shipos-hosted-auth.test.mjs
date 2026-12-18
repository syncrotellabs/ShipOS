import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createHostedShipOsServer, signWordPressAssertion } from '../hosted/server.mjs'

const secret = 'test-only-shipos-wordpress-secret-1234567890'
const cookiePart = value => value.split(';', 1)[0]
const packet = () => ({ worldId: 'relay-world-01', worldName: 'Relay Star System', x: 10, y: 20, z: 30, sessionId: 'relay-session', stamp: new Date().toISOString(), sequence: 1, contacts: [] })

test('hosted entry point starts through an atomic release symlink', async () => {
  const root = await mkdtemp(join(tmpdir(), 'shipos-symlink-'))
  await symlink(fileURLToPath(new URL('../', import.meta.url)), join(root, 'current'), 'dir')
  const child = spawn(process.execPath, [join(root, 'current/hosted/server.mjs')], {
    env: { ...process.env, SHIPOS_WP_SHARED_SECRET: secret, SHIPOS_PORT: '0', SHIPOS_HOST: '127.0.0.1', SHIPOS_DATA_DIR: join(root, 'data') },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const exited = once(child, 'exit')
  try {
    const started = await Promise.race([
      once(child.stdout, 'data', { signal: AbortSignal.timeout(5000) }).then(([data]) => String(data)),
      exited.then(() => { throw Error('Hosted entry point exited without starting') }),
    ])
    assert.match(started, /ShipOS hosted service listening on 127\.0\.0\.1:\d+/)
  } finally {
    child.kill('SIGTERM')
    await exited
    await rm(root, { recursive: true, force: true })
  }
})

test('hosted ShipOS keeps private reads and writes exclusive to the verified echoboard owner', async t => {
  const root = await mkdtemp(join(tmpdir(), 'shipos-hosted-'))
  const staticDir = join(root, 'dist')
  await mkdir(staticDir)
  await writeFile(join(staticDir, 'index.html'), '<!doctype html><title>ShipOS</title>')
  await writeFile(join(staticDir, 'private.js'), '/* protected application asset */')
  const archive = Buffer.from('PK\x03\x04download fixture')
  await writeFile(join(staticDir, 'mod.zip'), archive)
  await writeFile(join(staticDir, 'Setup.exe'), Buffer.from('MZ installer fixture'))
  const releaseReadme = '<!doctype html><a href="mailto:test@example.com">test@example.com</a>'
  await mkdir(join(staticDir, 'shipos/downloads'), { recursive: true })
  await writeFile(join(staticDir, 'shipos/downloads/README-FIRST.html'), releaseReadme)
  let revoked = false
  let demoted = false
  let unavailable = false
  let ownerLogin = 'echoboard'
  const app = await createHostedShipOsServer({
    sharedSecret: secret,
    publicUrl: 'http://127.0.0.1:0',
    wpSsoUrl: 'https://echoboardhq.com/wp-admin/admin-post.php?action=shipos_sso',
    mainSite: 'https://echoboardhq.com/',
    dataDir: join(root, 'data'),
    staticDir,
    port: 0,
    host: '127.0.0.1',
    allowHttp: true,
    verifySession: async row => {
      if (unavailable) throw Object.assign(new Error('WordPress verifier unavailable'), { status: 503 })
      return { valid: !revoked, sub: row.wpUserId, name: 'echoboard', login: row.wpUserId === '1' ? ownerLogin : 'member', role: row.wpUserId === '1' && !demoted ? 'admin' : 'viewer' }
    },
  })
  const base = `http://127.0.0.1:${app.port}`
  const authenticate = async role => {
    const start = await fetch(`${base}/auth/start`, { redirect: 'manual' })
    assert.equal(start.status, 302)
    const stateCookie = cookiePart(start.headers.get('set-cookie'))
    const state = new URL(start.headers.get('location')).searchParams.get('state')
    const now = Math.floor(Date.now() / 1000)
    const assertion = signWordPressAssertion({ sub: role === 'admin' ? '1' : '2', sid: 'a'.repeat(64), credential: 'b'.repeat(64), iss: 'https://echoboardhq.com/', aud: 'shipos', name: role, role, iat: now, exp: now + 60, jti: `${role}-${'x'.repeat(24)}`, state }, secret)
    const callback = await fetch(`${base}/auth/callback?assertion=${encodeURIComponent(assertion)}`, { headers: { Cookie: stateCookie }, redirect: 'manual' })
    assert.equal(callback.status, 302)
    const cookies = callback.headers.getSetCookie()
    return { session: cookiePart(cookies.find(value => value.startsWith('shipos_hosted='))), assertion, stateCookie }
  }
  try {
    const anonymous = await fetch(base, { redirect: 'manual' })
    assert.equal(anonymous.status, 200)
    for (const resource of ['/private.js', '/mod.zip', '/Setup.exe', '/shipos/downloads/README-FIRST.html', '/api/state', '/api/admin/backup', '/runtime/server.mjs']) {
      const denied = await fetch(base + resource, { redirect: 'manual' })
      assert.ok([302, 401].includes(denied.status))
      assert.match(denied.headers.get('cache-control'), /no-store/)
    }

    const viewer = await authenticate('viewer')
    const viewerSession = await fetch(`${base}/api/session`, { headers: { Cookie: viewer.session } })
    assert.equal(viewerSession.status, 200)
    assert.equal((await viewerSession.json()).role, 'viewer')
    for (const route of ['/api/state', '/api/status', '/api/fleet', '/api/admin/comms', '/api/telemetry/latest', '/api/telemetry/history', '/api/quarters/beds', '/api/navigation', '/api/admin/backup', '/mod.zip', '/Setup.exe']) assert.equal((await fetch(base + route, { headers: { Cookie: viewer.session } })).status, 403, route)
    const admin = await authenticate('admin')
    const download = await fetch(`${base}/mod.zip`, { headers: { Cookie: admin.session } })
    assert.equal(download.status, 200)
    assert.equal(download.headers.get('content-type'), 'application/zip')
    assert.equal(download.headers.get('content-disposition'), 'attachment; filename="mod.zip"')
    assert.equal(Number(download.headers.get('content-length')), archive.length)
    assert.deepEqual(Buffer.from(await download.arrayBuffer()), archive)
    const head = await fetch(`${base}/mod.zip`, { method: 'HEAD', headers: { Cookie: admin.session } })
    assert.equal(head.status, 200)
    assert.equal(Number(head.headers.get('content-length')), archive.length)
    assert.equal((await head.arrayBuffer()).byteLength, 0)
    const installer = await fetch(`${base}/Setup.exe`, { headers: { Cookie: admin.session } })
    assert.equal(installer.status, 200)
    assert.equal(installer.headers.get('content-type'), 'application/vnd.microsoft.portable-executable')
    assert.equal(installer.headers.get('content-disposition'), 'attachment; filename="Setup.exe"')
    assert.equal((await installer.text()).slice(0, 2), 'MZ')
    const readme = await fetch(`${base}/shipos/downloads/README-FIRST.html`, { headers: { Cookie: admin.session } })
    assert.equal(readme.status, 200)
    assert.equal(readme.headers.get('content-type'), 'application/octet-stream')
    assert.equal(readme.headers.get('content-disposition'), 'attachment; filename="README-FIRST.html"')
    assert.equal(await readme.text(), releaseReadme)
    const index = await fetch(`${base}/`, { headers: { Cookie: viewer.session } })
    assert.equal(index.headers.get('content-type'), 'text/html; charset=utf-8')
    assert.equal(index.headers.get('content-disposition'), null)
    const viewerWrite = await fetch(`${base}/api/state`, { method: 'PUT', headers: { Cookie: viewer.session, 'Content-Type': 'application/json', 'X-ShipOS-Client': 'local-beta' }, body: JSON.stringify({ worldId: 'hosted-world', expectedRevision: 0, state: {} }) })
    assert.equal(viewerWrite.status, 403)

    const before = await (await fetch(`${base}/api/state`, { headers: { Cookie: admin.session } })).json()
    const adminWrite = await fetch(`${base}/api/state`, { method: 'PUT', headers: { Cookie: admin.session, 'Content-Type': 'application/json', 'X-ShipOS-Client': 'local-beta' }, body: JSON.stringify({ worldId: before.worldId, expectedRevision: before.revision, state: {} }) })
    assert.equal(adminWrite.status, 200)
    assert.equal((await adminWrite.json()).revision, before.revision + 1)

    const createRelay = await fetch(`${base}/api/admin/relay-devices`, { method: 'POST', headers: { Cookie: admin.session, 'Content-Type': 'application/json', 'X-ShipOS-Client': 'local-beta' }, body: JSON.stringify({ label: 'Test gaming PC' }) })
    assert.equal(createRelay.status, 201)
    const relay = await createRelay.json()
    assert.match(relay.token, /^shipos_relay_[A-Za-z0-9_-]{43}$/)
    const listedRelays = await (await fetch(`${base}/api/admin/relay-devices`, { headers: { Cookie: admin.session } })).json()
    assert.equal(listedRelays[0].label, 'Test gaming PC')
    assert.equal('token' in listedRelays[0], false)
    const uploadHeaders = { Authorization: `Bearer ${relay.token}`, 'Content-Type': 'application/json', 'X-ShipOS-Relay': 'telemetry-v1' }
    const fleetPacket = { ...packet(), source: 'local-mod', fleetTag: '[ShipOS]', fleet: [{ id: 'se-42', name: '[ShipOS] Shuttle', ship: '[ShipOS] Shuttle', kind: 'ship', tag: '[ShipOS]', relationship: 'owned', x: 10, y: 20, z: 30, speed: 7 }] }
    assert.equal((await fetch(`${base}/api/relay/telemetry`, { method: 'POST', headers: uploadHeaders, body: JSON.stringify(fleetPacket) })).status, 202)
    const ownerFleet = await (await fetch(`${base}/api/fleet?worldId=relay-world-01`, { headers: { Cookie: admin.session } })).json()
    assert.equal(ownerFleet.observations[0].grid.id, 'se-42')
    assert.equal(ownerFleet.observations[0].reporting, true)
    assert.equal((await fetch(`${base}/api/fleet?worldId=another-world`, { headers: { Cookie: admin.session } })).status, 409)
    const viewerLatest = await fetch(`${base}/api/telemetry/latest`, { headers: { Cookie: admin.session } })
    assert.equal(viewerLatest.status, 200)
    assert.equal((await viewerLatest.json()).worldName, 'Relay Star System')
    const hostedStatus = await (await fetch(`${base}/api/status`, { headers: { Cookie: admin.session } })).json()
    assert.equal(hostedStatus.telemetry.connected, true)
    assert.equal(hostedStatus.worldName, 'Relay Star System')
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
    t.mock.timers.tick(31_000)
    const staleStatus = await (await fetch(`${base}/api/status`, { headers: { Cookie: admin.session } })).json()
    assert.equal(staleStatus.telemetry.connected, false)
    assert.equal((await (await fetch(`${base}/api/telemetry/latest`, { headers: { Cookie: admin.session } })).json()).x, 10)
    const resumedPacket = { ...packet(), sequence: 2, x: 12345 }
    assert.equal((await fetch(`${base}/api/relay/telemetry`, { method: 'POST', headers: uploadHeaders, body: JSON.stringify(resumedPacket) })).status, 202)
    assert.equal((await (await fetch(`${base}/api/status`, { headers: { Cookie: admin.session } })).json()).telemetry.connected, true)
    assert.equal((await (await fetch(`${base}/api/telemetry/latest`, { headers: { Cookie: admin.session } })).json()).x, 12345)
    const absentFleet = await (await fetch(`${base}/api/fleet?worldId=relay-world-01`, { headers: { Cookie: admin.session } })).json()
    assert.equal(absentFleet.observations[0].grid.id, 'se-42')
    assert.equal(absentFleet.observations[0].reporting, false, 'absent grids remain last-known, not destroyed')
    assert.equal((await fetch(`${base}/api/admin/relay-devices`, { method: 'POST', headers: { Cookie: viewer.session, 'Content-Type': 'application/json', 'X-ShipOS-Client': 'local-beta' }, body: JSON.stringify({ label: 'Forbidden' }) })).status, 403)
    assert.equal((await fetch(`${base}/api/admin/relay-devices`, { method: 'POST', headers: { Cookie: admin.session, 'Content-Type': 'application/json', 'X-ShipOS-Client': 'local-beta' }, body: JSON.stringify({ id: relay.id, revoke: true }) })).status, 200)
    assert.equal((await fetch(`${base}/api/relay/telemetry`, { method: 'POST', headers: uploadHeaders, body: JSON.stringify(packet()) })).status, 401)

    const replay = await fetch(`${base}/auth/callback?assertion=${encodeURIComponent(admin.assertion)}`, { headers: { Cookie: admin.stateCookie }, redirect: 'manual' })
    assert.equal(replay.status, 401)
    const asset = await fetch(base + '/private.js', { headers: { Cookie: `unrelated=abc; ${admin.session}` } })
    assert.equal(asset.status, 200)
    assert.match(asset.headers.get('cache-control'), /private, no-store/)
    assert.equal(asset.headers.get('vary'), 'Cookie')
    const crossOrigin = await fetch(base + '/api/state', { method: 'PUT', headers: { Cookie: admin.session, Origin: 'https://evil.example', 'X-ShipOS-Client': 'local-beta', 'Content-Type': 'application/json' }, body: '{}' })
    assert.equal(crossOrigin.status, 403)
    ownerLogin = 'another-admin'
    assert.equal((await fetch(base + '/api/state', { headers: { Cookie: admin.session } })).status, 403, 'generic administrator with echoboard display name is not the owner')
    ownerLogin = 'echoboard'
    demoted = true
    const demotedWrite = await fetch(base + '/api/state', { method: 'PUT', headers: { Cookie: admin.session, 'X-ShipOS-Client': 'local-beta', 'Content-Type': 'application/json' }, body: '{}' })
    assert.equal(demotedWrite.status, 403)
    unavailable = true
    assert.equal((await fetch(base + '/private.js', { headers: { Cookie: admin.session } })).status, 503)
    assert.equal((await fetch(base + '/api/state', { headers: { Cookie: admin.session } })).status, 503)
    unavailable = false
    revoked = true
    assert.equal((await fetch(base + '/api/state', { headers: { Cookie: admin.session } })).status, 401)
    assert.equal((await fetch(base + '/private.js', { headers: { Cookie: viewer.session }, redirect: 'manual' })).status, 302)
  } finally {
    await app.close()
    await rm(root, { recursive: true, force: true })
  }
})

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/localState.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText
const initial = () => ({ worldId: 'fixture-world', name: 'Fixture', state: { 'shipos-mission': { title: 'Before' } }, revision: 1, updatedAt: '2026-12-17T00:00:00Z' })
const response = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body })
function harness(fetcher) {
  const storage = new Map(), events = []
  const window = {
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) },
    addEventListener() {}, removeEventListener() {}, dispatchEvent: event => { events.push(event); return true },
    setInterval: () => 1, clearInterval() {}, setTimeout, clearTimeout,
  }
  const react = { useRef: current => ({ current }), useEffect() {}, useCallback: fn => fn, useState: init => [typeof init === 'function' ? init() : init, () => {}] }
  const component = { exports: {} }
  new Function('require', 'module', 'exports', 'window', 'fetch', 'CustomEvent', compiled)(name => { assert.equal(name, 'react'); return react }, component, component.exports, window, fetcher, CustomEvent)
  const api = component.exports
  api.initializeLocalState({ role: 'admin', worldId: 'fixture-world' }, initial())
  const [, edit] = api.usePersistentState('shipos-mission', { title: 'Before' })
  return { api, edit, storage, events }
}

test('explicit browser flush saves pending edits before allowing a sync decision', async () => {
  let requests = 0
  const h = harness(async (_route, options) => {
    requests++
    const body = JSON.parse(options.body)
    assert.equal(body.expectedRevision, 1)
    assert.equal(body.state['shipos-mission'].title, 'Local vessel')
    return response(200, { ...initial(), state: body.state, revision: 2 })
  })
  h.edit({ title: 'Local vessel' })
  await h.api.flushPendingState()
  await h.api.flushPendingState()
  assert.equal(requests, 1, 'already-saved drafts do not start a new network operation')
})

test('a failed save rejects the flush and preserves the unsaved browser draft', async () => {
  const h = harness(async () => response(503, { error: 'Database temporarily unavailable' }))
  h.edit({ title: 'Keep this local draft' })
  await assert.rejects(h.api.flushPendingState(), /could not be saved.*Database temporarily unavailable/)
  assert.equal(JSON.parse(h.storage.get('shipos-beta-recovery')).state['shipos-mission'].title, 'Keep this local draft')
})

test('a revision conflict rejects the flush and cannot silently be retried past the editing lock', async () => {
  let requests = 0
  const h = harness(async () => { requests++; return response(409, { error: 'Another console saved' }) })
  h.edit({ title: 'Conflicted draft' })
  await assert.rejects(h.api.flushPendingState(), /could not be saved.*Another console saved/)
  await assert.rejects(h.api.flushPendingState(), /editing is paused by a save conflict/)
  assert.equal(requests, 1)
  assert.equal(JSON.parse(h.storage.get('shipos-beta-recovery')).state['shipos-mission'].title, 'Conflicted draft')
})

test('flush waits for an existing request and includes edits made while that request was in flight', async () => {
  let finishFirst, requests = 0
  const h = harness(async (_route, options) => {
    requests++
    const body = JSON.parse(options.body)
    if (requests === 1) return await new Promise(resolve => { finishFirst = () => resolve(response(200, { ...initial(), state: body.state, revision: 2 })) })
    assert.equal(body.expectedRevision, 2)
    assert.equal(body.state['shipos-mission'].title, 'Second edit')
    return response(200, { ...initial(), state: body.state, revision: 3 })
  })
  h.edit({ title: 'First edit' })
  const existing = h.api.synchronize()
  const flushed = h.api.flushPendingState(2000)
  h.edit({ title: 'Second edit' })
  finishFirst()
  await Promise.all([existing, flushed])
  assert.equal(requests, 2)
})

test('a hung save is bounded and does not authorize conflict resolution', async () => {
  let finish
  const h = harness(async (_route, options) => new Promise(resolve => { finish = () => resolve(response(200, { ...initial(), state: JSON.parse(options.body).state, revision: 2 })) }))
  h.edit({ title: 'Pending during disconnect' })
  await assert.rejects(h.api.flushPendingState(30), /Timed out/)
  assert.equal(JSON.parse(h.storage.get('shipos-beta-recovery')).state['shipos-mission'].title, 'Pending during disconnect')
  finish()
  await new Promise(resolve => setTimeout(resolve, 0))
  await h.api.flushPendingState()
})

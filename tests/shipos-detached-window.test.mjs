import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { openDetachedWindow } from '../src/detachedWindow.ts'

class FakeElement {
  constructor(tag = 'div') { this.tagName = tag; this.attributeMap = new Map(); this.children = []; this.textContent = '' }
  get attributes() { return [...this.attributeMap].map(([name, value]) => ({ name, value })) }
  setAttribute(name, value) { this.attributeMap.set(name, value) }
  getAttribute(name) { return this.attributeMap.get(name) ?? null }
  appendChild(node) { node.remove(); this.children.push(node); node.parent = this; return node }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(node => node !== this) }
  cloneNode() { return new FakeElement(this.tagName) }
  querySelectorAll(selector) { assert.equal(selector, '[data-shipos-window-style]'); return this.children.filter(node => node.attributeMap.has('data-shipos-window-style')) }
}
class FakeWindow {
  listeners = new Map()
  closed = false
  closeCount = 0
  focusCount = 0
  intervals = new Map()
  addEventListener(name, callback) { this.listeners.set(name, [...this.listeners.get(name) || [], callback]) }
  removeEventListener(name, callback) { this.listeners.set(name, (this.listeners.get(name) || []).filter(item => item !== callback)) }
  emit(name, event = {}) { for (const callback of [...this.listeners.get(name) || []]) callback(event) }
  close() { this.closeCount++; this.closed = true; this.emit('pagehide') }
  focus() { this.focusCount++ }
  setInterval(callback) { const id = this.intervals.size + 1; this.intervals.set(id, callback); return id }
  clearInterval(id) { this.intervals.delete(id) }
}
function fixture(blocked = false) {
  const source = new FakeWindow(), child = new FakeWindow(), observers = [], opens = []
  const style = new FakeElement('style'), link = new FakeElement('link')
  style.textContent = '.shiposComms { color: #dcf7ee }'
  link.setAttribute('rel', 'stylesheet'); link.setAttribute('href', '/assets/index.css')
  source.document = { head: {}, baseURI: 'http://127.0.0.1:5174/?page=fleet', documentElement: { lang: 'en-US' }, querySelectorAll: selector => {
    assert.equal(selector, 'style, link[rel~="stylesheet"]')
    return [style, link]
  } }
  child.document = { title: '', head: new FakeElement('head'), body: new FakeElement('body'), documentElement: {}, createElement: tag => new FakeElement(tag) }
  source.open = (...args) => { opens.push(args); return blocked ? null : child }
  globalThis.MutationObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this) }
    observe() { this.observing = true }
    disconnect() { this.disconnected = true }
  }
  return { source, child, observers, opens }
}
test('detached window is an inert same-origin portal host with copied styles and no credentials or scripts', () => {
  const { source, child, opens, observers } = fixture()
  const result = openDetachedWindow('ShipOS test', () => assert.fail('not closed'), source)
  assert.equal(opens.length, 1)
  assert.equal(opens[0][0], '')
  assert.equal(opens[0][1], '_blank')
  assert.match(opens[0][2], /resizable=yes/)
  assert.equal(child.opener, null)
  assert.equal(child.document.title, 'ShipOS test')
  assert.equal(child.document.documentElement.lang, 'en-US')
  assert.equal(result.container, child.document.body.children[0])
  assert.deepEqual(child.document.head.children.map(node => node.tagName), ['meta', 'style', 'link'])
  assert.equal(child.document.head.children[2].getAttribute('href'), 'http://127.0.0.1:5174/assets/index.css')
  const copiedLink = child.document.head.children[2]
  observers[0].callback()
  assert.equal(child.document.head.children.length, 3, 'stylesheet updates replace copies instead of accumulating')
  assert.equal(child.document.head.children[2], copiedLink, 'unchanged links stay loaded')
  result.close(); result.close()
  assert.equal(child.closeCount, 1)
  assert.equal(source.intervals.size, 0)
  assert.equal(observers[0].disconnected, true)
})
test('popup blocker retains docked state and reports a useful retry instruction', () => {
  const { source } = fixture(true)
  assert.throws(() => openDetachedWindow('Blocked', () => assert.fail('not opened'), source), /Allow pop-ups.*Your draft is still here/)
  assert.equal(source.intervals.size, 0)
})
test('closing a child docks once while closing its parent only cleans up', () => {
  const first = fixture()
  let docks = 0
  const controller = openDetachedWindow('Close', () => docks++, first.source)
  first.child.emit('beforeunload'); first.child.emit('pagehide')
  assert.equal(docks, 1)
  controller.close()
  assert.equal(docks, 1)
  const second = fixture()
  openDetachedWindow('Parent close', () => assert.fail('parent unload must not update React'), second.source)
  second.source.emit('pagehide')
  assert.equal(second.child.closed, true)
  assert.equal(second.source.intervals.size, 0)
})
test('closed-window polling recovers without duplicate callbacks', () => {
  const { source, child } = fixture()
  let docks = 0
  openDetachedWindow('Fallback', () => docks++, source)
  const poll = [...source.intervals.values()][0]
  child.closed = true
  poll(); poll()
  assert.equal(docks, 1)
  assert.equal(source.intervals.size, 0)
})
test('back-forward cache navigation docks the child before the parent can be restored', () => {
  const { source, child } = fixture()
  let docks = 0
  openDetachedWindow('Cached parent', () => docks++, source)
  source.emit('pagehide', { persisted: true })
  assert.equal(child.closed, true)
  assert.equal(docks, 1)
  assert.equal(source.intervals.size, 0)
})
test('child Escape docks with focus restoration and tilde is safe while typing across DOM realms', () => {
  const { source, child } = fixture()
  let docks = 0
  openDetachedWindow('Keyboard', () => docks++, source)
  const typed = { key: '~', code: 'Backquote', target: { closest: () => ({}) }, preventDefault: () => assert.fail('must not intercept typing') }
  child.emit('keydown', typed)
  assert.equal(docks, 0)
  let prevented = false
  child.emit('keydown', { ...typed, key: 'Escape', code: 'Escape', preventDefault: () => { prevented = true } })
  assert.equal(prevented, true)
  assert.equal(docks, 1)
  assert.equal(child.closed, true)
  assert.equal(source.focusCount, 1)
})
test('AI and Comms keep state outside the portal; composer import never auto-sends or bypasses admin', async () => {
  const read = file => readFile(new URL(`../src/${file}`, import.meta.url), 'utf8')
  const app = await read('LocalApp.tsx'), comms = await read('CommsWindow.tsx'), hook = await read('useDetachedWindow.tsx')
  assert.match(app, /onComposeGameChat=\{ready\?\.session\.role === 'admin'/)
  assert.match(app, /ready\?\.session\.role === 'admin' && <CommsWindow key=\{ready\.world\.worldId\} open=/)
  assert.doesNotMatch(app, /comms && ready\?\.session\.role === 'admin' && <CommsWindow/)
  assert.match(hook, /createPortal\(content, detached\.container\)/)
  assert.match(hook, /Chat is open in a separate window/)
  assert.match(hook, /Focus window/)
  assert.ok(comms.indexOf('const [draft, setDraft]') < comms.indexOf('return popout.render'))
  assert.match(comms, /pending = useRef/)
  assert.match(comms, /const timerHost = popout\.targetWindow \|\| window/)
  assert.match(comms, /input\.current\?\.ownerDocument\.defaultView \|\| window/)
  assert.match(comms, /Send to SE chat<\/button>/)
  assert.match(comms, /onClick=\{\(\) => void send\(false\)\}/)
  assert.match(comms, /AI terminal draft loaded[\s\S]*nothing has been sent/)
  assert.match(comms, /if \(incomingDraft && incomingDraft\.id !== handledDraftId && !busy && !draft\.trim\(\)\)/)
  assert.match(comms, /Replace composer/)
  assert.match(app, /setCommsContext\(previous => \(\{ \.\.\.previous, recipientId, recipientRequestId: crypto\.randomUUID\(\) \}\)\)/)
  assert.match(comms, /recipientRequestId === handledRecipientRequest/)
  assert.match(comms, /draft\.trim\(\)\.length > \(ai \? 4000 : 600\)/)
  assert.doesNotMatch(comms, /setDraft\(incomingDraft\.text\.slice/)
})

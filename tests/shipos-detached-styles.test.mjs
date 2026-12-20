import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { mirrorDetachedStyles, rebaseDetachedCss } from '../src/detachedStyles.ts'

const origin = 'http://127.0.0.1:5174'
const base = `${origin}/dev/index.html?page=telemetry`
class Element {
  constructor(tag, attributes = {}, text = '') { this.tagName = tag.toUpperCase(); this.values = new Map(Object.entries(attributes)); this.textContent = text; this.children = []; this.moves = 0; this.disabled = false }
  get attributes() { return [...this.values].map(([name, value]) => ({ name, value })) }
  get disabled() { return this.disabledValue || false }
  set disabled(value) { if (this.tagName !== 'STYLE' || this.parent) this.disabledValue = value }
  getAttribute(name) { return this.values.get(name) ?? null }
  setAttribute(name, value) { this.values.set(name, value) }
  appendChild(node) { node.remove(); this.children.push(node); node.parent = this; node.moves++; return node }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); this.parent = null }
  querySelectorAll(selector) { assert.equal(selector, '[data-shipos-window-style]'); return this.children.filter(child => child.getAttribute('data-shipos-window-style') !== null) }
}
function setup(nodes = []) {
  const observers = []
  globalThis.MutationObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this) }
    observe() {}
    disconnect() { this.disconnected = true }
  }
  const source = { baseURI: base, head: new Element('head'), adoptedStyleSheets: [], nodes,
    querySelectorAll(selector) { assert.equal(selector, 'style, link[rel~="stylesheet"]'); return this.nodes } }
  const target = { head: new Element('head'), createElement: tag => new Element(tag) }
  const mirror = mirrorDetachedStyles(source, target)
  return { source, target, mirror, observers, copies: () => target.head.querySelectorAll('[data-shipos-window-style]') }
}
test('production CSS links resolve absolutely without a CSP-forbidden base element and remain loaded', () => {
  const sourceLink = new Element('link', { rel: 'stylesheet', href: '/assets/index.css', crossorigin: '', media: 'screen' })
  const { copies, mirror, observers, target } = setup([sourceLink])
  const first = copies()[0]
  assert.equal(first.tagName, 'LINK')
  assert.equal(first.getAttribute('href'), `${origin}/assets/index.css`)
  assert.equal(first.getAttribute('crossorigin'), '')
  assert.equal(first.getAttribute('media'), 'screen')
  observers[0].callback(); mirror.sync()
  assert.equal(copies()[0], first)
  assert.equal(first.moves, 1, 'unrelated head changes must not reload linked CSS')
  assert.equal(target.head.children.some(node => node.tagName === 'BASE'), false)
  sourceLink.setAttribute('href', './assets/next.css')
  observers[0].callback()
  assert.equal(copies()[0].getAttribute('href'), `${origin}/dev/assets/next.css`)
  mirror.dispose()
  assert.equal(observers[0].disconnected, true)
})
test('Vite inline styles, fonts and imports rebase while content strings and data URLs stay intact', () => {
  const css = `/* url(ignored.png) */
@import './theme.css' layer(theme);
@font-face { font-family: Rajdhani; src: url(/node_modules/@fontsource/rajdhani/files/font.woff2) format('woff2'); }
.shiposComms { background-image: url("../textures/panel.png"); content: "url(do-not-change.png)"; mask: url(#local-mask); }
.icon { background: url(data:image/svg+xml;base64,AAAA); }`
  const transformed = rebaseDetachedCss(css, base)
  assert.match(transformed, /@import "http:\/\/127\.0\.0\.1:5174\/dev\/theme\.css" layer\(theme\)/)
  assert.ok(transformed.includes(`url("${origin}/node_modules/@fontsource/rajdhani/files/font.woff2")`))
  assert.ok(transformed.includes(`url("${origin}/textures/panel.png")`))
  assert.ok(transformed.includes('/* url(ignored.png) */'))
  assert.ok(transformed.includes('content: "url(do-not-change.png)"'))
  assert.ok(transformed.includes('url(#local-mask)'))
  assert.ok(transformed.includes('url(data:image/svg+xml;base64,AAAA)'))
  const style = new Element('style', { 'data-vite-dev-id': '/src/comms.css' }, css)
  const { copies, observers } = setup([style])
  assert.equal(copies()[0].textContent, transformed)
  style.textContent = '.shiposComms { background: url(/updated.png); color: red; }'
  observers[0].callback()
  assert.ok(copies()[0].textContent.includes(`${origin}/updated.png`))
  assert.match(copies()[0].textContent, /color: red/)
})
test('CSSOM-only rule changes, constructed styles and sheet removal synchronize in cascade order', () => {
  const first = new Element('style', {}, '.a { color: red }')
  first.sheet = { disabled: false, cssRules: [{ cssText: '.a { background: url(./one.png); }' }] }
  const second = new Element('style', { media: 'print' }, '.b { color: blue; }')
  const { source, mirror, copies } = setup([first, second])
  assert.ok(copies()[0].textContent.includes(`${origin}/dev/one.png`))
  const old = copies()[0]
  first.sheet.cssRules.push({ cssText: '.a { color: green; }' })
  mirror.sync()
  assert.notEqual(copies()[0], old)
  assert.match(copies()[0].textContent, /color: green/)
  assert.equal(copies()[1].getAttribute('media'), 'print')
  source.adoptedStyleSheets = [{ disabled: false, cssRules: [{ cssText: '.c { background: url(/three.png) }' }] }]
  mirror.sync()
  assert.ok(copies()[2].textContent.includes(`${origin}/three.png`))
  source.nodes = [second]; source.adoptedStyleSheets = []
  mirror.sync()
  assert.equal(copies().length, 1)
  assert.equal(copies()[0].getAttribute('media'), 'print')
})
test('CSS escapes and protocol-relative assets resolve without rewriting already absolute URLs', () => {
  assert.equal(rebaseDetachedCss('.a { src: url(font\\ name.woff2) }', base), `.a { src: url("${origin}/dev/font%20name.woff2") }`)
  assert.equal(rebaseDetachedCss('.a { src: url(//static.example/font.woff2) }', base), '.a { src: url("http://static.example/font.woff2") }')
  const unchanged = '.a { src: url("https://static.example/font.woff2"); background: url(blob:http://localhost/id); }'
  assert.equal(rebaseDetachedCss(unchanged, base), unchanged)
})
test('disabled inline and adopted styles remain disabled after insertion and preserve media', () => {
  const style = new Element('style', { media: 'screen' }, '.hidden { color: red; }')
  style.sheet = { disabled: true, cssRules: [{ cssText: style.textContent }] }
  const { source, mirror, copies } = setup([style])
  assert.equal(copies()[0].disabled, true)
  source.adoptedStyleSheets = [{ disabled: true, media: { mediaText: 'print' }, cssRules: [{ cssText: '.paper { color: black; }' }] }]
  mirror.sync()
  assert.equal(copies()[1].disabled, true)
  assert.equal(copies()[1].getAttribute('media'), 'print')
  style.sheet.disabled = false
  mirror.sync()
  assert.equal(copies()[0].disabled, false)
})
test('popup styling keeps restrictive CSP and does not copy scripts or add a base element', async () => {
  const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8')
  const helper = await read('src/detachedWindow.ts')
  assert.doesNotMatch(helper, /createElement\('base'\)/)
  assert.match(helper, /mirrorDetachedStyles\(source\.document, doc\)/)
  for (const server of ['runtime/server.mjs', 'hosted/server.mjs']) assert.match(await read(server), /base-uri 'none'/)
})

function cssStringEnd(text: string, start: number) {
  const quote = text[start]
  let end = start + 1
  while (end < text.length) {
    if (text[end] === '\\') end += 2
    else if (text[end++] === quote) break
  }
  return end
}

function cssUrl(value: string, baseUrl: string) {
  const decoded = value.replace(/\\(?:\r\n|[\n\r\f])/g, '').replace(/\\([\da-f]{1,6})(?:\r\n|[\t\n\f\r ])?|\\([^\n\r\f])/gi, (_match, hex: string | undefined, character: string | undefined) => {
    if (!hex) return character || ''
    const code = Number.parseInt(hex, 16)
    return code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff) ? '\ufffd' : String.fromCodePoint(code)
  })
  if (!decoded || decoded.startsWith('#') || /^[a-z][a-z\d+.-]*:/i.test(decoded)) return null
  try { return JSON.stringify(new URL(decoded, baseUrl).href) } catch { return null }
}

// Inline styles in about:blank cannot rely on <base>: ShipOS deliberately sets
// CSP base-uri 'none'. Keep comments/content strings intact while rebasing assets.
export function rebaseDetachedCss(css: string, baseUrl: string) {
  let result = '', index = 0
  while (index < css.length) {
    if (css.startsWith('/*', index)) {
      const found = css.indexOf('*/', index + 2)
      const end = found < 0 ? css.length : found + 2
      result += css.slice(index, end); index = end; continue
    }
    const importStart = /^@import\s+/i.exec(css.slice(index))
    if (importStart) {
      result += importStart[0]; index += importStart[0].length
      if (css[index] === '"' || css[index] === "'") {
        const end = cssStringEnd(css, index)
        result += cssUrl(css.slice(index + 1, end - 1), baseUrl) ?? css.slice(index, end)
        index = end
      }
      continue
    }
    if (css[index] === '"' || css[index] === "'") {
      const end = cssStringEnd(css, index)
      result += css.slice(index, end); index = end; continue
    }
    const urlStart = (index === 0 || !/[\w-]/.test(css[index - 1])) && /^url\(\s*/i.exec(css.slice(index))
    if (urlStart) {
      const start = index + urlStart[0].length
      const quoted = css[start] === '"' || css[start] === "'"
      let end = quoted ? cssStringEnd(css, start) : start
      if (!quoted) while (end < css.length && css[end] !== ')') end += css[end] === '\\' ? 2 : 1
      const value = quoted ? css.slice(start + 1, end - 1) : css.slice(start, end).trim()
      let close = end
      while (/\s/.test(css[close] || '') && close < css.length) close++
      if (css[close] === ')') {
        const resolved = cssUrl(value, baseUrl)
        result += resolved === null ? css.slice(index, close + 1) : `url(${resolved})`
        index = close + 1; continue
      }
    }
    result += css[index++]
  }
  return result
}

function sheetText(sheet: CSSStyleSheet | null | undefined, fallback = '') {
  try { return sheet ? Array.from(sheet.cssRules, rule => rule.cssText).join('\n') : fallback } catch { return fallback }
}

// Stable copies avoid unloading unchanged production CSS on unrelated head updates.
// Periodic sync catches inline/adopted insertRule/replaceSync changes, which emit
// no DOM mutation. Linked production sheets retain their normal loading behavior.
export function mirrorDetachedStyles(source: Document, target: Document) {
  const copies = new Map<Element | CSSStyleSheet, { node: HTMLElement; signature: string }>()
  const sync = () => {
    const active = new Set<Element | CSSStyleSheet>()
    const desired: HTMLElement[] = []
    const disabledCopies = new Map<HTMLElement, boolean>()
    const add = (key: Element | CSSStyleSheet, tag: string, attributes: [string, string][], text: string, disabled: boolean) => {
      active.add(key)
      const signature = JSON.stringify([tag, attributes, text, disabled])
      let item = copies.get(key)
      if (item?.signature !== signature) {
        const node = target.createElement(tag)
        for (const [name, value] of attributes) node.setAttribute(name, value)
        node.setAttribute('data-shipos-window-style', '')
        if (tag === 'style') node.textContent = text
        item?.node.remove()
        item = { node, signature }
        copies.set(key, item)
      }
      desired.push(item.node)
      disabledCopies.set(item.node, disabled)
    }
    for (const node of source.querySelectorAll<HTMLStyleElement | HTMLLinkElement>('style, link[rel~="stylesheet"]')) {
      const tag = node.tagName.toLowerCase()
      const attributes: [string, string][] = Array.from(node.attributes, attribute => [attribute.name, attribute.value])
      const baseUrl = node.baseURI || source.baseURI
      if (tag === 'link') {
        const href = node.getAttribute('href')
        if (!href) continue
        try {
          const absolute = new URL(href, baseUrl).href
          const attribute = attributes.find(([name]) => name === 'href')
          if (attribute) attribute[1] = absolute
        } catch { continue }
      }
      const text = tag === 'style' ? rebaseDetachedCss(sheetText(node.sheet, node.textContent || ''), baseUrl) : ''
      add(node, tag, attributes, text, Boolean(node.disabled || node.sheet?.disabled))
    }
    for (const sheet of source.adoptedStyleSheets || []) {
      const text = rebaseDetachedCss(sheetText(sheet), source.baseURI)
      add(sheet, 'style', sheet.media?.mediaText ? [['media', sheet.media.mediaText]] : [], text, sheet.disabled)
    }
    for (const [key, item] of copies) if (!active.has(key)) { item.node.remove(); copies.delete(key) }
    const existing = Array.from(target.head.querySelectorAll('[data-shipos-window-style]'))
    if (existing.length !== desired.length || existing.some((node, index) => node !== desired[index])) {
      for (const node of desired) target.head.appendChild(node)
    }
    // Inline styles have no sheet until attached; setting disabled earlier is ignored.
    for (const node of desired) (node as HTMLStyleElement | HTMLLinkElement).disabled = disabledCopies.get(node) || false
  }
  sync()
  const observer = new MutationObserver(sync)
  observer.observe(source.head, { childList: true, subtree: true, characterData: true, attributes: true })
  return { sync, dispose: () => observer.disconnect() }
}

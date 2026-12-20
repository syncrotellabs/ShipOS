import { mirrorDetachedStyles } from './detachedStyles.ts'

export type DetachedWindow = { window: Window; container: HTMLElement; close: () => void }

// Open only from a user click. The child contains a portal, not a second app/session.
export function openDetachedWindow(title: string, onClosed: () => void, source: Window = window): DetachedWindow {
  const child = source.open('', '_blank', 'popup=yes,width=760,height=820,resizable=yes,scrollbars=yes')
  if (!child || child.closed) throw new Error('The browser blocked the new window. Allow pop-ups for ShipOS, then try Pop out again. Your draft is still here.')
  let disposed = false
  let timer: number | undefined
  let styles: ReturnType<typeof mirrorDetachedStyles> | undefined
  let stylePoll = 0
  const parentClosing = (event: PageTransitionEvent) => {
    cleanup(true)
    // A bfcache restore must render the docked UI, not a portal into a closed child.
    if (event.persisted) onClosed()
  }
  const childClosing = () => {
    if (disposed) return
    cleanup(false)
    onClosed()
  }
  const handleKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return
    const target = event.target as Element | null
    const typing = typeof target?.closest === 'function' && target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')
    if (event.key !== 'Escape' && !(event.code === 'Backquote' && !typing)) return
    event.preventDefault()
    childClosing()
    child.close()
    source.focus()
  }
  const cleanup = (close: boolean) => {
    if (disposed) return
    disposed = true
    if (timer !== undefined) source.clearInterval(timer)
    styles?.dispose()
    child.removeEventListener('pagehide', childClosing)
    child.removeEventListener('beforeunload', childClosing)
    child.removeEventListener('keydown', handleKey)
    source.removeEventListener('pagehide', parentClosing)
    if (close && !child.closed) child.close()
  }
  try {
    // No opener API, tokens, storage copies, or executable HTML are needed by the child.
    child.opener = null
    const doc = child.document
    doc.title = title
    doc.documentElement.lang = source.document.documentElement.lang || 'en'
    doc.body.className = 'shiposDetachedDocument'
    const viewport = doc.createElement('meta')
    viewport.name = 'viewport'
    viewport.content = 'width=device-width, initial-scale=1'
    doc.head.appendChild(viewport)
    styles = mirrorDetachedStyles(source.document, doc)
    const container = doc.createElement('div')
    container.className = 'shiposDetachedRoot'
    doc.body.appendChild(container)
    child.addEventListener('pagehide', childClosing)
    child.addEventListener('beforeunload', childClosing)
    child.addEventListener('keydown', handleKey)
    source.addEventListener('pagehide', parentClosing)
    timer = source.setInterval(() => {
      if (child.closed) childClosing()
      else if (++stylePoll % 4 === 0) styles?.sync()
    }, 500)
    child.focus()
    return { window: child, container, close: () => cleanup(true) }
  } catch (error) {
    cleanup(true)
    throw new Error(`Could not open the ShipOS window. Your draft is still here. ${error instanceof Error ? error.message : ''}`.trim())
  }
}

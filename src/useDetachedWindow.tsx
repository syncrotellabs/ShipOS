import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { openDetachedWindow, type DetachedWindow } from './detachedWindow'
import './detached-window.css'

export function useDetachedWindow(title: string, active = true, placement: 'top' | 'bottom' = 'bottom') {
  const [detached, setDetached] = useState<DetachedWindow | null>(null)
  const [windowError, setWindowError] = useState('')
  const current = useRef<DetachedWindow | null>(null)
  const mounted = useRef(true)
  const dock = () => {
    const previous = current.current
    current.current = null
    if (mounted.current) setDetached(null)
    previous?.close()
    if (previous) window.focus()
  }
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; current.current?.close(); current.current = null }
  }, [])
  useEffect(() => { if (!active) dock() }, [active])
  const popOut = () => {
    if (current.current && !current.current.window.closed) { current.current.window.focus(); return }
    setWindowError('')
    try {
      const next = openDetachedWindow(title, () => {
        current.current = null
        if (mounted.current) setDetached(null)
      })
      current.current = next
      setDetached(next)
    } catch (error) { setWindowError((error as Error).message) }
  }
  return {
    detached: Boolean(detached), targetWindow: detached?.window, windowError, popOut, dock,
    render: (content: ReactNode) => detached ? <>
      <aside className="shiposDetachedPlaceholder" data-position={placement} aria-label={`${title} detached window controls`}>
        <strong>{title}</strong><span>Chat is open in a separate window.</span>
        <div className="shiposWindowActions"><button type="button" onClick={() => { if (detached.window.closed) dock(); else detached.window.focus() }}>Focus window</button><button type="button" onClick={dock}>Dock in ShipOS</button></div>
      </aside>
      {createPortal(content, detached.container)}
    </> : content,
  }
}

import { useEffect, useRef, useState } from 'react'
import { localApi } from './localState'
import { fleetIsLive, type FleetSnapshot } from './armada'
import './comms.css'

type CommsMessage = { id: string; at: string; direction: string; text: string; status: string; recipientId?: string }
type CommsStatus = { worldId: string; sessionId: string; enabled: boolean; available: boolean; connected: boolean; messages: CommsMessage[] }
export function CommsWindow({ worldId, recipientId, onClose }: { worldId: string; recipientId?: string; onClose: () => void }) {
  const [status, setStatus] = useState<CommsStatus | null>(null)
  const [fleet, setFleet] = useState<FleetSnapshot | null>(null)
  const [target, setTarget] = useState(recipientId || '')
  const [draft, setDraft] = useState('')
  const [history, setHistory] = useState<{ role: 'user' | 'assistant'; content: string }[]>([])
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [feedError, setFeedError] = useState('')
  const [notice, setNotice] = useState('')
  const pending = useRef<{ signature: string; id: string } | null>(null)
  const alive = useRef(true)
  const transcript = useRef<HTMLDivElement>(null)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useEffect(() => { setTarget(recipientId || ''); setHistory([]); setReply('') }, [recipientId, worldId])
  useEffect(() => { setHistory([]); setReply(''); setNotice('') }, [target, status?.sessionId])
  useEffect(() => {
    let cancelled = false, loading = false
    const refresh = async () => {
      if (loading) return
      loading = true
      try {
        const [next, ships] = await Promise.all([localApi<CommsStatus>('/api/admin/comms'), localApi<FleetSnapshot>(`/api/fleet?worldId=${encodeURIComponent(worldId)}`)])
        if (!cancelled) { setStatus(next); setFleet(ships); setFeedError('') }
      } catch (failure) { if (!cancelled) setFeedError((failure as Error).message) }
      finally { loading = false }
    }
    void refresh()
    const timer = window.setInterval(() => void refresh(), 2000)
    return () => { cancelled = true; window.clearInterval(timer) }
  }, [worldId])
  useEffect(() => { if (transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight }, [history])
  const selected = fleet?.observations.find(item => item.grid.id === target)
  const current = status?.connected && status.worldId === worldId && !feedError && (!target || (selected && fleetIsLive(selected)))
  const send = async (ai: boolean) => {
    if (busy || !current || !draft.trim()) return
    setBusy(true); setError(''); setNotice('')
    const message = draft.trim()
    const body = { worldId, sessionId: status!.sessionId, recipientId: target, message }
    try {
      if (ai) {
        const result = await localApi<{ reply: string }>('/api/admin/comms/ai', { ...body, history: history.slice(-10) })
        if (!alive.current) return
        setHistory(items => [...items.slice(-10), { role: 'user', content: message }, { role: 'assistant', content: result.reply }]); setReply(result.reply); setDraft('')
        setNotice('AI reply only. Use “Use reply in composer” to review and send it to game chat.')
      } else {
        const signature = JSON.stringify(body)
        if (pending.current?.signature !== signature) pending.current = { signature, id: `console-${crypto.randomUUID()}` }
        const result = await localApi<CommsMessage>('/api/admin/comms/send', { ...body, id: pending.current.id })
        if (!alive.current) return
        setNotice(`Message ${result.status}. Collector acceptance does not confirm it appeared on screen.`)
        setStatus(previous => previous ? { ...previous, messages: [...previous.messages.filter(item => item.id !== result.id), result] } : previous)
        setDraft(''); pending.current = null
      }
    } catch (failure) { if (alive.current) setError((failure as Error).message) }
    finally { if (alive.current) setBusy(false) }
  }
  return <section role="dialog" aria-modal="false" aria-label="ShipOS communications" className="shiposComms">
    <header><div><strong>SHIPOS // COMMS</strong><small>{current ? 'GAME LINK ACTIVE' : 'STALE / UNAVAILABLE'} · PRIVATE LOCAL CONSOLE</small></div><button onClick={onClose} aria-label="Close communications">×</button></header>
    <div className="shiposCommsBody">
      <label>Address / AI context<select disabled={busy} value={target} onChange={event => setTarget(event.target.value)}><option value="">Fleet command · player</option>{fleet?.observations.map(item => <option key={item.grid.id} value={item.grid.id}>{item.grid.name}{fleetIsLive(item) ? '' : ' · LAST KNOWN'}</option>)}{target && !selected && <option value={target}>{target} · unavailable</option>}</select></label>
      <p>Game chat sends display text as ShipOS. Selecting a vessel adds its address; it does not contact an autonomous NPC, steer the ship, or execute a slash command. AI uses that vessel’s telemetry and Covenant mission records.</p>
      {target && <small>In game: <code>/shipos hail {target} mission status</code></small>}
      <div className="shiposCommsTranscript" ref={transcript} role="log" aria-label="Local AI conversation">{history.map((item, index) => <p key={index}><b>{item.role === 'user' ? 'COMMAND' : 'SHIPOS AI'} &gt;</b> {item.content}</p>)}</div>
      <label>Message<textarea autoFocus rows={3} value={draft} onChange={event => setDraft(event.target.value)} maxLength={4000} placeholder="Mission status, technical question, or message to game chat…" disabled={busy} /></label>
      <div className="shiposCommsActions"><button disabled={busy || !current || !draft.trim()} onClick={() => void send(true)}>{busy ? 'Working…' : 'Ask onboard AI'}</button><button disabled={busy || !current || !status?.enabled || !status.available || !draft.trim() || draft.trim().length > 600} onClick={() => void send(false)}>Send to SE chat</button>{reply && <button disabled={busy} onClick={() => setDraft(reply)}>Use reply in composer</button>}</div>
      {!status?.enabled && <small>For game delivery, enable “In-game ShipOS comms” in Configuration. AI discussion remains separate.</small>}
      <small>Game chat: 600-character limit · AI: 4,000-character prompt limit · no offline replay</small>
      {(error || feedError) && <p role="alert">{error || feedError}</p>}{notice && <p role="status">{notice}</p>}
      <details><summary>Game link log · {status?.messages.length || 0}</summary><div className="shiposCommsTranscript">{status?.messages.slice(-30).map(item => <p key={item.id}><small>{new Date(item.at).toLocaleTimeString()} · {item.direction} · {item.status}</small>{item.text}</p>)}</div></details>
    </div>
  </section>
}

import { useEffect, useRef, useState } from 'react'
import { localApi } from './localState'
import { fleetIsLive, type FleetSnapshot } from './armada'
import { useDetachedWindow } from './useDetachedWindow'
import './comms.css'

type CommsMessage = { id: string; at: string; direction: string; text: string; status: string; recipientId?: string }
type CommsStatus = { worldId: string; sessionId: string; enabled: boolean; available: boolean; connected: boolean; messages: CommsMessage[] }
export function CommsWindow({ worldId, recipientId, recipientRequestId, open = true, incomingDraft, onClose }: { worldId: string; recipientId?: string; recipientRequestId?: string; open?: boolean; incomingDraft?: { id: string; text: string }; onClose: () => void }) {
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
  const [handledDraftId, setHandledDraftId] = useState('')
  const [handledRecipient, setHandledRecipient] = useState(recipientId)
  const [handledRecipientRequest, setHandledRecipientRequest] = useState(recipientRequestId)
  const alive = useRef(true)
  const input = useRef<HTMLTextAreaElement>(null)
  const transcript = useRef<HTMLDivElement>(null)
  const popout = useDetachedWindow('ShipOS · game chat & AI', open)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useEffect(() => {
    if (busy || (recipientId === handledRecipient && recipientRequestId === handledRecipientRequest)) return
    setTarget(recipientId || ''); setHistory([]); setReply(''); setHandledRecipient(recipientId); setHandledRecipientRequest(recipientRequestId)
  }, [recipientId, handledRecipient, recipientRequestId, handledRecipientRequest, busy])
  useEffect(() => { setHistory([]); setReply(''); setNotice('') }, [target, status?.sessionId])
  useEffect(() => {
    if (!open) return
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
    const timerHost = popout.targetWindow || window
    const timer = timerHost.setInterval(() => void refresh(), 2000)
    return () => { cancelled = true; timerHost.clearInterval(timer) }
  }, [worldId, open, popout.targetWindow])
  useEffect(() => { if (transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight }, [history, open, popout.detached])
  useEffect(() => {
    if (!open) return
    const host = input.current?.ownerDocument.defaultView || window
    const frame = host.requestAnimationFrame(() => input.current?.focus())
    return () => host.cancelAnimationFrame(frame)
  }, [open, popout.detached])
  useEffect(() => {
    if (incomingDraft && incomingDraft.id !== handledDraftId && !busy && !draft.trim()) {
      setDraft(incomingDraft.text); setHandledDraftId(incomingDraft.id); setNotice('AI terminal draft loaded. Review the address and text before sending; nothing has been sent to game chat.')
    }
  }, [incomingDraft, handledDraftId, busy, draft])
  const selected = fleet?.observations.find(item => item.grid.id === target)
  const current = status?.connected && status.worldId === worldId && !feedError && handledRecipient === recipientId && handledRecipientRequest === recipientRequestId && (!target || (selected && fleetIsLive(selected)))
  const send = async (ai: boolean) => {
    if (busy || !current || !draft.trim() || draft.trim().length > (ai ? 4000 : 600)) return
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
  if (!open) return null
  return popout.render(<section role="dialog" aria-modal="false" aria-label="ShipOS communications" className="shiposComms">
    <header><div><strong>SHIPOS // COMMS</strong><small>{current ? 'GAME LINK ACTIVE' : 'STALE / UNAVAILABLE'} · PRIVATE LOCAL CONSOLE</small></div><div className="shiposWindowActions"><button type="button" onClick={popout.detached ? popout.dock : popout.popOut}>{popout.detached ? 'Dock in ShipOS' : 'Pop out'}</button><button onClick={onClose} aria-label="Close communications">×</button></div></header>
    <div className="shiposCommsBody">
      {popout.detached && <p className="shiposWindowNotice">Keep the main ShipOS tab open. Closing this window or pressing Esc docks it without losing your draft.</p>}
      {popout.windowError && <p role="alert">{popout.windowError}</p>}
      <label>Address / AI context<select disabled={busy} value={target} onChange={event => setTarget(event.target.value)}><option value="">Fleet command · player</option>{fleet?.observations.map(item => <option key={item.grid.id} value={item.grid.id}>{item.grid.name}{fleetIsLive(item) ? '' : ' · LAST KNOWN'}</option>)}{target && !selected && <option value={target}>{target} · unavailable</option>}</select></label>
      <p>Game chat sends display text as ShipOS. Selecting a vessel adds its address; it does not contact an autonomous NPC, steer the ship, or execute a slash command. AI uses that vessel’s telemetry and Covenant mission records.</p>
      {target && <small>In game: <code>/shipos hail {target} mission status</code></small>}
      <div className="shiposCommsTranscript" ref={transcript} role="log" aria-label="Local AI conversation">{history.map((item, index) => <p key={index}><b>{item.role === 'user' ? 'COMMAND' : 'SHIPOS AI'} &gt;</b> {item.content}</p>)}</div>
      {incomingDraft && incomingDraft.id !== handledDraftId && <section className="shiposIncomingDraft" aria-label="Incoming AI terminal draft"><strong>AI terminal draft · not sent</strong><p>Your current composer text is preserved. Choose how to use this reply.</p><pre>{incomingDraft.text}</pre><div className="shiposCommsActions"><button disabled={busy} onClick={() => { setDraft(incomingDraft.text); setHandledDraftId(incomingDraft.id) }}>Replace composer</button><button disabled={busy} onClick={() => { setDraft(previous => `${previous}\n\n${incomingDraft.text}`); setHandledDraftId(incomingDraft.id) }}>Append to composer</button><button onClick={() => setHandledDraftId(incomingDraft.id)}>Dismiss draft</button></div></section>}
      <label>Message<textarea ref={input} rows={4} value={draft} onChange={event => setDraft(event.target.value)} placeholder="Mission status, technical question, or message to game chat…" disabled={busy} /></label>
      <div className="shiposCommsActions"><button disabled={busy || !current || !draft.trim() || draft.trim().length > 4000} onClick={() => void send(true)}>{busy ? 'Working…' : 'Ask onboard AI'}</button><button disabled={busy || !current || !status?.enabled || !status.available || !draft.trim() || draft.trim().length > 600} onClick={() => void send(false)}>Send to SE chat</button>{reply && <button disabled={busy} onClick={() => setDraft(reply)}>Use reply in composer</button>}</div>
      {!status?.enabled && <small>For game delivery, enable “In-game ShipOS comms” in Configuration. AI discussion remains separate.</small>}
      <small>{draft.trim().length} characters · Game chat: 600 limit · AI: 4,000 limit · no offline replay</small>
      {(error || feedError) && <p role="alert">{error || feedError}</p>}{notice && <p role="status">{notice}</p>}
      <details><summary>Game link log · {status?.messages.length || 0}</summary><div className="shiposCommsTranscript">{status?.messages.slice(-30).map(item => <p key={item.id}><small>{new Date(item.at).toLocaleTimeString()} · {item.direction} · {item.status}</small>{item.text}</p>)}</div></details>
    </div>
  </section>)
}

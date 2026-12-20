import { useEffect, useRef, useState, type FormEvent } from 'react'
import QRCode from 'qrcode'
import { ShipOSPage } from './ShipOSPage'
import { CommsWindow } from './CommsWindow'
import { useDetachedWindow } from './useDetachedWindow'
import { downloadRecovery, initializeLocalState, localApi, synchronize, usePersistentState } from './localState'
import type { LocalSession, WorldState } from './localState'
import { MissionSyncSettings, missionSyncLabel, type MissionSyncStatus } from './MissionSyncSettings'

type Status = {
  version: string; worldId: string; worldName: string; dataDir?: string
  telemetry: { connected: boolean; stamp: string | null; error: string; stableWorldIdentity: boolean; watchFile?: string }
  sharing: { enabled: boolean; url: string | null; address: string | null; addresses?: string[] }
  ai: { enabled: boolean; model: string; host: string }
  gameChat: { enabled: boolean; proactiveMinutes: number; available: boolean; lastRequestAt: string | null; lastReplyAt: string | null; nextProactiveAt: string | number | null; error: string }
  gameBridge: { connected: boolean; deviceId: string | null }
  relay: { enabled: boolean; configured: boolean; connected: boolean; url: string; lastSuccessAt: string | null; error: string }
  missionSync?: MissionSyncStatus
}
type Device = { id: string; label: string; role: 'editor' }
type BridgeDevice = { id: string; label: string; createdAt: string; lastSeenAt: string | null }
type NewBridge = BridgeDevice & { token: string; bridgeUrl: string }
type TerminalMessage = { id: string; role: 'user' | 'assistant'; content: string }
type TerminalReply = { reply: string; providerName: string; modelName: string; createdAt: string }
const fallbackVersion = '0.2.0-beta.25'
const gamePcSetupCommand = `git clone https://github.com/syncrotellabs/ShipOS.git
cd ShipOS
& .\\public\\shipos\\addons\\shipos-local-telemetry-mod\\install-shipos-local-telemetry-mod.cmd`
let bootPromise: Promise<{ session: LocalSession; world: WorldState }> | undefined
function boot() {
  return bootPromise ??= (async () => {
    const token = new URLSearchParams(window.location.hash.slice(1)).get('pair')
    if (token) {
      window.history.replaceState({}, '', window.location.pathname + window.location.search)
      await localApi('/api/pair/claim', { token, label: /iPad|iPhone|Macintosh/.test(navigator.userAgent) ? 'Apple tablet / browser' : 'Tablet / browser' })
    }
    const session = await localApi<LocalSession>('/api/session')
    const world = await localApi<WorldState>('/api/state')
    initializeLocalState(session, world)
    return { session, world }
  })()
}

export function BetaNotice() {
  const dialog = useRef<HTMLDialogElement>(null)
  const [accepted, setAccepted] = useState(() => localStorage.getItem('shipos-beta-notice-v2') === 'accepted')
  useEffect(() => { if (!accepted && dialog.current && !dialog.current.open) dialog.current.showModal() }, [accepted])
  if (accepted) return null
  return <dialog className="betaDialog" ref={dialog} aria-labelledby="beta-title" onCancel={event => event.preventDefault()}>
    <span className="betaEyebrow">Welcome aboard · 0.2 beta</span>
    <h2 id="beta-title">Your ship. Your missions.<br />Still a work in progress.</h2>
    <p>ShipOS is a free, open-source companion for local, single-player Space Engineers.</p>
    <p><strong>Mission tools and AI advice are experimental.</strong> Plans and ledger entries are not live game facts. NPC deployment is a separate local-only action requiring in-game approval.</p>
    <p>Your records stay on the ShipOS host by default. Optional tablet sharing works on your trusted local network; an explicitly enabled Echoboard relay can send game telemetry and GPS coordinates over HTTPS for remote viewing. A separate private mission-sync grant can synchronize your world’s mission records with the owner-only hosted console. Optional AI can run on this PC or another computer on your private network.</p>
    <p className="betaMuted">Back up important stories. If telemetry goes stale, the screen shows the last known reading.</p>
    <button autoFocus className="betaPrimary" onClick={() => { localStorage.setItem('shipos-beta-notice-v2', 'accepted'); dialog.current?.close(); setAccepted(true) }}>Got it — let’s play</button>
  </dialog>
}

export function MissionStart({ viewer }: { viewer: boolean }) {
  const [mission, setMission] = usePersistentState('shipos-mission', { title: '', goal: '', startedAt: '' })
  const [title, setTitle] = useState('')
  const [goal, setGoal] = useState('')
  if (mission.startedAt) return <section className="betaMission"><span className="betaEyebrow">Mission brief · player-defined</span><h2>{mission.title}</h2><p>{mission.goal || 'No goal recorded yet. Explore at your own pace.'}</p></section>
  return <section className="betaMission">
    <span className="betaEyebrow">A clean slate</span><h2>One engineer. A planet. Your next move.</h2>
    <p>Start from your Star System surface landing. No assumed crew, wealth, or contracts. Record your goals and build a crew as you go.</p>
    <form onSubmit={event => { event.preventDefault(); setMission({ title: title.trim() || 'A new beginning', goal: goal.trim(), startedAt: new Date().toISOString() }) }}>
      <fieldset disabled={viewer}><label>Mission name<input value={title} onChange={event => setTitle(event.target.value)} maxLength={100} placeholder="A new beginning" /></label>
      <label>First small goal<input value={goal} onChange={event => setGoal(event.target.value)} maxLength={500} placeholder="Find shelter, establish power, explore…" /></label>
      <button className="betaPrimary">Save mission brief</button></fieldset>
    </form>
  </section>
}

function terminalHistory(messages: TerminalMessage[]) {
  const history: { role: TerminalMessage['role']; content: string }[] = []
  let characters = 0
  for (let index = messages.length - 1; index >= 0 && history.length < 12; index--) {
    const content = messages[index].content.trim().slice(0, 4000)
    if (!content || characters + content.length > 18000) break
    history.unshift({ role: messages[index].role, content })
    characters += content.length
  }
  return history
}

function AiTerminal({ open, onClose, status, onComposeGameChat }: { open: boolean; onClose: () => void; status: Status | null; onComposeGameChat?: (text: string) => void }) {
  const [messages, setMessages] = useState<TerminalMessage[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const popout = useDetachedWindow('ShipOS · AI terminal', open, 'top')
  useEffect(() => {
    if (!open) return
    const host = input.current?.ownerDocument.defaultView || window
    const frame = host.requestAnimationFrame(() => input.current?.focus())
    return () => host.cancelAnimationFrame(frame)
  }, [open, popout.detached])
  useEffect(() => {
    if (!open || !log.current) return
    log.current.scrollTop = log.current.scrollHeight
  }, [messages, busy, open, popout.detached])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const message = draft.trim()
    if (!message || busy) return
    if (!status?.ai.enabled || !status.ai.model) {
      setError('AI is offline. Configure and enable Ollama in the Configuration drawer first.')
      return
    }
    const previous = terminalHistory(messages)
    const userMessage: TerminalMessage = { id: `user-${Date.now()}-${Math.random()}`, role: 'user', content: message }
    setMessages(current => [...current, userMessage])
    setDraft('')
    setError('')
    setBusy(true)
    try {
      const result = await localApi<TerminalReply>('/api/ai/terminal', { message, history: previous })
      setMessages(current => [...current, { id: `assistant-${Date.now()}-${Math.random()}`, role: 'assistant', content: result.reply.trim() || 'No response received.' }])
    } catch (error) {
      setError(error instanceof Error ? error.message : 'The AI terminal request failed.')
    } finally {
      setBusy(false)
    }
  }

  if (!open) return null
  return popout.render(<section className="betaAiTerminal" role="dialog" aria-label="ShipOS AI terminal">
    <header>
      <div><strong>SHIPOS // AI TERMINAL</strong><span>{status?.ai.enabled && status.ai.model ? `${status.ai.model} · ${status.ai.host === '127.0.0.1' ? 'this PC' : status.ai.host}` : 'AI OFFLINE'}</span></div>
      <div><button type="button" onClick={popout.detached ? popout.dock : popout.popOut}>{popout.detached ? 'Dock in ShipOS' : 'Pop out'}</button><button type="button" onClick={() => { setMessages([]); setError('') }} disabled={busy || messages.length === 0}>Clear</button><button type="button" onClick={onClose} aria-label="Close AI terminal">×</button></div>
    </header>
    <div className="betaAiTerminalLog" role="log" aria-live="polite" ref={log}>
      <p className="betaAiTerminalBoot">SHIPOS LOCAL TERMINAL READY<br />Live telemetry context: {status?.telemetry.connected ? 'CONNECTED' : 'STALE / UNAVAILABLE'}<br />{popout.detached ? 'Keep the main ShipOS tab open. Closing this window or pressing Esc docks it without losing your conversation.' : 'Press ESC to close. The ~ shortcut is inactive while typing.'}</p>
      {popout.windowError && <p role="alert" className="shiposWindowError">{popout.windowError}</p>}
      {messages.map(message => <article key={message.id} className={message.role}><b>{message.role === 'user' ? 'YOU' : 'SHIPOS'} &gt;</b><div><p>{message.content}</p>{message.role === 'assistant' && onComposeGameChat && <button type="button" className="shiposReplyComposer" onClick={() => onComposeGameChat(message.content)}>Use in game composer</button>}</div></article>)}
      {busy && <p className="betaAiTerminalBusy">SHIPOS &gt; processing<span aria-hidden="true">_</span></p>}
      {error && <p className="betaAiTerminalError" role="alert">ERROR &gt; {error}</p>}
    </div>
    <form onSubmit={submit}>
      <label htmlFor="shipos-ai-terminal-input">YOU &gt;</label>
      <textarea id="shipos-ai-terminal-input" ref={input} value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={event => {
        if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit() }
      }} rows={2} maxLength={4000} disabled={busy || !status?.ai.enabled} placeholder={status?.ai.enabled ? 'Message ShipOS…' : 'Enable Ollama in Configuration to use the terminal.'} />
      <button type="submit" className="betaPrimary" disabled={busy || !draft.trim() || !status?.ai.enabled}>{busy ? 'Working…' : 'Transmit'}</button>
    </form>
  </section>)
}

function LocalSettings({ session, status, openedWorldId, refresh }: { session: LocalSession; status: Status | null; openedWorldId: string; refresh: () => Promise<void> }) {
  const [address, setAddress] = useState('')
  const [qr, setQr] = useState('')
  const [pairUrl, setPairUrl] = useState('')
  const [expires, setExpires] = useState(0)
  const [devices, setDevices] = useState<Device[]>([])
  const [bridgeDevices, setBridgeDevices] = useState<BridgeDevice[]>([])
  const [bridgeLabel, setBridgeLabel] = useState('Space Engineers PC')
  const [newBridge, setNewBridge] = useState<NewBridge | null>(null)
  const [model, setModel] = useState(status?.ai.model || '')
  const [aiHost, setAiHost] = useState(status?.ai.host || '127.0.0.1')
  const [gameChatEnabled, setGameChatEnabled] = useState(Boolean(status?.gameChat.enabled))
  const [proactiveMinutes, setProactiveMinutes] = useState(status?.gameChat.proactiveMinutes || 0)
  const [relayToken, setRelayToken] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [resetText, setResetText] = useState('')
  const [now, setNow] = useState(Date.now())
  const admin = session.role === 'admin'
  const refreshAdminDevices = async () => {
    const [paired, bridges] = await Promise.all([
      localApi<Device[]>('/api/admin/devices'),
      localApi<BridgeDevice[]>('/api/admin/bridge-devices'),
    ])
    setDevices(paired); setBridgeDevices(bridges)
  }
  useEffect(() => {
    if (admin) void refreshAdminDevices().catch(() => undefined)
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [admin])
  useEffect(() => { setModel(status?.ai.model || '') }, [status?.ai.model])
  useEffect(() => { setAiHost(status?.ai.host || '127.0.0.1') }, [status?.ai.host])
  useEffect(() => { setGameChatEnabled(Boolean(status?.gameChat.enabled)); setProactiveMinutes(status?.gameChat.proactiveMinutes || 0) }, [status?.gameChat.enabled, status?.gameChat.proactiveMinutes])
  const act = async (fn: () => Promise<void>) => {
    setBusy(true); setMessage('')
    try { await fn(); await refresh(); if (admin) await refreshAdminDevices() }
    catch (error) { setMessage((error as Error).message) }
    finally { setBusy(false) }
  }
  const selectedAddress = address || status?.sharing.address || status?.sharing.addresses?.[0] || ''
  if (!admin) return <section className="betaSettingsSection"><h3>Paired play screen</h3><p>Mission read/write is enabled automatically. There is no account or login; changes are saved on the ShipOS host. Sharing, backups, device revocation, and AI configuration stay on that computer.</p></section>
  return <div className="betaSettings">
    <section className="betaSettingsSection"><h3>iPad & local-network sharing</h3>
      <p>Use only a trusted home network. This beta uses local HTTP, not encrypted HTTPS. Never forward its port to the internet.</p>
      <p><strong>The QR connects a browser or tablet only. It does not connect Space Engineers.</strong> Use the Remote gaming-PC bridge below for the game.</p>
      <label>PC network address<select value={address || status?.sharing.address || status?.sharing.addresses?.[0] || ''} onChange={event => setAddress(event.target.value)}>{status?.sharing.addresses?.map(ip => <option key={ip}>{ip}</option>)}</select></label>
      <div className="betaActions"><button disabled={busy || !status?.sharing.addresses?.length} onClick={() => void act(async () => {
        await localApi('/api/admin/sharing', { enabled: !status?.sharing.enabled, address: address || status?.sharing.address || status?.sharing.addresses?.[0] }); setQr(''); setPairUrl('')
      })}>{status?.sharing.enabled ? 'Turn sharing off' : 'Enable local sharing'}</button>
      <button disabled={busy || !status?.sharing.enabled} onClick={() => void act(async () => {
        const pair = await localApi<{ url: string; expires: number }>('/api/admin/pair', {})
        setQr(await QRCode.toDataURL(pair.url, { width: 320, margin: 2, color: { dark: '#102329', light: '#ffffff' } })); setPairUrl(pair.url); setExpires(pair.expires)
      })}>Generate pairing QR</button></div>
      {qr && <div className="betaQr">{expires > now ? <><img src={qr} alt="Single-use ShipOS tablet pairing QR" /><p>Scan with an iPad/Android camera, or copy the link to another PC on the same network.<br />Single use · expires in {Math.ceil((expires - now) / 1000)} seconds · mission read/write included. No account or login.</p><label>Pairing link<input readOnly value={pairUrl} onFocus={event => event.currentTarget.select()} /></label><button disabled={busy} onClick={() => void navigator.clipboard.writeText(pairUrl).then(() => setMessage('Pairing link copied. Open it once on the other device.')).catch(() => setMessage('Automatic copy was blocked. Select the link above and copy it manually.'))}>Copy pairing link</button></> : <p>This QR has expired. Generate a new one.</p>}</div>}
      <p className="betaMuted">If Safari cannot connect, check Windows Firewall and Wi-Fi client isolation. Allow ShipOS only on a trusted private network. No public-network rule is installed automatically.</p>
      {devices.map(device => <div className="betaDevice" key={device.id}><span>{device.label}</span><b>Mission read + write</b><button onClick={() => void act(async () => { await localApi('/api/admin/devices', { id: device.id, revoke: true }) })}>Revoke</button></div>)}
    </section>
    <section className="betaSettingsSection"><h3>Optional private-network AI</h3><p>Ollama can run on this ShipOS computer or another computer on the same trusted private network. ShipOS accepts only <code>127.0.0.1</code> or a private IPv4 address and always uses port <code>11434</code>; public hosts and arbitrary URLs are rejected.</p>
      <label>AI computer IPv4 address<input value={aiHost} onChange={event => setAiHost(event.target.value)} placeholder="127.0.0.1 or 192.168.1.50" inputMode="decimal" maxLength={15} /></label>
      <label>Installed Ollama model name<input value={model} onChange={event => setModel(event.target.value)} placeholder="Exact model name installed on the AI computer" maxLength={160} /></label>
      <div className="betaActions"><button disabled={busy || !model.trim() || !aiHost.trim()} onClick={() => void act(async () => { await localApi('/api/admin/ai', { model: model.trim(), host: aiHost.trim(), enabled: true }); setMessage('Private-network AI enabled. Open Mission control → Assistant & comms to use it.'); window.dispatchEvent(new Event('shipos:ai-settings')) })}>Enable AI computer</button><button disabled={busy} onClick={() => void act(async () => { await localApi('/api/admin/ai', { model: model.trim(), host: aiHost.trim() || '127.0.0.1', enabled: false }); window.dispatchEvent(new Event('shipos:ai-settings')) })}>Disable AI</button></div>
      <p className="betaMuted">{aiHost.trim() === '127.0.0.1' ? 'Ollama runs on this ShipOS host. Keep it on 127.0.0.1; the gaming PC connects to ShipOS on port 5174 and does not need access to Ollama port 11434.' : 'Remote prompts travel as unencrypted HTTP inside your LAN. Restrict Ollama and TCP 11434 to the trusted private network—never port-forward it.'}</p>
    </section>
    <section className="betaSettingsSection"><h3>Remote gaming-PC bridge</h3>
      <p>Run Space Engineers on another Windows computer while ShipOS and Ollama stay here. The bundled collector sends telemetry to this app and carries ShipOS chat replies back to the game over your trusted private network.</p>
      <p><strong>The bridge exchanges telemetry, local chat, and explicitly approved AiEnabled crew-spawn and sandbox-credit requests.</strong> Its key does not grant story, settings, block control, inventory, save, or hosted-relay access.</p>
      <ol className="betaSteps">
        <li>On this computer, create and copy the connection command below. ShipOS enables the selected private LAN address automatically.</li>
        <li>On the Windows gaming PC, close Space Engineers and download the Windows installer from <a href="https://shipos.echoboardhq.com/" target="_blank" rel="noreferrer">Echoboard ShipOS</a> (sign-in required).</li>
        <li>Select <strong>Gaming PC: connect to ShipOS running on my other computer</strong>, paste the entire connection command into the installer, and click <strong>Install ShipOS</strong>. No separate Git or Node installation is needed.</li>
        <li>Stop any old manual collector, reload your world with <strong>ShipOSLocalTelemetry</strong> enabled, and type <code>/shipos status</code> in game. Keep this ShipOS host awake.</li>
      </ol>
      <details><summary>Advanced: manual Git / Node setup</summary>
      <p>Install Git and Node.js 24 on the gaming PC, run these setup commands, then run the generated connection command from that clone. Leave the collector's PowerShell window open while playing.</p>
      <label className="betaCommand">First-time gaming-PC setup<textarea readOnly rows={4} value={gamePcSetupCommand} onFocus={event => event.currentTarget.select()} /></label>
      <div className="betaActions"><button disabled={busy} onClick={() => void navigator.clipboard.writeText(gamePcSetupCommand).then(() => setMessage('First-time gaming-PC setup commands copied.')).catch(() => setMessage('Automatic copy was blocked. Select the commands above and copy them manually.'))}>Copy first-time setup</button></div>
      </details>
      <label>Gaming PC label<input value={bridgeLabel} onChange={event => setBridgeLabel(event.target.value)} maxLength={80} placeholder="Space Engineers PC" /></label>
      <p className="betaMuted">ShipOS LAN address: {status?.sharing.url ? <code>{status.sharing.url}</code> : selectedAddress ? <code>http://{selectedAddress}:5174/ (will be enabled)</code> : 'No private address detected'}.</p>
      <div className="betaActions"><button className="betaPrimary" disabled={busy || !selectedAddress || !bridgeLabel.trim()} onClick={() => void act(async () => {
        if (!status?.sharing.enabled || status.sharing.address !== selectedAddress) {
          await localApi('/api/admin/sharing', { enabled: true, address: selectedAddress })
          setAddress(selectedAddress); setQr(''); setPairUrl('')
        }
        const created = await localApi<NewBridge>('/api/admin/bridge-devices', { label: bridgeLabel.trim() })
        setNewBridge(created); setMessage('Connection command ready. Copy it to the gaming PC now; the key will not be shown again.')
      })}>{status?.sharing.enabled && status.sharing.address === selectedAddress ? 'Create connection command' : 'Enable LAN & create connection command'}</button></div>
      {newBridge && <div className="betaBridgeCommand"><p><strong>Connection command ready — copy it now. The key is shown once.</strong></p><label className="betaCommand">Paste this entire command into the Windows installer's connection box<textarea readOnly rows={4} value={`node .\\runtime\\game-bridge.mjs --url "${newBridge.bridgeUrl}" --token "${newBridge.token}"`} onFocus={event => event.currentTarget.select()} /></label><button disabled={busy} onClick={() => void navigator.clipboard.writeText(`node .\\runtime\\game-bridge.mjs --url "${newBridge.bridgeUrl}" --token "${newBridge.token}"`).then(() => setMessage('Connection command copied. Paste it into the Windows installer; manual users may run it from their ShipOS clone.')).catch(() => setMessage('Automatic copy was blocked. Select the command above and copy it manually.'))}>Copy connection command</button><p className="betaMuted">Treat this key like a password. This LAN link uses HTTP; never port-forward TCP 5174.</p></div>}
      <p className={`betaBridgeStatus ${status?.gameBridge.connected ? 'live' : ''}`}><strong>{status?.gameBridge.connected ? 'Connected — telemetry and chat can move both ways.' : 'Waiting for gaming PC'}</strong>{!status?.gameBridge.connected && ' · Start the installed collector on Windows. If it cannot connect, check TCP 5174 on this host’s trusted-LAN firewall.'}</p>
      {bridgeDevices.map(device => <div className="betaDevice" key={device.id}><span>{device.label}</span><b>{device.id === status?.gameBridge.deviceId && status.gameBridge.connected ? 'Connected' : device.lastSeenAt ? `Last seen ${new Date(device.lastSeenAt).toLocaleString()}` : 'Never connected'}</b><button onClick={() => void act(async () => { await localApi('/api/admin/bridge-devices', { id: device.id, revoke: true }); if (newBridge?.id === device.id) setNewBridge(null) })}>Revoke</button></div>)}
    </section>
    <section className="betaSettingsSection"><h3>In-game ShipOS displays</h3>
      <p>Name an LCD with <code>[SHIPOS]</code> and put <code>navigation</code> or <code>location</code> on the first line of Custom Data. An active flight path shows the destination, current-to-target coordinates, remaining distance and cruise ETA. Clear the route to return to XYZ coordinates. Use <code>coordinates</code> to keep a panel on XYZ only.</p>
      <p className="betaMuted">Update the Windows collector and mod 2026.12.20.1, then save and reload the world. Navigation is display-only and needs the connected collector (or same-PC ShipOS host), not AI. ETA assumes constant planned cruise speed and excludes acceleration, braking and obstacles. A lost connection is marked LAST KNOWN / LINK STALE.</p>
    </section>
    <section className="betaSettingsSection"><h3>In-game ShipOS comms</h3>
      <p>Opt in to a local chat bridge between the bundled Space Engineers mod and your configured Ollama model. In game, type <code>/shipos status</code>, <code>/shipos &lt;message&gt;</code>, or <code>@ShipOS &lt;message&gt;</code>. Replies appear as ShipOS chat messages.</p>
      <p>Try <code>/shipos Where are we heading and what is our ETA?</code> to ask the AI on this host directly. <code>/shipos nav</code> shows the route without AI; <code>/shipos help</code> lists commands. Your browser can be closed while the helper and Ollama stay running.</p>
      <p><strong>This channel can read the current telemetry context and write text into local game chat only.</strong> It cannot steer, trigger blocks, move inventory, edit the save, or receive commands through the hosted relay.</p>
      <label>Proactive telemetry updates<select value={proactiveMinutes} onChange={event => setProactiveMinutes(Number(event.target.value))}><option value={0}>Off — reply only</option><option value={10}>At most every 10 minutes</option><option value={20}>At most every 20 minutes</option><option value={30}>At most every 30 minutes</option></select></label>
      <div className="betaActions"><button disabled={busy || !status?.ai.enabled || !status?.gameChat.available} onClick={() => void act(async () => {
        await localApi('/api/admin/game-chat', { enabled: true, proactiveMinutes }); setGameChatEnabled(true); setMessage('In-game ShipOS comms enabled. Reload the world after installing this mod update, then type /shipos status in game.')
      })}>{gameChatEnabled ? 'Update in-game comms' : 'Enable in-game comms'}</button><button disabled={busy || !gameChatEnabled} onClick={() => void act(async () => {
        await localApi('/api/admin/game-chat', { enabled: false, proactiveMinutes: 0 }); setGameChatEnabled(false); setMessage('In-game ShipOS comms disabled.')
      })}>Disable in-game comms</button></div>
      <p className="betaMuted">Status: {gameChatEnabled ? 'Enabled' : 'Off'}{status?.gameChat.error ? ` · ${status.gameChat.error}` : ''}{status?.gameChat.lastReplyAt ? ` · last reply ${new Date(status.gameChat.lastReplyAt).toLocaleString()}` : ''}.</p>
    </section>
    <section className="betaSettingsSection"><h3>Optional Echoboard telemetry relay</h3>
      <p>Send live Space Engineers telemetry to <code>shipos.echoboardhq.com</code> over outbound HTTPS. Anyone can watch the public map, labels, exact XYZ, course, horizon and synthetic FLIR without signing in. No inbound port or home-network forwarding is required.</p>
      <p><strong>Ship/GPS/contact labels, exact positions and the destination are public, including the last known snapshot after disconnecting.</strong> Full telemetry and hosted records remain private to the echoboard owner account. Authorized consoles share one destination and cruise speed per game world. Default telemetry keys do not upload mission records or Ollama prompts. Private mission records require the separate owner grant and local opt-in below. No steering, blocks, inventory, NPC deployment, or in-game credits can be controlled through the relay. Offline route changes are not queued; reconnect and try again.</p>
      <label>One-time relay key from the hosted administrator page<input type="password" autoComplete="off" value={relayToken} onChange={event => setRelayToken(event.target.value)} placeholder="shipos_relay_…" maxLength={80} /></label>
      <div className="betaActions"><button disabled={busy || status?.relay.enabled || !relayToken.trim()} onClick={() => void act(async () => {
        await localApi('/api/admin/relay', { enabled: true, token: relayToken.trim() }); setRelayToken(''); setMessage('Secure telemetry relay enabled. The next game packet will be uploaded.')
      })}>Enable secure relay</button><button disabled={busy || !status?.relay.enabled} onClick={() => void act(async () => {
        await localApi('/api/admin/relay', { enabled: false }); setRelayToken(''); setMessage('Telemetry relay disabled and its local key was erased.')
      })}>Disable &amp; forget key</button></div>
      <p className="betaMuted">Status: {status?.relay.connected ? 'Connected' : status?.relay.enabled ? status.relay.error || 'Waiting for the hosted service' : 'Off'}{status?.relay.lastSuccessAt ? ` · last upload ${new Date(status.relay.lastSuccessAt).toLocaleString()}` : ''}. Relay keys are created and revoked by a WordPress administrator at {status?.relay.url || 'https://shipos.echoboardhq.com'}.</p>
    </section>
    <MissionSyncSettings status={status?.missionSync} worldId={status?.worldId || ''} openedWorldId={openedWorldId} worldName={status?.worldName || ''} stableWorld={Boolean(status?.telemetry.stableWorldIdentity)} relayEnabled={Boolean(status?.relay.enabled)} refresh={refresh} />
    <section className="betaSettingsSection"><h3>Mission data & recovery</h3><p>SQLite database on this PC. Each identified game world has separate mission records. Reset and restore create a local snapshot first; the newest 30 snapshots are kept. When private mission sync is enabled, these records can also synchronize with Echoboard.</p>
      <p className="betaMuted">{status?.dataDir}</p>
      <div className="betaActions"><a href="/api/admin/backup" download>Download mission backup</a><button onClick={downloadRecovery}>Download unsaved draft</button>
      <label className="betaFile">Restore backup<input type="file" accept=".json,application/json" onChange={event => { const file = event.target.files?.[0]; if (!file) return; void act(async () => {
        if (file.size > 13000000) throw Error('Backup exceeds the 13 MB limit.')
        const backup = JSON.parse(await file.text())
        if (!window.confirm('Replace this world’s story with this backup? A snapshot of the current story will be kept.')) return
        await synchronize(); const state = await localApi<WorldState>('/api/state')
        await localApi('/api/admin/restore', { backup, worldId: state.worldId, expectedRevision: state.revision }); window.location.reload()
      }) }} /></label></div>
      <details><summary>Start over in this world</summary><p>Clears ShipOS mission records only, not your Space Engineers save or old browser profile.</p><label>Type NEW MISSION<input value={resetText} onChange={event => setResetText(event.target.value)} /></label><button className="betaDanger" disabled={busy || resetText !== 'NEW MISSION'} onClick={() => void act(async () => {
        await synchronize(); const state = await localApi<WorldState>('/api/state')
        await localApi('/api/admin/reset', { confirm: resetText, worldId: state.worldId, expectedRevision: state.revision }); window.location.reload()
      })}>Back up & reset missions</button></details>
    </section>
    {message && <p role="status" className="betaNotice">{message}</p>}
  </div>
}

export function App() {
  const [ready, setReady] = useState<{ session: LocalSession; world: WorldState } | null>(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState<Status | null>(null)
  const [page, setPage] = useState<'telemetry' | 'story' | 'fleet' | 'surface'>(() => { const page = new URLSearchParams(location.search).get('page'); return page === 'story' || page === 'fleet' || page === 'surface' ? page : 'telemetry' })
  const [terminalOpen, setTerminalOpen] = useState(false)
  const [comms, setComms] = useState<{ recipientId?: string } | null>(null)
  const [commsContext, setCommsContext] = useState<{ recipientId?: string; recipientRequestId?: string; incomingDraft?: { id: string; text: string } }>({})
  useEffect(() => { const url = new URL(location.href); url.searchParams.set('page', page); history.replaceState({}, '', url) }, [page])
  useEffect(() => {
    const open = (event: Event) => { if (ready?.session.role === 'admin') { const recipientId = (event as CustomEvent<{ recipientId?: string }>).detail?.recipientId; setTerminalOpen(false); setCommsContext(previous => ({ ...previous, recipientId, recipientRequestId: crypto.randomUUID() })); setComms({ recipientId }) } }
    window.addEventListener('shipos:open-comms', open)
    return () => window.removeEventListener('shipos:open-comms', open)
  }, [ready?.session.role])
  const refresh = async () => { setStatus(await localApi<Status>('/api/status')) }
  useEffect(() => {
    let cancelled = false
    void boot().then(result => { if (!cancelled) { setReady(result); void refresh().catch(() => undefined) } }).catch(error => { if (!cancelled) setError(error.message) })
    const timer = window.setInterval(() => { if (!cancelled) void refresh().catch(() => setStatus(current => current ? { ...current, telemetry: { ...current.telemetry, connected: false }, missionSync: current.missionSync ? { ...current.missionSync, connected: false, error: 'Cannot refresh the local helper status. Check the ShipOS connection.' } : undefined } : current)) }, 3000)
    return () => { cancelled = true; window.clearInterval(timer) }
  }, [])
  useEffect(() => {
    const toggleTerminal = (event: KeyboardEvent) => {
      if (event.repeat || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return
      if (event.key === 'Escape') { setTerminalOpen(false); setComms(null); return }
      if (event.code !== 'Backquote' && event.key !== '`' && event.key !== '~') return
      if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return
      if (document.querySelector('.betaDialog[open], .shipOsModalBackdrop')) return
      event.preventDefault()
      setTerminalOpen(current => !current)
    }
    window.addEventListener('keydown', toggleTerminal)
    return () => window.removeEventListener('keydown', toggleTerminal)
  }, [])
  const worldLabel = status?.worldName || ready?.world.name || 'Star System — awaiting world identity'
  return <>
    <header className={`betaHeader${page !== 'story' ? ' telemetry' : ''}`}><a href="/" className="betaBrand" aria-label={`ShipOS local beta version ${status?.version || fallbackVersion}; ${worldLabel}`}>SHIP<span className="betaBrandAccent">OS</span><span className="betaBrandMeta"><small>LOCAL BETA · v{status?.version || fallbackVersion}</small><small>{worldLabel}</small></span></a><nav aria-label="Main pages"><button aria-current={page === 'telemetry' ? 'page' : undefined} onClick={() => setPage('telemetry')}>Telemetry</button><button aria-current={page === 'surface' ? 'page' : undefined} onClick={() => setPage('surface')}>Surface navigation</button><button aria-current={page === 'fleet' ? 'page' : undefined} onClick={() => setPage('fleet')}>Fleet telemetry</button><button aria-current={page === 'story' ? 'page' : undefined} onClick={() => setPage('story')}>Covenant</button>{ready?.session.role === 'admin' && <button aria-expanded={Boolean(comms)} onClick={() => { setTerminalOpen(false); setComms(current => current ? null : {}) }}>Comms</button>}</nav><button type="button" className="betaTerminalToggle" aria-label="Toggle AI terminal" aria-expanded={terminalOpen} title="AI terminal · press the tilde key" onClick={() => setTerminalOpen(current => !current)}>~</button><span className={`betaConnection ${status?.telemetry.connected ? 'live' : ''}`}>{status?.telemetry.connected ? 'Game connected' : 'Waiting / stale'}</span></header>
    {ready ? <>
      {page === 'story' && <div className="betaStatus"><span>{worldLabel}</span><span>{ready.session.role === 'editor' ? 'Paired play screen' : 'ShipOS host console'}</span><span>{missionSyncLabel(status?.missionSync)}</span></div>}
      {(!status?.telemetry.stableWorldIdentity || status.worldId !== ready.world.worldId) && <p className={`betaNotice${page === 'telemetry' ? ' telemetry' : ''}`}>{status?.worldId !== ready.world.worldId && status ? 'World changed. Reload to open its separate records.' : ready.world.worldId !== 'unassigned-world' ? 'Waiting for fresh game telemetry. Your last selected world’s records remain available; game actions stay disabled until the current world is confirmed.' : 'Waiting for stable world identity. Enable the bundled telemetry mod and reload your world. Until then, records belong to an unassigned local profile.'}</p>}
      {page === 'story' && <details className="betaConfiguration"><summary>Mission brief & long-term goal</summary><MissionStart viewer={false} /></details>}
      <ShipOSPage readOnly={false} worldId={ready.world.worldId} experience={page === 'telemetry' ? 'navigation' : page === 'fleet' ? 'fleet' : page === 'surface' ? 'surface' : 'console'}
        configuration={<LocalSettings session={ready.session} status={status} openedWorldId={ready.world.worldId} refresh={refresh} />} />
    </> : <section className="betaMission"><h1>{error ? 'Let’s reconnect ShipOS' : 'Opening your local console…'}</h1><p>{error || 'Connecting to the helper on the ShipOS host.'}</p>{error && <><p>On a tablet, generate a fresh pairing QR on the ShipOS host. On that computer, launch ShipOS from its shortcut.</p><button onClick={() => window.location.reload()}>Retry</button></>}</section>}
    <footer className={`betaFooter${page === 'telemetry' ? ' telemetry' : ''}`}>Free & open source · MIT · No subscriptions · Local-first with optional secure telemetry relay</footer>
    <AiTerminal open={terminalOpen} onClose={() => setTerminalOpen(false)} status={status} onComposeGameChat={ready?.session.role === 'admin' ? text => { setCommsContext(previous => ({ ...previous, incomingDraft: { id: crypto.randomUUID(), text } })); setTerminalOpen(false); setComms({}) } : undefined} />
    {ready?.session.role === 'admin' && <CommsWindow key={ready.world.worldId} open={Boolean(comms)} worldId={ready.world.worldId} recipientId={commsContext.recipientId} recipientRequestId={commsContext.recipientRequestId} incomingDraft={commsContext.incomingDraft} onClose={() => setComms(null)} />}
    <BetaNotice />
  </>
}

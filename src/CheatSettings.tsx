import { useEffect, useRef, useState } from 'react'
import { localApi, synchronize } from './localState'

type CreditStatus = { credits: { available: boolean; reason: string }; requests: { id: string; kind: string; status: string; message: string }[] }
export function CheatSettings({ worldId, hosted, readOnly, balance, addLedger }: { worldId: string; hosted: boolean; readOnly: boolean; balance: number; addLedger: (amount: number) => void }) {
  const [amount, setAmount] = useState('1000000')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<CreditStatus | null>(null)
  const requestId = useRef(crypto.randomUUID())
  const value = Number(amount), valid = Number.isSafeInteger(value) && value > 0 && value <= 1_000_000_000
  useEffect(() => {
    if (hosted) return
    let cancelled = false
    const refresh = () => localApi<CreditStatus>('/api/crew').then(result => { if (!cancelled) setStatus(result) }).catch(() => { if (!cancelled) setStatus(null) })
    void refresh()
    const timer = window.setInterval(refresh, 3000)
    return () => { cancelled = true; window.clearInterval(timer) }
  }, [hosted, worldId])
  const pending = status?.requests.some(item => item.kind === 'credits' && !['confirmed', 'failed'].includes(item.status))
  const both = async () => {
    if (!valid || !window.confirm(`Add ${value.toLocaleString()} credits to your Space Engineers account and record the same amount in ShipOS? You must approve it separately in game.`)) return
    setBusy(true)
    try {
      await synchronize()
      const result = await localApi<{ message: string }>('/api/admin/cheats/credits', { worldId, amount: value, requestId: requestId.current })
      setNotice(result.message); requestId.current = crypto.randomUUID()
      setStatus(await localApi<CreditStatus>('/api/crew'))
    } catch (error) { setNotice((error as Error).message) } finally { setBusy(false) }
  }
  return <details className="betaSettingsSection"><summary>Sandbox cheats <small>Credits for ShipOS and Space Engineers</small></summary>
    <fieldset className="betaStoryFields" disabled={readOnly || busy}>
      <p>ShipOS ledger: <strong>{balance.toLocaleString()} cr</strong>. These are separate balances; this tool adds the same amount to both, not a full balance sync.</p>
      <label>Credits to add<input type="number" min="1" max="1000000000" step="1" value={amount} onChange={event => setAmount(event.target.value)} /></label>
      <div className="betaActions">{[100_000, 1_000_000, 100_000_000].map(preset => <button type="button" key={preset} onClick={() => setAmount(String(preset))}>{preset.toLocaleString()} cr</button>)}</div>
      <p>{hosted ? 'In-game credits are local-only. Open ShipOS on its host computer to use both balances.' : status?.credits?.reason || 'Update and start the local helper and telemetry mod to enable in-game credits.'}</p>
      <div className="betaActions"><button type="button" disabled={hosted || !valid || !status?.credits?.available || pending} onClick={() => void both()}>Add to both balances</button><button type="button" disabled={!valid} onClick={() => { if (window.confirm(`Add ${value.toLocaleString()} credits to the ShipOS ledger only?`)) { addLedger(value); setNotice('Sandbox credits added to ShipOS only. Game balance unchanged.') } }}>ShipOS ledger only</button></div>
      <p>For both balances, type <code>/shipos credits approve</code> in game within two minutes, or <code>/shipos credits cancel</code>. The ledger entry is added only after the game reports the exact increase. Save your game afterward to keep the in-game credits.</p>
      {notice && <p role="status" className="betaNotice">{notice}</p>}
      {status?.requests.filter(item => item.kind === 'credits').slice(0, 3).map(item => <p key={item.id}><strong>{item.status}:</strong> {item.message}</p>)}
    </fieldset>
  </details>
}

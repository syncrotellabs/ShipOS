import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { ReactNode } from 'react'
import type { CrewMember, PassengerFile } from './ShipOSPage'
import { CovenantDispatch } from './CovenantDispatch'
import { CovenantPeople } from './CovenantPeople'
import { bookingIssues, reconcilePeople, validateCovenantState, type CovenantContract, type CovenantPerson, type CovenantState, type CovenantStop } from './covenant'
import { bridgeCovenantRecords, covenantBeds } from './covenantBridge'
import { localApi } from './localState'
import { buildQuartersRows, type BedScan, type QuartersState } from './quarters'

export function CovenantConsole(props: {
  state: CovenantState; setState: Dispatch<SetStateAction<CovenantState>>
  worldId: string; readOnly: boolean; hosted: boolean
  crew: CrewMember[]; setCrew: Dispatch<SetStateAction<CrewMember[]>>
  passengers: PassengerFile[]; setPassengers: Dispatch<SetStateAction<PassengerFile[]>>
  quarters: QuartersState
  contacts: { id: string; name: string; x: number; y: number; z: number; kind?: string }[]
  position: { x: number; y: number; z: number } | null
  shipName?: string; shipId?: string; cruiseSpeed: number
  portraits: { id: string; label: string }[]; portrait: (id?: string) => ReactNode
  onNavigate: (stop: CovenantStop) => Promise<boolean>
  onRecordPayout: (contract: CovenantContract) => void
  onOpenCrew: (person: CovenantPerson) => void; onOpenQuarters: () => void
  log: (system: string, entry: string) => void
}) {
  const [catalog, setCatalog] = useState<{ worldId: string; scans: BedScan[] } | null>(null)
  const [scanError, setScanError] = useState('')
  const [notice, setNotice] = useState('')
  const [clock, setClock] = useState(Date.now())
  const current = useRef(props)
  current.current = props
  const currentCatalog = useRef(catalog)
  currentCatalog.current = catalog
  useEffect(() => { const timer = window.setInterval(() => setClock(Date.now()), 1000); return () => window.clearInterval(timer) }, [])
  useEffect(() => {
    let cancelled = false, busy = false
    setCatalog(null); setScanError('')
    const refresh = async () => {
      if (busy || !props.worldId) return
      busy = true
      try {
        const value = await localApi<{ worldId: string; scans: BedScan[] }>(`/api/quarters/beds?worldId=${encodeURIComponent(props.worldId)}`)
        if (!cancelled && value.worldId === props.worldId) { setCatalog(value); setScanError('') }
      } catch (error) { if (!cancelled) { setScanError((error as Error).message); setCatalog(null) } }
      finally { busy = false; if (!cancelled) setClock(Date.now()) }
    }
    void refresh()
    const timer = window.setInterval(() => void refresh(), 5000)
    return () => { cancelled = true; window.clearInterval(timer) }
  }, [props.worldId])
  const state = reconcilePeople(props.state, props.crew, props.passengers)
  const mismatch = Boolean(state.vessel && state.vessel.worldId !== props.worldId)
  const disabled = props.readOnly || mismatch
  const commit: Dispatch<SetStateAction<CovenantState>> = action => {
    const input = current.current
    if (input.readOnly || (input.state.vessel && input.state.vessel.worldId !== input.worldId)) throw Error('This Covenant register is read-only or belongs to another game world.')
    const before = reconcilePeople(input.state, input.crew, input.passengers)
    const proposed = typeof action === 'function' ? action(before) : action
    for (const contract of proposed.contracts.filter(item => item.status === 'accepted' && before.contracts.find(old => old.id === item.id)?.status === 'offered')) {
      const observed = currentCatalog.current?.worldId === input.worldId ? currentCatalog.current.scans : []
      const original = before.contracts.find(item => item.id === contract.id)!
      const issues = bookingIssues(before, original, covenantBeds(input.worldId, before, observed, input.quarters, Date.now()))
      if (issues.length) throw Error(issues[0])
    }
    const linked = bridgeCovenantRecords(proposed, input.crew, input.passengers, before)
    const issues = validateCovenantState(linked.state)
    if (issues.length) throw Error(issues[0])
    // The existing state synchronizer submits all pending keys in one revisioned save.
    current.current = { ...input, state: linked.state, crew: linked.crew, passengers: linked.passengers }
    input.setState(linked.state); input.setCrew(linked.crew); input.setPassengers(linked.passengers)
  }
  const hire = (person: CovenantPerson) => {
    if (disabled) return
    commit(before => {
      const saved = before.people.find(item => item.id === person.id)
      if (!saved || saved.employment !== 'available') throw Error('This contact is no longer available for hire.')
      if (JSON.stringify(saved) !== JSON.stringify(person)) throw Error('This profile changed while you were reviewing the offer. Reopen hiring to review the current terms.')
      if (saved.history.length >= 200) throw Error('This contact’s history is full. Export their records before adding more activity.')
      if (before.contracts.some(contract => ['accepted', 'aboard'].includes(contract.status) && contract.personIds.includes(saved.id))) throw Error('Finish or cancel this person’s passenger booking before hiring them.')
      return { ...before, people: before.people.map(item => item.id === saved.id ? { ...item, employment: 'hired', history: [...item.history, { id: `hire-${crypto.randomUUID()}`, at: Date.now(), kind: 'hired', note: `Hired on a ${item.hireTerm} contract; ${item.rate.toLocaleString()} cr recorded rate. No game credits moved.` }] } : item) }
    })
    props.log('COVENANT', `Hired ${person.name} on a ${person.hireTerm} contract. No game action was sent.`)
    setNotice(`${person.name} is on the crew roster. Assign a crew berth in Quarters; NPC deployment remains a separate local review.`)
  }
  const settle = (contract: CovenantContract) => {
    const saved = current.current.state.contracts.find(item => item.id === contract.id)
    if (disabled || !saved || saved.settledAt) return
    if (saved.status !== 'completed') throw Error('Complete this contract before recording its payout.')
    commit(before => ({ ...before, contracts: before.contracts.map(item => item.id === saved.id ? { ...item, settledAt: Date.now() } : item) }))
    props.onRecordPayout(saved)
    setNotice(`${saved.payout.toLocaleString()} cr recorded in the ShipOS ledger only. Space Engineers credits were not changed.`)
  }
  const scans = catalog?.worldId === props.worldId ? catalog.scans : []
  const rows = buildQuartersRows(props.worldId, scans, props.quarters)
  const skipped = props.crew.filter(member => !state.people.some(person => person.crewId === member.id)).length + props.passengers.filter(file => !state.people.some(person => person.passengerId === file.id)).length
  const beds = covenantBeds(props.worldId, state, scans, props.quarters, clock).map(bed => ({ ...bed, label: rows.find(row => row.bed.id === bed.id)?.label || bed.id }))
  return <>
    {skipped > 0 && <p className="betaNotice" role="alert">The Covenant registry is full. {skipped} existing personnel records remain available in legacy administration and have not been removed or imported.</p>}
    {notice && <p className="betaNotice" role="status">{notice}</p>}
    {mismatch && <p className="betaNotice" role="alert">This register belongs to another game world. Switch back to that world before changing its bookings.</p>}
    {scanError && <p className="betaNotice">Bed availability cannot be confirmed: {scanError}. Saved records are preserved; new berth bookings require a current scan.</p>}
    <CovenantDispatch state={state} setState={commit} worldId={props.worldId} readOnly={disabled}
      contacts={props.contacts} position={props.position} shipName={props.shipId ? props.shipName : scans[0]?.shipName || props.shipName} shipId={props.shipId || scans[0]?.shipId} cruiseSpeed={props.cruiseSpeed} beds={beds}
      onNavigate={stop => { void props.onNavigate(stop).then(ok => setNotice(ok ? `Projected course to ${stop.name}. The shared map and navigation LCD will display this destination.` : 'Could not publish this course. Check the game connection and navigation status.')).catch(error => setNotice(error.message)) }}
      onSettle={settle} onOpenQuarters={props.onOpenQuarters}
      people={<CovenantPeople state={state} setState={commit} readOnly={disabled} portraits={props.portraits} portrait={props.portrait} onHire={hire} onOpenCrew={props.onOpenCrew} />}
    />
  </>
}

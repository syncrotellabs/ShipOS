import { useEffect, useId, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { COVENANT_LIMITS, type CovenantContract, type CovenantPerson, type CovenantState } from './covenant'
import './covenant-people.css'

type PeopleFilter = 'all' | 'available' | 'hired' | 'passengers' | 'clients'
type ProfileDraft = {
  id: string
  baseline: string | null
  name: string
  specialty: string
  qualifications: string
  biography: string
  locationStopId: string
  rate: string
  employment: CovenantPerson['employment']
  hireTerm: CovenantPerson['hireTerm']
  portraitId: string
  npcRole: NonNullable<CovenantPerson['npcRole']>
  npcModel: NonNullable<CovenantPerson['npcModel']>
  suitColor: string
}

export type CovenantPeopleProps = {
  state: CovenantState
  setState: Dispatch<SetStateAction<CovenantState>>
  readOnly: boolean
  portraits: { id: string; label: string }[]
  portrait: (id?: string) => ReactNode
  onHire: (person: CovenantPerson) => void
  onOpenCrew: (person: CovenantPerson) => void
}

const filters: { id: PeopleFilter; label: string }[] = [
  { id: 'all', label: 'All contacts' },
  { id: 'available', label: 'Available for hire' },
  { id: 'hired', label: 'Your crew' },
  { id: 'passengers', label: 'Passengers' },
  { id: 'clients', label: 'Clients' },
]
const sourceNames: Record<CovenantPerson['source'], string> = {
  generated: 'Generated NPC profile', imported: 'Imported ShipOS contact', authored: 'Captain-authored contact',
}
const helperNames = { CREW: 'Crew companion', REPAIR: 'Repair helper', COMBAT: 'Combat helper', SCAVENGER: 'Scavenger' } as const
const activeStatuses = new Set<CovenantContract['status']>(['accepted', 'aboard'])

/** A local editor must not overwrite a profile refreshed from another console. */
export function assertCovenantProfileUnchanged(people: CovenantPerson[], id: string, baseline: string | null) {
  const saved = people.find(person => person.id === id)
  if (baseline === null) {
    if (saved) throw Error('A contact with this identity now exists. Cancel this draft and reopen the saved profile before editing.')
  } else if (!saved || JSON.stringify(saved) !== baseline) {
    throw Error('This profile changed in another view while you were reviewing it. Your changes have not been saved. Cancel and reopen the profile to review the latest details.')
  }
  return saved
}

function draftFor(person: CovenantPerson, isNew = false): ProfileDraft {
  return {
    id: person.id, baseline: isNew ? null : JSON.stringify(person), name: person.name, specialty: person.specialty,
    qualifications: person.qualifications.join(', '), biography: person.biography,
    locationStopId: person.locationStopId || '', rate: String(person.rate), employment: person.employment,
    hireTerm: person.hireTerm, portraitId: person.portraitId || '', npcRole: person.npcRole || 'CREW',
    npcModel: person.npcModel || 'Default_Astronaut', suitColor: person.suitColor || '#75d69d',
  }
}

function personContracts(state: CovenantState, person: CovenantPerson) {
  return state.contracts.filter(contract => contract.clientId === person.id || contract.personIds.includes(person.id))
}

function matchesFilter(state: CovenantState, person: CovenantPerson, filter: PeopleFilter) {
  if (filter === 'available' || filter === 'hired') return person.employment === filter
  if (filter === 'passengers') return Boolean(person.passengerId) || state.contracts.some(contract => contract.personIds.includes(person.id))
  if (filter === 'clients') return state.contracts.some(contract => contract.clientId === person.id)
  return true
}

function formatTimestamp(value: number) {
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : 'Date unavailable'
}

export function CovenantPeople(props: CovenantPeopleProps) {
  const [filter, setFilter] = useState<PeopleFilter>('all')
  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [draft, setDraft] = useState<ProfileDraft | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [pendingHire, setPendingHire] = useState<CovenantPerson | null>(null)
  const [pendingRelease, setPendingRelease] = useState<CovenantPerson | null>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const sectionId = useId()
  const selected = props.state.people.find(person => person.id === selectedId)
  const draftOriginal = draft ? props.state.people.find(person => person.id === draft.id) : undefined
  const phrase = search.trim().toLocaleLowerCase()
  const visible = props.state.people.filter(person => matchesFilter(props.state, person, filter)
    && (!phrase || [person.name, person.specialty, ...person.qualifications, person.biography].join(' ').toLocaleLowerCase().includes(phrase)))

  useEffect(() => { if (selectedId || draft) headingRef.current?.focus() }, [selectedId, draft?.id])
  useEffect(() => { if (props.readOnly) { setDraft(null); setPendingHire(null); setPendingRelease(null) } }, [props.readOnly])

  const edit = (person: CovenantPerson) => {
    setSelectedId(person.id); setDraft(draftFor(person)); setError(''); setNotice(''); setPendingHire(null); setPendingRelease(null)
  }
  const newContact = () => {
    if (props.readOnly) return
    setSelectedId(null); setPendingHire(null); setPendingRelease(null); setNotice(''); setError('')
    setDraft(draftFor({
      id: `person-${crypto.randomUUID()}`, name: '', source: 'authored', specialty: '', qualifications: [], biography: '',
      rate: 0, employment: 'available', hireTerm: 'voyage', portraitId: props.portraits[0]?.id, history: [],
    }, true))
  }
  const save = () => {
    if (!draft || props.readOnly) return
    const rate = Number(draft.rate)
    const qualifications = [...new Set(draft.qualifications.split(',').map(item => item.trim()).filter(Boolean))]
    if (!draft.name.trim() || !draft.specialty.trim()) { setError('Enter a name and a specialty before saving.'); return }
    if (!draft.rate.trim() || !Number.isFinite(rate) || rate < 0 || rate > COVENANT_LIMITS.money) { setError(`Enter a rate between 0 and ${COVENANT_LIMITS.money.toLocaleString()} credits.`); return }
    if (qualifications.length > 32 || qualifications.some(item => item.length > 120)) { setError('Use up to 32 qualifications, each no longer than 120 characters.'); return }
    if (draft.locationStopId && !props.state.stops.some(stop => stop.id === draft.locationStopId)) { setError('That itinerary stop is no longer available. Choose a current stop or location not recorded.'); return }
    if (!draftOriginal && props.state.people.length >= COVENANT_LIMITS.people) { setError('The contact registry is full.'); return }
    const change = {
      name: draft.name.trim(), specialty: draft.specialty.trim(), qualifications, biography: draft.biography.trim(),
      locationStopId: draft.locationStopId || undefined, rate, hireTerm: draft.hireTerm,
      portraitId: draft.portraitId || undefined, npcRole: draft.npcRole, npcModel: draft.npcModel, suitColor: draft.suitColor,
    }
    const historyId = `history-${crypto.randomUUID()}`
    const at = Date.now()
    try {
      props.setState(current => {
        const existing = assertCovenantProfileUnchanged(current.people, draft.id, draft.baseline)
        if (!existing && current.people.length >= COVENANT_LIMITS.people) throw Error('The contact registry is full.')
        if (existing && existing.history.length >= COVENANT_LIMITS.history) throw Error('This contact has reached the 200-entry history limit. The profile was not changed, so earlier history is preserved.')
        const person: CovenantPerson = {
          ...(existing || { id: draft.id, source: 'authored', history: [] }), ...change,
          employment: existing?.employment === 'hired' ? 'hired' : draft.employment === 'hired' ? 'available' : draft.employment,
          history: [...(existing?.history || []), { id: historyId, at, kind: 'profile', note: existing ? 'Captain updated the contact profile.' : 'Captain added this contact to the registry.' }],
        }
        return { ...current, people: existing ? current.people.map(item => item.id === person.id ? person : item) : [...current.people, person] }
      })
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The profile could not be saved. Your changes remain in this form.'); return }
    setSelectedId(draft.id); setDraft(null); setError(''); setNotice(`Saved ${change.name}'s contact profile.`)
  }

  const location = (person: CovenantPerson) => props.state.stops.find(stop => stop.id === person.locationStopId)?.name || 'Location not recorded'
  const terms = (person: CovenantPerson) => `${person.rate.toLocaleString()} cr ${person.hireTerm === 'voyage' ? 'per voyage' : 'per month · ongoing'}`
  const hire = (person: CovenantPerson) => {
    if (props.readOnly) return
    try {
      assertCovenantProfileUnchanged(props.state.people, person.id, JSON.stringify(person))
      props.onHire(person)
      setPendingHire(null); setError(''); setNotice(`Hired ${person.name}. Their crew file is ready for quarters assignment and a separate NPC deployment review.`)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'This contact cannot be hired right now. Review their bookings and try again.') }
  }
  const openCrew = (person: CovenantPerson) => {
    if (props.readOnly) return
    try { props.onOpenCrew(person); setError('') } catch (cause) { setError(cause instanceof Error ? cause.message : 'The crew file could not be opened.') }
  }
  const release = (person: CovenantPerson) => {
    if (props.readOnly) return
    const at = Date.now(), id = `history-${crypto.randomUUID()}`
    try {
      props.setState(current => {
        const saved = assertCovenantProfileUnchanged(current.people, person.id, JSON.stringify(person))
        if (!saved || saved.employment !== 'hired') throw Error('This contact is no longer on your crew roster.')
        if (saved.history.length >= COVENANT_LIMITS.history) throw Error('This contact has reached the 200-entry history limit. Employment was not changed, so earlier history is preserved.')
        return { ...current, people: current.people.map(item => item.id === person.id ? { ...item, employment: 'available', history: [...item.history, { id, at, kind: 'employment', note: 'Captain ended employment. Contact profile and voyage history retained; no credits moved or NPC action sent.' }] } : item) }
      })
      setPendingRelease(null); setError(''); setNotice(`${person.name} remains in your contacts and is available for future hiring. This did not remove an in-game NPC or move credits.`)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Employment could not be ended. Check active contracts and try again.') }
  }
  const relationshipLabels = (person: CovenantPerson) => {
    const contracts = personContracts(props.state, person)
    const labels = [person.employment === 'hired' ? 'Crew member' : person.employment === 'available' ? 'Available for hire' : 'Not hiring now']
    if (person.passengerId || contracts.some(contract => contract.personIds.includes(person.id))) labels.push('Passenger')
    if (contracts.some(contract => contract.clientId === person.id)) labels.push('Client')
    if (contracts.filter(contract => contract.status === 'completed').length > 1) labels.push('Repeat traveler / client')
    return labels
  }

  return <section className="covenantPeople" aria-labelledby={`${sectionId}-heading`}>
    <header className="missionHeading covenantPeopleHeading">
      <div><p className="covenantPeopleEyebrow">Covenant Space Flight Control · personnel registry</p><h2 id={`${sectionId}-heading`}>People, not separate lists</h2><p>One contact file follows someone from their first fare to a repeat booking or a place on your crew.</p></div>
      <button type="button" className="covenantPeopleNew" disabled={props.readOnly || Boolean(draft) || props.state.people.length >= COVENANT_LIMITS.people} onClick={newContact}>New contact</button>
    </header>
    <p className="covenantPeopleDisclosure">This is your captain-managed registry of NPC and authored contacts, not a live directory of other players. Profiles, qualifications, and rates are ShipOS records; hiring does not move game credits or spawn a character.</p>
    {notice && <p className="betaNotice" role="status">{notice}</p>}
    {error && !draft && <p className="covenantPeopleError" role="alert">{error}</p>}

    {draft && <form className="shipOsPanel missionEditor covenantPeopleEditor" onSubmit={event => { event.preventDefault(); save() }} aria-labelledby={`${sectionId}-edit-heading`}>
      <h3 ref={headingRef} tabIndex={-1} id={`${sectionId}-edit-heading`}>{draftOriginal ? `Edit ${draftOriginal.name}` : 'Create a contact'}</h3>
      <p>{draftOriginal ? `${sourceNames[draftOriginal.source]}. Identity, contract links, and contact history are preserved.` : 'A captain-authored profile. Use this for your own characters and contacts.'}</p>
      <div className="missionFormGrid">
        <label>Name<input required autoComplete="off" maxLength={120} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
        <label>Specialty / occupation<input required list={`${sectionId}-specialties`} maxLength={120} placeholder="Doctor, pilot, engineer…" value={draft.specialty} onChange={event => setDraft({ ...draft, specialty: event.target.value })} /></label>
        <datalist id={`${sectionId}-specialties`}>{['Doctor', 'Pilot', 'Engineer', 'Navigator', 'Steward', 'Security officer', 'Cargo specialist', 'Surveyor', 'Passenger', 'Client'].map(specialty => <option key={specialty} value={specialty} />)}</datalist>
        <label>Recorded location<select value={draft.locationStopId} onChange={event => setDraft({ ...draft, locationStopId: event.target.value })}><option value="">Location not recorded</option>{props.state.stops.map(stop => <option key={stop.id} value={stop.id}>{stop.name}</option>)}</select></label>
        <label>Employment availability<select disabled={draftOriginal?.employment === 'hired'} value={draftOriginal?.employment === 'hired' ? 'hired' : draft.employment} onChange={event => setDraft({ ...draft, employment: event.target.value as ProfileDraft['employment'] })}>{draftOriginal?.employment === 'hired' && <option value="hired">Hired to your crew</option>}<option value="available">Available for hire</option><option value="unavailable">Not available for hire</option></select></label>
        <label>Hiring terms<select value={draft.hireTerm} onChange={event => setDraft({ ...draft, hireTerm: event.target.value as ProfileDraft['hireTerm'] })}><option value="voyage">One voyage</option><option value="ongoing">Ongoing employment</option></select></label>
        <label>{draft.hireTerm === 'voyage' ? 'Rate per voyage (credits)' : 'Monthly rate (credits)'}<input required type="number" min="0" max={COVENANT_LIMITS.money} step="any" value={draft.rate} onChange={event => setDraft({ ...draft, rate: event.target.value })} /></label>
        <label>Portrait<select value={draft.portraitId} onChange={event => setDraft({ ...draft, portraitId: event.target.value })}><option value="">Default portrait</option>{draft.portraitId && !props.portraits.some(portrait => portrait.id === draft.portraitId) && <option value={draft.portraitId}>Existing portrait</option>}{props.portraits.map(portrait => <option value={portrait.id} key={portrait.id}>{portrait.label}</option>)}</select></label>
      </div>
      <label>Qualifications (separated by commas)<input maxLength={4000} value={draft.qualifications} placeholder="Emergency medicine, trauma care, zero-G transfer" onChange={event => setDraft({ ...draft, qualifications: event.target.value })} /></label>
      <label>Biography & captain’s notes<textarea maxLength={4000} rows={5} value={draft.biography} placeholder="Who are they? What work do they take? What should you remember?" onChange={event => setDraft({ ...draft, biography: event.target.value })} /></label>
      <details className="covenantPeopleAdvanced"><summary>In-game character parameters · AiEnabled</summary><p>A specialty such as doctor or pilot does not grant healing or piloting abilities. These settings only describe the helper used by the separate, explicitly confirmed local NPC deployment workflow.</p><div className="missionFormGrid">
        <label>AiEnabled helper behavior<select value={draft.npcRole} onChange={event => setDraft({ ...draft, npcRole: event.target.value as ProfileDraft['npcRole'] })}>{Object.entries(helperNames).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>
        <label>In-game engineer model<select value={draft.npcModel} onChange={event => setDraft({ ...draft, npcModel: event.target.value as ProfileDraft['npcModel'] })}><option value="Default_Astronaut">Engineer</option><option value="Default_Astronaut_Female">Engineer (female)</option></select></label>
        <label>Suit color<input type="color" value={draft.suitColor} onChange={event => setDraft({ ...draft, suitColor: event.target.value })} /></label>
      </div></details>
      {error && <p className="covenantPeopleError" role="alert">{error}</p>}
      <div className="betaActions"><button type="submit" disabled={props.readOnly}>Save profile</button><button type="button" onClick={() => { setDraft(null); setError('') }}>Cancel</button></div>
    </form>}

    {selected && !draft && <article className="shipOsPanel covenantPersonFile" aria-labelledby={`${sectionId}-profile-heading`}>
      <div className="covenantPersonFileTop"><div className="shipOsRecordIntro">{props.portrait(selected.portraitId)}<div><small>{sourceNames[selected.source]}</small><h3 id={`${sectionId}-profile-heading`} tabIndex={-1} ref={headingRef}>{selected.name}</h3><p>{selected.specialty}</p></div></div><button type="button" onClick={() => { setSelectedId(null); setPendingHire(null); setPendingRelease(null) }}>Close profile</button></div>
      <div className="covenantPeopleTags">{relationshipLabels(selected).map(label => <span key={label}>{label}</span>)}</div>
      <div className="covenantPersonFacts"><div><span>Recorded location</span><strong>{location(selected)}</strong></div><div><span>{selected.employment === 'hired' ? 'Employment terms' : 'Asking rate'}</span><strong>{terms(selected)}</strong></div><div><span>Completed contracts</span><strong>{personContracts(props.state, selected).filter(contract => contract.status === 'completed').length}</strong></div><div><span>Active bookings</span><strong>{personContracts(props.state, selected).filter(contract => activeStatuses.has(contract.status)).length}</strong></div></div>
      <h4>About this contact</h4><p className="covenantPeopleBiography">{selected.biography || 'No biography recorded yet.'}</p>
      <h4>Recorded qualifications</h4>{selected.qualifications.length ? <ul className="covenantPeopleQualifications">{selected.qualifications.map(item => <li key={item}>{item}</li>)}</ul> : <p>No qualifications recorded.</p>}
      <div className="betaActions"><button type="button" disabled={props.readOnly} onClick={() => edit(selected)}>Edit profile</button>{selected.employment === 'available' && <button type="button" disabled={props.readOnly} onClick={() => { setPendingHire(structuredClone(selected)); setPendingRelease(null); setError('') }}>Review hiring</button>}{selected.employment === 'hired' && <><button type="button" disabled={props.readOnly} onClick={() => openCrew(selected)}>Crew file & NPC deployment</button><button type="button" disabled={props.readOnly} onClick={() => { setPendingRelease(structuredClone(selected)); setPendingHire(null); setError('') }}>Review end of employment</button></>}</div>
      {pendingHire?.id === selected.id && <div className="covenantPeopleHire" role="region" aria-label={`Hire ${pendingHire.name}`}><h4>Hire {pendingHire.name}?</h4><p>{terms(pendingHire)}. This records employment and adds this same contact to your crew roster. Assign quarters and review NPC deployment separately. No payment or game action occurs here.</p><div className="betaActions"><button type="button" disabled={props.readOnly || selected.employment !== 'available'} onClick={() => hire(pendingHire)}>Confirm hire</button><button type="button" onClick={() => setPendingHire(null)}>Keep as contact</button></div></div>}
      {pendingRelease?.id === selected.id && selected.employment === 'hired' && <div className="covenantPeopleHire covenantPeopleRelease" role="region" aria-label={`End employment for ${pendingRelease.name}`}><h4>End {pendingRelease.name}’s employment?</h4><p>Keep their contact profile, past voyages, and personnel links, and make them available for a future contract. An active medical booking may still require this crew member. This does not settle wages, release their assigned bed, or dismiss an in-game NPC.</p><div className="betaActions"><button type="button" disabled={props.readOnly} onClick={() => release(pendingRelease)}>Confirm end of employment</button><button type="button" onClick={() => setPendingRelease(null)}>Keep on crew</button></div></div>}
      <details className="covenantPeopleAdvanced" open><summary>Voyages & contracts · {personContracts(props.state, selected).length}</summary>{personContracts(props.state, selected).length ? <ul className="covenantPeopleContractList">{personContracts(props.state, selected).slice().sort((a, b) => b.createdAt - a.createdAt).map(contract => <li key={contract.id}><div><strong>{contract.title}</strong><span>{contract.originName} → {contract.destinationName}</span></div><span className="covenantPeopleContractStatus">{contract.status}{contract.clientId === selected.id ? ' · client' : ' · passenger'}</span></li>)}</ul> : <p>No linked voyages yet. Accepted travel requests will use this contact’s existing file.</p>}</details>
      <details className="covenantPeopleAdvanced"><summary>Contact history · {selected.history.length}</summary>{selected.history.length ? <ol className="covenantPeopleHistory">{selected.history.slice().sort((a, b) => b.at - a.at).map(entry => <li key={entry.id}><span>{formatTimestamp(entry.at)} · {entry.kind}</span><p>{entry.note}</p></li>)}</ol> : <p>No contact history recorded.</p>}</details>
    </article>}

    <div className="covenantPeopleToolbar"><nav className="missionSubnav" aria-label="Contact filters">{filters.map(item => <button type="button" key={item.id} aria-pressed={filter === item.id} onClick={() => setFilter(item.id)}>{item.label} <span>{props.state.people.filter(person => matchesFilter(props.state, person, item.id)).length}</span></button>)}</nav><label>Search contacts<input type="search" value={search} maxLength={120} placeholder="Name, specialty, qualification…" onChange={event => setSearch(event.target.value)} /></label></div>
    <div className="missionCards covenantPeopleCards">{visible.map(person => {
      const contracts = personContracts(props.state, person)
      const completed = contracts.filter(contract => contract.status === 'completed').length
      return <article className="shipOsPanel covenantPersonCard" key={person.id}>
        <div className="shipOsRecordIntro">{props.portrait(person.portraitId)}<div><small>{sourceNames[person.source]}</small><h3>{person.name}</h3><p>{person.specialty}</p></div></div>
        <div className="covenantPeopleTags">{relationshipLabels(person).map(label => <span key={label}>{label}</span>)}</div>
        <p className="covenantPeopleCardBio">{person.biography || 'Add a biography to make this contact’s story your own.'}</p>
        <p className="covenantPeopleCardLocation">{location(person)}</p>
        <p>{terms(person)}{completed > 0 && <><br />{completed} completed {completed === 1 ? 'contract' : 'contracts'} together</>}</p>
        {person.qualifications.length > 0 && <p className="covenantPeopleCardQualifications">{person.qualifications.slice(0, 3).join(' · ')}{person.qualifications.length > 3 ? ` · +${person.qualifications.length - 3}` : ''}</p>}
        <button type="button" disabled={Boolean(draft)} aria-label={`Open ${person.name}'s profile`} onClick={() => { setSelectedId(person.id); setDraft(null); setPendingHire(null); setPendingRelease(null); setError('') }}>Open profile</button>
      </article>
    })}</div>
    {!visible.length && <div className="covenantPeopleEmpty"><h3>{props.state.people.length ? 'No matching contacts' : 'Your next voyage starts with people'}</h3><p>{props.state.people.length ? 'Try another filter or search. Your contacts stay in one registry as their roles change.' : 'Create a contact, or generate a dispatch board after registering your vessel and filing an itinerary. Travelers and clients will appear here with persistent profiles.'}</p></div>}
  </section>
}

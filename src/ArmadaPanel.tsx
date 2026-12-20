import { useState, type Dispatch, type SetStateAction } from 'react'
import { armadaDisplayName, armadaDistance, armadaEta, armadaRecord, armadaRelativeMotion, fleetIsLive, normalizeArmadaCallsign, putArmadaRecord, type ArmadaState, type ArmadaVessel, type ArmadaPoint, type ArmadaMotionPoint, type FleetObservation } from './armada'
import type { CovenantPerson } from './covenant'
import type { QuartersState } from './quarters'
import './armada.css'

const value = (n: number | undefined, unit = '') => Number.isFinite(n) ? `${n!.toLocaleString(undefined, { maximumFractionDigits: 2 })}${unit}` : 'Unknown'
const range = (m: number) => `${(m / 1000).toLocaleString(undefined, { maximumFractionDigits: 2 })} km`
export function ArmadaPanel(props: {
  worldId: string; observations: FleetObservation[]; now: number; error?: string; eligibleCount?: number | null
  state: ArmadaState; setState: Dispatch<SetStateAction<ArmadaState>>; people: CovenantPerson[]; quarters: QuartersState
  selectedId?: string; onSelect?: (id: string) => void; points: ArmadaMotionPoint[]; readOnly: boolean; management?: boolean
  onHail?: (id: string) => void
}) {
  const [ownSelection, setOwnSelection] = useState('')
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const selected = props.observations.find(item => item.grid.id === (props.selectedId || ownSelection))
  const observations = props.observations.filter(item => {
    const record = armadaRecord(props.state, props.worldId, item.grid)
    return `${item.grid.name} ${record.callsign} ${record.role} ${record.taskGroup} ${record.mission}`.toLowerCase().includes(search.toLowerCase())
      && (filter === 'all' || (filter === 'live' ? !props.error && fleetIsLive(item, props.now) : filter === 'stale' ? Boolean(props.error) || !fleetIsLive(item, props.now) : record.role === filter))
  }).sort((a, b) => armadaDisplayName(props.state, props.worldId, a.grid).localeCompare(armadaDisplayName(props.state, props.worldId, b.grid), undefined, { numeric: true }))
  const live = props.error ? 0 : props.observations.filter(item => fleetIsLive(item, props.now)).length
  const alerts = props.error ? 0 : props.observations.filter(item => fleetIsLive(item, props.now) && (Number(item.grid.nonFunctionalBlockCount) > 0 || (item.grid.batteryCount && Number(item.grid.batteryPercent) < 20) || (item.grid.hydrogenTankCount && Number(item.grid.hydrogenPercent) < 15))).length
  return <section className="armadaPanel" aria-label={props.management ? 'Covenant armada management' : 'Fleet telemetry'}>
    <header><div><small>{props.management ? 'COVENANT · YOUR FRIENDLY NEIGHBORHOOD ARMADA MANAGER' : 'SHIPOS // FLEET TELEMETRY'}</small><h2>{props.management ? 'Your armada. Your command.' : 'Armada overview'}</h2></div><div className="armadaBadges"><b>{props.observations.length} assets</b><b>{live} live</b><b>{props.observations.length - live} last known</b><b>{alerts} need attention</b></div></header>
    <p>Add <code>[ShipOS]</code> to the <strong>grid name or a radio/laser antenna’s block name</strong> on that grid. For a Subgrid, radio antenna HUD text supplies the fleet name; a laser dish uses its block name. Tagged owned/friendly loaded grids report automatically; docked grids keep separate IDs. Missing reports remain last known—not destroyed.</p>
    {props.error && <p role="alert">Fleet feed unavailable: {props.error}. Cached readings are not live.</p>}
    {Number(props.eligibleCount) > 128 && <p role="status">Coverage limit: nearest 128 of {props.eligibleCount} eligible loaded grids. Other records remain last known.</p>}
    <div className="armadaActions"><label>Find vessel<input value={search} onChange={event => setSearch(event.target.value)} placeholder="Name, callsign, task group, mission…" /></label><label>Show<select value={filter} onChange={event => setFilter(event.target.value)}>{['all', 'live', 'stale', 'ship', 'drone', 'station', 'satellite', 'shuttle', 'carrier', 'support'].map(item => <option key={item} value={item}>{item}</option>)}</select></label></div>
    {!props.observations.length && <p className="armadaEmpty">No tagged assets reported in this world yet. Install the updated mod, then tag the grid or its radio/laser antenna; an LCD tag does not enroll a vessel. Allow up to ten seconds for discovery.</p>}
    <div className="armadaTable"><table><thead><tr><th>Asset / select</th><th>Role / group</th><th>Report</th><th>Speed</th><th>Battery / H₂</th><th>Damage</th><th>Course / ETA</th></tr></thead><tbody>{observations.map(observation => {
      const grid = observation.grid, record = armadaRecord(props.state, props.worldId, grid), course = record.course
      const distance = course ? armadaDistance([grid, ...course.waypoints]) : null
      return <tr key={grid.id} className={selected?.grid.id === grid.id ? 'selected' : ''}><td><button type="button" aria-pressed={selected?.grid.id === grid.id} onClick={() => { setOwnSelection(grid.id); props.onSelect?.(grid.id) }}><i style={{ background: record.color }} />{armadaDisplayName(props.state, props.worldId, grid)}</button><small>{record.callsign ? grid.name : grid.id} · {grid.relationship}</small></td><td>{record.role}<small>{record.taskGroup || 'No task group'}</small></td><td>{fleetIsLive(observation, props.now) && !props.error ? 'LIVE' : 'LAST KNOWN'}<small>{new Date(observation.observedAt).toLocaleString()}</small></td><td>{value(grid.speed, ' m/s')}</td><td>{value(grid.batteryPercent, '%')} / {value(grid.hydrogenPercent, '%')}</td><td>{grid.nonFunctionalBlockCount === undefined ? 'Unknown' : `${grid.nonFunctionalBlockCount} non-functional`}</td><td>{course ? <>{course.waypoints.at(-1)!.name}<small>{range(distance!)} · {armadaEta(distance!, course.cruiseSpeed)}{fleetIsLive(observation, props.now) ? '' : ' (last known)'}</small></> : 'No course'}</td></tr>
    })}</tbody></table></div>
    {selected ? <ArmadaVesselDetail key={`${props.worldId}:${selected.grid.id}`} {...props} observation={selected} record={armadaRecord(props.state, props.worldId, selected.grid)} /> : props.observations.length > 0 && <p>Select a vessel to inspect systems, plot its course, assign people, or open communications.</p>}
  </section>
}

function ArmadaVesselDetail(props: Parameters<typeof ArmadaPanel>[0] & { observation: FleetObservation; record: ArmadaVessel }) {
  const { grid } = props.observation
  const [draft, setDraft] = useState(props.record)
  const [baseline, setBaseline] = useState(JSON.stringify(props.record))
  const [waypoints, setWaypoints] = useState<ArmadaPoint[]>(props.record.course?.waypoints || [])
  const [speed, setSpeed] = useState(String(props.record.course?.cruiseSpeed || 100))
  const [destination, setDestination] = useState('')
  const [coordinate, setCoordinate] = useState({ name: '', x: '', y: '', z: '' })
  const [notice, setNotice] = useState('')
  const [compareId, setCompareId] = useState('')
  const compare = props.points.find(item => item.id === compareId)
  const relative = compare ? armadaRelativeMotion(grid, compare) : null
  const changed = JSON.stringify(props.record) !== baseline
  const distance = armadaDistance([grid, ...waypoints])
  const live = fleetIsLive(props.observation, props.now) && !props.error
  const beds = props.quarters.assignments.filter(item => item.worldId === props.worldId && item.shipId === grid.id)
  const crew = props.people.filter(person => props.record.contactIds.includes(person.id) || person.id === props.record.captainId)
  const displayName = armadaDisplayName(props.state, props.worldId, grid)
  const save = (mode: 'name' | 'assignment' | 'course', clear = false) => {
    if (props.readOnly || changed) return
    const courseOnly = mode === 'course'
    if (courseOnly && !clear && (!waypoints.length || !Number.isFinite(Number(speed)) || Number(speed) < 1 || Number(speed) > 10000)) { setNotice('Choose waypoints and a cruise speed from 1 to 10,000 m/s.'); return }
    try {
      const next = mode === 'name' ? { ...props.record, callsign: normalizeArmadaCallsign(draft.callsign) } : courseOnly ? { ...props.record, course: clear ? undefined : { waypoints, cruiseSpeed: Number(speed), updatedAt: new Date().toISOString() } } : { ...draft, callsign: normalizeArmadaCallsign(draft.callsign), course: props.record.course }
      props.setState(current => {
        if (JSON.stringify(armadaRecord(current, props.worldId, grid)) !== baseline) throw Error('This vessel changed on another screen. Reload its saved record first.')
        return putArmadaRecord(current, next)
      })
      setBaseline(JSON.stringify(next)); setDraft(mode === 'name' ? { ...draft, callsign: next.callsign } : next)
      if (clear) setWaypoints([])
      setNotice(mode === 'name' ? 'Display name saved for the fleet list and map. The game name, [ShipOS] tag and grid ID are unchanged.' : courseOnly ? 'Course recorded for this vessel only. No autopilot or LCD command was sent.' : 'Armada assignment recorded. Game ownership and physical occupants are unchanged.')
    } catch (error) { setNotice((error as Error).message) }
  }
  return <div className="armadaDetail" aria-label={`Vessel ${displayName}`}>
    <header><div><h3>{displayName}</h3><small>{grid.id} · {live ? 'LIVE' : 'LAST KNOWN'} · {new Date(props.observation.observedAt).toLocaleString()}</small></div>{props.onHail && <button type="button" disabled={!live} onClick={() => props.onHail?.(grid.id)}>Signal vessel / AI</button>}</header>
    <form aria-label="Rename fleet contact" onSubmit={event => { event.preventDefault(); save('name') }}><fieldset disabled={props.readOnly || changed}><div className="armadaActions"><label>Map display name / callsign<input maxLength={80} value={draft.callsign} placeholder={grid.name} onChange={event => setDraft({ ...draft, callsign: event.target.value })} /></label><button type="submit" disabled={draft.callsign === props.record.callsign}>Save name</button></div><small>Game-reported name: {grid.name}. Leave blank to use it again. This alias follows private sync; already-public map contacts also display it.</small></fieldset></form>
    <div className="armadaMetrics">{([
      ['XYZ · m', `${value(grid.x)} / ${value(grid.y)} / ${value(grid.z)}`], ['Speed', value(grid.speed, ' m/s')], ['Mass', value(grid.mass, ' kg')], ['AGL', value(grid.surfaceAltitude, ' m')], ['Gravity', value(grid.naturalGravity, ' g')],
      ['Battery', value(grid.batteryPercent, '%')], ['Hydrogen', value(grid.hydrogenPercent, '%')], ['Oxygen', value(grid.oxygenPercent, '%')], ['Jump charge', value(grid.jumpPercent, '%')], ['Cargo', value(grid.cargoPercent, '%')],
      ['Reactors / batteries', `${value(grid.reactorCount)} / ${value(grid.batteryCount)}`], ['Thrusters / gyros', `${value(grid.thrusterCount)} / ${value(grid.gyroCount)}`], ['Connected / connectors', `${value(grid.connectedConnectorCount)} / ${value(grid.connectorCount)}`], ['Non-functional / not working', `${value(grid.nonFunctionalBlockCount)} / ${value(grid.notWorkingBlockCount)}`], ['Registered beds / assigned', `${beds.length} / ${beds.filter(bed => bed.owner).length}`], ['Assigned contacts', String(crew.length)],
    ]).map(([label, reading]) => <div key={label}><small>{label}</small><strong>{reading}</strong></div>)}</div>
    {Boolean(grid.nonFunctionalBlockCount) && <p className="armadaWarning">NON-FUNCTIONAL: {grid.nonFunctionalBlocks?.map(block => block.name).join(', ') || 'Block names not reported'}</p>}
    <details><summary>Relative motion & position tools</summary><label>Compare with<select value={compareId} onChange={event => setCompareId(event.target.value)}><option value="">Choose another object</option>{props.points.filter(point => point.id !== grid.id).map(point => <option key={point.id} value={point.id}>{point.name}</option>)}</select></label>{relative && <p>{range(relative.distance)} · Relative speed {relative.relativeSpeed === null ? 'Unknown' : value(relative.relativeSpeed, ' m/s')} · Range rate {relative.rangeRate === null ? 'Unknown' : value(relative.rangeRate, ' m/s')} (negative = closing). Last reported vectors; not an intercept solution.</p>}<button type="button" onClick={() => { const gps = `GPS:${grid.name.replace(/:/g, '_')}:${grid.x.toFixed(2)}:${grid.y.toFixed(2)}:${grid.z.toFixed(2)}:`; void navigator.clipboard.writeText(gps).then(() => setNotice('Last reported position copied as a Space Engineers GPS point.')).catch(() => setNotice(gps)) }}>Copy vessel GPS</button></details>
    {changed && <p role="alert">This vessel’s saved record changed. Your draft is preserved. <button onClick={() => { setDraft(props.record); setBaseline(JSON.stringify(props.record)); setWaypoints(props.record.course?.waypoints || []); setSpeed(String(props.record.course?.cruiseSpeed || 100)); setNotice('Loaded saved vessel record.') }}>Reload saved vessel</button></p>}
    <div className="armadaColumns">
      <details open={props.management}><summary>Vessel identity, people & mission</summary><fieldset disabled={props.readOnly || changed}>
        <label>Role<select value={draft.role} onChange={event => setDraft({ ...draft, role: event.target.value as ArmadaVessel['role'] })}>{['ship', 'drone', 'station', 'satellite', 'shuttle', 'carrier', 'support'].map(role => <option key={role}>{role}</option>)}</select></label>
        <label>Task group<input maxLength={80} value={draft.taskGroup} onChange={event => setDraft({ ...draft, taskGroup: event.target.value })} /></label>
        <label>Map color<input type="color" value={draft.color} onChange={event => setDraft({ ...draft, color: event.target.value })} /></label>
        <label>Captain / officer in charge<select value={draft.captainId} onChange={event => setDraft({ ...draft, captainId: event.target.value })}><option value="">Unassigned</option>{props.people.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
        <label>Assigned mission<textarea rows={3} maxLength={3000} value={draft.mission} onChange={event => setDraft({ ...draft, mission: event.target.value })} placeholder="Patrol, resupply, escort, medical transport…" /></label>
        <details><summary>Assigned contacts · {draft.contactIds.length}</summary><div className="armadaPeople">{props.people.map(person => <label key={person.id}><input type="checkbox" checked={draft.contactIds.includes(person.id)} onChange={event => setDraft({ ...draft, contactIds: event.target.checked ? [...draft.contactIds, person.id] : draft.contactIds.filter(id => id !== person.id) })} />{person.name} · {person.employment}</label>)}</div></details>
        <button type="button" onClick={() => save('assignment')}>Save vessel assignment</button><small>Contact assignments are planning records. Assign physical berths separately in Covenant → Quarters & care.</small>
      </fieldset></details>
      <details open={!props.management}><summary>Course planner · {props.record.course?.waypoints.length || 0} saved waypoints</summary><fieldset disabled={props.readOnly || changed}>
        <label>Destination / waypoint<select value={destination} onChange={event => setDestination(event.target.value)}><option value="">Choose a map contact</option>{props.points.filter(point => point.id !== grid.id).map(point => <option key={point.id} value={point.id}>{point.name}</option>)}</select></label>
        <button type="button" disabled={!destination || waypoints.length >= 24} onClick={() => { const point = props.points.find(item => item.id === destination); if (point) setWaypoints([...waypoints, { id: point.id, name: point.name.slice(0, 120), x: point.x, y: point.y, z: point.z }]); setDestination('') }}>Add waypoint</button>
        <details><summary>Enter coordinates</summary><label>Waypoint name<input maxLength={120} value={coordinate.name} onChange={event => setCoordinate({ ...coordinate, name: event.target.value })} /></label><div className="armadaActions">{(['x', 'y', 'z'] as const).map(axis => <label key={axis}>{axis.toUpperCase()}<input type="number" value={coordinate[axis]} onChange={event => setCoordinate({ ...coordinate, [axis]: event.target.value })} /></label>)}</div><button type="button" disabled={waypoints.length >= 24 || !coordinate.name.trim() || [coordinate.x, coordinate.y, coordinate.z].some(n => !n.trim() || !Number.isFinite(Number(n)) || Math.abs(Number(n)) > 1e12)} onClick={() => { setWaypoints([...waypoints, { id: `waypoint-${crypto.randomUUID()}`, name: coordinate.name.trim(), x: Number(coordinate.x), y: Number(coordinate.y), z: Number(coordinate.z) }]); setCoordinate({ name: '', x: '', y: '', z: '' }) }}>Add coordinates</button></details>
        <ol className="armadaWaypoints">{waypoints.map((point, index) => <li key={`${index}:${point.id}`}><span>{point.name}<small>XYZ {value(point.x)} / {value(point.y)} / {value(point.z)}</small></span><button aria-label={`Move waypoint ${index + 1} earlier`} disabled={!index} onClick={() => { const next = [...waypoints]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; setWaypoints(next) }}>↑</button><button aria-label={`Remove waypoint ${index + 1}`} onClick={() => setWaypoints(waypoints.filter((_, i) => i !== index))}>×</button></li>)}</ol>
        <label>Cruise / full speed · m/s<input type="number" min={1} max={10000} step="any" value={speed} onChange={event => setSpeed(event.target.value)} /></label>
        <output>{range(distance)} · ETA {armadaEta(distance, Number(speed))}{live ? '' : ' · LAST KNOWN origin'}</output>
        <div className="armadaActions"><button type="button" disabled={!waypoints.length} onClick={() => save('course')}>Save vessel course</button><button type="button" disabled={!props.record.course} onClick={() => save('course', true)}>Clear vessel course</button></div>
        <small>Waypoint positions are snapshots. ETA assumes constant speed; no acceleration, braking, obstacles, or autopilot. The flagship LCD route is separate.</small>
      </fieldset></details>
    </div>
    {notice && <p role="status">{notice}</p>}
  </div>
}

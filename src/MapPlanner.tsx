import { useState, type Dispatch, type SetStateAction } from 'react'
import type { TravelCorridor, MapMeasurement } from './ShipOSPage'
import { travelDistance, travelEstimate, type TravelPoint } from './travel'

export type MapPick = 'from' | 'to' | 'corridor' | null
export function MapPlanner(props: {
  points: (TravelPoint & { kind: string })[]
  corridors: TravelCorridor[]; setCorridors: Dispatch<SetStateAction<TravelCorridor[]>>
  measurement: MapMeasurement; setMeasurement: Dispatch<SetStateAction<MapMeasurement>>
  draft: TravelPoint[]; setDraft: Dispatch<SetStateAction<TravelPoint[]>>
  pick: MapPick; setPick: (pick: MapPick) => void; readOnly: boolean
}) {
  const [name, setName] = useState('')
  const [gpsId, setGpsId] = useState('')
  const [notice, setNotice] = useState('')
  const [color, setColor] = useState('#63d7ff')
  const gps = props.points.filter(point => point.kind === 'gps')
  const a = props.points.find(point => point.id === props.measurement.fromId)
  const b = props.points.find(point => point.id === props.measurement.toId)
  const meters = a && b ? travelDistance([a, b]) : NaN
  const speed = Number(props.measurement.fullSpeed)
  const distanceLabel = (distance: number) => Number.isFinite(distance) ? `${(distance / 1000).toFixed(2)} km · ${travelEstimate(distance, speed)} at ${Number.isFinite(speed) && speed > 0 ? speed : '—'} m/s` : 'Select two available objects'
  return <details className="betaConfiguration mapPlanner" open={props.pick ? true : undefined}>
    <summary>Travel corridors & distance arcs <small>Connect GPS points · measure between any two objects</small></summary>
    <fieldset disabled={props.readOnly} className="betaStoryFields">
      <div className="missionFormGrid">
        <label>Full-speed estimate (m/s)<input type="number" min="1" max="100000" value={props.measurement.fullSpeed} onChange={event => props.setMeasurement(current => ({ ...current, fullSpeed: event.target.value }))} /></label>
        <label className="shipOsCheckRow"><input type="checkbox" checked={props.measurement.visible} onChange={event => props.setMeasurement(current => ({ ...current, visible: event.target.checked }))} />Show measurement arc</label>
      </div>
      <p>100 m/s is the starting estimate; set your world's actual full speed, including speed mods. ETA assumes constant speed and excludes acceleration, braking, obstacles, gravity, and jumps. The arc is an annotation; distance is straight-line, center-to-center.</p>
      <div className="missionFormGrid">{(['from', 'to'] as const).map(endpoint => <div key={endpoint}><label>Object {endpoint === 'from' ? 'A' : 'B'}<select value={props.measurement[endpoint === 'from' ? 'fromId' : 'toId']} onChange={event => props.setMeasurement(current => ({ ...current, [endpoint === 'from' ? 'fromId' : 'toId']: event.target.value, visible: true }))}><option value="">Choose an object</option>{props.points.map(point => <option key={point.id} value={point.id}>{point.name} · {point.kind}</option>)}</select></label><button type="button" aria-pressed={props.pick === endpoint} onClick={() => props.setPick(props.pick === endpoint ? null : endpoint)}>Pick {endpoint === 'from' ? 'A' : 'B'} on map</button></div>)}</div>
      <output className="mapMeasurementReadout">{a?.name || 'A'} → {b?.name || 'B'}: {distanceLabel(meters)}</output>
      {props.pick && <p className="betaNotice" role="status">Click {props.pick === 'corridor' ? 'GPS markers in travel order. Click Stop picking when finished.' : `object ${props.pick === 'from' ? 'A' : 'B'} on the map.`} <button type="button" onClick={() => props.setPick(null)}>Stop picking</button></p>}
      <h3>New travel corridor</h3><p>Connect two or more GPS points. Saved corridors keep a snapshot of their coordinates, even if the game removes a GPS marker. A corridor does not guarantee a safe flight path.</p>
      <div className="missionFormGrid"><label>Corridor name<input maxLength={100} value={name} onChange={event => setName(event.target.value)} placeholder="Home → asteroid belt" /></label><label>Color<input type="color" value={color} onChange={event => setColor(event.target.value)} /></label><label>GPS point<select value={gpsId} onChange={event => setGpsId(event.target.value)}><option value="">Choose GPS</option>{gps.map(point => <option key={point.id} value={point.id}>{point.name}</option>)}</select></label></div>
      <div className="betaActions"><button type="button" disabled={!gpsId || props.draft.length >= 64} onClick={() => { const point = gps.find(item => item.id === gpsId); if (point && props.draft.at(-1)?.id !== point.id) props.setDraft(current => [...current, { id: point.id, name: point.name, x: point.x, y: point.y, z: point.z }]) }}>Add GPS point</button><button type="button" aria-pressed={props.pick === 'corridor'} onClick={() => props.setPick(props.pick === 'corridor' ? null : 'corridor')}>Pick GPS points on map</button><button type="button" disabled={!props.draft.length} onClick={() => props.setDraft(current => current.slice(0, -1))}>Undo last point</button></div>
      <p>{props.draft.map(point => point.name).join(' → ') || 'No GPS points added yet.'}</p>
      {props.draft.length > 1 && <p>{distanceLabel(travelDistance(props.draft))}</p>}
      <div className="betaActions"><button type="button" disabled={props.draft.length < 2 || !name.trim() || props.corridors.length >= 100} onClick={() => { props.setCorridors(current => [...current, { id: `corridor-${crypto.randomUUID()}`, name: name.trim(), color, visible: true, points: props.draft }]); props.setDraft([]); props.setPick(null); setName(''); setNotice('Corridor saved for this world.') }}>Save corridor</button><button type="button" disabled={!props.draft.length} onClick={() => { props.setDraft([]); props.setPick(null) }}>Clear draft</button></div>
      {notice && <p role="status">{notice}</p>}
      <div className="missionCards">{props.corridors.map(corridor => <article className="shipOsPanel" key={corridor.id}><label className="shipOsCheckRow"><input type="checkbox" checked={corridor.visible} onChange={event => props.setCorridors(current => current.map(item => item.id === corridor.id ? { ...item, visible: event.target.checked } : item))} /><strong>{corridor.name}</strong></label><p>{corridor.points.map(point => point.name).join(' → ')}</p><p>{distanceLabel(travelDistance(corridor.points))}</p><label>Line color<input type="color" value={corridor.color} onChange={event => props.setCorridors(current => current.map(item => item.id === corridor.id ? { ...item, color: event.target.value } : item))} /></label><button type="button" onClick={() => { if (window.confirm(`Delete corridor “${corridor.name}”? The original GPS points will remain.`)) props.setCorridors(current => current.filter(item => item.id !== corridor.id)) }}>Delete corridor</button></article>)}</div>
    </fieldset>
  </details>
}

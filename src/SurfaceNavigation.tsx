import { useEffect, useMemo, useRef, useState } from 'react'
import { add, contourSegment, cross, dot, isSurfacePosition, length, mul, sub, surfaceBasis, surfaceContactVisible, surfaceFresh, surfaceHeight, surfaceProfile, surfaceProject, surfaceTriangles, unit, type SurfaceCell, type SurfaceContact, type SurfaceCourse, type SurfacePacket, type SurfaceSnapshot } from './surface'
import './surface.css'

const meters = (value: number | undefined | null) => value == null || !Number.isFinite(value) ? '—' : `${Math.round(value).toLocaleString()} m`
const vector = (x?: number, y?: number, z?: number) => isSurfacePosition({ x, y, z }) ? { x: x!, y: y!, z: z! } : null

// Read-only flight component: deliberately independent of mission records and editing APIs.
export function SurfaceNavigation({ packet, contacts = [], course = null, connected = true, publicView = false }: {
  packet: SurfacePacket | null; contacts?: SurfaceContact[]; course?: SurfaceCourse; connected?: boolean; publicView?: boolean
}) {
  const [snapshot, setSnapshot] = useState<SurfaceSnapshot | null>(null)
  const [error, setError] = useState('')
  const [now, setNow] = useState(Date.now())
  const [range, setRange] = useState(4000)
  const [headingUp, setHeadingUp] = useState(false)
  const [clearance, setClearance] = useState(false)
  const [contours, setContours] = useState(true)
  const [labels, setLabels] = useState(true)
  const [selected, setSelected] = useState<SurfaceCell | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const scope = publicView ? packet?.surfaceScope : packet?.worldId
  const activePlanet = publicView ? packet?.surfacePlanetId : packet?.surfaceSurvey?.planet.id
  useEffect(() => {
    setSnapshot(null); setSelected(null); setError('')
    if (!scope) return
    const controller = new AbortController()
    let busy = false
    const refresh = async () => {
      if (busy || controller.signal.aborted) return
      busy = true
      try {
        const endpoint = publicView ? '/api/public/surface' : `/api/surface?worldId=${encodeURIComponent(scope)}`
        const response = await fetch(endpoint, { cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]) })
        if (!response.ok) throw Error('Surface feed unavailable. Reconnect or reload after a world change.')
        const result = await response.json() as SurfaceSnapshot
        if (result.scope !== scope) throw Error('World changed. Waiting for matching terrain.')
        if (!controller.signal.aborted) { setSnapshot(result); setError('') }
      } catch (reason) { if (!controller.signal.aborted) setError((reason as Error).message) }
      finally { busy = false }
    }
    void refresh()
    const timer = window.setInterval(() => { setNow(Date.now()); void refresh() }, 4000)
    return () => { controller.abort(); window.clearInterval(timer) }
  }, [scope, publicView, activePlanet])
  const position = packet && isSurfacePosition(packet) ? packet : null
  const planet = snapshot && snapshot.scope === scope && (!activePlanet || snapshot.planet?.id === activePlanet) ? snapshot.planet : null
  const forward = vector(packet?.forwardX, packet?.forwardY, packet?.forwardZ)
  const velocity = vector(packet?.velocityX, packet?.velocityY, packet?.velocityZ)
  const basis = planet && position ? surfaceBasis(planet, position, forward, headingUp) : null
  const inRange = !!planet && !!position && length(sub(position, planet.center)) < planet.radius * 1.5
  const cells = useMemo(() => snapshot && snapshot.scope === scope && inRange ? snapshot.cells : [], [snapshot, scope, inRange])
  const triangles = useMemo(() => surfaceTriangles(cells), [cells])
  const live = connected && !error && now - Date.parse(packet?.stamp || '') < 15000 && now - Date.parse(packet?.stamp || '') >= -5000
  const surveying = publicView ? packet?.surfaceStatus === 'surveying' : packet?.surfaceSurvey?.status === 'surveying'
  const recent = cells.filter(cell => surfaceFresh(cell, now, live && surveying)).length
  const physics = cells.filter(cell => cell.source === 'physics').length
  const shipHeight = planet && position ? surfaceHeight(planet, position) : null
  const groundHeight = shipHeight !== null && Number.isFinite(packet?.surfaceAltitude) ? shipHeight - packet!.surfaceAltitude! : null
  const surfaceContacts = useMemo(() => planet && position && inRange ? contacts.filter(contact => surfaceContactVisible(contact, planet, position, range, groundHeight)) : [], [contacts, planet, packet, inRange, range, groundHeight])
  const surfaceCourse = course && planet && position && inRange && surfaceContactVisible(course.destination, planet, position, range, groundHeight) ? course : null
  const profile = useMemo(() => planet && position && forward && inRange ? surfaceProfile(triangles, planet, position, forward) : [], [triangles, planet, position, packet?.forwardX, packet?.forwardY, packet?.forwardZ, inRange])
  const profileHeights = profile.flatMap(point => point.height === null ? [] : [point.height])
  const low = Math.min(...profileHeights, shipHeight ?? 0) - 100
  const high = Math.max(...profileHeights, shipHeight ?? 0) + 100
  const profileY = (height: number) => 150 - (height - low) / Math.max(200, high - low) * 125
  const profileSegments: string[] = []
  let segment: string[] = []
  for (const point of profile) {
    if (point.height === null) { if (segment.length) profileSegments.push(segment.join(' ')); segment = [] }
    else segment.push(`${40 + point.ahead / 2000 * 720},${profileY(point.height)}`)
  }
  if (segment.length) profileSegments.push(segment.join(' '))

  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    const width = 900, height = 600, scale = width / range
    ctx.clearRect(0, 0, width, height); ctx.fillStyle = '#050e12'; ctx.fillRect(0, 0, width, height)
    // Visible grid is a coordinate aid, never assumed flat terrain.
    ctx.strokeStyle = '#183039'; ctx.lineWidth = 1
    for (let x = width / 2 % (500 * scale); x < width; x += 500 * scale) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke() }
    for (let y = height / 2 % (500 * scale); y < height; y += 500 * scale) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke() }
    ctx.font = '14px sans-serif'; ctx.fillStyle = '#71858b'; ctx.fillText('UNSURVEYED / UNKNOWN', 18, height - 20)
    if (!planet || !position || !basis || !inRange) return
    const project = (point: { x: number; y: number; z: number }) => { const p = surfaceProject(point, position, basis); return { x: width / 2 + p.x * scale, y: height / 2 + p.y * scale } }
    const heights = cells.map(cell => surfaceHeight(planet, cell)), min = Math.min(...heights), max = Math.max(...heights)
    for (const triangle of triangles) {
      const points = triangle.map(project)
      if (points.every(p => p.x < 0) || points.every(p => p.x > width) || points.every(p => p.y < 0) || points.every(p => p.y > height)) continue
      const h = triangle.reduce((total, cell) => total + surfaceHeight(planet, cell), 0) / 3
      let normal = unit(cross(sub(triangle[1], triangle[0]), sub(triangle[2], triangle[0]))) || basis.up
      if (dot(normal, basis.up) < 0) normal = mul(normal, -1)
      const light = unit(add(basis.up, add(mul(basis.north, 0.6), mul(basis.right, -0.4))))!
      const shade = 19 + Math.max(0, dot(normal, light)) * 21
      const gap = (shipHeight ?? h) - Math.max(...triangle.map(cell => surfaceHeight(planet, cell)))
      ctx.globalAlpha = triangle.every(cell => surfaceFresh(cell, now, live && surveying)) ? 1 : 0.55
      ctx.fillStyle = clearance ? gap < 150 ? '#a53c3d' : gap < 500 ? '#997635' : '#286854' : `hsl(${155 - (h - min) / Math.max(200, max - min) * 115} 27% ${shade}%)`
      ctx.beginPath(); points.forEach((p, index) => index ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.closePath(); ctx.fill()
      if (contours) {
        const heights = triangle.map(cell => surfaceHeight(planet, cell)), bottom = Math.min(...heights), top = Math.max(...heights)
        // Bound work even on extreme mountains or malformed high-relief input.
        const interval = Math.max(100, Math.ceil((top - bottom) / 2000) * 100)
        ctx.strokeStyle = '#c3d1ae'; ctx.lineWidth = 0.8
        for (let level = Math.ceil(bottom / interval) * interval; level <= top; level += interval) {
          const line = contourSegment(triangle, planet, level).map(project)
          if (line.length === 2) { ctx.beginPath(); ctx.moveTo(line[0].x, line[0].y); ctx.lineTo(line[1].x, line[1].y); ctx.stroke() }
        }
      }
    }
    ctx.globalAlpha = 1
    for (const cell of cells) {
      const p = project(cell)
      ctx.fillStyle = cell.source === 'physics' ? '#cbe1d5' : '#56746b'; ctx.fillRect(p.x - 1, p.y - 1, 2, 2)
    }
    const line = (point: { x: number; y: number; z: number }, color: string, dashed = false) => {
      const p = project(point); ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.setLineDash(dashed ? [8, 5] : [])
      ctx.beginPath(); ctx.moveTo(width / 2, height / 2); ctx.lineTo(p.x, p.y); ctx.stroke(); ctx.setLineDash([])
    }
    if (surfaceCourse) line(surfaceCourse.destination, '#ffd58b', true)
    if (velocity && length(velocity) > 0.5) line(add(position, mul(velocity, 10)), '#83baff')
    if (forward) {
      const heading = unit(sub(forward, mul(basis.up, dot(forward, basis.up))))
      if (heading) line(add(position, mul(heading, 180)), '#ffffff')
    }
    for (const contact of surfaceContacts) {
      const p = project(contact)
      if (p.x < 10 || p.x > width - 10 || p.y < 30 || p.y > height - 30) continue
      ctx.strokeStyle = contact.color || '#65e9b7'; ctx.lineWidth = 1.5
      ctx.beginPath(); ctx.moveTo(p.x - 7, p.y); ctx.lineTo(p.x + 7, p.y); ctx.moveTo(p.x, p.y - 7); ctx.lineTo(p.x, p.y + 7); ctx.stroke()
      if (labels) { ctx.fillStyle = '#e4f1e6'; ctx.strokeStyle = '#071018'; ctx.lineWidth = 4; ctx.strokeText(contact.name.slice(0, 60), p.x + 10, p.y - 6); ctx.fillText(contact.name.slice(0, 60), p.x + 10, p.y - 6) }
    }
    ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#051012'; ctx.lineWidth = 3
    ctx.beginPath(); ctx.arc(width / 2, height / 2, 5, 0, Math.PI * 2); ctx.stroke(); ctx.fill()
    const n = surfaceProject(add(position, mul(basis.north, 1)), position, basis)
    ctx.strokeStyle = '#cce9dd'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(50, 50); ctx.lineTo(50 + n.x * 24, 50 + n.y * 24); ctx.stroke(); ctx.fillText('N', 45 + n.x * 34, 55 + n.y * 34)
    ctx.strokeStyle = '#d4e4dd'; ctx.beginPath(); ctx.moveTo(width - 25 - 500 * scale, height - 30); ctx.lineTo(width - 25, height - 30); ctx.stroke(); ctx.fillText('500 m', width - 75, height - 40)
    if (selected) { const p = project(selected); ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(p.x, p.y, 7, 0, Math.PI * 2); ctx.stroke() }
  }, [snapshot, packet, range, headingUp, clearance, contours, labels, surfaceCourse, surfaceContacts, now, live, selected, inRange])

  const inspect = (event: React.MouseEvent<HTMLCanvasElement>) => {
    if (!basis || !position) return
    const rect = event.currentTarget.getBoundingClientRect(), x = (event.clientX - rect.left) / rect.width * 900, y = (event.clientY - rect.top) / rect.height * 600
    let nearest: SurfaceCell | null = null, distance = 22
    for (const cell of cells) { const p = surfaceProject(cell, position, basis), d = Math.hypot(450 + p.x * 900 / range - x, 300 + p.y * 900 / range - y); if (d < distance) { distance = d; nearest = cell } }
    setSelected(nearest)
  }
  return <section className="surfaceNavigation" aria-label="Surface navigation">
    <header className="surfaceHeading"><div><small>SHIPOS / PLANETARY FLIGHT</small><h1>Surface navigation</h1><p>{planet?.name || 'Awaiting planetary survey'} · {packet?.ship || 'No controlled vessel'} · Following active ship</p></div><span className={`surfaceStatus ${live ? 'live' : ''}`}>{live ? 'LIVE POSITION' : 'LAST KNOWN / OFFLINE'}</span></header>
    {packet?.surfaceProtocol !== 1 && <p className="surfaceNotice">Install the current telemetry mod on the gaming PC, then reload the world. Surface mapping needs the new survey feed.</p>}
    {packet?.surfaceProtocol === 1 && (!planet || !inRange || !surveying) && <p className="surfaceNotice">Survey standby. Pilot a cockpit or remote control in planetary gravity, below 12 km terrain altitude. Terrain fills in gradually around the controlled ship.</p>}
    {error && <p role="status" className="surfaceNotice">{error} Cached terrain is not a live scan.</p>}
    <div className="surfaceReadings"><div><small>TERRAIN ALTITUDE / AGL</small><strong>{meters(packet?.surfaceAltitude)}</strong></div><div><small>PLANET REFERENCE ALTITUDE</small><strong>{meters(shipHeight)}</strong></div><div><small>GROUND SURVEY</small><strong>{cells.length.toLocaleString()} samples · {recent} recent</strong></div><div><small>CURRENT COURSE</small><strong>{surfaceCourse?.destination.name || (course ? 'Outside surface view · see Telemetry' : 'No destination')}</strong></div></div>
    <div className="surfaceToolbar" role="group" aria-label="Surface map controls"><button aria-pressed={!headingUp} onClick={() => setHeadingUp(false)}>North up</button><button aria-pressed={headingUp} onClick={() => setHeadingUp(true)}>Heading up</button><label>Map width <select value={range} onChange={event => setRange(Number(event.target.value))}><option value={2000}>2 km</option><option value={4000}>4 km</option><option value={8000}>8 km</option></select></label><label><input type="checkbox" checked={contours} onChange={event => setContours(event.target.checked)} />Contours</label><label><input type="checkbox" checked={clearance} onChange={event => setClearance(event.target.checked)} />Relative clearance</label><label><input type="checkbox" checked={labels} onChange={event => setLabels(event.target.checked)} />Labels</label></div>
    <canvas ref={canvas} width={900} height={600} onClick={inspect} aria-label="Top-down terrain survey. White point is the ship, blue vector is ten seconds of ground track, dashed amber line is the current course. Click a survey point to inspect its elevation." />
    <p className="surfaceInspection">Surface / atmospheric contacts only · No asteroids · {groundHeight === null ? 'Awaiting terrain-altitude reference' : 'Within 12 km above local terrain reference'}</p>
    <div className="surfaceLegend"><span>{clearance ? 'Red <150 m · Amber <500 m · Green ≥500 m below ship reference altitude' : 'Shaded relief · 100 m contours (coarser on extreme slopes)'}</span><span>Bright dots: physics returns ({physics}) · Dim dots: model estimates ({cells.length - physics}) · Dim terrain: older than 30 s / offline / standby</span><span>Nominal reference grid ≤250 m · Black areas unknown · North = planetary +Y, −Z at poles</span></div>
    <p className="surfaceInspection" aria-live="polite">{selected && planet ? `${meters(surfaceHeight(planet, selected))} reference elevation · ${selected.source === 'physics' ? 'Physics-confirmed point' : 'Surface-model estimate; voxel edits may differ'} · ${new Date(selected.sampledAt).toLocaleString()}` : 'Click a survey point for elevation, source and observation time.'}</p>
    {snapshot?.truncated && <p className="surfaceNotice">Dense survey: showing the newest 4,096 nearby samples.</p>}
    <section className="surfaceProfile"><header><h2>Terrain ahead</h2><span>2 km · Ship heading · Interpolated survey, not a collision scan</span></header>
      <svg viewBox="0 0 800 180" role="img" aria-label="Forward terrain elevation profile; gaps mean unknown terrain">
        <text x="8" y="15" fill="#b8d6d1">{meters(high)}</text><text x="8" y="165" fill="#b8d6d1">{meters(low)}</text>
        {shipHeight !== null && <><line x1="40" x2="760" y1={profileY(shipHeight)} y2={profileY(shipHeight)} stroke="#f4d18d" strokeDasharray="6 4" /><text x="620" y={Math.max(18, profileY(shipHeight) - 6)} fill="#f4d18d">Ship reference altitude</text></>}
        {profileSegments.map((points, index) => <polyline key={index} points={points} fill="none" stroke="#86d6aa" strokeWidth="3" />)}
        <text x="45" y="178" fill="#b8d6d1">0</text><text x="720" y="178" fill="#b8d6d1">2 km</text>
        {!profileHeights.length && <text x="270" y="100" fill="#b8d6d1">No complete survey along heading</text>}
      </svg>
    </section>
    <p className="surfaceDisclaimer">Navigation aid only. Reference elevations use the planet’s average radius, not an ocean level. Survey interpolation can miss cliffs, small obstacles, structures, caves and voxel edits; clearance does not include your hull. No autopilot or landing assurance.</p>
  </section>
}

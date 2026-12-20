import assert from 'node:assert/strict'
import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { add, mul, surfaceDirection, surfaceIndex, surfaceBasis, surfaceContactVisible, surfaceProject, surfaceTriangles, surfaceProfile, contourSegment, surfaceFresh, validateSurfaceSurvey } from '../runtime/surface-domain.mjs'
import { createSurfaceStore, publicSurfaceSnapshot } from '../runtime/surface.mjs'
import { createShipOsServer, validatePacket } from '../runtime/server.mjs'
import { createHostedShipOsServer } from '../hosted/server.mjs'
import { publicFlightSnapshot } from '../hosted/public-flight.mjs'

const stamp = new Date().toISOString()
const planet = { id: 'se-planet-1234567890123456789', name: 'EarthLike', center: { x:100, y:200, z:300 }, radius:60000, divisions:480 }
const cell = (i=240,j=240,height=0,source='model') => ({ ...add(planet.center,mul(surfaceDirection(0,i,j,480),60000+height)),face:0,i,j,source,sampledAt:stamp })
const packet = (cells=[cell()],extra={}) => ({worldId:'surface-world-01',worldName:'Surface test',sessionId:'test-session',stamp,x:61100,y:200,z:300,ship:'Test ship',surfaceProtocol:1,surfaceSurvey:{version:1,planet,status:'surveying',cells},...extra})

test('surface-only contacts exclude asteroids, planetary markers and orbital targets without changing source records',()=>{
  const position=packet(), groundHeight=600
  const contact=(kind,height=700)=>({id:kind,name:kind,kind,...add(planet.center,{x:planet.radius+height,y:0,z:0})})
  const contacts=[contact('asteroid'),contact('body'),contact('ship',3000),contact('station'),contact('gps'),contact('radar',5000),contact('relay'),contact('signal'),contact('waypoint'),contact('custom'),contact('ship',12601)]
  const before=structuredClone(contacts)
  const visible=contacts.filter(c=>surfaceContactVisible(c,planet,position,8000,groundHeight))
  assert.deepEqual(visible.map(c=>c.kind),['ship','station','gps','radar','relay','signal','waypoint','custom'])
  assert.deepEqual(contacts,before,'display filtering never changes the space/fleet contacts')
  assert.equal(surfaceContactVisible(contact('ship',12600),planet,position,8000,groundHeight),true,'ceiling is relative to local terrain, not planet radius')
  for(const bad of [contact('asteroid',0),{...contact('ship'),x:NaN},{...contact('station'),x:planet.center.x-planet.radius},contact('ship',40000)]) assert.equal(surfaceContactVisible(bad,planet,position,8000,groundHeight),false)
  assert.equal(surfaceContactVisible(contact('gps'),planet,position,8000,null),false,'unknown ground reference is not treated as measured zero')
  assert.equal(surfaceContactVisible(contact('gps'),planet,position,NaN,groundHeight),false)
  const course={destination:contact('asteroid'),cruiseSpeed:100},saved=structuredClone(course)
  assert.equal(surfaceContactVisible(course.destination,planet,position,8000,groundHeight),false)
  assert.deepEqual(course,saved,'shared course remains saved even when its overlay is hidden')
})

test('cube grid roundtrips all faces and remains finite at poles/seams',()=>{
  for(let face=0;face<6;face++) for(const i of [1,120,240,400,479]) for(const j of [1,240,479]) assert.deepEqual(surfaceIndex(surfaceDirection(face,i,j,480),480),{face,i,j})
  for(const direction of [{x:0,y:1,z:0},{x:0,y:-1,z:0},{x:1,y:1,z:1},{x:1,y:0,z:-1}]) {
    const position=add(planet.center,mul(direction,61000)),basis=surfaceBasis(planet,position,direction,true)
    assert.ok(basis && Object.values(basis.right).every(Number.isFinite))
    const projected=surfaceProject(position,position,basis)
    assert.ok(projected.x===0 && projected.y===0)
  }
})
test('contours and profiles do not bridge missing survey nodes',()=>{
  const cells=[cell(240,240,100),cell(241,240,300),cell(240,241,100),cell(241,241,300)]
  const triangles=surfaceTriangles(cells)
  assert.equal(triangles.length,2)
  assert.equal(surfaceTriangles(cells.slice(0,3)).length,0)
  assert.equal(contourSegment(triangles[0],planet,200).length,2)
  const position={x:61100,y:210,z:310},forward={x:0,y:1,z:0}
  const profile=surfaceProfile(triangles,planet,position,forward)
  assert.ok(profile.some(p=>p.height!==null))
  assert.equal(profile.at(-1).height,null)
  assert.ok(surfaceProfile([],planet,position,forward).every(p=>p.height===null))
  assert.equal(surfaceFresh(cell(),Date.parse(stamp)+31000,true),false)
  assert.equal(surfaceFresh(cell(),Date.parse(stamp),false),false)
})
test('surface protocol rejects malformed geometry, metadata, timestamps and duplicate/unbounded samples',()=>{
  assert.equal(validatePacket(packet()).surfaceSurvey.cells.length,1)
  for(const change of [{i:-1},{face:6},{x:NaN},{source:'invented'},{sampledAt:'invalid'},{sampledAt:new Date(Date.parse(stamp)+6000).toISOString()},{privateData:'secret'}]) assert.throws(()=>validateSurfaceSurvey(packet([{...cell(),...change}]).surfaceSurvey,packet()))
  for(const change of [{radius:0},{divisions:479},{center:{x:0,y:0,z:0,secret:'bad'}},{id:'file:///private'},{name:'bad\nname'}]) assert.throws(()=>validateSurfaceSurvey({...packet().surfaceSurvey,planet:{...planet,...change}},packet()))
  assert.throws(()=>validateSurfaceSurvey(packet([cell(),cell()]).surfaceSurvey,packet()))
  assert.throws(()=>validateSurfaceSurvey(packet(Array.from({length:257},(_,i)=>cell(i))).surfaceSurvey,packet()))
  assert.throws(()=>validateSurfaceSurvey(packet().surfaceSurvey,{stamp,worldId:'bad'}))
  assert.equal(validatePacket({worldId:'old-world',stamp,x:1,y:2,z:3}).surfaceSurvey,undefined,'old mods remain compatible')
})
test('survey storage is durable, world/planet scoped, atomic and ignores out-of-order samples',async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'shipos-surface-')),file=path.join(root,'cache.sqlite')
  t.after(()=>rm(root,{recursive:true,force:true}))
  let db=new DatabaseSync(file),store=createSurfaceStore(db)
  store.observe(packet());store.observe(packet([{...cell(240,240,999),sampledAt:new Date(Date.parse(stamp)-1000).toISOString()}]))
  assert.equal(store.read(packet().worldId,packet()).cells[0].x,60100)
  assert.equal(store.read('other-world',packet()).cells.length,0)
  store.observe(packet([],{surfaceSurvey:{...packet().surfaceSurvey,planet:{...planet,center:{z:300,y:200,x:100}},cells:[]}}))
  assert.throws(()=>store.observe(packet([],{surfaceSurvey:{...packet().surfaceSurvey,planet:{...planet,center:{x:101,y:200,z:300}},cells:[]}})),/geometry changed/)
  db.exec("CREATE TRIGGER fail_surface BEFORE INSERT ON surface_cells WHEN NEW.cellKey='0:242:240' BEGIN SELECT RAISE(ABORT,'test failure'); END")
  assert.throws(()=>store.observe(packet([cell(241),cell(242)])),/test failure/)
  assert.equal(store.read(packet().worldId,packet()).cells.length,1,'entire failed batch rolls back')
  db.close();db=new DatabaseSync(file);store=createSurfaceStore(db)
  assert.equal(store.read(packet().worldId,packet()).cells.length,1)
  db.close()
})
test('relay catch-up is bounded, replayable and newest samples win',()=>{
  const db=new DatabaseSync(':memory:'),store=createSurfaceStore(db)
  store.observe(packet(Array.from({length:150},(_,i)=>cell(200+i,240))))
  const current=packet([]),first=store.relayBatch(current),retry=store.relayBatch(current)
  assert.deepEqual(first,retry);assert.equal(first.packet.surfaceSurvey.cells.length,64)
  const second=store.relayBatch(current,first.cursor),third=store.relayBatch(current,second.cursor)
  assert.equal(second.packet.surfaceSurvey.cells.length,64);assert.equal(third.packet.surfaceSurvey.cells.length,22)
  assert.equal(store.relayBatch(current,third.cursor).packet.surfaceSurvey.cells.length,0)
  assert.equal(store.relayBatch({...current,worldId:'other-world'}).packet.surfaceSurvey.cells.length,0)
  const newer={...cell(200,240,200,'physics'),sampledAt:new Date(Date.parse(stamp)+1000).toISOString()}
  assert.equal(store.relayBatch(packet([newer])).packet.surfaceSurvey.cells.find(c=>c.i===200).source,'physics')
  db.close()
})
test('local surface endpoint survives restart and rejects other worlds without touching mission state',async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'shipos-surface-http-'))
  let app=await createShipOsServer({port:0,dataDir:root,watchFile:''})
  t.after(async()=>{await app.close();await rm(root,{recursive:true,force:true})})
  app.ingest(packet())
  const session=await fetch(app.url+'/api/session'),headers={Cookie:session.headers.get('set-cookie').split(';')[0]}
  assert.equal((await fetch(app.url+'/api/surface?worldId=other-world',{headers})).status,409)
  assert.equal((await(await fetch(app.url+'/api/surface?worldId=surface-world-01',{headers})).json()).cells.length,1)
  assert.deepEqual((await(await fetch(app.url+'/api/state',{headers})).json()).state,{})
  await app.close();app=await createShipOsServer({port:0,dataDir:root,watchFile:''})
  const second=await fetch(app.url+'/api/session'),again={Cookie:second.headers.get('set-cookie').split(';')[0]}
  assert.equal((await(await fetch(app.url+'/api/surface?worldId=surface-world-01',{headers:again})).json()).cells.length,1)
})
test('public terrain uses explicit opaque projection, cannot select other worlds or write, and leaves private state alone',async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'shipos-surface-public-'))
  const app=await createHostedShipOsServer({dataDir:root,port:0,publicUrl:'http://127.0.0.1:0',allowHttp:true,sharedSecret:'surface-test-shared-secret-32-characters',verifySession:()=>{throw Error('No private auth')}})
  const db=new DatabaseSync(path.join(root,'shipos-hosted.sqlite')),store=createSurfaceStore(db)
  t.after(async()=>{db.close();await app.close();await rm(root,{recursive:true,force:true})})
  store.observe(packet())
  db.prepare('INSERT INTO relayPackets(relayId,worldId,stamp,receivedAt,packet) VALUES (?,?,?,?,?)').run('secret-relay',packet().worldId,stamp,stamp,JSON.stringify(packet()))
  const base=`http://127.0.0.1:${app.port}`
  const before=db.prepare('SELECT * FROM worlds').all()
  const response=await fetch(base+'/api/public/surface?worldId=other-world'),result=await response.json()
  assert.match(response.headers.get('cache-control'),/no-store/)
  assert.equal(result.cells.length,1);assert.equal(result.scope,publicFlightSnapshot(packet(),null,stamp).packet.surfaceScope)
  assert.doesNotMatch(JSON.stringify(result),/surface-world|se-planet|secret-relay|worldId|sessionId/)
  assert.equal((await fetch(base+'/api/surface?worldId=surface-world-01')).status,401)
  for(const method of ['POST','PUT','PATCH','DELETE']) assert.equal((await fetch(base+'/api/public/surface',{method})).status,405)
  assert.deepEqual(db.prepare('SELECT * FROM worlds').all(),before)
  const projected=publicSurfaceSnapshot({...store.read(packet().worldId,packet()),private:'hidden'},'opaque')
  assert.equal(projected.private,undefined)
})
test('surface browser view is read-only and packaging includes both survey sources',async()=>{
  const source=await readFile(new URL('../src/SurfaceNavigation.tsx',import.meta.url),'utf8')
  assert.doesNotMatch(source,/usePersistentState|localApi|method:\s*['"](?:POST|PUT|DELETE)|api\/state|api\/admin/)
  assert.match(source,/for \(const contact of surfaceContacts\)/)
  assert.match(source,/if \(surfaceCourse\) line\(surfaceCourse.destination/)
  const downloads=await readFile(new URL('../scripts/build-downloads.mjs',import.meta.url),'utf8')
  for(const name of ['ShipOSSurface.cs','ShipOSSurfaceGrid.cs']) assert.ok(downloads.includes(name))
})

test('real local-to-hosted relay backfills saved terrain without exposing mission records',async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'shipos-surface-relay-'))
  const cloud=await createHostedShipOsServer({dataDir:path.join(root,'cloud'),port:0,publicUrl:'http://127.0.0.1:0',allowHttp:true,sharedSecret:'surface-test-relay-shared-secret-32-characters'})
  const db=new DatabaseSync(path.join(root,'cloud/shipos-hosted.sqlite')),base=`http://127.0.0.1:${cloud.port}`
  const token='shipos_relay_'+'s'.repeat(43)
  db.prepare('INSERT INTO relayDevices(id,tokenHash,label,createdBy,createdAt) VALUES (?,?,?,?,?)').run('surface-test',createHash('sha256').update(token).digest('hex'),'Surface fixture','fixture',stamp)
  const uploads=[]
  const local=await createShipOsServer({port:0,dataDir:path.join(root,'local'),watchFile:'',relayFetch:async(url,options)=>{
    if(new URL(url).pathname!=='/api/relay/telemetry') return Response.json({error:'No navigation fixture'},{status:503})
    uploads.push(JSON.parse(options.body))
    return fetch(base+'/api/relay/telemetry',options)
  }})
  t.after(async()=>{await local.close();await cloud.close();db.close();await rm(root,{recursive:true,force:true})})
  // Accumulate observations before enabling relay. The next live delta is empty.
  const cells=Array.from({length:140},(_,index)=>cell(234+index%14,234+Math.floor(index/14)))
  local.ingest(packet(cells))
  local.ingest(packet([],{sequence:2,stamp:new Date().toISOString()}))
  const session=await fetch(local.url+'/api/session'),headers={Cookie:session.headers.get('set-cookie').split(';')[0],'Content-Type':'application/json','X-ShipOS-Client':'local-beta'}
  assert.equal((await fetch(local.url+'/api/admin/relay',{method:'POST',headers,body:JSON.stringify({enabled:true,token})})).status,200)
  for(let index=0;index<5;index++) {
    await new Promise(resolve=>setTimeout(resolve,850))
    local.ingest(packet([],{sequence:3+index,stamp:new Date().toISOString()}))
  }
  for(let index=0;index<60 && db.prepare('SELECT count(*) AS n FROM surface_cells').get().n<140;index++) await new Promise(resolve=>setTimeout(resolve,50))
  assert.equal(db.prepare('SELECT count(*) AS n FROM surface_cells').get().n,140)
  assert.ok(uploads.some(p=>p.surfaceSurvey.cells.length===64))
  const publicResult=await(await fetch(base+'/api/public/surface')).json()
  assert.equal(publicResult.cells.length,140)
  assert.deepEqual((await(await fetch(local.url+'/api/state',{headers})).json()).state,{})
})

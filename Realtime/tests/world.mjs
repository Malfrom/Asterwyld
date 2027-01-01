import assert from 'node:assert/strict'
import {readFileSync as read} from 'node:fs'
import {createHash} from 'node:crypto'
import {navigation} from '../web/navigation.mjs'
import {createRegions,createActivations} from '../web/regions.mjs'
import {createCampaign} from '../web/campaign.mjs'
import {pack,unpack} from '../web/siege-wire.mjs'

const [map,roster,goods]=['campaign','roster','goods'].map(v=>
 JSON.parse(read(new URL('../../../Asterwyld-Map-StarfallBastion/map/'+v+'.json',import.meta.url))))
const party=(...ids)=>ids.map((kind,i)=>({kind,name:kind,id:'p'+i}))
const run=(game,count)=>{for(let i=0;i<count;i++)game.step(.05)}
const frame=s=>JSON.parse(JSON.stringify(pack(s)))
const receive=(s,players)=>unpack(s,players,map,roster,goods)
{
 for(const [kind,id] of Object.entries(map.activations.byKind)){
  const t=createActivations(map.activations)
  assert(!t.enabled(id));assert(t.enabled('unrelated'))
  t.enter({x:0,y:0,kind});assert(!t.enabled(id))
  t.enter({x:-304,y:-9024,kind,benched:true});assert(!t.enabled(id))
  t.enter({x:-4032,y:-5824,kind});assert(t.enabled(id))
  const second=createActivations(map.activations)
  assert(!second.enabled(id))
  second.enter({x:-304,y:-9024,kind});assert(second.enabled(id))
 }
}

// The digest is for the original WPM cell data, excluding its 16-byte header.
{
 const {columns,rows,step,runs}=map.pathing
 const [ox,oy]=map.origin
 const open=Object.keys(map.anchors).map(Number)
 const nav=navigation(map,open)
 const cells=Uint8Array.from(runs.flatMap(([value,n])=>Array(n).fill(value)))
 assert.deepEqual([columns,rows,step,cells.length],[384,896,32,344064])
 assert.equal(createHash('sha256').update(cells).digest('hex'),
  'd905a1df1d4851faa503e2357b01a7577940ac115bbaeeb39a1415b5f45cf02a')
 let walkable=0
 for(const [i,flags] of cells.entries()){
  const x=ox+(i%columns+.5)*step,y=oy+(Math.floor(i/columns)+.5)*step
  assert.equal(nav.pass(x,y),!(flags&2))
  assert.equal(nav.pass(x,y,4),!(flags&4))
  assert.equal(nav.pass(x,y,8),!(flags&8))
  if(!(flags&2))walkable++
 }
 assert.equal(walkable,229352)
 assert(!nav.pass(ox-1,oy))
 assert(!nav.pass(ox+columns*step,oy+step))
 assert(!nav.pass(ox+step,oy+rows*step))
 for(const runs of [[[64,0]],[[64,1]],[[64,cells.length+1]],[[256,cells.length]]])
  assert.throws(()=>navigation({...map,pathing:{...map.pathing,runs}},[]))
 open.length=0
 assert.equal(Object.keys(map.anchors).length,9)
 for(const [id,[x,y]] of Object.entries(map.anchors)){
  const lateral=[9,11,12].includes(+id)
  const side=d=>lateral?{x:x+d,y:y+16}:{x:x+16,y:y+d}
  const a=side(-400),b=side(400)
  assert(nav.pass(a.x,a.y)&&nav.pass(b.x,b.y),'Gate '+id+' approaches')
  assert(!nav.pass(x,y))
  assert.notDeepEqual(nav.route(a,b).at(-1),b,'Bypass at gate '+id)
  assert.notDeepEqual(nav.route(b,a).at(-1),a,'Reverse bypass at gate '+id)
  // Direct movement and pathfinding must agree even at the last open cell
  // next to a wall. This used to leave a strip alongside gates 9 to 12.
  const radius=({9:320,10:384,11:384,12:384})[id]
  if(radius)for(let k=-radius+16;k<radius;k+=step)
   assert(!nav.pass(lateral?x:x+k,lateral?y+k:y),'Walking around gate '+id)
  open.push(+id)
  assert(nav.pass(x,y))
  assert.deepEqual(nav.route(a,b).at(-1),b)
  assert.deepEqual(nav.route(b,a).at(-1),a)
  open.pop()
  assert(!nav.pass(x,y))
 }
}

// A region is consumed by the first eligible visitor, once per team.
{
 const cfg=map.regional,s={heroes:[],summons:[],time:0}
 const units=[],notes=[],effects=[]
 const visit=createRegions(cfg,s,{
  spawn(kind,{x,y},attrs){
   const u={kind,x,y,hp:1,...attrs}
   units.push(u);return u
  },
  note:(name,cue)=>notes.push([name,cue]),fx:(...args)=>effects.push(args)
 })
 assert.equal(cfg.events.length,17)
 assert.equal(units.length,20)
 assert.equal(units.filter(u=>u.structure).length,10)
 assert.deepEqual(units.filter(u=>u.kind==='ntt1').map(u=>[u.x,u.y]),[-2304,-1792,1792,2304].map(x=>[x,-4352]))
 const originals=units.slice()
 for(const entry of cfg.events){
  const [x0,y0,x1,y1]=entry.bounds,p={x:(x0+x1)/2,y:(y0+y1)/2}
  const n=notes.length
  s.heroes=[{...p,hp:0},{...p,hp:1,benched:true}]
  s.summons=[{...p,until:0}]
  visit()
  assert.equal(notes.length,n)
  s.summons[0].until=1;visit()
  assert.equal(notes.length,n+Number(entry.allies))
  s.heroes=[{...p,hp:1},{...p,hp:2}]
  visit();visit()
  assert.equal(notes.length,n+1)
  assert.deepEqual(notes.at(-1),[entry.name,entry.cue])
  if(entry.speaker)assert.equal(originals.find(u=>u.kind===entry.speaker).level,entry.level)
  s.heroes=[];s.summons=[];visit()
 }
 const reinforcements=units.slice(originals.length)
 assert.equal(reinforcements.length,10)
 assert.deepEqual(reinforcements.map(u=>[u.kind,u.x,u.y]),cfg.events.filter(e=>e.at).map(e=>[e.speaker,...e.at]))
 assert(reinforcements.every(u=>u.owner===9&&u.anchored&&u.regional&&u.level===undefined))
 assert.deepEqual(effects,reinforcements.map(u=>['portal',u.x,u.y]))
 s.time=cfg.start;visit();visit()
 assert.equal(notes.length,18)
}

// Isolate the trial clock from the main assault. Keep two real supply cycles.
{
 const m=structuredClone(map),players=party('Ewar','Ucrl','Nplh','Hpal')
 m.director.start=['startTrial']
 m.director.tasks.startTrial.after=0
 m.director.tasks.endTrial.after=21
 m.director.tasks.restoreTrial.after=.1
 const game=createCampaign(m,roster,goods,players),s=game.state
 assert.equal(s.event.kind,'trial')
 assert.equal(s.enemies.filter(e=>e.train).length,40)
 const saved=s.heroes.map(h=>[h.saved.x,h.saved.y])
 for(const h of s.heroes)h.invulnerable=30
 run(game,199);assert.equal(s.support.length,0)
 run(game,2)
 function checkSupply(){
  assert.equal(s.support.length,22)
  for(const [room,n,kind,corpse] of [[15,8,'ugho',true],[16,8,'ugho',true],[17,6,'nsha',false]]){
   const bodies=s.support.filter(u=>u.room===room)
   assert.equal(bodies.length,n)
   const [x,y]=map.regions[room]
   for(const u of bodies){
    assert.equal(u.kind,kind);assert.equal(u.corpse,corpse)
    assert(Math.abs(Math.hypot(u.x-x,u.y-y)-300)<1e-6)
   }
  }
 }
 checkSupply()
 const old=s.support[0],wire=frame(s)
 assert.equal(receive(wire,players).support.length,22)
 wire.support[0].corpse=1;assert.equal(receive(wire,players),null)
 run(game,200);checkSupply()
 assert(!s.support.includes(old))
 assert(s.heroes.every(h=>h.kills===0))
 run(game,22)
 assert.equal(s.event,null);assert.equal(s.support.length,0)
 assert(!s.enemies.some(e=>e.train))
 assert.deepEqual(s.heroes.map(h=>[h.x,h.y]),saved)
 assert(s.heroes.every(h=>!h.room&&!h.saved&&!h.lumber))
 assert.equal(s.tier,4)
}

// Verify the host command affects both the uncapped level and capped group size.
{
 const players=party('Hpal','Udre')
 const challenge=(g,level,id='p0')=>g.command(id,{type:'challengeLevel',level})
 assert(!challenge(createCampaign(map,roster,goods,players,'normal'),5))
 for(const level of [5,999]){
  const m=structuredClone(map)
  m.director.tasks.air.after=.1
  const game=createCampaign(m,roster,goods,players,'extreme4'),s=game.state
  for(const v of [4,1000,5.1,'5',null,NaN])assert(!challenge(game,v))
  assert(!challenge(game,level,'p1'))
  assert(challenge(game,level));assert(!challenge(game,6))
  run(game,2)
  const flying=s.enemies.filter(e=>e.kind==='nrdr')
  assert.equal(flying.length,2*(Math.min(12,level+1)-1))
  const t=m.types.nrdr
  const damage=Math.min(t.damage,m.difficulty.damageCap+t.damage*m.difficulty.damageScale)
  const {dice,sides}=m.combat.types.nrdr
  assert.deepEqual([dice,sides],[1,6])
  assert(Math.abs(flying[0].damage-(damage*(1+level*.18)+3.5))<1e-6)
  const wire=frame(s)
  assert.equal(receive(wire,players).challenge,level)
  wire.challenge=1000;assert.equal(receive(wire,players),null)
 }
}

{
 const game=createCampaign(map,roster,goods,party('Hpal','Udre')),s=game.state
 const send=(type,id='p0')=>game.command(id,{type})
 const links=()=>s.enemies.filter(e=>e.link).map(e=>e.link)
 const initial=links()
 assert.equal(initial.length,8)
 assert(!send('closeLane','p1'));assert(!send('extra','p1'))
 assert(send('closeLane'));assert.equal(s.lanes,1)
 run(game,39);assert(!send('extra'))
 run(game,1);assert(!send('closeLane'))
 assert(send('extra'));assert.equal(s.lanes,2)
 assert.deepEqual(links(),initial)
 for(let i=3;i<=8;i++){assert(send('extra'));assert.equal(s.lanes,i)}
 assert(!send('extra'));assert.equal(links().length,32)
 assert.equal(new Set(links()).size,32)
}
console.log('OK · 344064 cells, 9 gates, 17 regions, 10 reinforcements, 8+8+6 supplies, challenge levels, lane controls')

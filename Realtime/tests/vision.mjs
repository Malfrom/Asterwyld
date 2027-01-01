import assert from 'node:assert/strict'
import {readFileSync as read} from 'node:fs'
import {createCampaign} from '../web/campaign.mjs'
import {canSee,visibleState} from '../web/vision.mjs'
import {pack,unpack} from '../web/siege-wire.mjs'

const [map,r,g]=['campaign','roster','goods'].map(v=>JSON.parse(read(new URL('../../../Asterwyld-Map-StarfallBastion/map/'+v+'.json',import.meta.url))))
const team=r.selectable.slice(0,2).map((kind,i)=>({kind,name:kind,id:'p'+i}))
const {state:s,command,step}=createCampaign(map,r,g,team)
const [host,guest]=s.heroes
const frame=()=>{
 const packet=JSON.parse(JSON.stringify(pack(s)))
 assert(Buffer.byteLength(JSON.stringify(packet))<65000)
 const received=unpack(packet,team,map,r,g)
 assert(received)
 assert.deepEqual(received.vision,s.vision)
 return received
}
const seenBefore=p=>{
 const [x,y]=map.origin
 const index=Math.floor((p.y-y)/map.tile)*map.terrain[0].length+Math.floor((p.x-x)/map.tile)
 return !!(atob(s.vision.explored).charCodeAt(index>>3)&(1<<(index%8)))
}
const far=s.enemies.find(e=>e.kind===map.source)
const focus=id=>command(host.id,{type:'focus',id})
const toggle=(who,enabled)=>command(who.id,{type:'fog',enabled})
assert(s.vision.enabled)
assert(!canSee(s,far)&&!seenBefore(far))
assert(!focus(far.id))
assert(command(host.id,{type:'objective'}))
assert(host.path.length&&!host.focus)
assert(!toggle(guest,false))
assert(!toggle(host,0))
assert(!toggle({id:'bad'},false))
s.fx=[{seq:900,key:'bolt',x:host.x,y:host.y,tx:far.x,ty:far.y,at:0}]
s.tags=[{x:far.x,y:far.y,at:0,value:100,life:5,fade:1}]
s.zones=[{x:far.x,y:far.y,r:100,at:10,room:0}]
s.drops=[{x:far.x,y:far.y,item:'tpow',id:900}]
host.focus=far.id
const hidden=frame()
assert(!hidden.enemies.some(e=>e.id===far.id))
assert(!hidden.heroes[0].focus)
for(const key of ['drops','tags','zones','fx'])assert.equal(hidden[key].length,0)
assert(!visibleState(s).enemies.includes(far))
assert(s.enemies.includes(far))
assert(toggle(host,false))
assert(!seenBefore(far))
assert(focus(far.id))
const open=frame()
assert(open.enemies.some(e=>e.id===far.id))
for(const key of ['drops','tags','zones','fx'])assert.equal(open[key].length,1)
assert(toggle(host,true))
assert(!seenBefore(far))
const start={x:guest.x,y:guest.y}
Object.assign(guest,{x:far.x+500,y:far.y})
step(.05)
assert(canSee(s,far)&&seenBefore(far))
assert(focus(far.id))
assert(frame().enemies.some(e=>e.id===far.id))
Object.assign(guest,start)
step(.05)
assert(!host.focus&&!canSee(s,far)&&seenBefore(far))
guest.hp=0;guest.x=far.x;guest.y=far.y
step(.05)
assert(!canSee(s,far))
guest.hp=guest.maxHp
far.hidden=true
step(.05)
assert(!canSee(s,far))
assert(!focus(far.id))
s.drops.push({...start,x:far.x,y:far.y,id:901,item:'shwd'})
assert(command(guest.id,{type:'take',id:901}))
assert(command(guest.id,{type:'use',slot:guest.bag.findIndex(o=>o?.id==='shwd')}))
Object.assign(guest,start)
step(.05)
assert(canSee(s,far))
s.time+=61;step(.05)
assert(!canSee(s,far))
assert(toggle(host,false))
assert(!canSee(s,far))
assert(toggle(host,true))
for(const [stage,[region,radius]] of Object.entries(map.vision.stages)){
 s.stage=stage
 const [x,y]=map.regions[region]
 if(stage==='scene'){
  s.deadline=s.time+map.encounters.scene.duration
  assert(!frame().vision.lights.some(([a,b,r])=>a===x&&b===y&&r===radius))
  s.time+=7
 }
 assert(frame().vision.lights.some(([a,b,r])=>a===x&&b===y&&r===radius))
 if(stage==='scene'){
  s.time+=67
  assert(!frame().vision.lights.some(([a,b,r])=>a===x&&b===y&&r===radius))
 }
}
for(const bad of [{owner:guest.id},{enabled:4},{lights:[[0,0,-1]]},{explored:'...'}]){
 const packet=pack(s)
 Object.assign(packet.vision,bad)
 assert.equal(unpack(packet,team,map,r,g),null)
}
const archived=structuredClone(map)
delete archived.vision
const old=createCampaign(archived,r,g,team)
assert(!old.state.vision)
assert.equal(pack(old.state).enemies.length,old.state.enemies.length)
assert(!old.command(host.id,{type:'fog',enabled:true}))
console.log('OK · обзор союзников, туман, открытая местность, эффекты, разведка, ведущий, архив, сетевой кадр')

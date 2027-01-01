import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createTactics} from '../web/tactics.mjs'
import {createCampaign} from '../web/campaign.mjs'
import {pack,unpack} from '../web/siege-wire.mjs'

const [map,r,g]=['campaign','roster','goods'].map(v=>JSON.parse(readFileSync(new URL('../../../Asterwyld-Map-StarfallBastion/map/'+v+'.json',import.meta.url))))
const players=[{id:'p',kind:r.selectable[0],name:'Hero'}]
const state=createCampaign(map,r,g,players).state
const hero=state.heroes[0]
const make=kind=>({kind,id:801,x:hero.x,y:hero.y,hp:500,maxHp:1000,mana:500,range:100,room:0})
let damage=0
const calls=[]
const ai=createTactics(map,state,{random:()=>0,fx:()=>{},hurt:(h,e,n)=>{damage+=n},
 spawn:kind=>{calls.push(kind);return make(kind)}})
const ids=new Set(Object.values(map.types).flatMap(t=>t.skills))
for(const list of Object.values(map.encounters.corridor))for(const id of list)ids.add(id)
for(const boss of [map.encounters.keep,map.encounters.final])for(const [id] of boss.skills)ids.add(id)
for(const u of Object.values(map.fixed))for(const id of u.extreme?.add??[])ids.add(id)
for(const id of Object.keys(map.patrol.profile.ranks))ids.add(id)
assert.equal(ids.size,102)
assert.deepEqual(new Set(Object.keys(map.tactics)),ids)
for(const id of ids){
 const e=make('test')
 map.types.test={skills:[id]}
 state.enemies=[e];state.zones=[];state.time=0
 ai.init(e)
 assert.equal(e.traits.length,1)
 ai.field(e)
 ai.strike(e,hero,10)
 if(e.casts.length){
  state.time=2
  assert(ai.cast(e,hero),id)
  assert(!ai.cast(e,hero),id+' ignored cooldown')
 }
 assert(Number.isFinite(damage))
}
delete map.types.test
assert(calls.includes('n01U'))
const boss=make(map.last.kind)
state.time=0;state.enemies=[boss];state.zones=[]
ai.init(boss)
state.time=1
assert(ai.cast(boss,hero))
assert.equal(state.zones.length,15)
const frame=JSON.parse(JSON.stringify(pack(state)))
const received=unpack(frame,players,map,r,g)
assert.equal(received.zones.length,15)
frame.zones[0].r=-1
assert.equal(unpack(frame,players,map,r,g),null)
damage=0
state.time=1.5;ai.tick()
assert.equal(damage,0)
hero.x+=600
state.time=2;ai.tick()
assert.equal(damage,0)
hero.x-=600
state.time=3;ai.tick()
assert.equal(damage,map.tactics.ANst.power)
state.time=4;assert(ai.cast(boss,hero))
assert.equal(state.zones.length,32)
hero.room=31;damage=0;state.time=20;ai.tick()
assert.equal(damage,0)
assert.equal(state.zones.length,0)
console.log('OK · '+ids.size+' bindings, casts, cooldowns, summon, warning, network copy, radius, dodging, arena isolation')

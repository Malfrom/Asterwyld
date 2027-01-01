import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createCampaign} from '../web/campaign.mjs'
import {canSee} from '../web/vision.mjs'
import {cues} from '../web/cues.mjs'
import {pack,unpack} from '../web/siege-wire.mjs'

const [map,r,g]=['campaign','roster','goods'].map(k=>JSON.parse(readFileSync(
 new URL('../../../Asterwyld-Map-StarfallBastion/map/'+k+'.json',import.meta.url))))
const team=[{id:'p',kind:'Hpal',name:'Астер'}]
const legacy={...map}
delete legacy.fortifications
const send=s=>JSON.parse(JSON.stringify(pack(s)))
const receive=(packet,m=map)=>unpack(packet,team,m,r,g)
const old=send(createCampaign(legacy,r,g,team).state)
assert(!Object.hasOwn(old,'towers'))
assert(receive(old,legacy))
assert.equal(receive({...old,towers:[]},legacy),null)

const {state:s}=createCampaign(map,r,g,team)
assert.equal(s.towers.length,12)
assert.equal(receive(old),null)
const watch=s.towers.find(p=>p.kind==='hgtw'),gun=s.towers.find(p=>p.kind==='hctw')
watch.hp-=1.5;watch.flash=s.time
gun.hp=0;gun.flash=s.time
function effect(key,p){
 const d=key==='towerDown'?0:20
 return {seq:s.fx.length+1,key,x:p.x,y:p.y,tx:p.x+d,ty:p.y+d,at:s.time}
}
for(const [key,p] of [['guardShot',watch],['cannonShot',gun],['towerDown',gun]]){
 assert(Object.hasOwn(cues,key))
 s.fx.push(effect(key,p))
}
const packet=send(s)
assert.equal(receive(packet,legacy),null)
const remote=receive(packet)
assert(remote)
assert.deepEqual(remote.fx,packet.fx)
assert.equal(remote.towers.length,12)
for(const [i,t] of s.towers.entries()){
 for(const k of ['id','x','y','kind','maxHp','hp','flash','armor','sight','range']){
  assert.equal(remote.towers[i][k],t[k],k)
 }
 assert.deepEqual(packet.towers[i],[t.id,t.hp,t.flash])
}
assert(!remote.vision.lights.some(([x,y])=>x===gun.x&&y===gun.y))
assert(remote.vision.lights.some(([x,y,r])=>x===watch.x&&y===watch.y&&r===watch.sight))
const invalid=edit=>{
 const bad=structuredClone(packet)
 edit(bad)
 assert.equal(receive(bad),null)
}
invalid(b=>b.towers.pop())
invalid(b=>b.towers.push(b.towers[0]))
invalid(b=>b.towers[0]=b.towers[1])
invalid(b=>b.towers[0].push(-1))
invalid(b=>b.towers[0]=null)
for(const value of [-1,NaN,null,'0',Infinity,s.towers[0].maxHp+1])invalid(b=>b.towers[0][1]=value)
for(const value of [-2,NaN,null,'0',Infinity,s.time+1])invalid(b=>b.towers[0][2]=value)
invalid(b=>b.fx.at(-1).x++)
invalid(b=>b.fx.at(-1).key='guardShot')
invalid(b=>b.fx.at(-1).tx++)
invalid(b=>b.fx.at(-1).at++)
invalid(b=>b.towers.find(row=>row[0]===gun.id)[1]=1)
{
 const flight={key:'cannonShot',id:1,x:0,y:-8704,tx:420,ty:-8704,arc:.35,distance:700,progress:.4}
 const data=send({...s,projectiles:[flight]})
 assert.deepEqual(receive(data).projectiles,[flight])
 assert.equal(receive({...data,projectiles:[...data.projectiles,...data.projectiles]}),null)
 for(const [index,value] of [[0,0],[1,99],[2,NaN],[3,22001],[4,-99999],[6,-1],[7,Infinity],[8,1001]]){
  const bad=structuredClone(data)
  bad.projectiles[0][index]=value
  assert.equal(receive(bad),null)
 }
 const many=send({...s,projectiles:Array.from({length:300},(_,i)=>({...flight,id:i+1}))})
 assert.equal(receive(many).projectiles.length,128)
 assert.equal(many.projectiles.at(-1)[0],300)
}
assert.equal(receive({...old,fx:[effect('guardShot',watch)]},legacy),null)

// A crowded frame may drop ordinary enemies, never the positions of ruins.
const crowded=send({...s,enemies:Array.from({length:1900},(_,i)=>({
 id:i+1,kind:'ugho',hp:100,maxHp:100,x:0,y:-8704,room:0
}))})
assert(crowded.enemies.length<crowded.total)
assert(Buffer.byteLength(JSON.stringify({type:'state',state:crowded}))<65000)
assert.deepEqual(receive(crowded).towers,remote.towers)

// Probe the very fringe of sight shared by the two eastern watchtowers.
const east=s.towers.filter(p=>p.x===512)
assert.equal(east.length,2)
const edge={x:east[0].x+east[0].sight-1,y:east[0].y}
assert(canSee(remote,edge))
for(const t of east)t.hp=0
assert(!canSee(receive(send(s)),edge))
assert(canSee(remote,edge))
console.log('OK · сетевые кадры башен, урон, развалины, эффекты, общий обзор и архивные карты')

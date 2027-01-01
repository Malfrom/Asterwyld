import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createCampaign} from '../web/campaign.mjs'
import {pack,unpack} from '../web/siege-wire.mjs'

const read=k=>JSON.parse(readFileSync(new URL('../../../Asterwyld-Map-StarfallBastion/map/'+k+'.json',import.meta.url)))
const [map,r,g]=['campaign','roster','goods'].map(read)
const players=['Hpal','Ewar','Hpal'].map((kind,i)=>({kind,name:'Игрок '+i,id:'p'+i}))
function play({count=2,draft=false,departures=true,event}={}){
 const def={...map,departures,director:structuredClone(map.director)}
 const d=def.director
 d.start=event?[event]:[]
 if(event){
  d.tasks[event].after=.1
  for(const name of ['endTrial','endSurvive','restoreTrial','restoreSurvive'])d.tasks[name].after=.4
 }
 const team=players.slice(0,count)
 const game=createCampaign(def,r,g,team,'normal',{draft,random:()=>0})
 const {state:s,command,step}=game
 const send=(i,action,params={})=>command('p'+i,{type:'draft',action,...params})
 const advance=t=>{for(let i=0;i<Math.round(t*10);i++)step(.1)}
 const snapshot=()=>unpack(JSON.parse(JSON.stringify(pack(s))),team,def,r,g)
 // One ordinary attack causes the same death dispatch as during a full game.
 function kill(attrs,others=[]){
  const [host,h]=s.heroes
  host.attack=1
  const e={...s.enemies[0],x:h.x,y:h.y,hp:1,owner:9,link:null,slot:null,armor:0,evade:0,...attrs}
  s.enemies=[e,...others];h.attack=0;step(.1)
  assert.equal(e.hp,0)
 }
 return {...game,s,send,advance,snapshot,kill}
}
{
 const legacy=play({departures:false})
 assert(!legacy.depart('p1'))
 assert.equal(legacy.s.lanes,2)
 const {s,depart,send,command,snapshot,advance}=play({count:3,draft:true})
 assert(!depart('p0'));assert(!depart('missing'))
 assert(!command('p0',{type:'depart',id:'p1'}))
 assert(depart('p2'));assert(!depart('p2'))
 assert(!send(2,'select',{kind:'Hpal'}))
 assert(send(0,'quick'))
 assert.equal(s.draft.mode,'unique')
 assert(!s.draft.waiting)
 assert.equal(s.heroes.length,3)
 assert.equal(s.lanes,2)
 assert(depart('p1'))
 assert.equal(s.lanes,1)
 assert.equal(s.heroes[2].index,2)
 assert(!command('p1',{type:'auto'}))
 advance(2.2)
 assert.equal(s.closeAt,0)
 assert(snapshot().heroes.slice(1).every(h=>h.departed&&h.benched&&!h.hp&&h.room===-1))
}
{
 const {s,depart,send}=play({draft:true,count:3})
 assert(depart('p1'))
 assert(send(0,'mode',{mode:'random'}))
 assert(!s.draft.waiting)
 assert(!s.draft.picks[1].kind)
 assert(s.draft.picks[2].kind)
}
{
 const {s,depart,send,advance}=play({draft:true})
 assert(send(0,'mode',{mode:'double'}))
 const pick=(i,kind)=>{assert(send(i,'select',{kind}));assert(send(i,'select',{kind,elapsedMs:135}))}
 pick(1,'Ewar');pick(0,'Hpal')
 assert(send(0,'select',{kind:'Ucrl'}))
 assert(s.draft.waiting)
 assert(depart('p1'))
 assert(!s.draft.waiting)
 assert(!s.draft.picks[1].kind)
 advance(.2);assert(s.time>0)
}
for(const slot of [0,1]){
 const {s,command,depart}=play()
 const h=s.heroes[1]
 ;[h.x,h.y]=map.regions[map.arenaEntry]
 assert(command(h.id,{type:'arena',slot}))
 assert.equal(s.enemies.filter(e=>e.arena===slot).length,map.arenas[slot].copies)
 s.summons.push({owner:h.id},{owner:'p0'})
 assert(depart(h.id))
 assert(!s.enemies.some(e=>e.arena===slot))
 assert.deepEqual(s.summons,[{owner:'p0'}])
 assert.equal(h.room,-1)
}
for(const q of map.duels){
 const {s,depart,kill,advance}=play({count:3})
 const h=s.heroes[1]
 h[q.field]=q.count-1
 kill({owner:q.field==='raids'?map.encounters.raid:9})
 assert.equal(s.event.who,h.id)
 assert(depart('p2'))
 assert.equal(s.event.who,h.id)
 assert(depart(h.id))
 assert.equal(s.event,null)
 assert(!s.enemies.some(e=>e.duel))
 assert(!s.completed.length)
 const gold=h.gold
 advance(5)
 assert.equal(h.gold,gold)
 assert(!h.saved&&!h.hp)
}
for(const event of ['startSurvive','startTrial']){
 const {s,depart,advance}=play({event})
 const [h,u]=s.heroes
 advance(.1)
 assert(h.saved&&u.saved)
 const gold=u.gold,hostGold=h.gold,room=u.room
 assert(depart(u.id))
 if(event==='startTrial')assert(!s.enemies.some(e=>e.room===room))
 else assert(s.enemies.some(e=>e.special&&e.room===31))
 advance(1)
 assert.equal(s.event,null)
 assert(!u.saved&&!u.hp&&u.departed&&u.benched)
 assert.equal(u.gold,gold)
 if(event==='startSurvive')assert(h.gold>=hostGold+50000)
 assert(!h.saved&&h.hp>0)
}
{
 const {s,depart,kill,advance}=play()
 const [h,u]=s.heroes
 kill({slot:map.hall})
 assert.equal(s.stage,'scene')
 const initial=[h,u].map(a=>({...a.goodsState.permanent}))
 advance(8)
 assert(depart(u.id))
 assert.equal(s.sceneHero,h.id)
 assert.equal(h.goodsState.permanent.str,initial[0].str+map.encounters.scene.bonus)
 assert.deepEqual(u.goodsState.permanent,initial[1])
 advance(103)
 assert.equal(s.stage,'final')
 assert.deepEqual(h.goodsState.permanent,initial[0])
 assert(u.departed&&u.room===-1&&!u.hp)
 const [base,scale]=map.encounters.final.attributes
 assert.equal(s.enemies.find(e=>e.final).attributes,base+scale*map.director.modes.normal.D)
}
{
 const {s,depart,kill,advance}=play()
 const [h,u]=s.heroes
 const [x,y]=map.regions[map.encounters.keep.region]
 const guard={...s.enemies[0],x,y,owner:map.encounters.faction,wait:50}
 kill({slot:map.keep},[guard])
 assert.equal(s.stage,'defense')
 assert(depart(u.id))
 guard.hp=0
 advance(map.encounters.keep.poll+.2)
 assert.equal(s.stage,'westEntry')
 assert.equal(u.score,0)
 assert.equal(h.score,0)
}
{
 const {s,depart,kill,advance}=play({count:3})
 const [h,u,w]=s.heroes
 w.kills=5000
 kill({final:true})
 assert(depart(w.id))
 advance(map.ending.delay+map.encounters.podium.delay+.1)
 assert.equal(w.score,0)
 assert.equal(w.room,-1)
 const first=[u.x,u.y]
 assert.notDeepEqual([h.x,h.y],first)
 assert(depart(u.id))
 assert.deepEqual([h.x,h.y],first)
 assert.equal(h.score,0)
 advance(3)
 assert(!w.hp&&!u.hp)
}
console.log('OK · host guard, departures, draft, lanes, arenas, duels, survival, trial, final scene and podium')

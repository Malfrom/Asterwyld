import assert from 'node:assert/strict'
import {readFileSync as read} from 'node:fs'
import {createEncounters} from '../web/encounters.mjs'
import {createTactics} from '../web/tactics.mjs'
import {createCampaign} from '../web/campaign.mjs'
import {pack,unpack} from '../web/siege-wire.mjs'

const [map,r,g]=['campaign','roster','goods'].map(v=>JSON.parse(read(new URL('../../../Asterwyld-Map-StarfallBastion/map/'+v+'.json',import.meta.url))))
const players=r.selectable.slice(0,2).map((kind,i)=>({kind,name:kind,id:'p'+i}))
const s=createCampaign(map,r,g,players,'extreme3').state
const [h,j]=s.heroes
const emitted=[]
const reg=id=>({x:map.regions[id][0],y:map.regions[id][1]})
const place=(u,p)=>Object.assign(u,p)
const tactics=createTactics(map,s,{fx:()=>{}})
function spawn(kind,p,attrs){
 const e={id:100+s.enemies.length,kind,x:p.x,y:p.y,hp:20000,maxHp:20000,room:0,...attrs}
 tactics.init(e);s.enemies.push(e);return e
}
const landmark=(slot,attrs)=>spawn(map.fixed[slot].kind,reg(2),{slot,...attrs})
const world=createEncounters(map,s,{D:4,reg,place,spawn,landmark,signal:k=>emitted.push(k),
 stage:(k,t=0)=>{s.stage=k;s.deadline=s.time+t},unlock:list=>s.open.push(...list),
 fx:()=>{},refresh:()=>{},init:tactics.init,stats:r.rules})
const tick=t=>{s.time=t;world.tick()}
const kill=(u,killer=h)=>{u.hp=0;world.death(killer,u)}
const slot=n=>s.enemies.find(u=>u.slot===n)
const snapshot=()=>unpack(JSON.parse(JSON.stringify(pack(s))),players,map,r,g)
s.enemies=[];s.drops=[reg(2),reg(12)]
world.enter({id:41,attributes:5000})
assert.deepEqual(s.drops,[reg(12)])
s.drops=[]
assert.equal(slot(41).level,25)
assert.equal(slot(41).ranks.A026,4)
assert.equal(slot(41).casts.find(v=>v.a.id==='A026').a.power,20000)
assert.equal(s.frozen,14)
place(j,reg(43));tick(14);assert.deepEqual(j.x,-2048)
tick(15);assert.equal(j.y,reg(2).y-500)
const extra=spawn('nrvd',{x:2400,y:1300},{owner:9})
kill(slot(41))
tick(16);extra.hp=0;tick(17.99);assert.equal(h.score,0)
tick(18);assert.equal(h.score,750);assert.equal(j.score,0)
place(j,reg(44));tick(19);assert.equal(j.y,reg(38).y)
world.passage('westTrial');tick(26);assert(!s.open.includes(10))
tick(29);assert.equal(emitted.at(-1),'passA')
assert.deepEqual(world.corridor('nrvd').skills.slice(-3),['ACac','AItj','A01G'])
world.guards()
for(const n of map.guards){
 assert.equal(slot(n).str,4100);kill(slot(n))
}
assert.equal(h.score,2750);assert.equal(s.stage,'northEntry')
s.open.push(10,11)
world.passage('northTrial')
tick(39);assert(!s.open.includes(12))
tick(41);assert(!s.open.includes(10))
tick(43);assert(!s.open.includes(11))
tick(46);assert.equal(emitted.at(-1),'passB')
world.challenge();place(j,reg(12));tick(60);j.x+=100;tick(61)
assert.equal(slot(51).x,j.x)
kill(slot(51),j)
const initial={...j.goodsState.permanent}
tick(66);assert.equal(j.score,750)
tick(67);assert(s.enemies.some(e=>e.echo))
assert(!snapshot().enemies.some(e=>e.echo))
tick(68);assert.equal(j.goodsState.permanent.str,initial.str+10000)
assert(snapshot().enemies.some(e=>e.echo))
tick(82);tick(88);tick(104);assert(!s.enemies.some(e=>e.echo))
tick(106);assert.deepEqual(j.goodsState.permanent,initial)
tick(147);assert(Math.abs(Math.hypot(j.x,j.y-reg(12).y)-450)<.001)
tick(163.1);tick(171.11)
const boss=s.enemies.find(e=>e.final),aura=s.enemies.find(e=>e.aura)
assert.equal(boss.str,6500);assert.equal(boss.level,30);assert.deepEqual(boss.inventory,['nspi'])
assert.equal(s.enemies.filter(e=>e.entangler&&e.owner===11).length,8)
for(const [hp,tint] of [[12190,1],[5100,2],[15500,2]]){
 boss.hp=hp;world.tint(boss)
 assert.equal(snapshot().enemies.find(e=>e.final).tint,tint)
}
kill(slot(5));assert(!aura.ambient.some(a=>a.op==='vulnerable'))
kill(slot(4));assert(!aura.ambient.some(a=>a.op==='frost'))
kill(slot(6));assert(!aura.ambient.some(a=>a.op==='drain'));assert(aura.hp)
kill(boss,j);assert.equal(j.score,2250)
kill(slot(50));assert.equal(aura.hp,0)
j.kills=8;j.raids=80
tick(176.11);assert.equal(j.score,3058)
tick(186.11);assert.equal(j.x,0);assert.equal(h.x,-150)
tick(356.1);assert.equal(s.stage,'results')
s.event={kind:'trial',end:500}
tick(356.11);assert.equal(s.stage,'won')
const archive={...map};delete archive.encounters
createCampaign(archive,r,g,players).step(.05)
console.log('OK · passages, guards, delayed credit, duel, leap, posts, network, results and victory')

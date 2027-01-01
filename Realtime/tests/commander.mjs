import assert from 'node:assert/strict'
import {readFileSync as read} from 'node:fs'
import {createCommander} from '../web/commander.mjs'
import {createDirector} from '../web/director.mjs'
import {placement,createLoot,learnSkills} from '../web/placements.mjs'
import {createTactics} from '../web/tactics.mjs'
const [map,r,goods]=['campaign','roster','goods'].map(v=>JSON.parse(read(new URL('../../../Asterwyld-Map-StarfallBastion/map/'+v+'.json',import.meta.url))))
const director=createDirector(map.director)
const unit=(id,owner)=>({id,owner,x:100*id,y:500,room:0,hp:100,maxHp:200,move:270})
const foe=unit(4,9),u=unit(5,8),s={heroes:Array.from({length:8},(_,i)=>unit(i,i)),enemies:[foe,u],time:0}
const hits=[]
const create=D=>createCommander(map,s,{goods,stats:r.rules,fx:()=>{},hurt:(h,e,n)=>hits.push([h.id,n]),random:()=>0,difficulty:()=>D})
const cmd=create(5)
const schedule=director.createState({mode:'extreme4',slots:8})
const events=director.step(schedule,605)
const rank=events.filter(v=>v.type==='empower')
assert.deepEqual(rank.map(v=>[v.at,v.tier]),[[1.5,1],[603.5,2]])
const casts=events.filter(v=>v.type==='cast')
assert.deepEqual(casts.slice(0,4).map(v=>v.at),[242,248,254,260])
assert.equal(events.find(v=>v.type==='markTargets').at,241)
cmd.empower(rank[0]);cmd.empower(rank[0])
assert.equal(cmd.rank,1)
s.heroes[2].hp=0;s.heroes[3].x=10000;s.heroes[6].benched=true
cmd.capture()
s.heroes[2].hp=100;s.heroes[4].departed=true
cmd.cast(casts[0])
assert.deepEqual(hits.splice(0),[[0,500],[1,500],[5,500],[7,500]])
s.heroes=Array.from({length:8},(_,i)=>unit(i,i))
cmd.capture();cmd.empower(rank[1]);cmd.cast(casts[0])
assert.equal(foe.hp,200);assert.equal(u.hp,100)
assert.equal(hits.length,8);assert(hits.splice(0).every(([,d])=>d===1000))
for(const [task,tier,delay,item,power] of [['promote3',3,1,'rspd',1500],['restoreTrial',4,1,'I00A',20000]]){
 const v=map.director.tasks[task].actions.find(a=>a.type==='empower')
 assert.deepEqual(v,{op:'emit',type:'empower',delay,data:{tier,item}})
 cmd.empower(v.data);cmd.cast(casts[1])
 assert.equal(hits.length,8);assert(hits.splice(0).every(([,d])=>d===power))
}
assert.equal(foe.marchSpeed,r.rules.maxMove);assert.equal(foe.marchUntil,15)
assert.equal(foe.bannerArmor,100);assert.equal(foe.bannerUntil,60)
cmd.enter();cmd.cast(casts[2]);assert.equal(hits.length,0)
const normal=create(1);normal.empower(rank[0]);assert.equal(normal.rank,0)
assert.equal(Object.values(map.fixed).filter(v=>v.initial).length,21)
assert.equal(Object.values(map.fixed).filter(v=>v.extreme).length,11)
const ai=createTactics(map,s,{})
const a=placement(map,3,3,r.rules)
assert.equal(a.str,4000);assert.equal(a.ranks.A00R,4)
assert(!a.skills.includes('AUau'))
ai.init(a)
assert.equal(a.traits.find(t=>t.id==='A00R').power,1200)
const v=placement(map,7,2,r.rules)
assert.equal(v.str,1500);assert.equal(v.level,15)
assert(!v.skills.includes('AOcr'));assert.equal(v.ranks.AHds,2)
assert.equal(placement(map,49,1,r.rules).str,100)
assert.equal(placement(map,49,4,r.rules).str,2100)
assert(!placement(map,43,1,r.rules).skills.includes('A016'))
assert(placement(map,43,2,r.rules).skills.includes('A016'))
{
 const reg=n=>({x:map.regions[n][0],y:map.regions[n][1]})
 const expected=[
  [49,-2202,-8704,['Aenr','A052','Arel','AIrm']],
  [52,0,-6502,['ACfb','A050','ACbl','Arel']],
  [53,2202,-8704,['ACdr','A051','ACro']],
  [44,0,-10906,['ACff','A054','Arel','AIrm']]
 ]
 for(const [slot,x,y,skills] of expected){
  const {position,profile}=cmd.deployment(slot,1,reg,5)
  assert.deepEqual(position,{x,y})
  assert.deepEqual(profile.skills,skills)
  assert.deepEqual(profile.ranks,{})
  assert.equal(profile.str,2600)
  assert.equal(profile.pulse,null)
  assert.deepEqual(cmd.deployment(slot,2,reg,1).profile.skills,skills.filter(id=>!['ACbl','ACro'].includes(id)))
  assert.deepEqual(cmd.deployment(slot,3,reg,1).profile.skills,skills)
 }
 for(let D=1;D<=5;D++){
  const hard=D>1
  let attempts=0,learned=0
  for(const n of Object.keys(map.fixed)){
   const u=placement(map,n,D,r.rules)
   for(const [,count] of u.skillAttempts??[])attempts+=count
   for(const count of Object.values(u.ranks??{}))learned+=count
  }
  assert.deepEqual([attempts,learned],[[164,111],[169,112],[171,112],[173,112],[175,112]][D-1])
  for(const n of [7,8,54,49,44,52,53,3,55]){
   const slot=map.fixed[n],u=placement(map,n,D,r.rules)
   const gain=hard?500*(D-Number([3,55].includes(n))):0
   for(const k of ['str','agi','int'])assert.equal(u[k],slot.initial[k]+gain)
  }
  const left=placement(map,8,D,r.rules),center=placement(map,54,D,r.rules)
  assert(!left.skills.includes('AOcr')&&left.skills.includes('A095'))
  assert.equal(center.ranks.AEev,hard?4:3)
  assert(!center.skills.includes('AHhb'))
  const hall=placement(map,51,D,r.rules)
  assert.deepEqual(hall.ranks,{A011:4,A012:2,A01H:1})
  for(const id of ['AHhb','AHds']){
   assert(!hall.skills.includes(id))
   assert.equal(hall.skillAttempts.filter(([k])=>k===id).length,1+Math.max(0,D-2))
  }
  assert(!placement(map,55,D,r.rules).skills.includes('A00Q'))
 }
 const attempts=[['A012',2],['A011',4],['A01H',1]]
 const learned=level=>learnSkills(map.trainingRules,['A011','A012','A01H'],level,attempts)
 assert.deepEqual(learned(7),{})
 assert.deepEqual(learned(10),{A012:1,A011:2})
 assert.deepEqual(learned(15),{A012:2,A011:4})
 assert.deepEqual(learned(20),{A012:2,A011:4,A01H:1})
}
{
 const u={...unit(0,9),mana:50,manaRegen:2,skills:['ANin','AIrm']}
 const h=unit(1,1),outside=unit(7,1),immune={...unit(2,2),spellImmune:true}
 const sim={time:0,enemies:[u],heroes:[h,outside,immune]}
 const ai=createTactics(map,sim,{fx:()=>{},hurt:()=>{}})
 ai.init(u)
 assert.equal(u.manaRegen,3)
 sim.time=1
 assert(ai.cast(u,h))
 ai.tick()
 assert.equal(h.stun,undefined)
 sim.time=1.01
 ai.tick()
 assert.equal(h.stun,7)
 assert.equal(outside.stun,undefined)
 assert.equal(immune.stun,undefined)
}
{
 const u={...unit(0,11),hp:1000,maxHp:1000,mana:89,maxMana:120,manaRegen:1,skills:['AOhw'],ranks:{AOhw:4}}
 const targets=[700,1200,1700,2200,2700,3200].map((x,i)=>({...unit(i+1,11),x,maxHp:5000}))
 const invalid=[{structure:true},{mechanical:true},{room:7},{hp:0},{immortal:true}].map(m=>({...unit(0,11),hp:1,maxHp:5000,...m}))
 const sim={time:0,enemies:[u,...targets,...invalid],heroes:[],zones:[]}
 const ai=createTactics(map,sim,{fx:()=>{}})
 ai.init(u)
 assert(u.supportCast)
 sim.time=1
 assert(!ai.cast(u,null))
 ai.field(u)
 assert(ai.cast(u,null))
 assert.equal(u.mana,0)
 assert.equal(u.casts[0].at,10)
 assert.deepEqual(targets.map(e=>e.hp),[400,325,268.75,226.5625,194.921875,100])
 assert.deepEqual(invalid.map(e=>e.hp),[1,1,1,0,1])
 sim.time=200;ai.field(u)
 assert.equal(u.mana,120)
 sim.enemies=[u,targets[1]]
 assert(!ai.cast(u,null))
 assert.equal(u.mana,120)
}
for(const n of Object.keys(map.drops)){
 for(const [owner,change,hidden,expected] of [[9,false,false,true],[9,true,false,false],[map.dropsFromNeutral,true,false,true],[9,false,true,false]]){
  const found=[],loot=createLoot(map,id=>found.push(id)),obj={placement:n,owner,hidden}
  assert.equal(loot(obj,change?0:undefined),expected)
  assert(!loot(obj));assert.deepEqual(found,expected?[map.drops[n]]:[])
 }
}
console.log('OK · rank timers, locked targeting group, four damage levels, three runes, placements and one-shot loot')

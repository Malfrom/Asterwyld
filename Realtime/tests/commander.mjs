import assert from 'node:assert/strict'
import {readFileSync as read} from 'node:fs'
import {createCommander} from '../web/commander.mjs'
import {createDirector} from '../web/director.mjs'
import {placement,createLoot} from '../web/placements.mjs'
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
assert.equal(foe.marchSpeed,522);assert.equal(foe.marchUntil,15)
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
for(const n of Object.keys(map.drops)){
 for(const [owner,change,hidden,expected] of [[9,false,false,true],[9,true,false,false],[map.dropsFromNeutral,true,false,true],[9,false,true,false]]){
  const found=[],loot=createLoot(map,id=>found.push(id)),obj={placement:n,owner,hidden}
  assert.equal(loot(obj,change?0:undefined),expected)
  assert(!loot(obj));assert.deepEqual(found,expected?[map.drops[n]]:[])
 }
}
console.log('OK · rank timers, locked targeting group, four damage levels, three runes, placements and one-shot loot')

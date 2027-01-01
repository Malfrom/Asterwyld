import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createChampions} from '../web/champions.mjs'

const read=k=>JSON.parse(readFileSync(new URL('../../../Asterwyld-Map-StarfallBastion/map/'+k+'.json',import.meta.url)))
const roster=read('roster')
assert.equal(roster.selectable.length,25)
assert.equal(new Set(roster.selectable).size,25)
assert.equal(Object.keys(roster.heroes).length,28)
const kit=createChampions(roster)
function scene(kind,level=1){
  const h=kit.init({id:'hero',x:0,y:0,kind,level,bonuses:{str:75,agi:75,int:75}})
  const enemies=Array.from({length:6},(_,i)=>({x:100+i*25,y:0,hp:1e9,maxHp:1e9,mana:5000,id:i+1,stun:0,slow:0}))
  const summons=[],hits=[]
  const ctx={time:0,enemies,heroes:[h],random:()=>0,
    hit(a,e,n){assert(n>0&&Number.isFinite(n));hits.push({e,n});e.hp=Math.max(0,e.hp-n)},
    summon(a,x,y,t,n,o){assert([x,y,t,n].every(Number.isFinite)&&t>0&&n>0);summons.push({x,y,t,n,o})}
  }
  const step=t=>{ctx.time+=t;kit.step(h,ctx,t)}
  const use=id=>kit.cast(h,ctx,h.skills.findIndex(s=>s.id===id))
  return {h,enemies,ctx,summons,hits,step,use}
}
const seen=new Set()
for(const kind of roster.selectable){
 const {h}=scene(kind)
 assert.equal(h.points,1)
 assert.equal(h.hp,h.maxHp)
 assert(h.damage>0&&h.interval>0)
 assert(h.skills.some(s=>s.fixed&& !s.passive||!s.fixed&&s.required<=1),kind)
 assert(!kit.learn(h,-1)&&!kit.learn(h,'0'))
 for(let i=1;i<20;i++)assert(kit.level(h))
 assert(!kit.level(h))
 if(h.formReady)assert(kit.transform(h)&&!kit.transform(h))
 assert.equal(h.kind,roster.heroes[kind].transform?.to??kind)
}
let checks=0
for(const kind of Object.keys(roster.heroes)){
 const d=roster.heroes[kind]
 for(const id of [...d.learn,...d.fixed,...d.level20,...d.extra??[]]){
  if(seen.has(id))continue
  seen.add(id)
  const def=roster.skills[id]
  assert(def.description&&def.name)
  for(let n=1;n<=def.max;n++){
    const {h,enemies,ctx,use,step}=scene(kind,kind==='H008'?19:20)
    const s=h.skills.find(s=>s.id===id)
    assert(s,id);s.rank=n
    h.bonuses.int=5000;kit.stats(h);h.mana-=100;h.hp/=2
    kit.killed(h,enemies[1])
    assert.equal(use(id),!def.passive,id+' '+n)
    kit.attack(h,ctx,enemies[0])
    kit.hurt(h,ctx,enemies[0],10)
    step(.25);step(1);step(5);step(120)
    assert([h.hp,h.mana,h.damage,h.interval,h.maxHp,h.maxMana,h.move].every(Number.isFinite),id)
    assert(h.hp<=h.maxHp&&h.mana<=h.maxMana&&h.mana>=0)
    checks++
  }
 }
}
assert.equal(seen.size,Object.keys(roster.skills).length)
{
 const {h,use,enemies,step,summons}=scene('Oshd',20)
 assert(use('AOhx'));assert.equal(enemies[0].stun,8.6)
 step(.59);assert.equal(summons.length,5)
 step(.01);assert.equal(summons.length,6)
 assert(summons.every(a=>a.t===8&&Math.abs(Math.hypot(a.x-100,a.y)-200)<.01))
 assert(!use('AOhx'))
}
{
 const {h,use,hits,step}=scene('Oshd')
 assert(kit.learn(h,0));assert(!kit.learn(h,0))
 assert(use('A01U'));step(2.9);assert.equal(hits.length,0)
 step(.1);assert.equal(hits.length,6);assert.equal(hits[0].n,6000)
}
{
 const {h,use,step,hits,enemies}=scene('Hmkg',20)
 assert(kit.transform(h));h.mana=450
 assert(use('AHtb'));h.focus=2
 step(.59);assert.equal(hits.length,1);step(.61)
 assert.equal(hits.length,3);assert(hits.every(x=>x.e===enemies[0]))
 assert(h.mana<150)
}
{
 const {h,use,step}=scene('Ucrl',10)
 assert(kit.learn(h,4));assert(!kit.learn(h,4))
 h.hp-=1000
 assert(use('A0AQ'))
 step(4);assert(h.hp<h.maxHp-900)
 step(1);assert(h.hp>h.maxHp-11)
}
{
 const {h,use,step}=scene('Edem',10)
 assert(kit.learn(h,4));const hp=h.maxHp
 assert(use('AEme'));assert.equal(h.form,'Edmm');assert.equal(h.maxHp,hp+10000)
 step(61);assert.equal(h.form,null);assert.equal(h.maxHp,hp)
}
{
 const {h,ctx,enemies}=scene('Otch',20)
 kit.hurt(h,ctx,enemies[0],1e9)
 assert.equal(h.reviveIn,5)
}
console.log('Champions OK · '+seen.size+' skills · '+checks+' ranks')

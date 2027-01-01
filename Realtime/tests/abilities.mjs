import assert from 'node:assert/strict'
import {createAbilities} from '../web/abilities.mjs'

const common={casters:['mage'],levels:[1]}
const config={api:1,friendly:{protectHeroes:true,allowAtOrBelow:0.25},skills:{
  echo:{...common,op:'repeat',target:{side:'enemy',radius:8},interval:0.2,count:2,order:'pulse',cooldown:1},
  ally:{...common,op:'heal',delay:1,area:{side:'ally',radius:3,structures:false},amounts:[6]},
  flock:{...common,op:'ring',target:{side:'enemy',excludeSelf:true},interval:0.5,count:4,kind:'bird',radius:2,startAngle:0,lifetime:1,hold:3},
  pact:{...common,op:'passive',levels:[1,3],effects:['small','large']},
  leap:{...common,op:'orbit',target:{side:'enemy',excludeSelf:true},interval:0.5,count:2,radius:1,startAngle:0,order:'jump'},
  loss:{...common,op:'missingHealth',target:{side:'any'},coefficient:-0.5}
}}
const {createState,learn,step,cast,select,canAttack,passives}=createAbilities(config)
const unit=(id,team,x,props={})=>({id,team,x,y:0,level:1,kind:'mage',hp:5,maxHp:20,...props})
const start=()=>createState([unit('a',1,0),unit('b',1,1,{hero:true}),unit('c',1,2,{structure:true}),
  unit('z',2,3),unit('d',2,-3),unit('x',2,99),unit('dead',1,0,{hp:0})])
{
  const s=start()
  assert.deepEqual(select(s,'a',{side:'enemy',radius:3}),['d','z'])
  assert.deepEqual(select(s,'a',{side:'ally',structures:false,excludeSelf:true}),['b'])
  assert.ok(canAttack(s,'a','c'))
  assert.ok(!canAttack(s,'a','b'))
  assert.ok(!canAttack(s,'a','dead'))
  assert.ok(canAttack(s,'a','z'))
  assert.equal(learn(s,'a','pact').events[0].add,'small')
  assert.equal(learn(s,'a','pact').reason,'level')
  assert.equal(cast(s,'a','pact').reason,'inactive')
  s.units.a.level=3
  assert.equal(learn(s,'a','pact').events[0].remove,'small')
  assert.deepEqual(passives(s,'a'),['large'])
  assert.equal(learn(s,'a','pact').reason,'maxRank')
  learn(s,'a','loss')
  assert.equal(cast(s,'a','loss','a').events[1].amount,-7.5)
  assert.equal(s.units.a.hp,5)
}
{
  const s=start()
  for(const id of ['a','b']) learn(s,id,'echo')
  const before=structuredClone(s)
  for(const t of ['b','dead','missing','x','__proto__']) assert.equal(cast(s,'a','echo',t).reason,'target')
  assert.deepEqual(s,before)
  assert.ok(cast(s,'a','echo','d').ok)
  assert.ok(cast(s,'b','echo','z').ok)
  assert.equal(cast(s,'a','echo','z').reason,'cooldown')
  const copy=JSON.parse(JSON.stringify(s))
  const combined=step(s,0.4)
  assert.deepEqual(combined.map(e=>e.target),['d','z','d','z'])
  assert.deepEqual(combined,[...step(copy,0.2),...step(copy,0.2)])
  assert.deepEqual(s,copy)
  step(s,0.6)
  cast(s,'a','echo','z')
  s.units.z.hp=0
  assert.deepEqual(step(s,1),[])
}
{
  const s=start()
  learn(s,'a','ally')
  cast(s,'a','ally')
  s.units.a.x=4
  s.units.b.hp=19
  const reports=Array.from({length:30},()=>step(s,1/30)).flat()
  assert.deepEqual(reports.map(e=>[e.target,e.amount]),[['a',6],['b',1]])
  assert.equal(s.units.c.hp,5)
  learn(s,'a','leap')
  cast(s,'a','leap','z')
  assert.deepEqual(step(s,1).map(e=>e.type),['move','order','move','order'])
  assert.equal(s.units.a.x,2)
}
{
  const s=start()
  for(const id of ['a','b','z']) learn(s,id,'flock')
  assert.ok(cast(s,'a','flock','z').ok)
  assert.equal(cast(s,'b','flock','z').reason,'held')
  assert.equal(cast(s,'z','flock','a').reason,'held')
  assert.equal(canAttack(s,'z','a'),false)
  assert.equal(step(s,0.5)[0].x,5)
  s.units.a.hp=0
  assert.deepEqual(step(s,2.5).map(e=>e.type),['expire','release'])
  assert.deepEqual(s.summons,{})
  assert.equal(s.units.z.heldUntil,0)
}
for(const patch of [
  x=>x.skills.echo.interval=0,x=>x.skills.echo.count=2.5,x=>x.skills.flock.kind='__proto__',
  x=>x.skills.leap.radius=Infinity,x=>x.skills.ally.amounts=[NaN],
  x=>x.skills.ally.area.radius=-1,x=>x.skills.loss.target.side='bad',
  x=>x.skills.pact.levels=[4,3],x=>x.skills.echo.op='unknown',
  x=>x.skills.echo.cooldown=-1,x=>x.friendly.allowAtOrBelow=2
]){
  const bad=structuredClone(config)
  patch(bad)
  assert.throws(()=>createAbilities(bad),TypeError)
}
assert.throws(()=>createState([unit('a',1,0),unit('a',1,1)]),TypeError)
assert.throws(()=>createState([unit('q',2,NaN)]),TypeError)
assert.throws(()=>step(start(),-1),TypeError)
console.log('Abilities OK')

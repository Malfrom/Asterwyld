import assert from 'node:assert/strict'
import {readFileSync as read} from 'node:fs'
import {createOrders} from '../web/orders.mjs'
import {createDirector} from '../web/director.mjs'
import {createCampaign} from '../web/campaign.mjs'

const [map,r,g]=['campaign','roster','goods'].map(v=>
 JSON.parse(read(new URL('../../../Asterwyld-Map-StarfallBastion/map/'+v+'.json',import.meta.url))))
const d=createDirector(map.director),lanes=map.director.lanes
const reg=id=>({x:map.regions[id][0],y:map.regions[id][1]})
const unit=(region,attrs={})=>({...reg(region),hp:100,owner:11,target:38,...attrs})
assert.equal(createOrders({}, {}, {}),null)
{
 const s=d.createState({mode:'extreme1',slots:2})
 const destroy=id=>d.signal(s,'destroy',{id})
 for(const tower of lanes[0].towers){
  const [v]=destroy(tower)
  assert.deepEqual([v.type,v.kind,v.count,v.target,v.from],['retaliation','nrvd',2,11,tower])
  assert.deepEqual(destroy(tower),[])
 }
 assert.equal(s.lanes[0].lost.length,3)
 const [v]=destroy(lanes[0].source)
 assert.deepEqual([v.kind,v.count,v.target,v.drop],['nmgd',2,11,'flag'])
 d.step(s,2)
 destroy(lanes[1].source)
 assert.deepEqual(d.step(s,.999),[])
 assert.deepEqual(d.step(s,.001),[{type:'gates',at:3,open:[13,14]}])
 assert.deepEqual(d.step(s,2),[])
 assert.equal(s.flags.live,false)
 assert(!d.step(s,120).some(v=>['rally','elite','wave'].includes(v.type)))
}
{
 const schedule=d.createState({mode:'extreme1',slots:8})
 const events=d.step(schedule,75.7)
 const rally=events.find(v=>v.type==='rally')
 assert.equal(rally.at,60)
 const s={heroes:[],enemies:[],summons:[]}
 const commands=[],created=[]
 const orders=createOrders(map,s,{schedule,reg,stats:r.rules,command:(id,v)=>commands.push([id,v]),
  spawn:(kind,p,a)=>created.push({kind,...p,...a})})
 const [left,bottom,right,top]=map.orders.playable
 assert.deepEqual([left,bottom,right,top],[-5504,-13952,5504,13312])
 s.enemies=[unit(11,{target:'p0'}),unit(11,{owner:10}),unit(11,{room:1}),
  unit(11,{anchored:true}),unit(11,{hp:0}),unit(11,{x:left-1}),unit(11,{x:right,y:top})]
 s.heroes=[unit(3,{id:'p0'})]
 orders.event(rally)
 assert.deepEqual(s.enemies.map(e=>e.target),[11,38,38,38,38,38,11])
 assert.equal(commands.length,0)
 const waves=events.filter(v=>v.type==='wave'&&v.at===15)
 assert.equal(waves.length,8)
 for(const [i,v] of waves.entries()){
  const [x0,y0,x1,y1]=map.orders.bounds[v.region]
  assert.deepEqual([(x0+x1)/2,(y0+y1)/2],lanes[i].xy)
  const a=unit(v.region,{id:'p0'}),b=unit(v.region,{id:'p1',x:x0-1})
  const summon=unit(v.region),stationary=unit(v.region,{stationary:true})
  s.heroes=[a,b,unit(v.region,{id:'p2',benched:true}),unit(11,{id:'p3'})]
  s.enemies=[unit(v.region,{owner:10}),unit(v.region,{y:y1+1})]
  s.summons=[summon,stationary]
  orders.event(v)
  assert.deepEqual(commands.splice(0),[['p0',{type:'go',...reg(11)}]])
  assert.deepEqual(s.enemies.map(e=>e.target),[11,38])
  assert(!orders.march(stationary,assert.fail,1))
  assert(orders.march(summon,(_,p)=>{assert.deepEqual(p,reg(11));return true},1))
  assert(!orders.march(summon,assert.fail,1))
 }
 const elites=events.filter(v=>v.type==='elite')
 assert.equal(elites.length,8)
 assert.deepEqual(elites.map(v=>v.at),lanes.map((_,i)=>75+i/10))
 orders.event(elites[0])
 assert.equal(created.length,1)
 const e=created[0]
 assert.deepEqual([e.str,e.agi,e.int,e.level],[75,75,75,1])
 assert.equal(e.extraHp,75*r.rules.hpPerStr)
 assert.equal(e.mana,75*r.rules.manaPerInt)
 assert.equal(e.extraDamage,75*r.rules.attackPerPoint)
 assert.deepEqual(e.skills,['AUdc'])
 d.signal(schedule,'destroy',{id:lanes[1].source})
 orders.event(elites[1])
 assert.equal(created.length,1)
 for(const tower of lanes[0].towers)d.signal(schedule,'destroy',{id:tower})
 const promoted=d.step(schedule,75).find(v=>v.type==='elite'&&v.lane===lanes[0].id)
 orders.event(promoted)
 assert.deepEqual([created[1].str,created[1].level],[300,7])
 assert.deepEqual(created[1].skillAttempts,promoted.skills.map((k,i)=>[k,i===2?1:4]))
}
{
 const players=[{kind:'Udre',id:'p0',name:'А'}]
 const c=createCampaign(map,r,g,players,'extreme1')
 const h=c.state.heroes[0],point=reg(lanes[0].region)
 const go=()=>c.command(h.id,{type:'go',...point})
 for(let i=0;i<100;i++)c.step(.05)
 assert(go())
 for(let i=100;i<299;i++)c.step(.05)
 assert(h.hp>0)
 assert.deepEqual({x:h.x,y:h.y},point)
 c.step(.05)
 const end=h.path.at(-1),core=c.state.core
 assert(Math.hypot(end.x-core.x,end.y-core.y)<map.tile)
 assert(go())
 assert.deepEqual(h.path.at(-1),point)
}
{
 const players=[{kind:'Udre',id:'p0',name:'А'}]
 const c=createCampaign(map,r,g,players,'extreme1')
 for(let i=0;i<1500;i++)c.step(.05)
 const elite=c.state.enemies.find(e=>e.skillAttempts)
 assert(elite)
 assert.equal(elite.maxHp,map.types[elite.kind].hp+75*r.rules.hpPerStr)
 assert.deepEqual(elite.traits.map(t=>t.id),['AUdc'])
 assert.equal(elite.pulse,null)
}
{
 const schedule=d.createState({mode:'extreme4',slots:8}),s={heroes:[],summons:[],enemies:[]},created=[]
 const orders=createOrders(map,s,{schedule,reg,stats:r.rules,spawn:(kind,p,u)=>created.push(u)})
 for(const [tier,level] of [[1,1],[2,2],[3,4],[4,7]]){
  for(const f of map.director.families)orders.event({type:'elite',kind:f.elite,region:lanes[0].region,lane:lanes[0].id,
   level,tier,attributes:75*tier,skills:f.skills,target:11,owner:11})
  const rank=[1,1,2,3][tier-1]
  assert.deepEqual(created.map(u=>u.ranks),[
   tier===1?{AUdc:1}:{AUdc:rank,A018:rank},{AOhw:tier===4?4:rank},{},{A02X:rank}])
  for(const u of created){
   assert.deepEqual(u.skills,Object.keys(u.ranks))
   assert.equal(u.level,level)
   assert.equal(u.maxMana,u.mana)
   assert(u.interval>0&&u.interval<=2.3)
   assert.equal(u.move,300+75*tier*r.rules.movePerAgi)
   assert.equal(u.armor,r.rules.armorBase+75*tier*r.rules.armorPerAgi)
  }
  assert.deepEqual(map.director.families.map(f=>map.types[f.elite].damage),[0,0,0,0])
  assert.deepEqual(created.map(u=>u.range),[100,128,128,100])
  assert.equal(created[1].int,75*tier+3*(level-1))
  assert.equal(created[1].extraDamage,created[1].int*r.rules.attackPerPoint)
  assert.equal(created[3].mana,100+75*tier*r.rules.manaPerInt)
  created.length=0
 }
}
{
 // A late challenge changes newly raised units, while preplaced commanders
 // retain the initial difficulty recorded at setup.
 const level=999,m=structuredClone(map),tasks=m.director.tasks
 tasks.regular.after=.1
 tasks.elite.after=.2
 const wave=structuredClone(tasks.assault.actions.find(v=>v.type==='commanders'))
 tasks.boot.actions.push({...wave,delay:.3})
 const c=createCampaign(m,r,g,[{kind:'Udre',id:'p0',name:'А'}],'extreme4')
 assert(c.command('p0',{type:'challengeLevel',level}))
 for(let i=0;i<6;i++)c.step(.05)
 const elite=c.state.enemies.find(e=>e.kind==='Uear')
 assert.equal(elite.str,25*(level+2))
 assert.equal(elite.damage,7+elite.str*r.rules.attackPerPoint*m.difficulty.damageScale)
 assert.equal(elite.move,r.rules.maxMove)
 for(const n of wave.data.ids){
  const u=c.state.enemies.find(e=>e.kind===m.fixed[n].kind)
  assert.equal(u.str,2600)
  assert.equal(u.pulse,null)
 }
}
console.log('OK · rally, eight lanes, 16 elite profiles, challenge scaling and fixed deployment')

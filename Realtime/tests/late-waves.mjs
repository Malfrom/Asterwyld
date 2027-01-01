import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createDirector} from '../web/director.mjs'
import {createCampaign} from '../web/campaign.mjs'
import {createOrders} from '../web/orders.mjs'
import {createTactics} from '../web/tactics.mjs'
const [map,roster,goods]=['campaign','roster','goods'].map(id=>
 JSON.parse(readFileSync(new URL('../../../Asterwyld-Map-StarfallBastion/map/'+id+'.json',import.meta.url))))
const d=createDirector(map.director)
const game=(m,mode)=>createCampaign(m,roster,goods,[{kind:'Udre',id:'p0',name:'А'}],mode,{random:()=>0})
{
 // Full scenario clock, including both timed interruptions and all 12 raids.
 const s=d.createState({mode:'extreme4',slots:1})
 const events=d.step(s,3400),of=type=>events.filter(v=>v.type===type)
 assert.deepEqual(of('tier').map(v=>[v.at,v.tier]),[[601.5,2],[1240.5,3],[1839.01,4]])
 assert.deepEqual(of('reinforcement').map(v=>[v.at,v.kind,v.count]),[
  [603.5,'nrdr',5],[1241.5,'nser',5],[1840.01,'nthr',5]])
 assert.deepEqual(of('air').map(v=>v.countEach),[4,4,4,4,4])
 assert.deepEqual(of('ambush').map(v=>v.count),[25,25,25,25,25])
 assert.deepEqual(of('raid').map(v=>v.count),[12,14,16,18,20,22,24,26,28,30,32,34])
 assert.equal(of('raid').at(-1).at,3302.01)
 const late=of('wave').filter(v=>v.tier===4)
 assert(late.length>100)
 assert(late.every(v=>v.kinds.length===3&&v.countEach===4))
 assert.equal(of('elite').at(-1).attributes,600)
}
{
 const s=d.createState({mode:'normal',slots:2})
 d.step(s,602)
 d.signal(s,'destroy',{id:map.director.lanes[1].source})
 const saved=JSON.parse(JSON.stringify(s))
 const reinforcements=d.step(saved,2).filter(v=>v.type==='reinforcement')
 assert.deepEqual(reinforcements.map(v=>v.lane),[s.lanes[0].id])
}
{
 // Bring tier 4 forward and deliver four real cycles through the combat host.
 const m=structuredClone(map),t=m.director.tasks
 t.boot.actions.push({op:'promote',tier:4})
 t.regular.after=t.regular.every=.1
 const g=game(m,'extreme4')
 for(let i=0;i<4;i++)g.step(.1)
 const units=g.state.enemies.filter(e=>e.owner===11&&!e.structure)
 assert.equal(units.length,48)
 assert(units.every(e=>e.maxHp===800))
 for(const [kind,armor,range,interval] of [['ufro',26,375,2.8],['echm',21,850,2.4],['hkni',16,100,1.3]]){
  const rows=units.filter(u=>u.kind===kind)
  assert.equal(rows.length,4)
  for(const u of rows){
   assert.equal(u.armor,armor)
   assert.equal(u.range,range)
   assert(Math.abs(u.interval-interval)<1e-5)
  }
 }
}
for(const native of [true,false]){
 const m=structuredClone(map),dir=m.director,lane=dir.lanes[0]
 if(!native)delete m.combat.nativeStats
 const events=['source','tower'].map((key,i)=>{
  const action=structuredClone(dir.signals[key][0].actions.find(a=>a.type==='retaliation'))
  action.data.from=i?lane.towers[0]:lane.source
  return action
 })
 dir.tasks.retaliate={after:.1,actions:events}
 dir.start.push('retaliate')
 const g=game(m,'extreme4')
 assert(g.command('p0',{type:'challengeLevel',level:999}))
 g.step(.1)
 for(const [kind,hp,armor,range] of [['nrvd',40000,250,1500],['nmgd',165000,500,700]]){
  const rows=g.state.enemies.filter(e=>e.kind===kind)
  assert.equal(rows.length,12)
  for(const u of rows){
   assert.equal(u.maxHp,hp)
   assert.equal(u.armor,native?armor:42)
   assert.equal(u.range,native?range:Math.min(980,range))
  }
 }
}
for(const [mode,extra] of [['normal',[]],['extreme1',['ACac']],['extreme3',['ACac','ACvp']]]){
 const m=structuredClone(map)
 m.director.flags.north=true
 m.director.tasks.northPulse.after=.1
 const g=game(m,mode)
 g.step(.1)
 const rows=g.state.enemies.filter(e=>['u000','n000'].includes(e.kind))
 assert.equal(rows.length,mode==='normal'?10:20)
 for(const u of rows){
  assert.equal(u.armor,u.kind==='u000'?106:150)
  assert.deepEqual(u.skills,[...m.types[u.kind].skills,...extra])
  if(extra.length){
   const aura=u.traits.find(a=>a.id==='ACac')
   assert.deepEqual([aura.op,aura.power,aura.radius],['drums',2,200])
  }
 }
}
{
 const m=structuredClone(map)
 m.director.start=['deploy']
 m.director.tasks.deploy.after=.1
 const g=game(m,'normal')
 const initial=g.state.enemies.length
 g.step(.1)
 const formation=g.state.enemies.slice(initial)
 assert.equal(formation.length,190)
 assert.equal(formation.filter(e=>e.kind==='ubdd'&&e.armor===125).length,2)
 assert.equal(formation.filter(e=>e.kind==='h006'&&e.armor===36).length,20)
}
{
 const s={enemies:[],heroes:[],summons:[]}
 const orders=createOrders(map,s,{})
 for(const [region,owner] of [[17,11],[19,11],[17,10],[18,11]]){
  const [x,y]=map.regions[region]
  s.enemies.push({x,y,hp:1,owner,target:38})
 }
 orders.event({type:'air',owner:11,regions:[17,19],target:11})
 assert.deepEqual(s.enemies.map(e=>e.target),[11,11,38,38])
 assert(!orders.eligible({...s.enemies[0],x:99999}))
 assert(!orders.eligible({...s.enemies[0],benched:true}))
}
{
 const s={time:1,enemies:[],heroes:[]}
 const ai=createTactics(map,s,{hurt(h,e,n){h.hp=Math.max(0,h.hp-n)}})
 const unit=(x,skills=[],kind='u000')=>{
  const u={x,y:0,kind,skills,hp:100,maxHp:300,room:0}
  ai.init(u);s.enemies.push(u);return u
 }
 const sources=[unit(0,['ACvp']),unit(0,['ACvp'])]
 const near=unit(900),far=unit(901),ranged=unit(50,[],'uktn'),other=unit(30)
 other.room=4
 for(const a of sources)ai.field(a)
 for(const a of [...sources,near,far,ranged,other])ai.strike(a,{hp:80},100)
 assert.deepEqual(s.enemies.map(a=>a.hp),[140,140,140,100,100,100])
 s.time+=2
 ai.strike(near,{hp:80},100)
 assert.equal(near.hp,140)
}
console.log('OK · late wave clock, delayed lane checks, 48 troops, northern skills, auras and siege formation')

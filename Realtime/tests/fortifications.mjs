import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createCombat} from '../web/combat.mjs'
import {createCampaign} from '../web/campaign.mjs'
import {createFortifications,createTowers} from '../web/fortifications.mjs'

const read=k=>JSON.parse(readFileSync(new URL('../../../Asterwyld-Map-StarfallBastion/map/'+k+'.json',import.meta.url)))
const map=read('campaign')
assert.deepEqual(['hgtw','hctw'].flatMap(id=>map.fortifications.types[id].weapons.map(w=>[w.speed,w.arc,w.homing])),
 [[1800,.15,true],[700,.35,false],[900,.15,true]])
const combat=createCombat(map.combat,map.difficulty.maxLevel)
const expected=[
 [-512,-8640],[-512,-8768],[-64,-9216],[64,-9216],[512,-8768],[512,-8640],
 [-64,-8192],[64,-8192],[-384,-8704],[384,-8704],[0,-8320],[0,-9088]
]
const old={}
assert.equal(createFortifications({},old),null)
assert.deepEqual(old,{})
assert.deepEqual(createTowers({}),[])
const towers=createTowers(map)
assert.deepEqual(towers.map(t=>[t.x,t.y]),expected)
assert.equal(new Set(towers.map(t=>t.id)).size,12)
for(const [i,t] of towers.entries()){
 const guard=i<8
 assert.equal(t.kind,guard?'hgtw':'hctw')
 assert.deepEqual([t.hp,t.maxHp,t.armor,t.radius,t.range,t.sight],[2500,2500,25,72,guard?700:800,1800])
 assert.equal(combat.profile(t).defense,guard?'large':'fort')
 assert.equal(combat.profile(t).attack,'chaos')
}

const enemy=(x,attrs={})=>({kind:'ugho',hp:10000,x,y:0,room:0,range:130,...attrs})
function setup(kind,enemies=[],chance=0){
 const placements=[{kind,at:[0,0]}]
 const m={...map,fortifications:{...map.fortifications,placements}}
 const s={time:0,enemies}
 const hits=[],effects=[]
 let rolls=0
 const fort=createFortifications(m,s,{combat,random:()=>{rolls++;return chance},
  hit:(t,e,n)=>{hits.push([e,n]);e.hp=Math.max(0,e.hp-n)},fx:(...args)=>effects.push(args)})
 function advance(seconds){
  for(let i=0;i<Math.round(seconds*40);i++){s.time+=.025;fort.step(.025)}
 }
 return {s,t:s.towers[0],hits,effects,advance,fort,rolls:()=>rolls}
}

{
 const passive=enemy(80,{kind:'n00R'}),threat=enemy(460),closer=enemy(100)
 const r=setup('hgtw',[passive,threat])
 assert.equal(r.fort.target(passive),null)
 r.advance(.2)
 r.s.enemies.push(closer)
 r.advance(.1)
 assert.equal(r.effects[0][3],460)
 threat.hp=0
 r.advance(.75)
 assert.equal(r.hits.length,0)
 assert.equal(r.effects.at(-1)[3],100)
}
{
 const far=enemy(701),near=enemy(700),closer=enemy(400)
 const others=[{hp:0},{room:2},{immortal:true},{invulnerable:2},{wait:30},{ward:30},{invisible:true},{aura:true},{concealed:true}]
 const r=setup('hgtw',[far,...others.map(attrs=>enemy(100,attrs))],.9999)
 r.advance(.5)
 assert.equal(r.hits.length,0)
 r.s.enemies.push(near)
 r.advance(.275)
 assert.equal(r.hits.length,0)
 assert.equal(r.rolls(),0)
 r.advance(.025)
 assert.equal(r.rolls(),1)
 assert.deepEqual(r.effects,[['guardShot',0,0,700,0]])
 r.advance(.375)
 assert.equal(r.hits.length,0)
 assert.equal(Math.round(r.s.projectiles[0].x),675)
 r.advance(.025)
 assert.deepEqual(r.hits,[[near,305]])
 assert.deepEqual(r.effects.at(-1),['guardImpact',700,0])
 assert.equal(r.s.projectiles.length,0)
 r.s.enemies.push(closer)
 r.advance(.725)
 assert.equal(r.hits.length,1)
 r.advance(.025)
 assert.equal(r.hits[1][0],near)
 near.x=701
 r.advance(.75)
 assert.equal(r.hits[2][0],closer)
 closer.hp=0
 r.advance(1)
 assert.equal(r.rolls(),3)
}

{
 const a=enemy(800,{hp:10}),b=enemy(850),c=enemy(900),d=enemy(925,{structure:true})
 const excluded=[enemy(926),enemy(810,{kind:'ufro'}),enemy(840,{room:1}),enemy(810,{wait:2})]
 const r=setup('hctw',[a,b,c,d,...excluded])
 r.advance(1.425)
 assert.equal(r.hits.length,0)
 assert.deepEqual(r.effects,[['cannonShot',0,0,800,0]])
 r.advance(.025)
 assert.deepEqual(r.hits,[[a,701],[b,701],[c,350.5],[d,701*.1]])
 assert.equal(a.hp,0)
 assert.equal(r.rolls(),1)
 assert.deepEqual(r.effects.at(-1),['cannonImpact',800,0])
}

{
 const air=enemy(700,{kind:'ufro'}),ground=enemy(701),building=enemy(300,{structure:true})
 const r=setup('hctw',[air,ground,building],.9999)
 r.advance(.1)
 assert.equal(r.rolls(),0)
 r.advance(.025)
 assert.equal(r.rolls(),1)
 r.advance(.775)
 assert.equal(r.hits.length,0)
 r.advance(.025)
 assert.deepEqual(r.hits,[[air,722]])
 air.hp=0
 r.advance(.675)
 assert.equal(r.rolls(),1)
 r.advance(.025)
 assert.equal(r.rolls(),2)
 r.advance(1)
 assert.equal(r.hits.length,1)
 r.advance(.025)
 assert.deepEqual(r.hits[1],[ground,722])
 ground.hp=0
 r.advance(2)
 assert.equal(r.hits.length,2)
}

{
 // A unit missile continues beyond acquisition range after its tower falls.
 const a=enemy(360)
 const r=setup('hgtw',[a])
 r.advance(.4)
 a.x=900
 r.fort.hurt(r.t,100000,a)
 r.advance(.375)
 assert.equal(r.hits.length,0)
 assert.equal(r.s.projectiles[0].tx,900)
 r.advance(.025)
 assert.deepEqual(r.hits,[[a,301]])
 assert.deepEqual(r.effects.at(-1),['guardImpact',900,0])
}

for(const remove of [r=>r.s.enemies[0].hp=0,r=>r.s.enemies=[]]){
 const r=setup('hgtw',[enemy(360)])
 r.advance(.3)
 remove(r)
 r.advance(.3)
 assert.equal(r.hits.length,0)
 assert.equal(r.s.projectiles.length,0)
}

for(const lost of [true,false]){
 const a=enemy(700),b=enemy(900)
 const r=setup('hctw',[a,b])
 r.advance(.3)
 a.hp=lost?0:a.hp
 a.x=850
 b.x=775
 r.advance(1)
 assert.deepEqual(r.hits,[[b,350.5]])
 assert.deepEqual(r.effects.at(-1),['cannonImpact',700,0])
}

{
 const r=setup('hgtw',[enemy(400)])
 const e=enemy(572)
 assert.equal(r.fort.target(e),r.t)
 for(const attrs of [{room:2},{structure:true},{anchored:true},{hp:0},{x:573},{returning:true}]){
  assert.equal(r.fort.target({...e,...attrs}),null)
 }
 r.advance(.2)
 assert.equal(r.fort.hurt(r.t,100,e),40)
 assert.equal(r.t.flash,r.s.time)
 r.advance(1)
 assert.equal(r.t.hp,2475)
 r.advance(3.1)
 assert.equal(r.t.hp,2500)
 const fired=r.hits.length
 assert.equal(r.fort.hurt(r.t,100000,e),2500)
 assert.equal(r.fort.hurt(r.t,1,e),0)
 assert.equal(r.fort.target(e),null)
 r.advance(300)
 assert.equal(r.t.hp,0)
 assert.equal(r.hits.length,fired)
 assert.deepEqual(r.effects.filter(([k])=>k==='towerDown'),[['towerDown',0,0]])
 const cannon=setup('hctw')
 assert(Math.abs(cannon.fort.hurt(cannon.t,100,e)-60)<1e-8)
 cannon.advance(1)
 assert.equal(cannon.t.hp,2470)
}

{
 const s={time:0,enemies:[enemy(-512,{y:-8640})]}
 const f=createFortifications(map,s,{combat,hit(){},fx(){}})
 const first=f.target(s.enemies[0])
 assert.equal(first,s.towers[0])
 f.hurt(first,1e6,s.enemies[0])
 assert.equal(f.target(s.enemies[0]),s.towers[1])
 assert.equal(createTowers(map)[0].hp,2500)
}
{
 // A siege unit approaches the western pair while the player stands on
 // the opposite side of the keep. Force both weapon dice to roll two.
 const roster=read('roster'),cfg=structuredClone(map)
 cfg.director.start=[]
 const game=createCampaign(cfg,roster,read('goods'),[{id:'p',kind:'Hpal',name:'P'}],'normal',{random:()=>.999})
 const s=game.state,[h]=s.heroes,[first,second]=s.towers
 h.x=500;h.y=-8704
 const gold=h.gold
 const spawn=id=>{
  const e=enemy(first.x-100,{id,y:first.y,owner:9,level:1,armor:0,gold:90,hp:1,maxHp:800,
   ambient:[],casts:[],onHit:[],move:300,attack:0,interval:1.45,regen:0})
  combat.arm(e,map.types[e.kind],{},roster.rules.attackPerPoint)
  return e
 }
 const foe=spawn(8000)
 s.enemies=[foe]
 game.step(.05)
 assert.equal(first.hp,2500-(25+2+2)/2.5)
 assert.equal(second.hp,2500)
 assert.equal(s.core.hp,s.core.maxHp)
 for(let i=0;i<5;i++)game.step(.05)
 assert.equal(foe.hp,1)
 for(let i=0;i<2;i++)game.step(.05)
 assert.equal(foe.hp,0)
 assert(s.fx.some(a=>a.key==='guardShot'&&a.x===first.x&&a.y===first.y))
 assert.deepEqual([h.kills,h.raids,h.gold,h.xp,h.pendingXp],[0,0,gold,5,0])
 first.hp=10
 const next=spawn(8001)
 s.enemies=[next]
 game.step(.05)
 assert.equal(first.hp,0)
 assert.equal(second.hp,2500)
 next.attack=0
 game.step(.05)
 assert.equal(second.hp,2500-(25+2+2)/2.5)
 assert.equal(s.core.hp,s.core.maxHp)
 // Once all towers have fallen, the keep has no substitute attack.
 for(const t of s.towers)t.hp=0
 h.x=1100
 next.x=s.core.x;next.y=s.core.y;next.attack=0
 game.step(.05)
 assert(s.core.hp<s.core.maxHp)
 for(let i=0;i<20;i++)game.step(.05)
 assert.equal(next.hp,1)
}
console.log('Fortifications: placement, targets, timing, damage, splash, destruction, regeneration and siege integration passed')

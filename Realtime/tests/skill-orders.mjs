import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createChampions} from '../web/champions.mjs'
import {createActivations} from '../web/regions.mjs'
import {createCampaign} from '../web/campaign.mjs'

const read=id=>JSON.parse(readFileSync(new URL('../../../Asterwyld-Map-StarfallBastion/map/'+id+'.json',import.meta.url)))
const roster=read('roster'),map=read('campaign')
const kitOf=d=>[...d.learn,...d.fixed,...d.level20,...d.extra??[]]
const target=(x,attrs={})=>({x,y:0,hp:1e8,maxHp:1e8,...attrs})
function scene(kind='Ewar',source=roster,enabled){
 const kit=createChampions(source,enabled)
 const h=kit.init({id:'hero',x:0,y:0,kind,level:20,bonuses:{int:500}})
 const e=target(200),hits=[],summons=[]
 const ctx={time:0,enemies:[e],heroes:[h],
  hit:(a,u,n)=>{hits.push([u,n]);u.hp-=n},
  summon:(a,x,y,t,n,o)=>summons.push({t,n,o})}
 if(kind==='Ewar')assert(kit.transform(h,ctx))
 const step=dt=>{ctx.time+=dt;for(const hero of ctx.heroes)kit.step(hero,ctx,dt)}
 const slot=id=>h.skills.findIndex(s=>s.id===id)
 const cast=(id,u)=>kit.cast(h,ctx,slot(id),u)
 return {h,e,hits,summons,ctx,kit,step,cast,slot}
}

// Two skills issue a single order. Only the matching form gets the two
// follow-up attempts. A manual cast while the trigger is off cannot recurse.
{
 const {ctx,cast,step,hits}=scene()
 ctx.enemies.push(target(701),target(300,{mechanical:true}),target(50,{structure:true}))
 assert(cast('A00N'))
 assert(cast('AEfk'))
 step(.79);assert.deepEqual(hits.map(v=>v[1]),[1200,1200,1000])
 step(.01);step(.8);step(2)
 assert.deepEqual(hits.map(v=>v[1]),[1200,1200,1000,1000,1000])
}
{
 const {kit,h,slot,cast,step,hits}=scene('Ulic')
 assert(kit.learn(h,slot('A00N')))
 assert(cast('A00N'));step(2)
 assert.equal(hits.length,1)
}
{
 const {cast,h,step,hits}=scene()
 h.mana=300
 assert(cast('A00N'));step(.8);step(.8)
 assert.equal(hits.length,2)
}
for(const rank of [1,2,3]){
 const {cast,h,e,step,hits,ctx,kit,slot}=scene()
 for(let i=1;i<rank;i++)assert(kit.learn(h,slot('AEsh')))
 e.mechanical=true;assert(!cast('AEsh',e))
 e.mechanical=false;e.x=1001;assert(!cast('AEsh',e))
 e.x=1000;assert(cast('AEsh',e))
 step(1)
 const rate=1-(rank+1)/4
 assert.deepEqual(kit.pace(e,ctx),{move:rate,attack:rate})
 for(let i=0;i<15;i++)step(1)
 assert.equal(hits.length,16)
 assert(hits.every(([,n])=>n===2500*(rank+1)))
 step(.11);assert.deepEqual(kit.pace(e,ctx),{move:1,attack:1})
}
{
 const {cast,e,step,hits,ctx,kit}=scene()
 assert(cast('AEsh',e))
 e.spellImmune=true;step(1)
 e.spellImmune=false;step(16)
 assert.equal(hits.length,0)
 assert.deepEqual(kit.pace(e,ctx),{move:1,attack:1})
}
// In a campaign the mark modifies both clocks without freezing the unit.
{
 const game=createCampaign(map,roster,read('goods'),[{id:'p',kind:'Ewar',name:'А'}],'normal')
 const s=game.state,h=s.heroes[0]
 Object.assign(h,{level:20,formReady:true,auto:false,attack:10})
 assert(game.command(h.id,{type:'transform'}))
 const e=target(h.x+500,{y:h.y,id:1,kind:'hfoo',attack:10,range:100,move:100,room:0,
  tauntBy:h.id,taunt:5,regen:0,armor:0,ambient:[],casts:[],onHit:[]})
 s.enemies=[e]
 game.step(.05)
 assert(!game.command(h.id,{type:'polymorph',id:e.id}))
 assert(game.command(h.id,{type:'cast',slot:h.skills.findIndex(v=>v.id==='AEsh')}))
 for(let i=0;i<20;i++)game.step(.05)
 const {attack,x,taunt}=e
 game.step(.05)
 assert(Math.abs(attack-e.attack-.025)<1e-8)
 assert(Math.abs(x-e.x-2.5)<1e-8)
 assert(Math.abs(taunt-e.taunt-.05)<1e-8)
}
for(const [i,radius] of [200,275,350,425].entries()){
 const {cast,h,e,ctx,slot}=scene()
 h.skills[slot('ANsi')].rank=i+1
 e.x=901;assert(!cast('ANsi',e))
 e.x=900
 const a=target(900+radius),b=target(a.x+.1),c=target(900,{structure:true})
 ctx.enemies.push(a,b,c)
 assert(cast('ANsi',e))
 assert.equal(a.silencedUntil,4*(i+1))
 assert.equal(b.silencedUntil,undefined)
 assert.equal(c.silencedUntil,undefined)
 assert.equal(e.pausedUntil,undefined)
}
for(const [rank,kind,hp,armor,interval,damage] of [[1,'espv',25000,135,1.35,1500],[2,'e00B',100000,1000,1,12500]]){
 const {cast,h,slot,summons}=scene()
 h.skills[slot('AEsv')].rank=rank
 assert(cast('AEsv'))
 assert.equal(summons.length,rank)
 for(const {t,n,o} of summons)assert.deepEqual([o.kind,o.hp,o.armor,o.interval,o.range,n,t],[kind,hp,armor,interval,450,damage,120])
}
// The conditional target order has no provider on this form. A map that
// binds an existing targeted spell may still dispatch it from an actual cast.
{
 const copy=structuredClone(roster),rule=copy.spellRules.orders.polymorph
 assert.deepEqual(rule.sources,['ACpy','Aply'])
 assert(!kitOf(copy.heroes[rule.kind]).some(id=>rule.sources.includes(id)))
 rule.sources.push('ANsi')
 const {cast,e,h,step,hits}=scene('Ewar',copy)
 assert(cast('ANsi',e))
 assert(Math.abs(e.pausedUntil-3.6)<1e-8)
 for(let i=1;i<=6;i++){
  step(.6)
  assert(Math.abs(h.x-e.x-350*Math.cos(i*Math.PI/3))<1e-6)
  assert(Math.abs(h.y-e.y-350*Math.sin(i*Math.PI/3))<1e-6)
 }
 assert.equal(hits.length,3)
}
// Conditional learn events use the real four-rank definitions. Only the
// learnable list changes in the isolated scenario, never the active roster.
assert.deepEqual(Object.keys(map.types).filter(k=>map.types[k].skills?.includes('A00R')),['E000'])
assert.equal(map.fixed[3].initial.ranks.A00R,4)
for(const [kind,id,helpers] of [
 ['Hblm','A00R',['AId5']],['Udre','A034',['A03E','A03U','A03V','A03W']],
 ['H000','A004',['A030','A042','A043','A044']]
]){
 assert(!Object.values(roster.heroes).some(d=>kitOf(d).includes(id)))
 const copy=structuredClone(roster),unlock=createActivations(map.activations)
 copy.heroes[kind].learn=[id]
 const test=scene(kind,copy,unlock.enabled)
 assert(test.kit.learn(test.h,0))
 assert.deepEqual(test.h.helpers,{})
 const [x,y]=map.activations.regions[0]
 unlock.enter({x,y,kind})
 const {h,e,hits,kit,ctx,step}=scene(kind,copy,unlock.enabled)
 const armor=h.armor,regen=h.regen
 e.x=300
 ctx.enemies.push(target(301),target(10,{mechanical:true}))
 for(let n=1;n<=4;n++){
  assert(kit.learn(h,0))
  assert.deepEqual(h.helpers,{[id]:helpers[Math.min(n,helpers.length)-1]})
  step(1)
  if(id==='A00R'){
   assert.equal(h.armor,armor+250)
   assert.equal(hits.length,n)
   assert.deepEqual(hits.at(-1),[e,300*n])
  }
  if(id==='A034')assert.equal(h.regen,regen+h.maxHp*.01)
  if(id==='A004'){
   const d=copy.heroes[kind],raw=d.damage+(d.sides+1)*d.dice/2+Math.floor(h[d.primary]*copy.rules.attackPerPoint)
   assert.equal(h.damage,Math.round(raw*(1.5+n*.5)))
  }
 }
 assert(!kit.learn(h,0))
}
console.log('OK · Приказы формы, общие повторы, замедление, радиусы, призывы и условные навыки')

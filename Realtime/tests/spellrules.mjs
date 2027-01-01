import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createChampions} from '../web/champions.mjs'
import {createCampaign} from '../web/campaign.mjs'
import {cues} from '../web/cues.mjs'

const read=id=>JSON.parse(readFileSync(new URL('../../../Asterwyld-Map-StarfallBastion/map/'+id+'.json',import.meta.url)))
const roster=read('roster')
const kit=createChampions(roster)
function battle(...names){
  const heroes=names.map((kind,i)=>kit.init({kind,level:20,id:'h'+i,x:0,y:0,bonuses:{str:1500,int:200}}))
  const enemies=[0,1].map(i=>({id:i+1,x:80+i*20,y:0,hp:1e7,maxHp:1e7,armor:0}))
  const hits=[],sounds=[],summons=[],tags=[]
  const ctx={time:0,enemies,heroes,summons,random:()=>0,
    fx:(key,x,y,tx,ty)=>{assert(Object.hasOwn(cues,key));sounds.push({key,x,y,tx,ty})},
    hit:(h,e,n)=>{hits.push({h,e,n});e.hp=Math.max(0,e.hp-n)},
    summon:(h,x,y,t,n,o)=>summons.push({h,x,y,t,n,o}),
    textTag:(...values)=>tags.push(values)}
  const step=dt=>{ctx.time+=dt;for(const h of heroes)kit.step(h,ctx,dt)}
  const slot=(h,id)=>h.skills.findIndex(s=>s.id===id)
  const cast=(h,id,target)=>kit.cast(h,ctx,slot(h,id),target)
  const learn=(h,id)=>assert(kit.learn(h,slot(h,id)),id)
  return {heroes,enemies,ctx,hits,sounds,summons,tags,step,cast,learn}
}

// T45, T57 and T60. A transition removes active effects and pending mines,
// without changing the rank or skill point budget.
{
  const {heroes:[h],ctx,cast,learn,step,hits}=battle('Oshd')
  learn(h,'A01U');assert(cast(h,'A01U'))
  const points=h.points
  Object.assign(h,{stun:15,rooted:17,chilled:10,weakUntil:10})
  kit.reset(h,ctx);step(3)
  assert.equal(hits.length,0);assert.equal(h.stun+h.rooted+h.chilled+h.weakUntil,0)
  assert.equal(points,h.points);assert(cast(h,'A01U'))
}
// T59. Refresh only artificial training bodies in the selected room.
{
  const {heroes:[a,b],summons,cast,ctx}=battle('Hvwd','Hvwd')
  a.room=15;b.room=16
  for(const [room,trainingBody,damage] of [[15,true,10],[15,false,20],[16,true,30]]){
    kit.killed(null,{x:20,y:10,room,trainingBody,damage},ctx)
  }
  kit.clearBodies(ctx,15)
  assert(cast(a,'A0AK'));assert.deepEqual(summons.map(s=>s.n),[20])
  assert(cast(b,'A0AK'));assert.deepEqual(summons.map(s=>s.n),[20,30])
}
// T129. The level reward remains when a temporary form expires.
for(const [kind,id,rank,form,permanent] of [
  ['Edem','AEme',2,'Edmm','A02K'],
  ...[1,2,3,4].map(n=>['Nklj','A03L',n,'U00'+(5+n),'A03O'])
]){
  const h=kit.init({kind,level:19,x:0,y:0,bonuses:{int:200}})
  const ctx={heroes:[h],enemies:[],time:0}
  const i=h.skills.findIndex(s=>s.id===id)
  for(let n=0;n<rank;n++)assert(kit.learn(h,i))
  assert(kit.cast(h,ctx,i));assert.equal(h.form,form)
  assert(kit.level(h));assert.equal(h.form,form)
  ctx.time=100;kit.step(h,ctx,100)
  assert.equal(h.form,null)
  assert.equal(h.skills.filter(s=>s.id===permanent&&s.fixed&&s.rank===1).length,1)
}
{
  const h=kit.init({kind:'H008',level:19,x:0,y:0})
  assert(kit.learn(h,0));assert(kit.learn(h,0))
  h.hp*=.5;h.mana*=.25
  const attrs=[h.str,h.agi,h.int]
  assert(kit.level(h));assert.equal(h.kind,'H00A')
  assert.equal(h.hp,h.maxHp*.5);assert.equal(h.mana,h.maxMana*.25)
  assert.deepEqual([h.str,h.agi,h.int],attrs.map((value,i)=>Math.floor(roster.heroes.H008.stats[i]+19*roster.heroes.H008.growth[i])))
  assert.equal(h.skills[0].rank,2)
  assert(h.skills.some(s=>s.id==='A039'&&s.fixed))
}
// T131–134. The trigger lock is shared, but the normal order still works.
// Each repeat must pay its cost and keep its own target.
{
  const {heroes:[a,b],enemies:[e,f],hits,sounds,cast,step}=battle('Hmbr','Hmbr')
  assert(cast(a,'AHtb',e));assert(cast(b,'AHtb',f))
  a.focus=f.id
  step(.59);assert.equal(hits.length,2)
  step(.01);step(.6)
  assert.deepEqual(hits.map(x=>x.e.id),[1,2,1,1])
  assert.equal(sounds.filter(x=>x.key==='blast').length,1)
  step(.6);assert(cast(b,'AHtb',f));f.hp=0;step(1.2)
  assert.equal(hits.length,5)
  step(7);assert(cast(a,'AHtb',e))
  assert.equal(sounds.filter(x=>x.key==='blast').length,2)
}
{
  const {heroes:[a],enemies:[e,f],hits,cast,step}=battle('Hmbr')
  f.structure=true
  a.mana=150
  assert(!cast(a,'AHtb',f))
  assert(cast(a,'AHtb',e))
  step(1.2);assert.equal(hits.length,1)
}
for(const owner of [0,7,8,9]){
  const {heroes:[h],enemies:[,f],hits,cast,step,sounds}=battle('Hmbr')
  h.owner=owner;f.mechanical=true
  assert(cast(h,'AHtc'))
  step(.79);assert.equal(hits.length,1)
  step(.01);step(.8);assert.equal(hits.length,3)
  step(.8);assert.equal(cast(h,'AHtc'),owner<8)
  assert.equal(sounds.filter(s=>s.key==='heavy').length,1)
  step(7.6);assert(cast(h,'AHtc'))
}

// T135–137. Orbit is an order hook, not a free cast granted at level 20.
{
  const {heroes:[h],hits,cast,step}=battle('Ewrd')
  assert(cast(h,'AEfk'));step(.8);step(.8);assert.equal(hits.length,6)
}
{
  const {heroes:[h],hits,cast,step}=battle('Ewrd')
  assert(cast(h,'AEsh'));step(.99);assert.equal(hits.length,0)
  step(.01);step(.8);assert.equal(hits.length,1)
  step(.2);assert.equal(hits.length,2)
  assert(!cast(h,'AEsh'))
}
{
  const {heroes:[h],enemies:[e],hits,cast,step}=battle('Ewrd')
  e.slow=20
  assert(cast(h,'AEsh'));e.x=2500
  step(11);assert.equal(hits.length,0)
}
{
  const {heroes:[h,a],enemies:[e,f],ctx,step,sounds}=battle('Ewrd','Hblm')
  assert(!kit.order(a,ctx,'polymorph',e))
  assert(kit.order(h,ctx,'polymorph',e));assert(!kit.order(h,ctx,'polymorph',f))
  assert(Math.abs(e.pausedUntil-3.6)<1e-8)
  for(let i=1;i<=6;i++){
    step(.6)
    const angle=Math.PI*i/3
    assert(Math.abs(h.x-e.x-350*Math.cos(angle))<1e-6)
    assert(Math.abs(h.y-e.y-350*Math.sin(angle))<1e-6)
    assert.equal(h.facing,Math.sign(e.x-h.x))
  }
  assert.equal(sounds.filter(s=>s.key==='step').length,6)
  assert.equal(sounds.filter(s=>s.key==='freeze').length,1)
  assert(kit.order(h,ctx,'polymorph',f))
}

// T138–139. Pauses do not stack and the two mine effects cause no extra hits.
{
  const {heroes:[a,b],enemies:[e],summons,cast,step}=battle('Oshd','Oshd')
  assert(cast(a,'AOhx',e));assert(!cast(b,'AOhx',e))
  assert.equal(e.pausedUntil,8.6)
  for(let i=1;i<=6;i++){
    step(.1);assert.equal(summons.length,i)
    const s=summons.at(-1)
    assert.equal(s.o.kind,'o000');assert.equal(s.t,8);assert.equal(s.n,10000)
    assert(Math.abs(Math.hypot(s.x-e.x,s.y-e.y)-200)<1e-6)
  }
  step(8);assert(cast(b,'AOhx',e))
}
{
  const {heroes:[h],enemies:[,f],sounds,hits,cast,learn,step}=battle('Oshd')
  learn(h,'A01U');f.x=1300
  assert(cast(h,'A01U'));step(3);step(1)
  assert.deepEqual(hits.map(x=>x.n),[6000,3000])
  assert.deepEqual(sounds.slice(-2).map(s=>s.key),['blast','shatter'])
}

// T140–144. The map deliberately does not grant mismatched abilities.
for(const id of ['A00R','A034','A004']){
  for(const kind of roster.spellRules.learn[id].kinds){
    const hero=roster.heroes[kind]
    assert(![...hero.learn,...hero.fixed,...hero.level20,...hero.extra??[]].includes(id))
  }
}
for(const kind of ['Hblm','Udre','H000','H009']){
  const {heroes:[h]}=battle(kind)
  for(let j=0;j<h.skills.length;j++)kit.learn(h,j)
  assert.deepEqual(h.helpers,{})
}
// Exercise the conditional bindings in a temporary roster only.
for(const [kind,id,helpers] of [['Hblm','A00R',['AId5']],['Udre','A034',['A03E','A03U','A03V','A03W']],['H000','A004',['A030','A042','A043','A044']]]){
  const map=structuredClone(roster)
  map.heroes[kind].learn=[id]
  map.skills[id]=structuredClone(map.skills.A045)
  for(const p of map.skills[id].ranks)p.mods={}
  const isolated=createChampions(map)
  const h=isolated.init({kind,level:20,x:0,y:0}),armor=h.armor,regen=h.regen
  const ally=isolated.init({kind:'Hpal',level:20,x:1,y:0})
  const initialRegen=ally.regen
  const ctx={time:1,heroes:[h,ally],enemies:[]}
  for(const helper of helpers){
    assert(isolated.learn(h,0));assert.deepEqual(h.helpers,{[id]:helper})
    if(kind==='Udre'){
      assert.equal(h.regen,regen+.01*h.maxHp)
      ally.x=1;isolated.step(ally,ctx,.1)
      assert.equal(ally.regen,initialRegen+.01*ally.maxHp)
      ally.x=1.1;isolated.step(ally,ctx,.1)
      assert.equal(ally.regen,initialRegen)
    }
  }
  if(kind==='Hblm'){
    for(let n=2;n<=4;n++)assert(isolated.learn(h,0))
    assert.deepEqual(h.helpers,{A00R:'AId5'})
    assert.equal(h.armor,armor+250)
    const armorBefore=ally.armor
    isolated.step(ally,ctx,.1)
    assert.equal(ally.armor,armorBefore)
  }
  if(kind==='H000'){
    const d=map.heroes[kind],raw=d.damage+(d.sides+1)*d.dice/2+Math.floor(h[d.primary]*map.rules.attackPerPoint)
    assert.equal(h.damage,Math.round(raw*3.5))
  }
}
// A fixed skill does not fire the learned-skill event. A matching learned
// skill on the second eligible hero does, even though its normal kit lacks it.
{
  const map=structuredClone(roster)
  map.heroes.H009.learn=['A03Y']
  map.heroes.Obla.learn=[]
  map.heroes.Obla.fixed.push('A045')
  const isolated=createChampions(map)
  const init=kind=>isolated.init({kind,level:20,x:0,y:0})
  const a=init('H009'),b=init('Obla')
  assert(isolated.learn(a,0))
  assert.deepEqual(a.helpers,{A03Y:'A03X'})
  assert.deepEqual(b.helpers,{})
}
// A higher rank on a non-matching unit must not suppress a valid helper.
{
  const map=structuredClone(roster)
  map.heroes.Hgam={...map.heroes.Obla,learn:['A045']}
  const isolated=createChampions(map)
  const init=kind=>isolated.init({kind,level:20,x:0,y:0})
  const h=init('Hpal'),a=init('Obla'),b=init('Hgam')
  const ctx={time:1,heroes:[h,a,b],enemies:[]}
  assert(isolated.learn(a,a.skills.findIndex(s=>s.id==='A045')))
  isolated.step(h,ctx,.1)
  const buffed=h.damage
  assert(isolated.learn(b,0));assert(isolated.learn(b,0))
  assert.deepEqual(b.helpers,{})
  isolated.step(h,ctx,.1)
  assert.equal(h.damage,buffed)
  a.x=201
  isolated.step(h,ctx,.1)
  assert(h.damage<buffed)
}
{
  const {heroes:[a,b,h],step,learn}=battle('H002','Obla','Hpal')
  const regen=h.regen,damage=h.damage
  h.x=200
  for(let i=0;i<4;i++){
    learn(a,'A03Y');learn(b,'A045');step(.1)
    assert.deepEqual(a.helpers,{A03Y:['A03X','A03Z','A040','A041'][i]})
    assert.deepEqual(b.helpers,{A045:['A033','A046','A047','A048'][i]})
    assert.equal(h.regen-regen,250*2**i)
    assert(Math.abs(h.damage-damage*(1.5+i*.5))<=1)
  }
  h.x=201;step(.1);assert.equal(h.regen,regen);assert.equal(h.damage,damage)
  h.x=0;h.room=9;step(.1);assert.equal(h.regen,regen)
}
// A summoned ally receives aura benefits once even when several heroes step.
{
  const {heroes:[a,b,h],step,learn,summons}=battle('H002','Obla','Hpal')
  const u={owner:h.id,x:200,y:0,damage:100,interval:1,hp:1,maxHp:5000}
  summons.push(u)
  learn(a,'A03Y');learn(b,'A045')
  step(1);step(1)
  assert.equal(u.hp,501);assert.equal(u.damage,150)
  u.x=201;step(1)
  assert.equal(u.hp,501);assert.equal(u.damage,100)
}
// T145. The party is evaluated at effect time and excludes structures.
for(let rank=1;rank<=4;rank++){
  const {heroes:[h,a],summons,cast,step,learn}=battle('Harf','Hpal')
  for(let i=0;i<rank;i++)learn(h,'A01S')
  a.x=1500;a.hp=1000
  const unit={x:1000,y:0,hp:1,maxHp:50000}
  summons.push(unit,{...unit,structure:true},{...unit,room:1})
  assert(cast(h,'A01S'));step(.79);assert.equal(unit.hp,1)
  h.x=1000
  const old=a.hp;step(.01)
  const amount=2500*2**(rank-1)
  assert.equal(unit.hp,amount+1)
  assert(Math.abs(a.hp-old-.01*a.regen-amount)<1e-6)
  assert.equal(summons[1].hp,1);assert.equal(summons[2].hp,1)
}

// T148/149. Each manual transformation has its own one-shot event.
{
  const {heroes:[a,b,c,d],ctx}=battle('Hmkg','Hmkg','Ewar','Ewar')
  a.hp*=.5;a.mana*=.25
  assert(kit.transform(a,ctx));assert(!kit.transform(b,ctx));assert(!b.formReady)
  assert.equal(a.hp,a.maxHp*.5);assert.equal(a.mana,a.maxMana*.25)
  assert(kit.transform(c,ctx));assert(!kit.transform(d,ctx))
  const other=battle('Hmkg')
  assert(kit.transform(other.heroes[0],other.ctx))
}
// Illusions have no additional item damage, attack speed or armor.
{
  const {heroes:[h],learn,summons,cast}=battle('Hblm')
  learn(h,'A07I')
  Object.assign(h.bonuses,{damage:99999,speed:5,armor:2000})
  kit.stats(h);assert(cast(h,'A07I'))
  assert.equal(summons.length,1)
  for(const u of summons){
    assert(u.n<h.damage);assert(u.o.interval>h.interval);assert(u.o.armor<h.armor)
  }
}
// T152. A solo host option must be present. A network guest cannot opt into
// practice by setting a command field, even when alone in the lobby.
{
  const map=read('campaign'),goods=read('goods')
  const players=[{kind:'Ewar',id:'a',name:'А'},{kind:'Obla',id:'b',name:'Б'}]
  for(const [count,solo] of [[1,false],[2,false],[2,true],[1,true]]){
    const game=createCampaign(map,roster,goods,players.slice(0,count),'normal',{solo})
    const h=game.state.heroes[0],gold=h.gold
    assert(!game.command(h.id,{type:'polymorph',id:1}))
    const allowed=count===1&&solo
    assert.equal(game.command(h.id,{type:'practice',solo:true}),allowed)
    assert.equal(h.gold,allowed?1000000000:gold)
    assert.equal(game.state.heroes.length,count)
    assert(!game.command(h.id,{type:'practice'}))
  }
}
// Negative recovery event, friendly attacks, spell sound bindings and corpses.
{
  const {heroes:[h],cast,learn,ctx,tags,step,sounds}=battle('Ucrl')
  const a=ctx.core={x:300,y:0,hp:400,maxHp:1000}
  learn(h,'A0AQ');assert(cast(h,'A0AQ',a));step(4.99)
  assert.equal(a.hp,400);step(.01)
  assert.equal(a.hp,994);assert.deepEqual(tags,[[a,-594,.75,1.5]])
  assert(sounds.some(s=>s.key==='respawn'))
}
{
  const {heroes:[h,a],ctx,sounds}=battle('Obla','Hpal')
  const core=ctx.core={x:0,y:0,hp:401,maxHp:1000,structure:true}
  a.hp=10
  assert(!kit.attack(h,ctx,a));assert(!kit.attack(h,ctx,core))
  core.hp=400;assert(kit.attack(h,ctx,core));assert(core.hp<400)
  assert.equal(a.hp,10)
  for(const id of Object.keys(roster.spellRules.effects))assert(kit.effect(ctx,h,id))
  assert.equal(sounds.length,12)
  assert(!kit.effect(ctx,h,'A09Z'))
}
{
  const {heroes:[a,b,h],cast,summons,ctx,step}=battle('Hvwd','Hvwd','Hpal')
  const body={kind:'foot',room:0,x:1600,y:0,damage:75,range:105,interval:1.75}
  for(const attrs of [{},{x:0,structure:true},{x:0,boss:true},{x:0,room:2},{x:0,master:1}])kit.killed(h,{...body,...attrs},ctx)
  assert(!cast(a,'A0AK'))
  a.x=100;assert(cast(a,'A0AK'));b.x=100;assert(!cast(b,'A0AK'))
  assert.equal(summons.length,1);assert.equal(summons[0].n,75)
  assert.deepEqual(summons[0].o,{kind:'foot',range:105,interval:1.75})
  kit.killed(null,body,ctx);step(60);assert(!cast(b,'A0AK'))
}
{
  const {heroes:[h,a],cast,enemies:[e],ctx,step}=battle('Ewrd','Ucrl')
  assert(cast(h,'ANsi'));assert.equal(e.silencedUntil,16)
  assert(kit.hurt(h,ctx,e,100)>0)
  assert(cast(a,'ACbn'));assert(!kit.attack(a,ctx,e))
  step(10);assert(kit.attack(a,ctx,e))
}
console.log('OK · Повторы, запреты, паузы, ауры, цели, лечение, сигналы и поднятие павших')

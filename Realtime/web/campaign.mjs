import {createEncounters} from './encounters.mjs'
import {createDirector} from './director.mjs'
import {createRegions,createActivations} from './regions.mjs'
import {createRescue,createPatrol} from './rescue.mjs'
import {createCommander} from './commander.mjs'
import {placement,createLoot} from './placements.mjs'
import {createOrders} from './orders.mjs'
import {createDraft} from './draft.mjs'
import {createVision,canSee} from './vision.mjs'
import {createChampions} from './champions.mjs'
import {createGoods} from './goods.mjs'
import {createTactics} from './tactics.mjs'
import {createCombat} from './combat.mjs'
import {createRewards} from './rewards.mjs'
import {createFortifications} from './fortifications.mjs'
import {canAttack,chooseTarget,preferTarget} from './targeting.mjs'
import {createProjectiles} from './projectiles.mjs'

const clamp=(v,a,b)=>Math.max(a,Math.min(v,b))
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)
const pair=([x,y])=>({x,y})
const around=(p,i,n,r)=>({x:p.x+r*Math.cos(i*2*Math.PI/n),y:p.y+r*Math.sin(i*2*Math.PI/n)})
const alive=e=>e.hp>0
const beside=(a,b,r)=>dist(a,b)<=r
const nearest=(all,p,r,allowed=alive)=>{
 let best=null
 for(const u of all)if(allowed(u)){
  const d=dist(u,p)
  if(d<=r){r=d;best=u}
 }
 return best
}

import {navigation} from './navigation.mjs'
export {navigation}

export function createCampaign(map,roster,goods,players,mode=Object.keys(map.director.modes)[0],options={}){
 if(!Array.isArray(players)||players.length<1||players.length>map.maxPlayers||new Set(players.map(p=>p.id)).size!==players.length||
   players.some(p=>typeof p.id!=='string'||!p.id||p.id.length>96||typeof p.name!=='string'||!roster.selectable.includes(p.kind)))throw TypeError('Неверный состав отряда')
 const triggers=createActivations(map.activations)
 const director=createDirector(map.director),champ=createChampions(roster,triggers?.enabled),items=createGoods(goods)
 const schedule=director.createState({mode,slots:players.length})
 const cfg=map.difficulty,reg=n=>pair(map.regions[n]),fixed=n=>pair(map.fixed[n].at)
 let D=map.director.modes[mode].D
 const initialD=D,combat=createCombat(map.combat,cfg.maxLevel)
 const base={...fixed(map.core),hp:map.fixed[map.core].hp,maxHp:map.fixed[map.core].hp,attack:0,shield:0}
 if(combat){
  base.kind=map.fixed[map.core].kind
  const building=map.types[base.kind]
  const levels=Object.values(map.fixed[map.core].armorLevels??{}).reduce((sum,n)=>sum+n,0)
  base.armor=building.armor+levels*(building.armorPerLevel??0)
  base.mana=base.maxMana=building.mana??0
 }
 const s={time:0,mode,phase:'fight',stage:'defense',heroes:[],enemies:[],core:base,summons:[],drops:[],open:[],completed:[],fx:[],notes:[],seq:0,wave:0,tier:1,deadline:0,targets:[],event:null,shops:[],lanes:players.length,defense:false,roomWins:[]}
 const nav=navigation(map,s.open)
 const orders=createOrders(map,s,{schedule,reg,spawn,command,stats:roster.rules})
 const loot=createLoot(map,drop)
 let serial=0,order=0,transition=0
 const fx=(key,x,y,tx=x,ty=y)=>{s.fx.push({seq:++s.seq,key,x,y,tx,ty,at:s.time});if(s.fx.length>34)s.fx.shift()}
 const note=(text,key='ready',pos=base)=>{
  s.notes.unshift({seq:++s.seq,text,at:s.time})
  if(s.notes.length>5)s.notes.pop()
  fx(key,pos.x,pos.y)
 }
 function stage(key,wait=0){
  s.stage=key;s.deadline=wait?s.time+wait:0
  note(map.objective[key],key==='lost'?'defeat':key==='won'?'victory':'clear')
  if(['won','lost'].includes(key))s.phase=key
 }
 const unlock=ids=>{for(const id of ids)if(!s.open.includes(id))s.open.push(id)}
 const home=h=>place(h,reg(s.stage==='firstBoss'?2:['final','duel','results'].includes(s.stage)?12:s.completed.includes(2)?38:map.spawn))
 function place(h,p){
  h.path=[];h.dx=h.dy=0;h.focus=0;h.x=p.x;h.y=p.y;h.moving=false
 }
 function heal(h){
  h.hp=h.maxHp;h.mana=h.maxMana;h.respawn=0
  for(const a of h.skills)if(!a.passive)a.cd=0
 }
 function group(p,r=300){
  s.heroes.forEach((h,i)=>{
   if(h.departed||s.draft&&!s.draft.picks[i].kind)return
   place(h,around(p,i,s.heroes.length,r));heal(h);h.arena=null;h.room=0
  })
 }
 function level(h){
  if(h.level>=cfg.maxLevel)return
  champ.level(h);if(h.reserve&&h.reserve.level<h.level)champ.level(h.reserve);fx('level',h.x,h.y)
 }
 function summon(h,x,y,duration,damage,options={}){
  if(s.summons.length>=96)s.summons.splice(s.summons.findIndex(a=>!a.defender),1)
  s.summons.push({id:++serial,owner:h.id,room:h.room||0,x,y,damage,attack:0,until:s.time+duration,
   kind:options.kind,hp:options.hp,maxHp:options.hp,armor:options.armor,
   range:options.range||440,interval:options.interval||1.1,stationary:!!options.stationary,
   splash:options.splash||0,splashRate:options.splashRate??1,targets:options.targets||1,slow:options.slow||0})
 }
 const tactics=createTactics(map,s,{spawn,hurt,fx,random:options.random,effect:(e,id)=>champ.effect?.(ctx,e,id)})
 const seen=e=>canSee(s,e)
 const ctx={get heroes(){return schedule.humans===s.heroes.length?s.heroes:s.heroes.filter(h=>!h.departed)},get enemies(){return s.vision?s.enemies.filter(seen):s.enemies},get summons(){return s.summons},core:base,pass:nav.pass,get time(){return s.time},hit,fx,summon,level,stats:champ.stats,home}
 ctx.combat=combat
 ctx.random=options.random
 const rewards=createRewards(map,s,{items,ctx,combat,level,random:options.random})
 const projectiles=combat?.projectiles?createProjectiles(s):null
 const locks=new WeakMap()
 // Keep the hit callback on the host. A dead attacker does not recall a
 // projectile, but an arena transition must never carry it to another room.
 function fire(from,to,key,impact){
  const missile=projectiles&&combat.profile(from).missile
  if(!missile){impact();return}
  const room=from.room||0
  fx(key,from.x,from.y)
  projectiles.launch({from,to,key,...missile,homing:true,
   valid:u=>s.phase==='fight'&&alive(u)&&!u.dead&&!u.benched&&!u.departed&&!(u.wait>s.time)&&
    (u.room||0)===room&&(u===base||u.defender||s.heroes.includes(u)||s.enemies.includes(u)),
   impact(x,y){fx('hit',x,y);impact()}})
 }
 if(projectiles)ctx.fire=fire
 const forts=createFortifications(map,s,{combat,fx,projectiles,random:options.random,hit:(tower,e,amount)=>{
  const mods=champ.debuffs(e,ctx)
  hit(tower,e,amount*(1+(mods.expose??0)),true,'attack',mods.shred??0,tower)
 }})
 if(forts)for(const t of s.towers)t.defender=true
 const patrolAI=createPatrol(map.patrol,s,{reg,champ,ctx,roster,move,hurt,goods,tactics:map.tactics,spawn,items,place,heal})
 const rescue=createRescue(map.rescue,s,{reg,champ,ctx,roster,schedule,note,move,goods,tactics:map.tactics})
 const commander=createCommander(map,s,{goods,stats:roster.rules,hurt,fx,difficulty:()=>D})
 s.tags=[];s.support=[]
 ctx.textTag=(u,value,fade,life)=>{
  if(s.tags.length>=12)s.tags.shift()
  s.tags.push({x:u.x,y:u.y,value,fade,life,at:s.time})
 }
 function make(index,kind,opts={}){
  const p=players[index]
  const h={id:p.id,name:p.name.slice(0,32),kind,level:1,kills:0,raids:0,score:0,attack:0,respawn:0,xp:0,next:cfg.startingXp,auto:false,facing:1,spent:[],index}
  if(combat)h.next=combat.cost(1)
  place(h,opts.practice?pair(map.practice.at):around(pair(map.start),index,players.length,120))
  if(!opts.placeholder)triggers?.enter(h)
  items.init(h,{difficulty:D,...opts});champ.init(h)
  return h
 }
 function remove(h){
  if(h.arena!=null)leave(h)
  s.summons=s.summons.filter(a=>a.owner!==h.id)
  items.removeOwner(h.id)
  h.benched=true;h.hp=0;h.room=-1
  h.bag=h.bag.map(()=>null);h.goodsState.auras=[]
  place(h,pair(map.start))
 }
 const picking=!!(roster.draft&&options.draft)
 for(const [i,p] of players.entries()){
  const h=make(i,p.kind,{reserve:picking,placeholder:picking})
  if(picking){h.benched=true;h.hp=0}
  s.heroes.push(h)
 }
 const draft=picking?createDraft(s,roster,goods,{make,remove,random:options.random}):null
 const sight=createVision(map,s,items)
 function drop(item,p,expires=null){
  if(!item)return
  if(s.drops.length>=75)s.drops.shift()
  s.drops.push({id:++serial,x:p.x,y:p.y,item,expires})
 }
 for(const v of goods.ground)drop(v.id,v)
 const encounters=createEncounters(map,s,{D,reg,place,spawn,landmark,signal,stage,unlock,fx,
  refresh:h=>items.refresh(h,ctx),init:tactics.init,stats:roster.rules})
 function spawn(kind,p,attrs={}){
  const t=map.types[kind]??{hp:900,damage:45,level:1,move:300,range:180,interval:1.6,gold:100,armor:0}
  const hp=Math.max(1,Math.round((attrs.hp||t.hp)*(attrs.mult||1)+(attrs.extraHp||0)))
  const hard=attrs.boss||attrs.structure
  const e={id:++serial,x:p.x,y:p.y,kind,level:t.level||1,maxHp:hp,
   move:clamp(t.move,170,490),armor:Math.min(t.armor,cfg.armorCap),attack:.7,interval:clamp(t.interval,.65,2.1),
   damage:Math.min(t.damage,cfg.damageCap+t.damage*cfg.damageScale)*(1+(D-1)*.18),
   range:clamp(t.range,130,980),regen:Math.min(t.regen||0,hp*.001),gold:t.gold??100,
   stun:0,slow:0,pulse:hard?6:0,room:0,mana:t.mana||0,...attrs,hp}
  if(encounters)e.owner??=map.encounters.faction
  e.damage+=(attrs.extraDamage||0)*cfg.damageScale
  if(combat){
   const type=combat.profile(e)
   e.mechanical=type.mechanical;e.hero=type.hero
   if(combat.guard&&!e.structure&&(e.regional||e.owner===map.dropsFromNeutral))e.postOrigin={x:e.x,y:e.y}
   e.move=clamp(attrs.move??t.move,combat.minMove,combat.maxMove)
   if(combat.nativeStats){
    e.armor=attrs.armor??(t.armor+(orders?.armorBonus?.(kind,e.owner)??0))
    e.range=attrs.range??t.range
    e.interval=attrs.interval??t.interval
    e.regen=attrs.regen??t.regen??0
   }
   if(combat.nativeWeapons){
    combat.arm(e,t,attrs,roster.rules.attackPerPoint)
    if(attrs.pulse==null)e.pulse=null
   }else if(attrs.damage==null&&(e.damage>0||type.hero))e.damage+=type.dice*(type.sides+1)/2
  }
  tactics.init(e)
  s.enemies.push(e)
  return e
 }
 function landmark(n,opts={}){
  const u=map.fixed[n]
  const structure=map.towerKinds.includes(u.kind)||u.kind===map.source||map.posts.includes(n)
  const profile=placement(map,n,initialD,roster.rules)
  return spawn(u.kind,fixed(n),{hp:u.hp,slot:n,structure,boss:!structure,anchored:true,...profile,...opts})
 }
 function openLane(l){
  for(const id of [...l.towers,l.source]){
   const n=Number(id.slice(1))
   landmark(n,combat?.nativeWeapons?{link:id}:{link:id,range:map.difficulty.attackDistance,damage:id===l.source?0:250})
  }
 }
 for(const lane of map.director.lanes.slice(0,players.length))openLane(lane)
 const visit=createRegions(map.regional,s,{spawn,note,fx})
 function signal(key,payload={},actor){
  for(const event of director.signal(schedule,key,payload))dispatch(event,actor)
 }
 function count(kind,n,p,props={},radius=175){
  for(let i=0;i<n;i++)spawn(kind,around(p,i,n,radius),props)
 }
 function hit(h,e,damage,fromBase=false,channel='attack',shred=0,source=h){
  if(!fromBase&&h&&(h.room||0)!==e.room)return
  if(!h||h.departed||!alive(e)||!Number.isFinite(damage)||damage<=0||(e.immortal&&!e.special)||e.wait>s.time)return
  if(e.ward>s.time||(!combat||channel==='attack')&&e.evade&&Math.random()<e.evade)return
  if(!fromBase&&h.weakUntil>s.time)damage*=1-h.weakRate
  damage*=1-(e.resist||0)
  let armor=e.armor+(e.plated>s.time?e.plate:0)+(e.protection>s.time?e.guard:0)+(e.bannerUntil>s.time?e.bannerArmor:0)
  if(e.final&&!encounters)armor+=s.enemies.filter(v=>v.post&&alive(v)).length*5
  const factor=combat?.multiplier(fromBase&&!h.defender?base:source,e,channel,armor-shred)??(armor>=0?1/(1+.06*armor):2-.94**-armor)
  if(!factor||damage<=0)return
  const amount=Math.max(1,Math.round(damage*factor))
  const reflected=!fromBase&&e.spikes>s.time?Math.min(e.hp,amount)*e.returnRate:0
  e.hp=Math.max(e.immortal?1:0,e.hp-amount)
  e.flash=s.time
  if(e.postOrigin)e.lastHit=s.time
  if(e.final)encounters?.tint(e)
  if(!e.hp&&e.rebirth&&!(e.recharging>s.time)){
   e.recharging=s.time+e.rebirth.recharge;e.wait=s.time+e.rebirth.delay
   e.hp=e.maxHp;fx('respawn',e.x,e.y)
  }else if(!e.hp&&e.lives?.count){
   e.lives.count--;e.wait=s.time+e.lives.delay;e.hp=e.maxHp
   fx('fallen',e.x,e.y)
  }else if(!e.hp)death(h,e)
  if(reflected>0&&h.hp>0)hurt(h,null,reflected)
 }
 function death(h,e){
  if(e.dead)return
  e.dead=true
  const rules=map.encounters
  fx(e.structure?'shatter':'death',e.x,e.y)
  champ.killed(h.defender?null:h,e,ctx)
  const {counted,raid}=rewards.grant(h,e)
  if(e.link){
   signal('destroy',{id:e.link})
   s.lanes=schedule.lanes.filter(l=>l.open).length
  }
  if(e.north)signal(e.slot===map.north[0]?'westDestroyed':'eastDestroyed')
  if(encounters)encounters.death(h,e)
  else{
   if(e.slot===map.keep){h.score+=250;transition=s.time+3}
   const g=map.guards.indexOf(e.slot)
   if(g>=0){
    unlock([map.gateOrder[g]])
    if(g+1<map.guards.length){landmark(map.guards[g+1]);stage('guardian'+(g+2))}
    else{signal('sideCleared');stage('northEntry')}
   }
   if(e.slot===map.hall){
    h.score+=250;stage('scene',8);group(reg(38));s.sceneHero=h.id
   }
   if(e.post&&!s.enemies.some(a=>a.post&&alive(a)))for(const a of s.enemies)if(a.aura)a.hp=0
   if(e.final){h.score+=1000;signal('finalBossDead');s.completed.push(3);stage('results',map.ending.delay+map.ending.countdown)}
  }
  if(e.placement)loot(e)
  else if(e.loot)drop(e.loot,e)
  if(e.arena!=null&&!s.enemies.some(a=>alive(a)&&a.arena===e.arena)){
   const r=map.arenas[e.arena]
   if(r.bonus){
    for(const k of ['str','agi','int'])h.goodsState.permanent[k]+=r.bonus
    items.refresh(h,ctx)
   }
   if(r.item&&!e.placement)drop(r.item,e)
   if(r.unit)s.roomWins.push(e.arena)
   note(r.name+' · испытание пройдено','victory',h)
  }
  if(e.duel&&!s.enemies.some(a=>a.duel&&alive(a))){
   const id=s.event?.objective
   if(id){s.completed.push(id);note('Дополнительная цель выполнена','victory',h)}
  }
  if(!h.defender&&!s.event&&h.arena==null&&(rules||!s.completed.includes(1))&&s.stage!=='scene'&&s.stage!=='results')for(const q of map.duels){
   const threshold=rules?(q.field==='raids'?raid:counted)&&h[q.field]===q.count:h[q.field]>=q.count
   if(threshold&&!s.completed.includes(map.duels.indexOf(q)+4))signal(q.signal,{},h)
   if(s.event)break
  }
 }


 function startEvent(kind,seconds,who,objective){
  s.event={kind,end:s.time+seconds,who:who?.id,objective}
  for(const h of ctx.heroes)if(!who||h===who){
   if(s.draft&&!s.draft.picks[h.index].kind)continue
   h.saved={x:h.x,y:h.y,room:h.room||0};h.benched=false;champ.reset(h,ctx);heal(h)
   h.room=kind==='trial'?15+h.index:31
   place(h,around(reg(h.room),h.index,s.heroes.length,kind==='trial'?160:400))
  }
 }
 function restore(reward){
  for(const a of s.support)champ.clearBodies?.(ctx,a.room)
  s.support=[]
  const rooms=new Set(s.heroes.filter(h=>h.saved).map(h=>h.room))
  s.summons=s.summons.filter(u=>!rooms.has(u.room))
  s.enemies=s.enemies.filter(e=>!e.special)
  for(const h of s.heroes)if(h.saved){
   delete h.returnAt
   if(s.event?.kind==='survival'&&!h.benched)items.reward(h,ctx,reward??goods.income.eventSurvivor,0)
   if(s.event?.kind==='trial')h.lumber=0
   place(h,h.saved);h.room=h.saved.room;delete h.saved;h.benched=false;champ.reset(h,ctx);heal(h)
  }
  s.event=null
 }
 function train(h){
  const ev=s.event
  const k=ev.units[h.training%ev.units.length]
  h.training++
  count(k,ev.count,reg(h.room),{train:true,special:true,room:h.room,target:h.id},360)
 }
 function supplies(){
  const conf=map.training.support
  if(!conf||s.time<s.event.nextSupply)return
  s.event.nextSupply+=conf.period
  s.support=[]
  for(const h of s.heroes){
   const rule=conf.types[h.kind]
   if(!rule||!h.saved||h.benched)continue
   const u=map.types[rule.kind]||{}
   champ.clearBodies?.(ctx,h.room)
   for(let j=1;j<=rule.count;j++){
    const body={...around(reg(h.room),j,rule.count,conf.range),kind:rule.kind,room:h.room,
     trainingBody:true,corpse:rule.corpse,range:u.range,damage:u.damage,interval:u.interval}
    s.support.push(body)
    if(rule.corpse)champ.killed(null,body,ctx)
   }
  }
 }
 function dispatch(v,actor){
  const at=v.region?reg(v.region):base
  const props={owner:v.owner,target:v.target}
  switch(v.type){
   case 'wave':
    if(s.lastWave!==v.at){s.wave++;s.lastWave=v.at;fx('wave',at.x,at.y)}
    v.kinds.forEach((k,i)=>count(k,v.countEach,at,{...props,mult:combat?.nativeStats?1:1+(v.tier-1)*.15},110+90*i))
    orders?.event(v)
    break
   case 'rally':orders?.event(v);break
   case 'empower':commander?.empower(v);break
   case 'markTargets':commander?.capture();break
   case 'tier':s.tier=v.tier;note('Войска противника · ранг '+v.tier,'warn');break
   case 'warning':
    if(map.regional?.warningItem)for(const h of s.heroes)
     if(alive(h)&&!h.benched&&!h.room)items.pickup(h,ctx,map.regional.warningItem)
    note('Через 5 секунд вторжение','danger');break
   case 'raid':note('Вторжение '+v.number,'boss');count(v.kind,v.count,at,props);break
   case 'north':
    count(v.kind,v.count,at,{...props,...orders?.north?.(v)})
    break
   case 'reinforcement':
    count(v.kind,v.count,at,props)
    if(combat?.nativeStats)orders?.event(v)
    break
   case 'retaliation':{
    const p=fixed(Number(v.from.slice(1)))
    count(v.kind,v.count,p,props);if(v.drop)drop(v.drop,p)
    break
   }
   case 'elite':
    if(orders)orders.event(v)
    else spawn(v.kind,at,{...props,boss:true,mult:1+v.attributes/200,level:v.level||1})
    break
   case 'air':case 'corridor':
    if(v.type==='corridor'&&encounters)Object.assign(props,encounters.corridor(v.kind))
    for(const n of v.regions)count(v.kind,v.countEach,reg(n),props)
    if(combat?.nativeStats&&v.type==='air'){
     if(map.regional?.warningItem)for(const h of ctx.heroes)
      if(alive(h)&&!h.benched&&(!orders||orders.eligible(h)))items.pickup(h,ctx,map.regional.warningItem)
     orders?.event(v)
    }
    break
   case 'cast':case 'ambush':{
    if(v.type==='cast'&&commander){commander.cast(v);break}
    const ambush=combat?.nativeStats&&v.type==='ambush'
    const list=s.heroes.filter(h=>alive(h)&&(!ambush||!h.benched&&!h.departed&&(!orders||orders.eligible(h))))
    if(!list.length)break
    const h=list[ambush?Math.floor((options.random??Math.random)()*list.length):order++%list.length]
    if(v.type==='cast'){fx('bolt',h.x,h.y-520,h.x,h.y);hurt(h,{x:h.x,y:h.y-500,hp:1},h.maxHp*.12)}
    else count(v.kind,v.count,h,{...props,target:h.id},350)
    break
   }
   case 'gates':
    unlock(v.open)
    if(s.stage==='defense')stage('crossing')
    else if(s.stage==='westTrial'&&encounters)encounters.guards()
    else if(s.stage==='westTrial'){stage('guardian1');landmark(map.guards[0])}
    else if(s.stage==='northTrial')stage('hall')
    break
   case 'vulnerable':
    stage('towers')
    for(const n of map.north)landmark(n,combat?.nativeStats?{north:true}:{north:true,range:845})
    break
   case 'finalWarning':
    if(roster.spellRules?.friendly.siegeDelay!=null)s.lockAt=s.time+roster.spellRules.friendly.siegeDelay
    stage('countdown',v.after);base.shield=v.after;break
   case 'cinematic':
    stage('siege',v.seconds);s.summons=[]
    for(const h of ctx.heroes)champ.reset(h,ctx)
    group(reg(map.spawn))
    base.hp=base.maxHp
    s.frozen=s.time+v.seconds
    break
   case 'formation':
    base.garrison=true
    for(const side of v.bySide){
     const angle=side.degreesStart+side.degreesStep*(side.rays-1)/2
     for(let i=0;i<side.rays;i++)v.radii.forEach((r,j)=>{
      spawn(side.byRadius[j],around(base,side.degreesStart+side.degreesStep*i,360,r),props)
     })
     for(let i=0;i<v.grid[0];i++)for(let j=0;j<v.grid[1];j++)
      spawn(side.gridUnit,around(base,angle+(j-2)*5,360,1450+i*v.spacing),props)
    }
    for(const a of v.extra.angles)spawn(v.extra.unit,around(base,a,360,v.extra.radius),props)
    break
   case 'entry':
    if(s.stage==='siege')stage('entry')
    break
   case 'commanders':
    v.ids.forEach((n,j)=>{
     const u=commander?.deployment?.(n,schedule.humans,reg,initialD)
     spawn(map.fixed[n].kind,u?.position??around(base,j,4,2100),{...(u?.profile??placement(map,n,initialD,roster.rules)),boss:true,owner:v.owner,target:v.target})
    })
    break
   case 'boss':
    commander?.enter()
    if(encounters){encounters.enter(v);break}
    s.completed.push(1);stage('firstBoss');group(reg(2),500)
    landmark(v.id,{mult:1+v.attributes/10000})
    break
   case 'survivalSpawn':patrolAI?.spawn(v);break
   case 'survivalEntry':
    startEvent('survival',v.seconds);patrolAI?.position();break
   case 'survivalFreeze':
    if(patrolAI)s.frozen=Math.max(s.frozen||0,s.time+v.seconds)
    break
   case 'survivalIntro':case 'trialIntro':
    if(v.type==='survivalIntro')patrolAI?.intro(v)
    note(v.type==='survivalIntro'?'Испытание выживания':'Индивидуальные испытания','warn');break
   case 'survival':{
    if(s.event?.kind!=='survival')startEvent('survival',v.seconds)
    if(patrolAI){patrolAI.start(v,map.survival);break}
    const data=map.patrol?.profile,n=data?.stats
    const stone=data?.inventory.map(id=>goods.items[id]).find(v=>v.action?.type==='rebirth')
    const profile=data?{str:n,agi:n,int:n,extraHp:n*roster.rules.hpPerStr,extraDamage:n*roster.rules.attackPerPoint,
     mana:n*roster.rules.manaPerInt,ranks:data.ranks,skills:Object.keys(data.ranks),inventory:data.inventory.slice(),
     lives:stone&&{count:stone.charges,delay:stone.action.seconds}}:{immortal:true,damage:280}
    spawn(map.survival,reg(31),{...profile,boss:true,special:true,room:31,wait:s.time+v.unlockAfter,
     level:map.patrol?.heroLevel??map.types[map.survival].level,
     patrol:map.patrol&&{start:s.time+(map.patrol.firstOrderDelay??v.unlockAfter),index:0}})
    break
   }
   case 'trial':
    startEvent('trial',v.seconds)
    Object.assign(s.event,{count:v.count,units:v.units,nextSupply:s.time+(map.training.support?.period??10)})
    for(const h of s.heroes)if(h.saved){h.training=0;train(h)}
    break
   case 'duel':
    if(!actor)break
    startEvent('duel',v.limit+v.intro,actor,v.enemies.length===1?4:5)
    v.enemies.forEach((n,i)=>spawn(map.fixed[n].kind,around(reg(v.region),i,v.enemies.length,210),
     {...placement(map,n,initialD,roster.rules),placement:map.dropsFromNeutral?n:undefined,boss:true,duel:true,room:v.region,special:true,loot:map.drops[n],wait:s.time+v.intro}))
    break
   case 'duelEnd':case 'trialEnd':case 'survivalEnd':
    restore(v.reward);note('Возвращение в крепость','portal');break
  }
 }
 function toRoom(h,id){
  const a=map.arenas[id]
  if(!a||h.arena!=null||s.event||!beside(h,reg(map.arenaEntry),500)||h.spent.includes(id)||s.roomWins.includes(id))return false
  if(s.heroes.filter(u=>u.arena===id).length>=(a.copies?1:2))return false
  h.arena=id;h.room=a.region
  if(a.copies)h.spent.push(id)
  place(h,around(reg(a.region),3,4,330))
  const opts={room:a.region,arena:id,wait:s.time+map.intro,boss:true}
  if(a.copies){
   for(let i=0;i<a.copies;i++){
    let u=a.copies===1?h:s.heroes[i]
    if(!u||u.departed){
     u={kind:a.pool[Math.floor(Math.random()*a.pool.length)],level:h.level}
     champ.init(u)
    }
    spawn(u.kind,around(reg(a.region),i,a.copies,300),{...opts,level:u.level,hp:u.maxHp*a.factor,damage:u.damage*a.factor,range:u.range})
   }
  }else if(!s.enemies.some(e=>alive(e)&&e.arena===id))spawn(map.fixed[a.unit].kind,reg(a.region),
   {...placement(map,a.unit,initialD,roster.rules),placement:map.dropsFromNeutral?a.unit:undefined,...opts})
  fx('portal',h.x,h.y);return true
 }
 function leave(h){
  if(h.arena!=null){
   const id=h.arena
   if(map.arenas[id].copies)s.enemies=s.enemies.filter(e=>e.arena!==id)
   h.arena=null;h.room=0;home(h);return true
  }
  if(h.saved&&s.event?.kind==='duel'){signal('duelEnd');return true}
  return false
 }
 function taskTargets(){
  if(map.route[s.stage])return map.route[s.stage].map(n=>reg(n))
  if(['countdown','siege','results'].includes(s.stage))return [base]
  return s.enemies.filter(e=>alive(e)&&(e.link&&e.kind===map.source||e.north||e.slot===map.keep||map.guards.includes(e.slot)||e.slot===map.hall||e.final))
   .map(e=>seen(e)?{x:e.x,y:e.y}:e.final?reg(map.last.region):fixed(e.slot))
 }
 function missions(){
  encounters?.tick()
  if(!encounters&&s.completed.includes(1)&&!s.event)for(const h of s.heroes){
   if(alive(h)&&!h.room&&map.route.entry.some(n=>beside(h,reg(n),360))){
    home(h);fx('portal',h.x,h.y)
   }
  }
  const reach=!s.event&&map.route[s.stage]?.some(n=>s.heroes.some(h=>alive(h)&&!h.room&&(encounters?encounters.inside(h,n):beside(h,reg(n),360))))
  if(reach){
   if(s.stage==='crossing')signal('enterNorth')
   else if(s.stage==='entry')signal('enterKeep')
   else if(s.stage==='westEntry'||s.stage==='northEntry'){
    const west=s.stage==='westEntry'
    if(encounters)encounters.passage(west?'westTrial':'northTrial')
    else{signal(west?'passA':'passB');group(reg(38));stage(west?'westTrial':'northTrial',44)}
   }else if(s.stage==='hall'){
    if(encounters)encounters.challenge()
    else{stage('duel');landmark(map.hall,{jump:30,mult:1+(3000+250*D*schedule.humans)/10000})}
   }
  }
  if(s.stage==='firstBoss'&&transition&&s.time>=transition&&!s.enemies.some(e=>e.owner===9&&alive(e)&&beside(e,reg(2),1800))){
   signal('keepCleared');unlock([10]);s.completed.push(2);stage('westEntry')
  }
  if(!encounters&&s.stage==='scene'&&s.time>=s.deadline){
   stage('final')
   const a=map.last,p=reg(a.region)
   group(p,450)
   for(const n of map.posts)landmark(n,{post:true,damage:0})
   spawn(a.kind,p,{boss:true,final:true,anchored:true,mult:1+(4500+250*D*schedule.humans)/10000})
   spawn(a.aura,p,{aura:true,immortal:true,anchored:true,damage:0})
   count(a.summons,a.count,p,{owner:9,anchored:true},800)
  }
  if(!encounters&&s.stage==='results'&&s.time>=s.deadline)stage('won')

  if(s.event?.kind==='trial'&&s.time<s.event.end){
   supplies()
   for(const h of s.heroes)if(h.saved&&!h.benched&&s.enemies.filter(e=>alive(e)&&e.room===h.room).length<=1)train(h)
  }
  if(s.event?.kind==='survival'&&s.heroes.every(h=>h.benched))signal('noSurvivors')
  s.targets=taskTargets()
 }


 function hurt(h,e,amount,channel='spell'){
  if(!alive(h)||h.invulnerable>0||h.benched)return
  champ.hurt(h,ctx,e,amount*(h.exposed>s.time?1+h.vulnerability:1),channel)
  if(h.hp>0)return
  h.hp=0;h.moving=false;fx('fallen',h.x,h.y)
  if(h.defender)return
  if(h.saved){
   h.benched=true
   if(s.event?.kind==='duel')signal('duelEnd')
   else {heal(h);place(h,reg(map.spawn));items.pickup(h,ctx,goods.revive.item)}
   return
  }
  leave(h)
  const revive=h.reviveIn>0?{seconds:h.reviveIn,home:false}:items.death(h,ctx)
  h.reviveIn=0;h.respawn=revive.seconds;h.toBase=revive.home
 }
 function move(u,p,d){
  const r=dist(u,p)
  if(r<.01)return true
  const t=Math.min(1,d/r)
  u.x+=(p.x-u.x)*t;u.y+=(p.y-u.y)*t
  return t===1
 }
 function inArena(p){
  const [x0,y0,x1,y1]=map.patrol.bounds
  return p.x>=x0&&p.x<=x1&&p.y>=y0&&p.y<=y1
 }
 function moveHero(h,dt){
  if(h.returnAt&&s.time+1e-8>=h.returnAt){
   delete h.returnAt;place(h,reg(h.room));fx('portal',h.x,h.y);return
  }
  const a={x:h.x,y:h.y},speed=h.move*dt*(h.rooted>s.time?0:h.chilled>s.time?1-(combat?.frostMove??.28):1)
  if(h.dx||h.dy){
   const x=h.x+h.dx*speed,y=h.y+h.dy*speed
   if(nav.pass(x,h.y))h.x=x
   if(nav.pass(h.x,y))h.y=y
  }else if(h.path.length&&move(h,h.path[0],speed))h.path.shift()
  if(h.room&&(s.event?.kind==='survival'&&map.patrol?.bounds?!inArena(h):!beside(h,reg(h.room),h.room===31?730:830))){h.x=a.x;h.y=a.y;h.path=[]}
  if(!h.saved&&h.arena!=null&&beside(h,reg(map.arenas[h.arena].exit),128))leave(h)
  h.moving=dist(h,a)>.01
  if(h.x!==a.x)h.facing=Math.sign(h.x-a.x)
 }
 function patrol(e,dt){
  const a=e.patrol,config=map.patrol,origin=reg(e.room)
  const [offset,x,y]=config.route[a.index]
  if(s.time>=a.start+offset){
   if(x==='enrage'){e.power=config.empowered;fx('warn',e.x,e.y)}
   else if(x==='random'&&config.bounds){
    const [x0,y0,x1,y1]=config.bounds
    a.to={x:x0+Math.random()*(x1-x0),y:y0+Math.random()*(y1-y0)}
   }
   else if(x==='random')a.to=around(origin,Math.random(),1,config.radius*Math.sqrt(Math.random()))
   else {a.to={x:origin.x+x,y:origin.y+y};e.power=1}
   if(++a.index===config.route.length){a.start+=config.period;a.index=0}
  }
  if(a.to&&move(e,a.to,e.move*dt))a.to=null
  return !!a.to
 }
 function enemy(e,dt){
  if(!alive(e)||e.wait>s.time)return
  if(e.expires<=s.time||e.master&&!s.enemies.some(u=>u.id===e.master&&alive(u))){e.hp=0;return}
  if(e.pausedUntil>s.time){e.stun=Math.max(0,e.stun-dt);return}
  if(e.patrol&&patrolAI){patrolAI.tick(e,dt);return}
  tactics.field(e)
  if(e.immortal&&!e.special||e.structure&&!e.damage)return
  if(e.swift>s.time)dt*=1+e.haste
  if(e.stun>0){e.stun-=dt;return}
  e.hp=Math.min(e.maxHp,e.hp+e.regen*dt)
  if(e.taunt>0)e.taunt-=dt
  if(e.slow>0){e.slow-=dt;dt*=.48}
  const pace=champ.pace(e,ctx)
  if(combat?.returnToPost(e,s.time)){
   move(e,e.postOrigin,e.move*dt*pace.move)
   return
  }
  if(e.patrol&&patrol(e,dt*pace.move))return
  const can=h=>alive(h)&&!h.benched&&!h.invisible&&!h.concealed&&(h.room||0)===e.room
  const forced=e.taunt>0?s.heroes.find(h=>h.id===e.tauntBy&&can(h)):null
  let h=forced
  const reach=combat?.profile(e).acquire
  const radius=reach!=null?Math.max(reach,e.range):e.boss||e.room?1900:Math.max(630,e.range)
  const lock=locks.get(e)
  h??=combat?.targeting&&e.damage?chooseTarget(map,e,s.heroes,{lock,time:s.time,valid:a=>beside(a,e,radius)}):nearest(s.heroes,e,radius,can)
  h=rescue?.target(e,h)??h
  if((h||e.supportCast)&&!h?.spellImmune&&!(e.silencedUntil>s.time)&&tactics.cast(e,h))return
  if(e.jump!=null&&(e.jump-=dt)<=0&&h){
   e.jump=30;fx('warn',h.x,h.y);e.land={x:h.x,y:h.y,at:s.time+1}
  }
  if(e.land&&s.time>=e.land.at){e.x=e.land.x;e.y=e.land.y;e.land=null;fx('quake',e.x,e.y)}
  if(e.boss&&h&&e.pulse!==null){
   const old=e.pulse;e.pulse-=dt
   if(old>1&&e.pulse<=1)fx('warn',e.x,e.y)
   if(e.pulse<=0){
    fx('quake',e.x,e.y);e.pulse=7
    for(const a of s.heroes)if(can(a)&&beside(e,a,535))hurt(a,e,e.damage*1.35*(e.power||1))
   }
  }
  let tower=null
  if(!forced&&forts&&(!h||combat?.targeting)){
   const candidate=forts.target(e,lock)
   if(candidate&&(!h||preferTarget(map,e,candidate,h,s.time,lock))){tower=candidate;h=null}
  }
  if(combat?.targeting)locks.set(e,h||tower)
  const p=h||tower||(!e.room&&!e.anchored?(typeof e.target==='string'?s.heroes.find(a=>a.id===e.target&&can(a)):null)??(e.target===38?reg(38):base):null)
  if(!p)return
  e.attack=Math.max(0,e.attack-dt*pace.attack)
  if(!beside(e,p,e.range+(p===base?170:tower?tower.radius:0))){
   if(!e.structure&&(!e.anchored||h))move(e,p,(e.marchUntil>s.time?e.marchSpeed:e.move)*dt*pace.move)
   return
  }
  if(e.disarmedUntil>s.time||e.attack>0||!e.damage||(!h&&!tower&&p!==base))return
  if(combat?.targeting&&!canAttack(map,e,p))return
  e.attack=e.interval
  const cue=e.boss?'heavy':'enemy'
  if(!projectiles||!combat.profile(e).missile)fx(cue,e.x,e.y,p.x,p.y)
  const raw=combat?.strike(e,options.random)??e.damage
  fire(e,p,cue,()=>resolveEnemyHit(e,h,tower,raw))
 }
 function resolveEnemyHit(e,h,tower,raw){
  if(h){tactics.strike(e,h,raw*(e.power||1));return}
  const amount=combat?.nativeWeapons?tactics.attackPower(e,raw*(e.power||1))*Math.max(0,1-(champ.debuffs(e,ctx).weak??0)):raw
  if(tower)forts.hurt(tower,amount,e)
  else if(base.shield<=0){
   base.hp=Math.max(0,base.hp-amount*(combat?.multiplier(e,base,'attack')??(base.garrison?cfg.garrisonDamage:1)))
   fx('core',base.x,base.y)
   if(base.hp<=0){stage('lost');return}
   if(rescue)rescue.start()
   else if(!s.defense&&D===1&&base.hp/base.maxHp<=map.rescue.threshold){
    s.defense=true;base.shield=map.rescue.seconds;note('Последний дозор · защита Сердца','danger')
    const h=s.heroes[0];summon(h,base.x,base.y,map.rescue.seconds,3500,{range:1600,targets:4,interval:.55})
   }
  }
 }
 function hero(h,dt){
  items.step(h,ctx,dt)
  if(h.benched)return
  if(h.respawn>0){
   h.respawn=Math.max(0,h.respawn-dt)
   if(h.respawn===0){if(h.toBase)home(h);heal(h);fx('respawn',h.x,h.y)}
   return
  }
  if(!alive(h))return
  if(h.penalty>s.time)return
  champ.step(h,ctx,dt)
  if(h.stun>0){h.stun-=dt;return}
  moveHero(h,dt)
  if(s.draft?s.draft.open:s.tier===1)triggers?.enter(h)
  h.attack=Math.max(0,h.attack-dt)
  const valid=e=>alive(e)&&!e.immortal&&!e.aura&&e.room===(h.room||0)&&!(e.wait>s.time)&&seen(e)
  const focus=s.enemies.find(e=>e.id===h.focus&&valid(e))
  if(sight&&!focus)h.focus=0
  if(focus&&beside(h,focus,h.range+95))h.path=[]
  if(h.attack>0)return
  const e=focus&&beside(h,focus,h.range+95)?focus:combat?.targeting?
   chooseTarget(map,h,s.enemies,{lock:locks.get(h),time:s.time,valid:a=>beside(h,a,h.range+95)&&seen(a)}):
   nearest(s.enemies,h,h.range+95,valid)
  if(combat?.targeting)locks.set(h,e)
  if(!e)return
  h.attack=Math.max(.08,h.interval)*(h.chilled>s.time?(combat?1/(1-combat.frostAttack):1.25):1);h.facing=Math.sign(e.x-h.x)||1
  if(h.auto)for(const [i,a] of h.skills.entries())if(a.rank&&!a.passive&&!a.cd&&!a.active&&champ.cast(h,ctx,i))break
  if(alive(e))champ.attack(h,ctx,e)
 }
 function allies(dt){
  if(forts){forts.step(dt);return}
  base.attack-=dt
  if(base.garrison && !(base.pulse>0)){
   const enemies=s.enemies.filter(e=>!e.room&&alive(e)&&beside(e,base,2200))
   if(enemies.length){
    const team=ctx.heroes,power=cfg.garrisonPulse*(1+(team.length-1)*.025)
    fx('nova',base.x,base.y)
    for(const e of enemies)hit(team[e.id%team.length],e,power,true)
   }
   base.pulse=2
  }
  if(base.pulse>0)base.pulse-=dt
  if(base.attack<=0){
   const e=nearest(s.enemies,base,1050,a=>alive(a)&&!a.room&&seen(a))
   if(e){fx('bolt',base.x,base.y,e.x,e.y);hit(nearest(s.heroes,e,Infinity)??s.heroes[0],e,cfg.baseDefense,true);base.attack=.7}
  }
 }
 function minions(dt){
  for(const a of s.summons){
   const h=s.heroes.find(v=>v.id===a.owner)
   if(!h||a.hp<=0||h.penalty>s.time||a.room!==(h.room||0)||s.event&&!h.saved||h.benched)continue
   const e=nearest(s.enemies,a,a.stationary?a.range:1000,v=>alive(v)&&v.room===(h.room||0)&&!v.immortal&&seen(v))
   a.attack-=dt
   if(!e&&orders?.march(a,move,460*dt))continue
   if(!e){if(!a.stationary&&!beside(a,h,190))move(a,h,460*dt);continue}
   if(!beside(a,e,a.range)){if(!a.stationary)move(a,e,395*dt);continue}
   if(a.attack<=0){
    a.attack=a.interval;fx('bow',a.x,a.y,e.x,e.y)
    const source=a.kind?a:h
    hit(h,e,a.damage,false,'attack',0,source);e.slow=Math.max(e.slow,a.slow)
    let extra=a.targets-1
    for(const v of s.enemies)if(v!==e&&v.room===e.room&&alive(v)&&(beside(v,e,a.splash)||extra>0&&beside(a,v,a.range))){
     hit(h,v,a.damage*(extra>0?1:a.splashRate),false,'attack',0,source);extra--
    }
   }
  }
 }
 function switchHero(h){
  const r=h.reserve
  if(!r||!alive(h)||!alive(r)||h.returnAt||!draft&&(h.room||s.event))return false
  if(draft){
   for(const k of ['arena','room','saved','training','benched']){r[k]=h[k];delete h[k]}
   r.goodsState.cooldowns=h.goodsState.cooldowns
  }
  for(const k of ['id','name','index','bag','gold','lumber','score','kills','goodsKills','raids','spent','xp','pendingXp','next','auto','food'])r[k]=h[k]
  r.goodsState.seconds=h.goodsState.seconds
  r.reserve=h;delete h.reserve;h.bag=h.bag.map(()=>null)
  items.refresh(h,ctx);items.refresh(r,ctx)
  place(r,h);s.heroes[h.index]=r;fx('portal',r.x,r.y);return true
 }
 // Host transport only. Keep the original slot for room numbers and snapshots.
 function depart(id){
  if(map.departures!==true||s.phase!=='fight')return false
  const h=s.heroes.find(v=>v.id===id)
  if(!h||!h.index||h.departed)return false
  h.departed=true
  signal('leave')
  const lanes=schedule.lanes.filter(l=>l.open).length
  if(lanes<s.lanes)s.closeAt=s.time+2
  s.lanes=lanes
  const duel=s.event?.kind==='duel'&&s.event.who===id
  const rooms=new Set()
  if(duel||h.saved&&s.event?.kind==='trial')rooms.add(h.room)
  const arena=map.arenas[h.arena]
  if(arena?.copies)rooms.add(arena.region)
  for(const room of rooms)champ.clearBodies?.(ctx,room)
  s.support=s.support.filter(u=>!rooms.has(u.room))
  s.zones=s.zones.filter(u=>!rooms.has(u.room))
  s.enemies=s.enemies.filter(u=>!rooms.has(u.room))
  encounters?.depart(h)
  draft?.depart(h.index)
  delete h.saved;delete h.reserve;h.respawn=0
  remove(h)
  if(duel)signal('duelEnd')
  if(s.event?.kind==='survival'&&s.heroes.every(u=>u.benched))signal('noSurvivors')
  sight?.refresh()
  note(h.name+' покидает игру','portal')
  return true
 }
 function travel(h,p){
  if(encounters&&s.completed.includes(1)&&!h.room){
   const gates=map.route.entry.map(reg)
   const edge=Math.max(...gates.map(g=>g.y))+360
   if(h.y<edge&&p.y>=edge)return nav.route(h,nearest(gates,h,Infinity,()=>true))
  }
  return nav.route(h,p)
 }
 function command(id,c){
  const h=s.heroes.find(v=>v.id===id)
  if(h?.departed)return false
  if(h?.penalty>s.time)return false
  if(c?.type==='fog')return !!sight&&s.phase==='fight'&&sight.toggle(id,c.enabled)
  if(c?.type==='music'){
   if(!h||h.departed||s.phase!=='fight'||s.draft?.waiting||!Number.isInteger(c.index)||c.index<0||
      !map.themes?.[c.index]||s.musicCue&&s.time-s.musicCue.at<10)return false
   s.musicCue={index:c.index,seq:++s.seq,at:s.time}
   return true
  }
  if(draft){
   if(h&&map.practice?.shared&&s.phase==='fight'){
    if(c?.type==='training')return draft.training(h)
    if(c?.type==='practice'&&s.draft.training){
     const pick=s.draft.picks[h.index]
     if(!pick.kind&&!draft.reinforce(h))return false
     const unit=s.heroes[h.index]
     if(unit.gold===map.practice.gold)return false
     unit.gold=map.practice.gold
     note(unit.name+' · тренировочная казна','coins',unit)
     return true
    }
   }
   if(c?.type==='draft')return !!h&&s.phase==='fight'&&draft.command(h,c)
   if(s.draft.waiting||!h||!s.draft.picks[h.index].kind||c?.type==='reserve')return false
  }
  if(!h||s.phase!=='fight'||!c||typeof c!=='object'||!alive(h)||h.benched||s.stage==='scene')return false
  const {slot,x,y}=c
  const index=Number.isInteger(slot)&&slot>=0&&slot<32
  if(h.saved===undefined&&s.event||encounters&&s.frozen>s.time&&s.stage!=='siege')return false
  function confirm(r){
   if(r?.message){h.notice=r.message;h.noticeAt=s.time;h.noticeSeq=++s.seq}
   return !!r?.ok
  }
  ctx.reserve=h.reserve
  switch(c.type){
   case 'allyAttack':{
    const rule=roster.spellRules?.friendly
    if(!rule?.basePenalty||h.room||h.attack>0||h.stun>0||h.disarmedUntil>s.time)return false
    const u=c.target==='core'?base:s.summons.find(a=>a.id===c.target&&a.hp>0&&!a.room)
    if(!u||!beside(h,u,h.range+(u===base?170:95)))return confirm({message:'Подойдите к цели ближе'})
    if(u===base){
     place(h,h)
     h.penalty=s.time+rule.basePenalty
     return confirm({ok:true,message:'Нападение на Сердце · отряд остановлен на '+rule.basePenalty+' с'})
    }
    if(u.defender){
     // Counter-order is also subject to the rule protecting allied heroes.
     fx('warn',u.x,u.y,h.x,h.y)
     if(champ.canAttack(u,ctx,h))champ.attack(u,ctx,h)
     return confirm({ok:true,message:'Защитник ответил на вызов · герои защищены'})
    }
    if(!champ.attack(h,ctx,u))return confirm({message:'Союзник защищён от атаки'})
    h.attack=h.interval
    if(!u.hp)s.summons=s.summons.filter(v=>v!==u)
    return true
   }
   case 'objective':{
    if(!h.room&&s.completed.includes(1)&&h.y<Math.max(...map.route.entry.map(n=>reg(n).y))+360){
     const gate=nearest(map.route.entry.map(reg),h,Infinity,()=>true)
     return command(id,{type:'go',x:gate.x,y:gate.y})
    }
    const goal=nearest(s.targets,h,Infinity,()=>true)
    if(!goal||h.room)return false
    const enemy=s.enemies.find(a=>a.x===goal.x&&a.y===goal.y&&seen(a))
    return command(id,enemy?{type:'focus',id:enemy.id}:{type:'go',x:goal.x,y:goal.y})
   }
   case 'dir':case 'go':{
    if(!Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x)>20000||Math.abs(y)>20000)return false
    h.focus=0
    if(c.type==='dir'){
     const n=Math.max(1,Math.hypot(x,y))
     h.dx=x/n;h.dy=y/n;h.path=[]
    }else{h.path=travel(h,{x,y});h.dx=h.dy=0}
    return true
   }
   case 'focus':{
    const e=s.enemies.find(a=>a.id===c.id&&a.room===(h.room||0)&&seen(a))
    if(!e)return false
    h.focus=e.id;h.path=travel(h,e);h.dx=h.dy=0;return true
   }
   case 'learn':return index&&!!h.skills[slot]&&champ.learn(h,slot)
   case 'cast':return index&&!!h.skills[slot]&&champ.cast(h,ctx,slot)
   case 'transform':return h.formReady&&champ.transform(h,ctx)
   case 'reserve':{
    if(!index||!roster.selectable[slot]||h.reserve||h.level!==1||h.room||s.time>60)return false
    const r={kind:roster.selectable[slot],level:1,attack:0,respawn:0,id:h.id,name:h.name}
    place(r,h);items.init(r,{difficulty:D,reserve:true});champ.init(r);h.reserve=r;return true
   }
   case 'switch':return switchHero(h)
   case 'auto':h.auto=!h.auto;return true
   case 'buy':{
    const shop=nearest([...goods.placements,...items.summoned],h,cfg.shopRange,v=>v.id===c.shop)
    if(!shop||typeof c.item!=='string')return false
    return confirm(items.buy(h,ctx,shop,c.item))
   }
   case 'books':return confirm(items.books(h,ctx))
   case 'use':{
    if(!index||!h.bag[slot])return false
    const a=goods.items[h.bag[slot].id].action
    const blink=a?.type==='blink'&&map.patrol?.bounds
    let dest
    if(blink){
     if(h.returnAt||h.goodsState.cooldowns[a.group??a.type]>s.time)return false
     if(x!==undefined||y!==undefined){
      if(!Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x)>20000||Math.abs(y)>20000)return false
      dest={x,y}
     }else dest=goods.home
     const k=Math.min(1,a.range/(dist(h,dest)||1))
     const p={x:h.x+(dest.x-h.x)*k,y:h.y+(dest.y-h.y)*k}
     if(s.event?.kind!=='survival'){
      if(h.room&&!beside(p,reg(h.room),h.room===31?730:830))return false
      if(!nav.pass(p.x,p.y))return confirm({message:'Нет места для скачка'})
      const path=nav.route(h,p)
      if(!path.length||dist(path.at(-1),p)>nav.step)return confirm({message:'Путь закрыт'})
     }
    }
    const r=items.use(h,ctx,slot,dest)
    if(r.ok&&blink){
     place(h,h)
     if(s.event?.kind==='survival'&&!inArena(dest))h.returnAt=s.time+map.patrol.resetAfter
     return confirm(r)
    }
    if(r.ok&&h.saved&&!beside(h,reg(h.room),1200)){
     if(s.event.kind==='duel')signal('duelEnd')
     else {h.benched=true;delete h.returnAt}
    }
    if(r.ok&&h.arena!=null&&!beside(h,reg(h.room),1200))leave(h)
    return confirm(r)
   }
   case 'drop':{
    if(!index||!h.bag[slot])return false
    const r=items.drop(h,ctx,slot)
    if(r.ok)drop(r.item,h)
    return confirm(r)
   }
   case 'take':{
    const v=s.drops.find(v=>v.id===c.id)
    if(!v||!beside(h,v,360))return false
    if(!confirm(items.pickup(h,ctx,v.item)))return false
    const item=typeof v.item==='string'?v.item:v.item.id
    if(map.regional?.announce.includes(item))note(h.name+' · '+goods.items[item].name,'coins',h)
    s.drops.splice(s.drops.indexOf(v),1)
    if(s.event?.who===h.id&&map.duels.some(q=>q.loot===v.item))signal('duelEnd')
    return true
   }
   case 'portal':{
    if(!Number.isInteger(c.id))return false
    const p=map.portals[c.id]
    if(!p||!beside(h,pair(p.from),390)||h.room)return false
    place(h,pair(p.to));fx('portal',h.x,h.y);return true
   }
   case 'arena':return index&&toRoom(h,slot)
   case 'leaveArena':return h.saved?s.event?.kind==='duel'&&leaveDuel():leave(h)
   case 'challengeLevel':{
    const rule=map.challenge
    if(!rule||h.index||s.mode!==rule.mode||s.challenge||s.tier>=2&&(!s.draft||!s.draft.open)||!Number.isInteger(c.level)||
     c.level<rule.min||c.level>rule.max||s.stage!=='defense')return false
    s.challenge=c.level;D=c.level+1
    schedule.tuning={...map.director.modes[mode],D,C:Math.min(D,rule.cap)}
    encounters?.setDifficulty(D)
    note('Испытание · уровень '+c.level,'warn');return true
   }
   case 'practice':{
    if(!map.practice||s.heroes.length!==1||!options.solo||s.practice)return false
    h.gold=map.practice.gold;s.practice=true
    note('Тренировка · казна пополнена','coins',h);return true
   }
   case 'closeLane':{
    if(h.index||s.stage!=='defense'||!schedule.flags.live||s.closeAt||s.lanes<=1)return false
    const i=schedule.limit-1
    if(!schedule.lanes[i]?.open)return false
    signal('close')
    s.lanes=schedule.lanes.filter(l=>l.open).length
    s.closeAt=s.time+2
    return true
   }
   case 'extra':{
    if(h.index||s.stage!=='defense'||!schedule.flags.live||s.closeAt)return false
    const idx=schedule.lanes.findIndex((v,i)=>!v.dead&&!v.open&&map.director.lanes[i].reopen!==false)
    if(idx<0)return false
    const lane=map.director.lanes[idx]
    signal('open')
    if(!s.enemies.some(e=>e.link===lane.source&&alive(e)))openLane(lane)
    s.lanes=schedule.lanes.filter(l=>l.open).length
    return true
   }
   default:return false
  }
 }
 function leaveDuel(){signal('duelEnd');return true}
 function step(dt){
  if(!Number.isFinite(dt)||dt<=0||s.phase!=='fight')return
  dt=Math.min(.1,dt)
  if(s.draft?.waiting){draft.step(dt);return}
  s.time+=dt
  if(s.closeAt&&s.time>=s.closeAt){s.closeAt=0;note('Последнее направление закрыто','clear')}
  s.tags=s.tags.filter(t=>s.time-t.at<t.life)
  s.fx=s.fx.filter(v=>s.time-v.at<.62)
  if(!encounters||s.stage!=='scene'&&!(s.stage==='results'&&s.frozen>s.time))
   for(const ev of director.step(schedule,dt))dispatch(ev)
  // A penalty expiring while the siege trigger is enabled waits for
  // the global resume at the end of the opening cinematic.
  if(s.lockAt!=null){
   if(s.stage==='entry'&&s.time>=s.frozen)delete s.lockAt
   else for(const h of s.heroes)if(h.penalty>=s.lockAt&&h.penalty<=s.time)h.penalty=s.time+dt
  }
  draft?.step(dt)
  sight?.refresh()
  missions()
  if(s.phase!=='fight')return
  s.drops=s.drops.filter(v=>!v.expires||v.expires>s.time)
  for(const v of items.tick({time:s.time,enemies:s.enemies,sharedSight:!!sight}))drop(v.id,v,v.expires)
  s.shops=items.summoned
  rescue?.tick(dt)
  if(s.stage==='scene'||s.frozen>s.time){sight?.refresh();return}
  projectiles?.step(dt)
  if(s.phase!=='fight'||s.frozen>s.time)return
  base.shield=Math.max(0,base.shield-dt)
  tactics.tick()
  for(const h of ctx.heroes)if(!s.event||h.saved)hero(h,dt)
  visit()
  s.summons=s.summons.filter(v=>v.until>s.time)
  if(!s.event)allies(dt)
  minions(dt)
  for(const e of s.enemies){
   if(s.event&&!e.special)continue
   enemy(e,dt)
   if(s.phase!=='fight'||s.frozen>s.time)break
  }
  s.enemies=s.enemies.filter(alive)
  sight?.refresh()
 }
 dispatchAll()
 function dispatchAll(){for(const v of director.step(schedule,0))dispatch(v);missions()}
 return {state:s,command,step,depart}
}

const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)
const available=(u,d,time)=>u.hp>0&&!u.dead&&!u.benched&&!u.invisible&&!u.concealed&&
 !u.immortal&&!u.aura&&!(u.invulnerable>0)&&!(u.wait>time)&&(u.room||0)===d.room

// NPCs use the same attribute curves, equipment, spells and delayed effects as heroes.
// Scripted levels can exceed the player cap and only explicit ranks are learned.
function equip(d,profile,{champ,roster,goods}){
 const base=roster.heroes[d.kind],rank=profile.rank??profile.ranks
 champ.init(d)
 d.inventory=profile.inventory?.slice()??[]
 const stone=d.inventory.map(id=>goods.items[id]).find(v=>v.action?.type==='rebirth')
 if(stone)d.lives={count:stone.charges,delay:stone.action.seconds}
 d.level=profile.level
 for(const [i,k] of ['str','agi','int'].entries())
  d.bonuses[k]=profile.stats-base.stats[i]-(d.level-1)*base.growth[i]
 for(const skill of d.skills)if(!skill.fixed)skill.rank=Math.min(skill.max,rank[skill.id]||0)
 champ.stats(d)
 d.hp=d.maxHp;d.mana=d.maxMana
}

function fighter(d,rule,ctx,{roster,champ,tactics,move}){
 const c=rule.combat??rule
 const slot=id=>d.skills.findIndex(a=>a.id===id)
 const aura=tactics[rule.aura],acquire=c.acquire??rule.range
 let target,pending,busy=0,nextPulse=0,advance=false
 const baseDamage=d.damage
 function form(){
  if(!champ.cast(d,ctx,slot(c.form)))return
  pending=null;busy=0
  transform()
 }
 function transform(){
  d.spellImmune=!!(c.spellImmune&&d.buffs[c.form])
  // Display the actual ratio. Attack damage already includes the flat bonus.
  if(d.patrol)d.power=d.buffs[c.form]?d.damage/baseDamage:1
 }
 function reset(){
  target=pending=null;busy=0;advance=false
  champ.reset(d,ctx)
  d.hp=d.maxHp;d.mana=d.maxMana
  transform()
 }
 function step(dt,goal,refresh=false){
  const now=ctx.time+1e-8
  if(aura&&nextPulse<=now){
   nextPulse=now+1
   const party=aura.selfOnly?[d]:[d,...ctx.heroes,...ctx.summons.filter(v=>v!==d)]
   for(const v of party)if((v.room||0)===d.room&&v.hp>0&&!v.benched&&distance(v,d)<=aura.radius)
    v.hp=Math.min(v.maxHp,v.hp+v.maxHp*aura.fraction)
  }
  champ.step(d,ctx,dt)
  transform()
  const pace=d.slow>0?.48:d.chilled>now?.72:1
  if(d.slow>0)d.slow=Math.max(0,d.slow-dt)
  d.attack=Math.max(0,d.attack-dt)
  if(d.stun>0||d.pausedUntil>now){
   d.stun=Math.max(0,(d.stun||0)-dt)
   pending=null;return
  }
  const foes=ctx.enemies,valid=u=>u&&foes.includes(u)&&available(u,d,now)
  if(refresh||!valid(target))target=null
  if(d.taunt>0){
   d.taunt-=dt
   target=foes.find(v=>v.id===d.tauntBy&&valid(v))??target
  }
  if(!target){
   let best=acquire
   for(const u of foes){
    if(!available(u,d,now))continue
    const gap=distance(u,d)
    if(gap<=best){target=u;best=gap}
   }
  }
  d.focus=target?.id
  // One initial order schedules the entire sequence. Follow-up orders are
  // emitted by the champion module and retain their original target.
  if(pending){
   if(now<pending.at)return
   const {i,unit,period,area}=pending
   pending=null
   if(valid(unit)&&champ.cast(d,ctx,i,unit)){
    busy=now+period+(c.backswing??0)
    if(area)d.nextArea=now+area
    advance=true
    return
   }
  }
  if(now<busy)return
  const gap=target?distance(d,target):Infinity
  if(!advance&&target&&!target.structure&&!target.mechanical&&!(d.silencedUntil>now)){
   for(const id of c.spells){
    const i=slot(id),skill=d.skills[i],meta=roster.skills[id]
    if(!skill?.rank||skill.cd>0||skill.lock>1e-8)continue
    const rank=meta.ranks[skill.rank-1]
    if(gap>(meta.op==='quake'?rank.radius:rank.range)||d.mana<rank.cost)continue
    if(meta.op==='quake'&&now<(d.nextArea??0))continue
    const echo=meta.echo
    pending={i,unit:target,at:now+(c.castPoint??0),period:echo?echo.delay*echo.count:0}
    if(meta.op==='quake')pending.area=roster.spellRules?.echoes?.[id]?.gap??rank.cooldown
    break
   }
  }
  if(pending)return
  if(target&&gap<=d.range+(c.reach??0)){
   advance=false
   if(d.attack<=0&&champ.attack(d,ctx,target))d.attack=d.interval
   return
  }
  if(!target)advance=false
  if((target||goal)&&!(d.rooted>now))move(d,target||goal,d.move*dt*pace)
 }
 return {form,step,reset}
}

// A scripted defender has no player slot and receives no loot or quest credit.
export function createRescue(rule,s,api){
 if(!rule?.kind)return null
 const {reg,ctx,roster,schedule,note}=api
 let defender,combat,begin,unleashed=false
 function start(){
  if(s.defense||!rule.modes.includes(s.mode)||s.core.hp<=0||s.core.hp>s.core.maxHp*rule.threshold)return false
  begin=s.time
  s.defense=true
  s.frozen=Math.max(s.frozen||0,begin+rule.intro)
  const d=defender={...reg(rule.spawn),kind:rule.kind,id:'@guard',owner:rule.owner,room:0,
   level:1,until:begin+rule.seconds,attack:0,defender:true}
  equip(d,rule,api)
  combat=fighter(d,rule,ctx,api)
  if(s.summons.length>=96)s.summons.shift()
  s.summons.push(d)
  for(const key of rule.timers){
   const t=schedule.timers[key]
   if(t?.due!=null)t.due+=Math.round(rule.delay*1000)
  }
  note('Последний дозор · '+roster.heroes[d.kind].name,'danger',d)
  return true
 }
 function target(e,current){
  const d=defender
  if(!d||!d.hp||e.room||e.taunt>0||!unleashed)return current
  const r=distance(e,d)
  if((!e.move||e.structure)&&r>e.range)return current
  return r<=Math.max(e.range,rule.range)&&(!current||r<distance(e,current))?d:current
 }
 function tick(dt){
  const d=defender
  if(!d)return
  const t=s.time-begin+1e-8
  if(t>=rule.seconds){
   s.summons=s.summons.filter(v=>v!==d);defender=null
   ctx.fx('portal',d.x,d.y)
   return
  }
  if(t>=rule.protectAt&&!d.protected){
   d.protected=true
   s.core.shield=Math.max(s.core.shield,rule.seconds-rule.intro)
   ctx.fx('warn',d.x,d.y)
  }
  if(t<rule.intro||s.event||s.stage==='scene')return
  if(!d.hp){
   if(!d.lives?.count)return
   d.reviveAt??=s.time+d.lives.delay
   if(s.time+1e-8<d.reviveAt)return
   d.lives.count--;delete d.reviveAt
   combat.reset();ctx.fx('respawn',d.x,d.y)
  }
  if(!unleashed){combat.form();unleashed=true}
  const i=Math.floor((t-rule.first)/rule.period),previous=d.destination
  if(i>=0&&i<rule.route.length)d.destination=rule.route[i]
  combat.step(dt,d.destination!=null?reg(d.destination):null,d.destination!==previous)
 }
 return {start,tick,target}
}

export function createPatrol(rule,s,api){
 if(!rule?.combat)return null
 const {reg,ctx,hurt,items,goods,place,heal}=api
 const center=reg(rule.region),[x0,y0,x1,y1]=rule.bounds
 const inside=h=>h.x>=x0&&h.x<=x1&&h.y>=y0&&h.y<=y1
 let boss,combat,returnAt
 const side={
  get time(){return s.time},heroes:[],summons:[],fx:ctx.fx,
  get enemies(){return ctx.heroes.filter(h=>inside(h)&&available(h,boss,s.time))},
  hit(d,h,n,fromBase,channel){
   if(h.slow>0){h.chilled=Math.max(h.chilled||0,s.time+h.slow);h.slow=0}
   hurt(h,d,n,channel)
  }
 }
 function intro(v){
  s.frozen=Math.max(s.frozen||0,s.time+(v.pause??0))
  for(const h of ctx.heroes)if(h.hp<=0&&!h.benched){
   place(h,reg(rule.origin));heal(h)
   h.gold=Math.max(0,h.gold-goods.revive.eventCost)
   items.pickup(h,ctx,goods.revive.item)
  }
 }
 function position(){
  for(const h of ctx.heroes)if(h.saved){
   const a=(h.index+1)*Math.PI*2/rule.slotCount
   place(h,{x:center.x+rule.spread*Math.cos(a),y:center.y+rule.spread*Math.sin(a)})
  }
 }
 function spawn(v){
  const data=rule.profile
  boss=api.spawn(v.kind,center,{boss:true,special:true,room:rule.region,owner:rule.owner,
   wait:s.time+v.wait,ranks:data.ranks,skills:Object.keys(data.ranks),patrol:{index:0}})
  equip(boss,{...data,level:rule.heroLevel},api)
  combat=fighter(boss,rule,side,api)
  returnAt=boss.wait
 }
 function start(v,kind){
  if(!boss||!s.enemies.includes(boss)){
   spawn({kind,wait:v.unlockAfter});position()
  }
  boss.patrol.start=s.time+(rule.firstOrderDelay??v.unlockAfter)
 }
 function tick(e,dt){
  const a=e.patrol
  if(e.wait!==returnAt){
   returnAt=e.wait
   combat.reset()
   ctx.fx('respawn',e.x,e.y)
  }
  let refresh=false
  while(s.time+1e-8>=a.start+rule.route[a.index][0]){
   const [,x,y]=rule.route[a.index]
   if(x==='enrage')combat.form()
   else{
    refresh=true
    if(x==='random'){
     a.to={x:x0+Math.random()*(x1-x0),y:y0+Math.random()*(y1-y0)}
    }else a.to={x:center.x+x,y:center.y+y}
   }
   if(++a.index===rule.route.length){a.start+=rule.period;a.index=0}
  }
  combat.step(dt,a.to,refresh)
 }
 return {intro,position,spawn,start,tick}
}

// A scripted defender has no player slot and receives no loot or quest credit.
export function createRescue(rule,s,{reg,champ,ctx,roster,schedule,note,move,goods,tactics}){
 if(!rule?.kind)return null
 let defender,begin,unleashed=false
 const cast=id=>champ.cast(defender,ctx,defender.skills.findIndex(a=>a.id===id))
 function start(){
  if(s.defense||!rule.modes.includes(s.mode)||s.core.hp<=0||s.core.hp>s.core.maxHp*rule.threshold)return false
  begin=s.time
  s.defense=true
  s.frozen=Math.max(s.frozen||0,begin+rule.intro)
  const d=defender=champ.init({...reg(rule.spawn),kind:rule.kind,id:'@guard',owner:rule.owner,room:0,
   level:1,until:begin+rule.seconds,attack:0,defender:true})
  const base=roster.heroes[d.kind]
  d.inventory=rule.inventory?.slice()??[]
  const stone=d.inventory.map(id=>goods.items[id]).find(v=>v.action?.type==='rebirth')
  if(stone)d.lives={count:stone.charges,delay:stone.action.seconds}
  d.level=rule.level
  for(const [i,k] of ['str','agi','int'].entries())d.bonuses[k]=rule.stats-base.stats[i]-(d.level-1)*base.growth[i]
  for(const skill of d.skills)if(!skill.fixed)skill.rank=Math.min(skill.max,rule.rank[skill.id]||0)
  champ.stats(d)
  d.hp=d.maxHp;d.mana=d.maxMana
  if(s.summons.length>=96)s.summons.shift()
  s.summons.push(d)
  for(const key of rule.timers){
   const t=schedule.timers[key]
   if(t?.due!=null)t.due+=Math.round(rule.delay*1000)
  }
  note('Последний дозор · '+base.name,'danger',d)
  return true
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
   if(s.time<d.reviveAt)return
   d.lives.count--;delete d.reviveAt
   d.hp=d.maxHp;d.mana=d.maxMana;ctx.fx('respawn',d.x,d.y)
  }
  const aura=tactics[rule.aura]
  if(aura&&!(d.nextPulse>s.time)){
   d.nextPulse=s.time+1
   for(const v of [d,...ctx.heroes,...ctx.summons.filter(v=>v!==d)]){
    if(!v.room&&v.hp>0&&!v.benched&&Math.hypot(v.x-d.x,v.y-d.y)<=aura.radius)
     v.hp=Math.min(v.maxHp,v.hp+v.maxHp*aura.fraction)
   }
  }
  if(!unleashed){cast(rule.form);unleashed=true}
  champ.step(d,ctx,dt)
  const i=Math.floor((t-rule.first)/rule.period)
  if(i>=0&&i<rule.route.length)d.destination=rule.route[i]
  d.attack-=dt
  let nearest,range=rule.range
  for(const u of ctx.enemies){
   if(u.hp<=0||u.room||u.immortal||u.aura||u.wait>s.time)continue
   const gap=Math.hypot(u.x-d.x,u.y-d.y)
   if(gap<=range){range=gap;nearest=u}
  }
  if(nearest){
   for(const id of rule.spells)if(cast(id))break
   if(nearest.hp<=0)return
   if(range>d.range+95)move(d,nearest,d.move*dt)
   else if(d.attack<=0){d.attack=d.interval;champ.attack(d,ctx,nearest)}
  }else if(d.destination!=null)move(d,reg(d.destination),d.move*dt)
 }
 return {start,tick}
}

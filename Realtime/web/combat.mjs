// The scenario supplies damage tables and progression curves. Old maps use
// their original rules if they don't provide a combat profile.
export function rollDice(dice,sides,random=Math.random){
 if(!dice)return 0
 if(!Number.isInteger(dice)||dice<0||dice>100||!Number.isSafeInteger(sides)||sides<1)
  throw TypeError('Неверное число костей или граней')
 let total=0
 for(let i=0;i<dice;i++)total+=1+Math.floor(random()*sides)
 return total
}
export function extend(curve,length){
 const v=curve.values.slice()
 while(v.length<length)v.push(curve.a*v.at(-1)+curve.b*(v.length+1)+curve.c)
 return v
}
export function createCombat(config,cap){
 if(!config)return null
 const {damage,types,armor,experience:xp}=config
 const profile=u=>types[u?.kind]??{}
 // Keep a nominal mean for effects which copy a unit's power. Only roll
 // once on impact, after any changes to the weapon's flat attack bonus.
 function arm(u,unit,attrs,perPoint){
  const p=profile(u)
  if(p.unarmed){u.damage=0;return}
  if(attrs.damage!=null){u.damage=attrs.damage;return}
  const bonus=p.primary&&Number.isFinite(u[p.primary])?u[p.primary]*perPoint:attrs.extraDamage??0
  u.damage=unit.damage+Math.floor(bonus)
  if(p.dice&&p.sides){
   u.diceMean=p.dice*(p.sides+1)/2
   u.damage+=u.diceMean
  }
 }
 function strike(u,random){
  if(!config.nativeWeapons||!u.diceMean)return u.damage
  const p=profile(u)
  return u.damage+(rollDice(p.dice,p.sides,random)-u.diceMean)*(u.diceScale??1)
 }
 const armorFactor=n=>n>=0?1/(1+armor*n):2-(1-armor)**(-n)
 function multiplier(source,target,channel,defense=target.armor||0){
  const spell=channel==='spell'
  if(spell&&target.spellImmune)return 0
  const type=spell?'spells':profile(source).attack
  const bonus=damage[type]?.[profile(target).defense]??1
  return bonus*(spell?1:armorFactor(defense))
 }
 const thresholds=extend(xp.need,cap)
 const costs=thresholds.map((v,i)=>v-(thresholds[i-1]??0))
 const table={hero:extend(xp.hero,100),normal:extend(xp.normal,100)}
 function grant(victim,team,killer){
  if(xp.buildingKills===false&&killer?.structure)return []
  if(victim.structure&&(!xp.buildings||xp.buildings==='armed'&&profile(victim).unarmed))return []
  const pool=team.filter(h=>h.hp>0&&!h.departed&&!h.benched&&(xp.drain||h.level<cap))
  const local=pool.filter(h=>(h.room||0)===(victim.room||0)&&Math.hypot(victim.x-h.x,victim.y-h.y)<=xp.range)
  const sharing=!local.length&&xp.global?pool:local
  if(!sharing.length)return []
  const track=table[profile(victim).hero?'hero':'normal']
  const raw=track[Math.min(track.length,Math.max(1,Math.trunc(victim.level||1)))-1]
  // Round the final per-hero grant once. Archived scenarios carry fractions.
  const share=raw*xp.factor*(victim.master?xp.summoned:1)/sharing.length
  const credit=xp.award==='floor'?Math.floor(share+1e-9):share
  return sharing.filter(h=>h.level<cap).map(h=>[h,credit])
 }
 function returnToPost(e,now){
  if(!e.postOrigin)return false
  const {soft,hard,timeout}=config.guard
  const distance=Math.hypot(e.x-e.postOrigin.x,e.y-e.postOrigin.y)
  if(distance<=soft)delete e.strayedAt
  else e.strayedAt??=now
  if(distance>hard||e.strayedAt!=null&&now-Math.max(e.strayedAt,e.lastHit??0)>=timeout)e.returning=true
  if(distance<.01)e.returning=false
  return !!e.returning
 }
 return {profile,armorFactor,multiplier,grant,returnToPost,arm,strike,cost:level=>costs[level-1],...config}
}

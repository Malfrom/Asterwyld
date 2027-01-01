// The scenario supplies damage tables and progression curves. Old maps use
// their original rules if they don't provide a combat profile.
export function extend(curve,length){
 const v=curve.values.slice()
 while(v.length<length)v.push(curve.a*v.at(-1)+curve.b*(v.length+1)+curve.c)
 return v
}
export function createCombat(config,cap){
 if(!config)return null
 const {damage,types,armor,experience:xp}=config
 const profile=u=>types[u?.kind]??{}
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
 function grant(victim,team){
  if(victim.structure&&!xp.buildings)return []
  const pool=team.filter(h=>h.hp>0&&!h.departed&&!h.benched&&(xp.drain||h.level<cap))
  const local=pool.filter(h=>(h.room||0)===(victim.room||0)&&Math.hypot(victim.x-h.x,victim.y-h.y)<=xp.range)
  const sharing=!local.length&&xp.global?pool:local
  if(!sharing.length)return []
  const track=table[profile(victim).hero?'hero':'normal']
  const raw=track[Math.min(track.length,Math.max(1,Math.trunc(victim.level||1)))-1]
  // Keep the fractional remainder. A large party can earn less than one
  // point per hero from a low-level kill.
  const share=raw*xp.factor*(victim.master?xp.summoned:1)/sharing.length
  return sharing.filter(h=>h.level<cap).map(h=>[h,share])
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
 return {profile,armorFactor,multiplier,grant,returnToPost,cost:level=>costs[level-1],...config}
}

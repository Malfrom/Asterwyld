// Point orders are issued once. Local acquisition, taunts and later player
// commands still take precedence over a unit's destination.
const inside=(u,[left,bottom,right,top])=>u.x>=left&&u.x<=right&&u.y>=bottom&&u.y<=top
const mobile=u=>u.hp>0&&!u.room&&!u.anchored&&!u.structure&&!u.stationary&&!u.benched&&!u.departed

export function createOrders(map,s,{schedule,reg,spawn,command,stats}){
 const rules=map.orders
 if(!rules)return null
 const destinations=new WeakMap()
 function elite(v){
  // Use the same attribute conversion as other scripted hero encounters.
  // A requested skill may not be in the unit's learnable pool. Retain the
  // attempts separately and let the tactics system read its actual skills.
  const n=v.attributes
  const attempts=v.skills.map((skill,i)=>[skill,i<2?v.tier:1])
  const ranks={}
  let points=v.level??1
  for(const [id,count] of attempts){
   const skill=rules.training?.[id]
   if(!skill||!map.types[v.kind].skills.includes(id))continue
   const rank=Math.min(points,count,skill.levels,1+Math.floor(((v.level??1)-1)/skill.skip))
   if(rank>0){ranks[id]=rank;points-=rank}
  }
  spawn(v.kind,reg(v.region),{owner:v.owner,target:v.target,boss:true,level:v.level??1,
   str:n,agi:n,int:n,attributes:n,extraHp:n*stats.hpPerStr,extraDamage:n*stats.attackPerPoint,
   mana:n*stats.manaPerInt,skillAttempts:attempts,ranks})
 }
 function event(v){
  if(v.type==='rally'){
   for(const e of s.enemies)
    if(e.owner===v.owner&&mobile(e)&&inside(e,rules.playable))e.target=v.target
   return
  }
  if(v.type!=='wave'&&v.type!=='elite')return
  if(v.type==='elite'){
   // The lane may have closed during the staggered delivery of this event.
   if(!schedule.lanes.some(l=>l.id===v.lane&&l.open)||schedule.flags.hold)return
   elite(v)
  }
  const box=rules.bounds[v.region]
  if(!box)return
  const point=reg(v.target)
  const selected=u=>mobile(u)&&inside(u,box)
  for(const e of s.enemies)if(selected(e))e.target=v.target
  for(const h of s.heroes)if(selected(h))command(h.id,{type:'go',x:point.x,y:point.y})
  for(const a of s.summons)if(selected(a)){
   if(a.defender)a.destination=v.target
   else destinations.set(a,point)
  }
 }
 function march(a,move,distance){
  const goal=destinations.get(a)
  if(!goal)return false
  if(move(a,goal,distance))destinations.delete(a)
  return true
 }
 return {event,march}
}

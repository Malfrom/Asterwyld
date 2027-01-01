import {learnSkills} from './placements.mjs'

// Point orders are issued once. Local acquisition, taunts and later player
// commands still take precedence over a unit's destination.
const inside=(u,[left,bottom,right,top])=>u.x>=left&&u.x<=right&&u.y>=bottom&&u.y<=top
const mobile=u=>u.hp>0&&!u.room&&!u.anchored&&!u.structure&&!u.stationary&&!u.benched&&!u.departed

export function createOrders(map,s,{schedule,reg,spawn,command,stats}){
 const rules=map.orders
 if(!rules)return null
 const destinations=new WeakMap()
 const eligible=h=>h.hp>0&&!h.departed&&!h.benched&&inside(h,rules.playable)
 const armorBonus=(kind,owner)=>rules.armorBonuses?.[owner]?.[kind]??0
 function north(v){
  if(!rules.northSkills)return {}
  const skills=new Set(map.types[v.kind].skills)
  for(const {minimum,skill} of rules.northSkills)if(v.level>=minimum)skills.add(skill)
  return {skills:[...skills]}
 }
 function elite(v){
  const n=v.attributes,level=v.level??1,t=map.types[v.kind],unit=rules.recruits?.[v.kind]
  const attempts=v.skills.map((skill,i)=>[skill,i<2?v.tier:1])
  const canLearn=unit?.canLearn??t.skills
  const ranks=learnSkills(map.trainingRules??rules.training,canLearn,level,attempts)
  const skills=t.skills.filter(id=>!canLearn.includes(id)||ranks[id])
  // The script sets the three attributes before raising the hero's level.
  const [str,agi,int]=unit?unit.growth.map(rate=>n+Math.floor((level-1)*rate)):[n,n,n]
  const attack={str,agi,int}[unit?.primary]??str
  const mana=int*stats.manaPerInt+(unit?t.mana:0)
  const profile=unit&&{
   hero:true,pulse:null,maxMana:mana,manaRegen:unit.manaRegen+int*stats.regenPerInt,
   armor:t.armor+stats.armorBase+agi*stats.armorPerAgi,range:t.range,
   regen:t.regen+str*(stats.regenPerStr??0),
   move:Math.min(stats.maxMove,t.move+agi*stats.movePerAgi),
   interval:t.interval/Math.min(stats.maxSpeed,1+agi*stats.speedPerAgi)
  }
  spawn(v.kind,reg(v.region),{owner:v.owner,target:v.target,boss:true,level,
   str,agi,int,attributes:n,extraHp:str*stats.hpPerStr,extraDamage:attack*stats.attackPerPoint,
   mana,skillAttempts:attempts,ranks,skills,...profile})
 }
 function event(v){
  if(v.type==='rally'||v.type==='air'){
   // Dragon orders affect only their owner's units in the two landing zones.
   const boxes=v.type==='air'?v.regions.map(id=>rules.bounds[id]).filter(Boolean):[rules.playable]
   for(const e of s.enemies)
    if(e.owner===v.owner&&mobile(e)&&boxes.some(box=>inside(e,box)))e.target=v.target
   return
  }
  if(v.type!=='wave'&&v.type!=='elite'&&v.type!=='reinforcement')return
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
 return {event,march,eligible,north,armorBonus}
}

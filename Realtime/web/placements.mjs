// Selection is ordered. An ineligible attempt leaves its point for the next
// skill. A spell explicitly granted by the map bypasses this learning step.
export function learnSkills(training,canLearn,level,attempts){
 const ranks={}
 let points=level
 for(const [id,count] of attempts){
  if(!canLearn.includes(id))continue
  const rule=training?.[id]
  if(!rule){
   if(!training)ranks[id]=(ranks[id]??0)+count
   continue
  }
  const limit=1+Math.floor((level-(rule.required??1))/rule.skip)
  const current=ranks[id]??0
  const gained=Math.min(points,count,Math.min(limit,rule.levels)-current)
  if(gained>0){ranks[id]=current+gained;points-=gained}
 }
 return ranks
}

// A placement may override its unit type. Later scripted changes (such as
// the level and stats assigned when a boss enters the arena) take priority.
export function placement(map,n,D,stats){
 const slot=map.fixed[n],a=slot?.initial
 if(!a?.canLearn)return {}
 const hard=D>=2?slot.extreme:null
 const delta=hard?.attributePerD?(D+(hard.offset??0))*hard.attributePerD:0
 const str=a.str+delta,agi=a.agi+delta,int=a.int+delta
 const attempts=Object.entries(a.ranks??{})
 for(const [id,minimum,count] of hard?.skills??[])if(D>=minimum)attempts.push([id,count])
 const ranks=learnSkills(map.trainingRules,a.canLearn,a.level,attempts)
 const skills=map.types[slot.kind].skills.filter(id=>!a.canLearn.includes(id)||ranks[id])
 for(const id of hard?.add??[])if(map.tactics[id]&&!skills.includes(id))skills.push(id)
 const maxMana=(map.types[slot.kind].mana??0)+int*stats.manaPerInt
 return {level:a.level,mana:a.mana??int*stats.manaPerInt,str,agi,int,
  ...(a.manaRegen!=null&&{maxMana,manaRegen:a.manaRegen+int*stats.regenPerInt}),
  extraHp:str*stats.hpPerStr,extraDamage:str*stats.attackPerPoint,
  ranks,skills,skillAttempts:attempts,inventory:[...a.inventory??[]]}
}

// Only the first death or ownership change can resolve a placed object's drop.
// Hidden objects and non-neutral transfers consume the event without loot.
export function createLoot(map,drop){
 const resolved=new Set()
 return function resolve(u,nextOwner){
  const n=u.placement
  if(!n||!Object.hasOwn(map.drops,n))return false
  const previous=u.owner
  if(nextOwner!==undefined)u.owner=nextOwner
  if(resolved.has(n))return false
  resolved.add(n)
  if(u.hidden||nextOwner!==undefined&&previous!==map.dropsFromNeutral)return false
  drop(map.drops[n],u)
  return true
 }
}

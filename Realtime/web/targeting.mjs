const profile=(map,u)=>map.combat?.types?.[u.kind]
const distance2=(a,b)=>(a.x-b.x)**2+(a.y-b.y)**2

// Weapon capability only. The caller still checks reach, orders and cooldown.
// targets is the union of enabled weapons. A tower must additionally check
// the individual weapon's range and mask before firing.
export function canAttack(map,attacker,target){
 if(!attacker||!target||attacker===target)return false
 const a=profile(map,attacker),b=profile(map,target)
 if(a?.unarmed||attacker.unarmed||b?.targetAs?.length===0)return false
 const allowed=a?.targets
 if(!allowed)return true // Older campaigns have no weapon masks.
 if(target.structure)return allowed.includes('structure')
 if(allowed.includes('hero')&&(target.hero??b?.hero))return true
 if(target.flying!=null)return allowed.includes(target.flying?'air':'ground')
 if(b?.targetAs)return b.targetAs.some(tag=>allowed.includes(tag))
 return allowed.includes(b?.flying?'air':'ground')
}

export function targetable(actor,u,time=0){
 return u?.hp>0&&!u.dead&&!u.departed&&!u.benched&&!u.aura&&!u.immortal&&
  (actor.room||0)===(u.room||0)&&!(u.invulnerable>0)&&!(u.wait>time)&&
  !(u.ward>time)&&!(u.expires!=null&&u.expires<=time)&&!(u.until!=null&&u.until<=time)&&
  (!(u.invisible||u.hidden||u.concealed)||u.revealedUntil>time)
}

function threatens(map,actor,u,time){
 return u.damage!==0&&!(u.disarmedUntil>time)&&!(u.pausedUntil>time)&&
  !(u.stun>0)&&canAttack(map,u,actor)
}

// Compare already eligible targets. UnitData.threat is constant in the
// source tables. Selection priority (upri) gives no combat ranking here.
// Approximate auto-acquisition by ability to fight back, then distance.
// A valid lock wins, and equal distances preserve iteration order.
export function preferTarget(map,actor,candidate,best,time=0,lock=null){
 if(!candidate||candidate===best)return false
 if(!best||candidate===lock)return true
 if(best===lock)return false
 const active=threatens(map,actor,candidate,time)
 if(active!==threatens(map,actor,best,time))return active
 return distance2(actor,candidate)<distance2(actor,best)
}

// Supply hostile candidates and an optional predicate for range or orders.
// A stale lock disappears automatically when it fails eligibility or leaves.
export function chooseTarget(map,actor,candidates,{valid,time=0,lock=null}={}){
 let best=null
 for(const u of candidates){
  if(!targetable(actor,u,time)||!canAttack(map,actor,u)||valid&&!valid(u))continue
  if(u===lock)return u
  if(preferTarget(map,actor,u,best,time))best=u
 }
 return best
}

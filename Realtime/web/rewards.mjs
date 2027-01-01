import {rollDice} from './combat.mjs'

// The caller resolves a summon to its player and passes a separate defender
// for allied buildings and NPCs. Death is settled once, after any revivals.
export function createRewards(map,s,{items,ctx,combat,level,random=Math.random}){
 const {rewards,encounters,difficulty}=map
 const cap=difficulty.maxLevel
 function amount(spec,fallback=0){
  if(!spec)return fallback
  const [base,dice,sides]=spec
  return base+rollDice(dice,sides,random)
 }
 function experience(h,e){
  const shares=combat?combat.grant(e,s.heroes,h):s.heroes
   .filter(a=>a.hp>0&&a.level<cap&&(a===h||(a.room||0)===e.room&&Math.hypot(a.x-e.x,a.y-e.y)<=2000))
   .map(a=>[a,Math.max(1,Math.round((5*e.level+5)*.21))])
  for(const [a,share] of shares){
   const credit=share+(a.pendingXp??0),whole=Math.floor(credit+1e-9)
   a.xp+=whole;a.pendingXp=Math.max(0,credit-whole)
   while(a.xp>=a.next&&a.level<cap){
    const was=a.level
    a.xp-=a.next;level(a)
    a.next=combat?.cost(a.level)??difficulty.startingXp+20*(a.level-1)
    if(a.level===was)break
   }
  }
 }
 function grant(h,e){
  // The leaderboard pauses during individual trials. Bounties and the
  // independent raid counter use their own owner and phase filters.
  const player=!!h&&!h.defender&&!h.departed&&(!rewards||s.heroes.includes(h))
  const trial=rewards?(e.train||s.event?.kind==='trial'):e.train
  const counted=player&&(!encounters||!trial&&encounters.hostile.includes(e.owner))
  const raid=player&&(encounters?e.owner===encounters.raid&&!s.completed.includes(1):e.owner===10)
  if(counted)h.kills++
  if(raid)h.raids++
  if(player){
   if(!encounters)h.score+=e.boss?500:e.level||1
   const pays=!rewards||rewards.bountyOwners.includes(e.owner)
   const spec=!e.master&&rewards?.bounties?.[e.kind]
   const gold=pays?amount(spec?.gold,e.gold||0):0
   const training=trial&&(!rewards||e.owner===rewards.trialOwner)
   const lumber=(pays?amount(spec?.lumber):0)+(training?map.training.reward:0)
   if(counted)items.kill(h,ctx,gold,lumber,rewards?h.kills:undefined)
   else if(gold||lumber)items.reward(h,ctx,gold,lumber)
  }
  // A defender has no personal slot. Nearby heroes still share the XP.
  experience(h,e)
  return {counted,raid}
 }
 return {grant}
}

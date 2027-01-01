import {placement} from './placements.mjs'

// Orders can arrive before a commander enters the playable part of the map.
// The host retains its rank and captures a target group once per order series.
export function createCommander(map,s,{goods,stats,hurt,fx,difficulty,random=Math.random}){
 const c=map.commander
 if(!c)return null
 const ability=map.tactics[c.skill]
 const source=map.fixed[c.slot]
 const origin={x:source.at[0],y:source.at[1],hp:source.hp,kind:source.kind,owner:c.owner,room:0}
 const done=new Set()
 let rank=0,group=[],engaged=false
 const live=v=>v.hp>0&&!v.benched&&!v.departed
 const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)
 function empower(v){
  if(done.has(v.tier))return
  done.add(v.tier)
  if(difficulty()>=c.minimum)rank=Math.min(rank+1,ability.powers.length)
  if(!v.item)return
  const a=(goods.runes[v.item]??goods.items[v.item]).effect
  const u=s.enemies.find(e=>e.slot===c.slot)??origin
  for(const e of s.enemies){
   if(!live(e)||e.room||e.structure||e.immortal||!c.allies.includes(e.owner)||distance(e,u)>a.radius)continue
   if(a.type==='heal')e.hp=Math.min(e.maxHp,e.hp+(a.hp??0))
   if(a.stats?.armor){e.bannerArmor=a.stats.armor;e.bannerUntil=s.time+a.duration}
   if(a.stats?.move){e.marchSpeed=Math.min(stats.maxMove,e.move+a.stats.move);e.marchUntil=s.time+a.duration}
  }
  fx(a.type==='heal'?'heal':'level',u.x,u.y)
 }
 function cast(v){
  if(v.skill!==c.skill||rank===0||engaged)return
  const pool=group.map(id=>s.heroes.find(h=>h.id===id)).filter(h=>h&&live(h)&&distance(h,origin)<=ability.range)
  if(!pool.length)return
  let next=pool[Math.floor(random()*pool.length)],prev=origin
  for(let i=0;i<ability.count&&next;i++){
   const h=next
   pool.splice(pool.indexOf(h),1)
   fx('bolt',prev.x,prev.y,h.x,h.y)
   hurt(h,origin,ability.powers[rank-1])
   prev=h
   next=pool.filter(u=>live(u)&&distance(h,u)<=ability.range).sort((a,b)=>distance(h,a)-distance(h,b))[0]
  }
 }
 return {
  empower,cast,
  deployment(slot,humans,region,initialDifficulty){
   const entry=c.deployments?.[slot]
   if(!entry)return null
   const profile=placement(map,slot,initialDifficulty,stats)
   const {x,y}=region(entry.region),[dx,dy]=entry.offset
   const reduction=c.smallParty
   if(reduction&&humans<=reduction.max&&initialDifficulty===reduction.difficulty)
    profile.skills=profile.skills.filter(id=>id!==reduction.remove[slot])
   return {position:{x:x+dx,y:y+dy},profile:{...profile,hero:true,pulse:null}}
  },
  capture(){
   const [x0,y0,x1,y1]=c.bounds
   group=s.heroes.filter(h=>live(h)&&h.x>=x0&&h.x<=x1&&h.y>=y0&&h.y<=y1).map(h=>h.id)
  },
  enter(){engaged=true},
  get rank(){return rank}
 }
}

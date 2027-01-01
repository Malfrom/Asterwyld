import {rollDice} from './combat.mjs'

const distance2=(a,b)=>(a.x-b.x)**2+(a.y-b.y)**2

// Keep placement and immutable stats identical on the host and the guests.
export function createTowers(map){
 const cfg=map.fortifications
 if(!cfg)return []
 return cfg.placements.map(({kind,at:[x,y]},i)=>{
  const {hp,armor,range,radius,sight}=cfg.types[kind]
  return {id:'tower'+(i+1),kind,x,y,hp,maxHp:hp,armor,range,radius,sight,structure:true,attack:0,flash:-1}
 })
}

export function createFortifications(map,s,{hit,fx,random=Math.random,combat}={}){
 const cfg=map.fortifications
 if(!cfg)return null
 const towers=s.towers=createTowers(map)
 const locks=new Map()
 const profile=e=>map.combat?.types?.[e.kind]
 const category=e=>e.structure?'structure':(e.flying??profile(e)?.flying)?'air':'ground'
 const eligible=e=>e.hp>0&&!e.room&&!e.dead&&!e.aura&&!e.immortal&&!e.invisible&&!e.concealed&&
  !(e.invulnerable>0)&&!(e.wait>s.time)&&!(e.ward>s.time)&&!(e.expires<=s.time)

 // The campaign selects heroes and scripted objectives. Only intercept
 // attackers that have a live building within acquisition or weapon reach.
 function target(e){
  if(e.room||e.hp<=0||e.structure||e.anchored||e.wait>s.time||e.returning)return null
  const reach=Math.max(profile(e)?.acquire??630,e.range??0)
  let best=null,limit=Infinity
  for(const t of towers)if(t.hp>0){
   const d=distance2(e,t)
   if(d<limit&&d<=(reach+t.radius)**2){best=t;limit=d}
  }
  return best
 }

 function hurt(t,raw,enemy){
  if(!(t.hp>0)||!(raw>0)||!Number.isFinite(raw))return 0
  const factor=combat?.multiplier(enemy,t,'attack')??1/(1+.06*t.armor)
  if(!(factor>0))return 0
  const amount=Math.min(t.hp,raw*factor)
  t.hp-=amount
  t.flash=s.time
  if(t.hp===0){
   locks.delete(t)
   t.attack=0
   fx('towerDown',t.x,t.y)
  }
  return amount
 }

 function acquire(t,type){
  let choice=null,limit=Infinity
  for(const e of s.enemies){
   const d=distance2(t,e)
   if(d>t.range**2||d>=limit||!eligible(e))continue
   const group=category(e)
   const weapon=type.weapons.find(w=>d<=w.range**2&&w.targets.includes(group))
   if(!weapon)continue
   choice={e,weapon}
   limit=d
  }
  return choice
 }

 function shoot(t,type,{e,weapon:w}){
  const damage=w.damage+rollDice(w.dice,w.sides,random)
  const {x,y}=e
  fx(type.fx,t.x,t.y,x,y)
  hit(t,e,damage)
  if(!w.splash)return
  // One shell has one damage roll. Use the impact position even if the
  // primary hit kills or relocates the target.
  for(const other of s.enemies){
   if(other===e||!eligible(other)||!w.splashTargets.includes(category(other)))continue
   const d=(other.x-x)**2+(other.y-y)**2
   const ring=w.splash.find(([radius])=>d<=radius**2)
   if(ring)hit(t,other,damage*ring[1])
  }
 }

 function step(dt){
  if(!(dt>0)||!Number.isFinite(dt))return
  for(const t of towers)if(t.hp>0){
   const type=cfg.types[t.kind]
   t.hp=Math.min(t.maxHp,t.hp+(type.regen??0)*dt)
   let lock=locks.get(t)
   if(lock&&(!eligible(lock.e)||distance2(t,lock.e)>lock.weapon.range**2||
     !lock.weapon.targets.includes(category(lock.e))||!s.enemies.includes(lock.e))){
    locks.delete(t)
    lock=null
   }
   if(!lock){
    lock=acquire(t,type)
    if(lock){
     locks.set(t,lock)
     t.attack=Math.max(t.attack,lock.weapon.windup)
    }
   }
   t.attack-=dt
   if(!lock){t.attack=Math.max(0,t.attack);continue}
   // Preserve the fraction of a tick past the firing time. Ground and
   // anti-air weapons share one cooldown on a building.
   if(t.attack<=1e-9){
    shoot(t,type,lock)
    t.attack=Math.max(0,t.attack+lock.weapon.interval)
   }
  }
 }
 return {target,hurt,step}
}

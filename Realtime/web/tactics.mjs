// Host-only enemy actions. A map owns the bindings, timings, radii and tuning.
const near=(a,b,r)=>Math.hypot(a.x-b.x,a.y-b.y)<=r
const live=u=>u.hp>0&&!u.benched
export function createTactics(map,s,{spawn,hurt,fx,effect,random=Math.random}){
 const rules=map.tactics||{}
 s.zones=[]
 function init(e){
  const ids=e.skills??map.types[e.kind]?.skills??[]
  e.traits=ids.filter(id=>rules[id]).map(id=>{
   const rule=rules[id],power=rule.powers?.[(e.ranks?.[id]??1)-1]??rule.power
   return {...rule,id,power,...rule.atRank?.[(e.ranks?.[id]??1)-1]}
  })
  e.casts=e.traits.filter(a=>a.cd).map((a,i)=>({a,at:Math.max(s.time,e.wait||0)+1+i*3}))
  e.supportCast=e.casts.some(({a})=>a.support)
  if(e.maxMana!=null)e.manaAt=s.time
  e.ambient=e.traits.filter(a=>a.radius!=null&&!a.cd)
  e.onHit=e.traits.filter(a=>['critical','bash','leech','siphon','chill','splash'].includes(a.op))
  for(const a of e.traits){
   if(a.op==='attackBonus')e.damage=(e.damage||0)+a.power
   if(a.op==='moveBonus')e.move=Math.min(a.max,(e.move||0)+a.power)
   if(a.op==='regen')e.regen=(e.regen||0)+a.power
   if(a.op==='manaRecovery')e.manaRegen=(e.manaRegen||0)*(1+a.power)
   if(a.op==='rebirth')e.rebirth=a
   if(a.op==='block')effect?.(e,a.id)
   if(a.op==='range')e.range+=a.power
   if(a.op==='evade')e.evade=a.chance
   if(a.op==='block'||a.op==='barrier')e.resist=Math.max(e.resist||0,a.power)
   if(a.op==='protected')e.immortal=true
  }
  e.pulseAt=0
 }
 const targets=(e,p,r)=>s.heroes.filter(h=>live(h)&&(h.room||0)===e.room&&near(p,h,r))
 const friends=(e,r)=>r===0?[e]:s.enemies.filter(v=>live(v)&&e.room===v.room&&near(e,v,r))
 function field(e){
  if(e.maxMana!=null&&e.manaRegen){
   e.mana=Math.min(e.maxMana,e.mana+e.manaRegen*(s.time-e.manaAt))
   e.manaAt=s.time
  }
  if(e.pulseAt>s.time)return
  e.pulseAt=s.time+1
  for(const a of e.ambient){
   if(a.op==='drums'&&!e.drums){effect?.(e,a.id);e.drums=true}
   if(['vulnerable','frost','drain','manaField','burn'].includes(a.op)){
    for(const h of targets(e,e,a.radius)){
     if(a.op==='vulnerable'){h.exposed=s.time+1.05;h.vulnerability=a.power}
     if(a.op==='frost')h.chilled=s.time+1.05
     if(a.op==='drain')hurt(h,e,h.maxHp*a.power)
     if(a.op==='manaField')h.mana=Math.max(0,h.mana-a.power)
     if(a.op==='burn'){fx('blast',e.x,e.y);hurt(h,e,a.power)}
    }
    continue
   }
   if(a.op==='splash')continue
   for(const v of friends(e,a.radius)){
    if(a.op==='haste'){
     v.swift=s.time+1.05;v.haste=a.speed
     v.hp=Math.min(v.maxHp,v.hp+(a.regen||0))
    }
    if(a.op==='spring')v.hp=Math.min(v.maxHp,v.hp+(a.fraction?v.maxHp*a.fraction:a.power))
    if(a.op==='armor'){v.plated=s.time+1.05;v.plate=a.power}
    if(a.op==='drums'){v.inspired=s.time+1.05;v.bonus=a.power}
    if(a.op==='vampirism'&&!v.mechanical&&!v.structure&&!map.combat?.types?.[v.kind]?.missile){
     // Identical auras refresh each other. Do not stack one per carrier.
     v.leechRate=Math.max(v.leechUntil>s.time?v.leechRate:0,a.power)
     v.leechUntil=s.time+1.05
    }
    if(a.op==='reflect'){v.spikes=s.time+1.05;v.returnRate=a.power}
   }
  }
  if(e.spin>s.time){
   fx('nova',e.x,e.y)
   for(const h of targets(e,e,e.blade.radius))hurt(h,e,e.blade.power)
  }
 }
 function zone(e,p,a,after){
  if(s.zones.length>=32)return
  s.zones.push({x:p.x,y:p.y,r:a.radius,at:s.time+after,room:e.room,id:e.id,power:a.power,stun:a.stun})
 }
 function tick(){
  const pending=[]
  for(const z of s.zones){
   const e=s.enemies.find(v=>v.id===z.id&&live(v))
   if(!e)continue
   if(s.event&&!e.special||s.time<z.at){pending.push(z);continue}
   fx('blast',z.x,z.y)
   for(const h of targets(e,z,z.r)){
    if(z.stun&&!(h.invulnerable>0)&&!h.spellImmune)h.stun=Math.max(h.stun||0,z.stun)
    hurt(h,e,z.power)
   }
  }
  s.zones=pending
 }
 // Pick a wounded ally within casting distance, then resolve each jump from
 // its predecessor. A unit can receive a particular cast only once.
 function chainHeal(e,a){
  const pool=s.enemies.filter(v=>live(v)&&v.room===e.room&&v.hp<v.maxHp&&
   !v.structure&&!v.mechanical&&!v.immortal&&!(v.wait>s.time))
  let from=e,power=a.power,used=false
  for(let i=0;i<a.count;i++){
   const range=i?a.jump:a.range
   let best=-1
   for(const [j,v] of pool.entries()){
    if(!near(from,v,range))continue
    if(best<0||v.hp/v.maxHp<pool[best].hp/pool[best].maxHp)best=j
   }
   if(best<0)break
   const [u]=pool.splice(best,1)
   u.hp=Math.min(u.maxHp,u.hp+power)
   fx('heal',u.x,u.y)
   power*=1-a.loss
   used=true;from=u
  }
  return used
 }
 function cast(e,h){
  for(const c of e.casts){
   const a=c.a
   if(c.at>s.time||(a.cost??0)>(e.mana??0)||(!a.support&&(!h||!near(e,h,a.range||1200))))continue
   const party=()=>targets(e,e,a.radius||a.range||1000)
   switch(a.op){
    case 'chainHeal':
     if(!chainHeal(e,a)){c.at=s.time+1;continue}
     break
    case 'armorBreak':
     if(h.buffs?.[a.id])continue
     h.buffs??={}
     h.buffs[a.id]={left:a.duration,mods:{armor:-a.power}}
     fx('freeze',h.x,h.y);break
    case 'manaBurn':{
     const lost=Math.min(h.mana??0,a.power)
     if(!lost)continue
     h.mana-=lost;hurt(h,e,lost);fx('bolt',e.x,e.y,h.x,h.y);break
    }
    case 'heal':case 'ritual':{
     const pool=friends(e,900).filter(v=>v.hp<v.maxHp&&!v.immortal).sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp)
     if(!pool.length){c.at=s.time+1;continue}
     for(const v of pool.slice(0,a.count||1)){
      v.hp=Math.min(v.maxHp,v.hp+a.power*(a.op==='ritual'?v.maxHp:1));fx('heal',v.x,v.y)
     }
     break
    }
    case 'ward':
     if(e.hp>e.maxHp*.55)continue
     e.ward=s.time+a.duration;fx('nova',e.x,e.y);break
    case 'shield':e.protection=s.time+a.duration;e.guard=a.power;fx('freeze',e.x,e.y);break
    case 'rage':e.rage=s.time+a.duration;e.fury=a.power;fx('heavy',e.x,e.y);break
    case 'weaken':
     for(const u of a.radius?party():[h]){u.weakUntil=s.time+a.duration;u.weakRate=a.power;fx('freeze',u.x,u.y)}
     break
    case 'root':
     h.rooted=s.time+a.duration;fx('freeze',h.x,h.y);break
    case 'lifeDrain':{
     const before=h.hp
     fx('bolt',h.x,h.y,e.x,e.y);hurt(h,e,a.power)
     e.hp=Math.min(e.maxHp,e.hp+Math.max(0,before-h.hp))
     break
    }
    case 'chain':case 'bolt':case 'quake':{
     const group=a.op==='quake'?party():a.op==='chain'?party().slice(0,a.count):a.radius?targets(e,h,a.radius):[h]
     if(!group.length)continue
     let prev=e
     for(const u of group){
      fx(a.op==='quake'?'quake':'bolt',prev.x,prev.y,u.x,u.y);prev=u
      if(a.stun&&!(u.invulnerable>0))u.stun=Math.max(u.stun||0,a.stun)
      hurt(u,e,a.power)
     }
     break
    }
    case 'spin':
     e.spin=s.time+a.duration;e.blade=a;break
    case 'summon':case 'raise':
     for(let i=0;i<a.count;i++){
      const kind=a.kind||e.kind
      const u=spawn(kind,{x:e.x+Math.cos(i*Math.PI)*180,y:e.y+Math.sin(i*Math.PI)*180},
       {room:e.room,owner:e.owner,anchored:e.anchored,expires:s.time+a.duration,master:e.id,gold:0})
      // Raised copies cannot recursively create further copies.
      u.casts=[];if(!a.kind){
       u.hp=u.maxHp=Math.ceil(e.maxHp*.25);u.damage=e.damage*.4
       u.diceMean=e.diceMean;u.diceScale=(e.diceScale??1)*.4
      }
     }
     fx('portal',e.x,e.y);break
    case 'impact':
     zone(e,h,a,a.delay);fx('warn',h.x,h.y);break
    case 'storm':
     for(let i=1;i<=a.duration;i++)zone(e,h,a,i)
     fx('warn',h.x,h.y);break
    case 'barrage':
     for(let i=0;i<a.count;i++){
      const angle=random()*2*Math.PI,r=Math.sqrt(random())*a.spread
      zone(e,{x:h.x+r*Math.cos(angle),y:h.y+r*Math.sin(angle)},a,a.delay+i*a.interval)
     }
     fx('warn',h.x,h.y);break
    default:continue
   }
   if(a.cost)e.mana-=a.cost
   effect?.(e,a.id)
   c.at=s.time+a.cd
   return true
  }
  return false
 }
 function attackPower(e,damage){
  return damage*(e.rage>s.time?1+e.fury:1)*(e.inspired>s.time?1+e.bonus:1)
 }
 function strike(e,h,damage){
  let n=attackPower(e,damage),leech=e.leechUntil>s.time?e.leechRate:0
  for(const a of e.onHit){
   if(a.op==='critical'&&random()<a.chance)n*=a.power
   if(a.op==='bash'&&random()<a.chance)n+=a.power
   if(a.op==='chill')h.chilled=s.time+a.duration
   if(a.op==='siphon')h.mana=Math.max(0,h.mana-a.power)
   if(a.op==='leech')leech+=a.power
   if(a.op==='splash')for(const v of targets(e,h,a.radius))if(v!==h)hurt(v,e,n*a.power,'attack')
  }
  const old=h.hp
  hurt(h,e,n,'attack')
  if(leech&&live(e))e.hp=Math.min(e.maxHp,e.hp+Math.max(0,old-h.hp)*leech)
 }
 return {init,field,cast,tick,strike,attackPower}
}

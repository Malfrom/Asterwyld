// The host owns the pool. Slot order is the order of the session participants.
const modes=['unique','repeat','random','double']
export function visibleRoster(roster){
 return roster.selectable.filter(k=>k!==roster.draft?.hidden)
}
export function available(d,kind){
 return d.mode==='repeat'||!d.picks.some(p=>p.kind===kind||p.reserve===kind)
}
export function choosing(d,index){
 return d && (d.waiting||!d.picks[index].kind)
}
export function validDraft(d,n,r){
 const cfg=r.draft
 if(!cfg||!d||!Array.isArray(d.picks)||d.picks.length!==n||
    d.training!==undefined&&(!cfg.practice||d.training!==true||d.mode!=='repeat')||
    (d.mode!==null||!d.waiting)&&!cfg.modes.includes(d.mode)||
    !Number.isFinite(d.left)||d.left<0||d.left>cfg.seconds||
    ![d.open,d.waiting,d.secret].every(v=>typeof v==='boolean'))return false
 const seen=new Set()
 return d.picks.every(p=>{
  if(!p||![0,1,2].includes(p.flag)||p.kind!==null&&!r.selectable.includes(p.kind)&&!(d.training&&p.kind===cfg.practice)||
     p.reserve!==null&&(!p.kind||d.mode!=='double'||!visibleRoster(r).includes(p.reserve)))return false
  for(const k of [p.kind,p.reserve]){
   if(!k||k===cfg.hidden||d.mode==='repeat')continue
   if(seen.has(k))return false
   seen.add(k)
  }
  return true
 })
}
export function canRepick(s,h,g,cfg){
 const d=s.draft,p=d?.picks[h.index]
 return !!(p?.kind&&d.open&&!d.waiting&&d.mode!=='double'&&p.flag<2&&
  h.hp>0&&!h.benched&&!s.event&&s.phase==='fight'&&s.stage!=='scene'&&
  (p.flag!==1||h.gold>=cfg.rerollGold)&&h.bag.some(o=>o?.id===g.revive.item))
}
export function createDraft(s,r,g,{make,remove,random=Math.random}){
 const cfg=r.draft,pool=visibleRoster(r)
 if(!cfg.modes?.length||!cfg.modes.every(m=>modes.includes(m))||!cfg.modes.includes(cfg.defaultMode)||
    !pool.includes(cfg.keyHero)||!r.selectable.includes(cfg.hidden)||pool.length<s.heroes.length*(cfg.modes.includes('double')?2:1)||
    ![cfg.seconds,cfg.delayMs,cfg.windowMs,cfg.odds,cfg.rerollGold,cfg.closeTier,cfg.closeDelay].every(x=>Number.isSafeInteger(x)&&x>=0)||
    !cfg.odds||!Number.isInteger(cfg.creditSlot)||cfg.creditSlot<0||cfg.creditSlot>=r.selectable.length)throw TypeError('Неверные правила выбора')
 const picks=s.heroes.map(()=>({kind:null,reserve:null,flag:0}))
 const lobby=s.heroes.map(h=>h.kind)
 const d=s.draft={mode:null,left:cfg.seconds,waiting:true,open:true,secret:true,picks}
 const last=new Map()
 let clock=0,closeAt=null
 function checkReady(){
  d.waiting=d.waiting&&!picks.every((a,i)=>s.heroes[i].departed||a.kind&&(d.mode!=='double'||a.reserve))
 }
 function depart(i){
  last.delete(i)
  picks[i]={kind:null,reserve:null,flag:0}
  checkReady()
 }
 function grant(i,kind,flag=0,hidden=false,practice=false){
  const p=picks[i],reserve=!!p.kind,old=s.heroes[i]
  if(old.departed)return false
  last.delete(i)
  if(reserve){
   p.reserve=kind
   old.reserve=make(i,kind,{reserve:true})
  }else{
   p.kind=kind;p.flag=flag
   const h=make(i,kind,{random:flag===1,practice})
   // Income clocks, wood and kill counters belong to the player.
   for(const k of ['lumber','score','kills','goodsKills','raids','spent','auto','food'])h[k]=old[k]
   h.goodsState.seconds=old.goodsState.seconds
   s.heroes[i]=h
   if(hidden){
    h.gold=old.gold
    const receiver=s.heroes[cfg.creditSlot]??h
    if(!receiver.departed)receiver.gold=g.start.manualGold
    d.secret=d.mode==='repeat'
   }
  }
  checkReady()
  return true
 }
 function roll(i,flag=1){
  const candidates=pool.filter(k=>available(d,k))
  // Secret rolls are independent of the number of unclaimed portraits.
  const k=Math.floor(random()*cfg.odds)===cfg.odds-1?cfg.hidden:candidates[Math.floor(random()*candidates.length)]
  return grant(i,k,flag)
 }
 function mode(key){
  if(d.mode||!cfg.modes.includes(key))return false
  d.mode=key;d.left=0
  if(key==='random'){
   d.secret=false
   for(const [i,p] of picks.entries())if(!p.kind&&!s.heroes[i].departed)roll(i)
  }
  if(key==='double')d.open=false
  return true
 }
 function command(h,c){
  if(h.departed)return false
  const i=h.index,p=picks[i]
  if(c.action==='quick'){
   const active=lobby.filter((_,index)=>!s.heroes[index].departed)
   if(i!==0||d.mode||!active.every(k=>pool.includes(k)))return false
   if(!mode(new Set(active).size===active.length?'unique':'repeat'))return false
   lobby.forEach((kind,index)=>grant(index,kind))
   return true
  }
  if(c.action==='mode')return i===0&&mode(c.mode)
  if(!d.mode)return false
  if(c.action==='repick'){
   if(!canRepick(s,h,g,cfg))return false
   remove(h)
   p.kind=null
   if(p.flag===1)return roll(i,2)
   return true
  }
  if(p.kind&&(d.mode!=='double'||p.reserve))return false
  if(c.action==='random')return d.mode!=='double'&&roll(i)
  const prev=last.get(i)
  if(c.action==='down')return !p.kind&&d.secret&&prev?.kind===cfg.keyHero&&available(d,cfg.keyHero)&&grant(i,cfg.hidden,0,true)
  if(c.action!=='select'||!pool.includes(c.kind)||!available(d,c.kind))return false
  if(p.kind)return grant(i,c.kind)
  // Two packets can arrive on the same host tick. Keep the local click interval
  // when supplied, but require the host to have seen the matching first click.
  const age=c.elapsedMs??Math.round(clock-(prev?.at??0))
  if(!Number.isFinite(age)||age<0)return false
  if(prev?.kind===c.kind&&age>=cfg.delayMs&&age<=cfg.delayMs+cfg.windowMs)return grant(i,c.kind)
  last.set(i,{kind:c.kind,at:clock})
  return true
 }
 function step(dt){
  clock+=dt*1000
  if(!d.mode){
   d.left=Math.max(0,cfg.seconds-clock/1000)
   if(!d.left)mode(cfg.defaultMode)
  }
  if(s.tier>=cfg.closeTier&&d.open){
   closeAt??=s.time+cfg.closeDelay
   if(s.time+1e-7>=closeAt)d.open=false
  }
 }
 function training(h){
  if(h.index||d.mode||!cfg.practice||!r.heroes[cfg.practice]||!mode('repeat'))return false
  d.training=true
  return true
 }
 function reinforce(h){
  if(!d.training||picks[h.index].kind||h.reserve||h.departed||s.summons.some(u=>u.owner===h.id&&u.hp!==0))return false
  return grant(h.index,cfg.practice,2,false,true)
 }
 return {command,step,depart,training,reinforce}
}

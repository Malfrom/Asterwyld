// Optional map-defined encounters. Timelines run on the host simulation clock.
// UI clients only need the stage, deadline and replicated unit positions.
const offset=(p,[x,y])=>({x:p.x+x,y:p.y+y})
const live=u=>u.hp>0&&!u.benched
const reached=(time,at)=>time+1e-7>=at
const pick=units=>units[Math.floor(Math.random()*units.length)]
const circle=(p,r,deg)=>offset(p,[Math.cos(deg*Math.PI/180)*r,Math.sin(deg*Math.PI/180)*r])
export function createEncounters(map,s,{D,reg,place,spawn,landmark,signal,stage,unlock,fx,refresh,init,stats}){
 const c=map.encounters
 if(!c)return null
 const {keep,guard,hall,final,scene,podium}=c, center=reg(map.last.region), hub=reg(c.hub)
 const actor=id=>s.heroes.find(h=>h.id===id)
 const active=()=>s.heroes.filter(h=>!h.departed)
 const inside=(p,r)=>{
  const box=c.bounds[r]
  if(!box)return Math.hypot(p.x-reg(r).x,p.y-reg(r).y)<=360
  const [x,y,X,Y]=box
  return p.x>=x&&p.x<=X&&p.y>=y&&p.y<=Y
 }
 const empty=()=>!s.enemies.some(e=>live(e)&&e.owner===c.faction&&inside(e,keep.region))
 const onRing=(p,r,i)=>circle(p,r,c.ring.start+c.ring.step*i)
 function gather(p,r=0){
  for(const [i,h] of s.heroes.entries()){
   if(h.departed)continue
   h.room=0;h.arena=null;place(h,onRing(p,r,i))
  }
 }
 function profile(spec,n=spec.attributes[0]+spec.attributes[1]*D*active().length){
  const a={owner:c.faction,level:spec.level,str:n,agi:n,int:n,attributes:n,
   mana:n*stats.manaPerInt,extraHp:n*stats.hpPerStr,extraDamage:n*stats.attackPerPoint}
  if(spec.inventory&&D>=(spec.itemFrom??1))a.inventory=spec.inventory.slice()
  if(spec.skills){
   a.ranks=Object.fromEntries(spec.skills.filter(([,d])=>D>=d).map(([id,,rank])=>[id,rank]))
   a.skills=Object.keys(a.ranks)
  }
  return a
 }
 let portalAt=Infinity,clearCheck,pass,cut,ceremony,jumpAt,landing
 function enter(v){
  const p=reg(keep.region)
  s.completed.push(1);stage('firstBoss',keep.delay)
  s.frozen=s.deadline;portalAt=s.time+keep.portal
  s.drops=s.drops.filter(d=>!inside(d,keep.region))
  gather(p,keep.radius)
  landmark(v.id,{...profile(keep,v.attributes),...p,wait:s.frozen})
 }
 function clear(){
  if(!empty()){clearCheck.at=s.time+keep.poll;return}
  const h=actor(clearCheck.id)
  if(h&&!h.departed)h.score+=keep.score
  clearCheck=null
  signal('keepCleared');unlock([keep.gate]);s.completed.push(2);stage('westEntry')
 }
 function passage(key){
  const def=c.passes[key]
  pass={def,start:s.time,closed:0}
  gather(hub);stage(key,def.start+map.director.tasks[def.signal+'Exit'].after)
  s.frozen=s.time+def.freeze
 }
 function corridor(kind){
  const extra=c.corridor[kind].filter((_,i)=>D>=c.ranks[i])
  return {skills:[...new Set([...map.types[kind].skills,...extra])]}
 }
 function guards(){
  // Activate each room as its gate opens. Unreachable units must not
  // acquire targets or be selected by auto-attacks through the walls.
  landmark(map.guards[0],profile(guard))
  stage('guardian1')
 }
 function afterGuard(i,h){
  h.score+=guard.score
  unlock([map.gateOrder[i]])
  if(i===map.guards.length-1){signal('sideCleared');stage('northEntry')}
  else{landmark(map.guards[i+1],profile(guard));stage('guardian'+(i+2))}
 }
 function challenge(){
  stage('duel');landmark(map.hall,profile(hall))
  jumpAt=(Math.floor(s.time/hall.period)+1)*hall.period
 }
 function jump(){
  const e=s.enemies.find(e=>e.slot===map.hall&&live(e))
  if(!e)return
  if(reached(s.time,jumpAt)){
   jumpAt+=hall.period
   const target=pick([...s.heroes,...s.summons].filter(u=>!u.room&&(u.hp==null||live(u))&&inside(u,map.last.region)))
   if(target&&!(e.stun>0)){landing={target,at:s.time+hall.delay};fx('warn',target.x,target.y)}
  }
  if(landing&&reached(s.time,landing.at)){
   e.x=landing.target.x;e.y=landing.target.y;landing=null;fx('quake',e.x,e.y)
  }
 }
 function removePost(n){
  const source=s.enemies.find(e=>e.aura&&live(e))
  if(!source)return
  if(!s.enemies.some(e=>e.post&&live(e))){source.hp=0;return}
  source.skills=source.skills.filter(id=>!final.remove[n].includes(id))
  init(source)
 }
 function tint(e){
  const [red,blue]=final.tint,pct=Math.floor(100*e.hp/e.maxHp)
  if(pct<=blue)e.tint=2
  else if(pct<=red&&!e.tint)e.tint=1
 }
 function summonFinal(){
  const a=map.last
  for(const n of map.posts)landmark(n,{post:true,damage:0,owner:c.faction})
  spawn(a.kind,center,{...profile(final),boss:true,final:true,anchored:true,wait:s.deadline})
  spawn(a.aura,center,{aura:true,immortal:true,anchored:true,damage:0,owner:c.faction,skills:map.types[a.aura].skills.slice()})
  for(let i=0;i<a.count;i++)spawn(a.summons,onRing(center,final.addsRadius,i),
    {owner:final.addsOwner,anchored:true,wait:s.deadline,entangler:true})
  fx('boss',center.x,center.y)
 }
 function ensnare(){
  const spell=map.tactics[final.root]
  for(const e of s.enemies.filter(e=>e.entangler)){
   const h=pick(s.heroes.filter(h=>live(h)&&Math.hypot(e.x-h.x,e.y-h.y)<=final.reach))
   if(!h)continue
   h.rooted=s.time+spell.duration;fx('freeze',e.x,e.y,h.x,h.y)
   const cast=e.casts.find(k=>k.a.id===final.root)
   if(cast)cast.at=s.time+spell.cd
  }
 }
 function begin(h){
  stage('scene',scene.duration);s.sceneHero=h.id
  cut={start:s.time,winner:h.id,done:new Set(),next:0,sparks:0,thunder:0}
 }
 function bonus(h,value){
  for(const k of ['str','agi','int'])h.goodsState.permanent[k]+=value
  refresh(h);h.hp=h.maxHp;h.mana=h.maxMana;h.respawn=0
 }
 function depart(h){
  if(landing&&(landing.target===h||landing.target.owner===h.id))landing=null
  if(ceremony?.placed)placeWinners()
  if(!cut||s.sceneHero!==h.id)return
  // Transfer only the role in the scene. The kill still belongs to the winner.
  const next=active().find(live)??s.heroes[0]
  s.sceneHero=next.id
  if(cut.done.has('champion')&&!cut.done.has('reset')){
   bonus(h,-scene.bonus);place(next,h);bonus(next,scene.bonus)
  }
 }
 function cinematic(){
  const t=s.time-cut.start,b=scene.beats,h=actor(s.sceneHero)
  function once(key,action){
   if(!cut.done.has(key)&&reached(t,b[key])){cut.done.add(key);action()}
  }
  once('award',()=>{
   if(cut.winner===h.id)h.score+=hall.score
   gather(hub)
   for(const u of s.summons)Object.assign(u,hub)
  })
  once('echo',()=>{
   const p=offset(center,[scene.start,scene.start])
   cut.echo=spawn(scene.copy,p,{...profile({level:1},scene.bonus),boss:true,echo:true,skills:scene.skills,immortal:true})
   fx('portal',p.x,p.y)
  })
  once('champion',()=>{
   place(h,offset(center,[-scene.start,-scene.start]));bonus(h,scene.bonus)
   fx('level',h.x,h.y)
  })
  const e=cut.echo
  if(t>=b.approach&&t<b.clash){
   const d=scene.start+(scene.end-scene.start)*(t-b.approach)/(b.clash-b.approach)
   Object.assign(e,offset(center,[d,d]));place(h,offset(center,[-d,-d]));h.moving=true
  }
  once('clash',()=>{
   Object.assign(e,offset(center,[scene.end,scene.end]));place(h,offset(center,[-scene.end,-scene.end]))
   fx('quake',center.x,center.y)
  })
  once('restore',()=>{e.hp=e.maxHp;h.hp=h.maxHp;fx('heal',center.x,center.y)})
  if(t>=b.clash&&t<b.fall&&t>=cut.next){
   const strike=(cut.strike=(cut.strike||0)+1)%2
   const [u,v]=strike?[h,e]:[e,h]
   fx(strike?'sword':'heavy',u.x,u.y,v.x,v.y)
   v.hp=Math.max(1,v.hp-v.maxHp*(strike?.07:.05))
   cut.next=t+.69
  }
  once('fall',()=>{e.hp=0;fx('shatter',e.x,e.y);s.enemies=s.enemies.filter(u=>u!==e)})
  once('reset',()=>{place(h,center);bonus(h,-scene.bonus);fx('nova',h.x,h.y)})
  once('assemble',()=>gather(center,final.radius))
  once('ritual',()=>fx('quake',center.x,center.y))
  while(cut.sparks<scene.sparks&&reached(t,b.ritual+(cut.sparks+1)*scene.interval)){
   const p=circle(center,scene.radius,360*(++cut.sparks)/scene.sparks)
   fx('bolt',center.x,center.y,p.x,p.y)
  }
  while(cut.thunder<scene.thunder.length&&reached(t,scene.thunder[cut.thunder])){
   cut.thunder++;fx('blast',center.x,center.y)
  }
  once('arrival',summonFinal)
  if(reached(t,scene.duration)){cut=null;stage('final');ensnare()}
 }
 function death(h,e){
  if(e.slot===map.keep){clearCheck={id:h.id,at:s.time};clear()}
  const i=map.guards.indexOf(e.slot)
  if(i>=0)afterGuard(i,h)
  if(e.slot===map.hall)begin(h)
  if(e.post)removePost(e.slot)
  if(e.final){
   h.score+=final.score;signal('finalBossDead');s.completed.push(3)
   stage('results',map.ending.delay+map.ending.countdown)
   ceremony={at:s.time+map.ending.delay}
  }
 }
 function placeWinners(){
  const sorted=active().sort((a,b)=>b.score-a.score)
  sorted.forEach((h,i)=>{place(h,offset(center,podium.places[i]));h.room=0;h.arena=null})
 }
 function results(){
  const t=s.time-ceremony.at
  if(!ceremony.ranked&&reached(t,0)){
   ceremony.ranked=true
   for(const h of active())h.score+=h.kills+c.raidWeight*h.raids
  }
  if(!ceremony.placed&&reached(t,podium.delay)){
   ceremony.placed=true;s.frozen=ceremony.at+podium.delay+podium.freeze
   s.summons=s.summons.filter(u=>!inside(u,map.last.region))
   placeWinners()
  }
  if(!ceremony.cleared&&reached(t,podium.delay+podium.clear)){
   ceremony.cleared=true
   for(const h of active()){h.buffs={};h.stun=h.chilled=h.rooted=h.exposed=h.weakUntil=0;refresh(h)}
  }
 }
 function tick(){
  // The result timer is independent of the shared arena timers.
  if(ceremony&&reached(s.time,s.deadline)){stage('won');return}
  if(s.event)return
  if(cut){cinematic();return}
  if(ceremony)results()
  if(clearCheck&&reached(s.time,clearCheck.at))clear()
  if(reached(s.time,portalAt)&&!(s.frozen>s.time))for(const h of s.heroes){
   if(live(h)&&!h.room&&map.route.entry.some(n=>inside(h,n))){
    place(h,!s.enemies.some(e=>e.slot===map.keep&&live(e))&&empty()?hub:offset(reg(keep.region),keep.returnOffset))
    fx('portal',h.x,h.y)
   }
  }
  if(pass){
   const {def,start}=pass
   while(pass.closed<def.close.length&&reached(s.time-start,def.close[pass.closed][0])){
    const id=def.close[pass.closed++][1],index=s.open.indexOf(id)
    if(index>=0)s.open.splice(index,1)
    fx('heavy',...map.anchors[id])
   }
   if(reached(s.time-start,def.start)){pass=null;signal(def.signal)}
  }
  if(s.stage==='duel')jump()
 }
 return {inside,enter,passage,corridor,guards,challenge,tint,death,tick,depart,setDifficulty:value=>{D=value}}
}

import {createDirector} from './director.mjs'
import {createChampions} from './champions.mjs'
import {createGoods} from './goods.mjs'
import {createTactics} from './tactics.mjs'

const clamp=(v,a,b)=>Math.max(a,Math.min(v,b))
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)
const pair=([x,y])=>({x,y})
const around=(p,i,n,r)=>({x:p.x+r*Math.cos(i*2*Math.PI/n),y:p.y+r*Math.sin(i*2*Math.PI/n)})
const alive=e=>e.hp>0
const beside=(a,b,r)=>dist(a,b)<=r
const nearest=(all,p,r,allowed=alive)=>{
 let best=null
 for(const u of all)if(allowed(u)){
  const d=dist(u,p)
  if(d<=r){r=d;best=u}
 }
 return best
}

// Terrain is baked from a map's walkability mask. Flood only on a new click.
// A blocked destination resolves to its nearest reachable neighbour.
export function navigation({terrain,origin:[ox,oy],tile,anchors},open){
 const W=terrain[0].length,H=terrain.length
 const idx=(x,y)=>Math.floor((y-oy)/tile)*W+Math.floor((x-ox)/tile)
 const cell=i=>({x:ox+(i%W+.5)*tile,y:oy+(Math.floor(i/W)+.5)*tile})
 const mask=terrain.join('')
 const gates=Object.entries(anchors).map(([id,[x,y]])=>({id:+id,x,y}))
 function pass(x,y){
  return x>=ox&&x<ox+W*tile&&y>=oy&&y<oy+H*tile&&mask[idx(x,y)]!=='#'&&
   !gates.some(g=>!open.includes(g.id)&&Math.abs(g.x-x)<310&&Math.abs(g.y-y)<245)
 }
 function route(h,t){
  const first=idx(h.x,h.y),last=idx(t.x,t.y),q=[first],back=new Int32Array(W*H).fill(-1)
  back[first]=first
  let best=first,range=Infinity
  for(let k=0;k<q.length;k++){
   const i=q[k],a=cell(i),d=dist(a,t)
   if(d<range){best=i;range=d}
   if(i===last)break
   for(const j of [i-1,i+1,i-W,i+W]){
    if(back[j]!==-1)continue
    const b=cell(j)
    if(Math.abs(b.x-a.x)>tile||!pass(b.x,b.y))continue
    q.push(j);back[j]=i
   }
  }
  const path=[]
  for(let i=best;i!==first;i=back[i])path.push(cell(i))
  path.reverse()
  if(best===last&&pass(t.x,t.y))path.push({x:t.x,y:t.y})
  return path
 }
 return {pass,route}
}

export function createCampaign(map,roster,goods,players,mode=Object.keys(map.director.modes)[0]){
 if(!Array.isArray(players)||players.length<1||players.length>map.maxPlayers||new Set(players.map(p=>p.id)).size!==players.length||
   players.some(p=>typeof p.id!=='string'||!p.id||p.id.length>96||typeof p.name!=='string'||!roster.selectable.includes(p.kind)))throw TypeError('Неверный состав отряда')
 const director=createDirector(map.director),champ=createChampions(roster),items=createGoods(goods)
 const schedule=director.createState({mode,slots:players.length})
 const cfg=map.difficulty,reg=n=>pair(map.regions[n]),fixed=n=>pair(map.fixed[n].at)
 const D=map.director.modes[mode].D
 const base={...fixed(map.core),hp:map.fixed[map.core].hp,maxHp:map.fixed[map.core].hp,attack:0,shield:0}
 const s={time:0,mode,phase:'fight',stage:'defense',heroes:[],enemies:[],core:base,summons:[],drops:[],open:[],completed:[],fx:[],notes:[],seq:0,wave:0,tier:1,deadline:0,targets:[],event:null,shops:[],lanes:players.length,defense:false,roomWins:[]}
 const nav=navigation(map,s.open)
 let serial=0,order=0,transition=0
 const fx=(key,x,y,tx=x,ty=y)=>{s.fx.push({seq:++s.seq,key,x,y,tx,ty,at:s.time});if(s.fx.length>34)s.fx.shift()}
 const note=(text,key='ready',pos=base)=>{
  s.notes.unshift({seq:++s.seq,text,at:s.time})
  if(s.notes.length>5)s.notes.pop()
  fx(key,pos.x,pos.y)
 }
 function stage(key,wait=0){
  s.stage=key;s.deadline=wait?s.time+wait:0
  note(map.objective[key],key==='lost'?'defeat':key==='won'?'victory':'clear')
  if(['won','lost'].includes(key))s.phase=key
 }
 const unlock=ids=>{for(const id of ids)if(!s.open.includes(id))s.open.push(id)}
 const home=h=>place(h,reg(s.stage==='firstBoss'?2:['final','duel','results'].includes(s.stage)?12:s.completed.includes(2)?38:map.spawn))
 function place(h,p){
  h.path=[];h.dx=h.dy=0;h.focus=0;h.x=p.x;h.y=p.y;h.moving=false
 }
 function heal(h){
  h.hp=h.maxHp;h.mana=h.maxMana;h.respawn=0
  for(const a of h.skills)if(!a.passive)a.cd=0
 }
 function group(p,r=300){
  s.heroes.forEach((h,i)=>{place(h,around(p,i,s.heroes.length,r));heal(h);h.arena=null;h.room=0})
 }
 function level(h){
  if(h.level>=cfg.maxLevel)return
  champ.level(h);if(h.reserve&&h.reserve.level<h.level)champ.level(h.reserve);fx('level',h.x,h.y)
 }
 function summon(h,x,y,duration,damage,options={}){
  if(s.summons.length>=96)s.summons.shift()
  s.summons.push({id:++serial,owner:h.id,x,y,damage,attack:0,until:s.time+duration,range:options.range||440,interval:options.interval||1.1,stationary:!!options.stationary,splash:options.splash||0,targets:options.targets||1,slow:options.slow||0})
 }
 const tactics=createTactics(map,s,{spawn,hurt,fx})
 const ctx={get heroes(){return s.heroes},get enemies(){return s.enemies},get time(){return s.time},hit,fx,summon,level,stats:champ.stats,home}
 for(const [index,p] of players.entries()){
  const h={id:p.id,name:p.name.slice(0,32),kind:p.kind,level:1,kills:0,raids:0,score:0,attack:0,respawn:0,xp:0,next:cfg.startingXp,auto:false,facing:1,spent:[],index}
  place(h,around(pair(map.start),index,players.length,120))
  items.init(h,{difficulty:D});champ.init(h)
  s.heroes.push(h)
 }
 function drop(item,p,expires=null){
  if(!item)return
  if(s.drops.length>=75)s.drops.shift()
  s.drops.push({id:++serial,x:p.x,y:p.y,item,expires})
 }
 for(const v of goods.ground)drop(v.id,v)
 function spawn(kind,p,attrs={}){
  const t=map.types[kind]??{hp:900,damage:45,level:1,move:300,range:180,interval:1.6,gold:100,armor:0}
  const hp=Math.max(1,Math.round((attrs.hp||t.hp)*(attrs.mult||1)))
  const hard=attrs.boss||attrs.structure
  const e={id:++serial,x:p.x,y:p.y,kind,level:t.level||1,maxHp:hp,
   move:clamp(t.move,170,490),armor:Math.min(t.armor,cfg.armorCap),attack:.7,interval:clamp(t.interval,.65,2.1),
   damage:Math.min(t.damage,cfg.damageCap+t.damage*cfg.damageScale)*(1+(D-1)*.18),
   range:clamp(t.range,130,980),regen:Math.min(t.regen||0,hp*.001),gold:t.gold||100,
   stun:0,slow:0,pulse:hard?6:0,room:0,mana:t.mana||0,...attrs,hp}
  tactics.init(e)
  s.enemies.push(e)
  return e
 }
 function landmark(n,opts={}){
  const u=map.fixed[n]
  const structure=map.towerKinds.includes(u.kind)||u.kind===map.source||map.posts.includes(n)
  return spawn(u.kind,fixed(n),{hp:u.hp,slot:n,structure,boss:!structure,anchored:true,...opts})
 }
 function openLane(l){
  for(const id of [...l.towers,l.source]){
   const n=Number(id.slice(1))
   landmark(n,{link:id,range:map.difficulty.attackDistance,damage:id===l.source?0:250})
  }
 }
 for(const lane of map.director.lanes.slice(0,players.length))openLane(lane)
 function signal(key,payload={},actor){
  for(const event of director.signal(schedule,key,payload))dispatch(event,actor)
 }
 function count(kind,n,p,props={},radius=175){
  for(let i=0;i<n;i++)spawn(kind,around(p,i,n,radius),props)
 }
 function hit(h,e,damage,fromBase=false){
  if(!fromBase&&h&&(h.room||0)!==e.room)return
  if(!h||!alive(e)||!Number.isFinite(damage)||damage<=0||(e.immortal&&!e.special)||e.wait>s.time)return
  if(e.ward>s.time||e.evade&&Math.random()<e.evade)return
  if(!fromBase&&h.weakUntil>s.time)damage*=1-h.weakRate
  damage*=1-(e.resist||0)
  let armor=e.armor+(e.plated>s.time?e.plate:0)+(e.protection>s.time?e.guard:0)
  if(e.final)armor+=s.enemies.filter(v=>v.post&&alive(v)).length*5
  const amount=Math.max(1,Math.round(damage*(armor>=0?1/(1+.06*armor):2-.94**-armor)))
  const reflected=!fromBase&&e.spikes>s.time?Math.min(e.hp,amount)*e.returnRate:0
  e.hp=Math.max(e.immortal?1:0,e.hp-amount)
  e.flash=s.time
  if(!e.hp)death(h,e)
  if(reflected>0&&h.hp>0)hurt(h,null,reflected)
 }
 function death(h,e){
  if(e.dead)return
  e.dead=true;h.kills++;h.score+=e.boss?500:e.level||1
  if(e.owner===10)h.raids++
  fx(e.structure?'shatter':'death',e.x,e.y)
  champ.killed(h,e)
  items.kill(h,ctx,e.gold||0,e.train?map.training.reward:0)
  for(const a of s.heroes)if(alive(a)&&a.level<cfg.maxLevel&&(a===h||(a.room||0)===e.room&&beside(a,e,2000))){
   a.xp+=Math.max(1,Math.round((5*e.level+5)*.21))
   while(a.xp>=a.next&&a.level<cfg.maxLevel){
    const was=a.level;a.xp-=a.next;level(a);a.next=cfg.startingXp+20*(a.level-1)
    if(a.level===was)break
   }
  }
  if(e.link){
   signal('destroy',{id:e.link})
   s.lanes=schedule.lanes.filter(l=>l.open).length
  }
  if(e.north)signal(e.slot===map.north[0]?'westDestroyed':'eastDestroyed')
  if(e.slot===map.keep){h.score+=250;transition=s.time+3}
  const g=map.guards.indexOf(e.slot)
  if(g>=0){
   unlock([map.gateOrder[g]])
   if(g+1<map.guards.length){landmark(map.guards[g+1]);stage('guardian'+(g+2))}
   else{signal('sideCleared');stage('northEntry')}
  }
  if(e.slot===map.hall){
   h.score+=250;stage('scene',8);group(reg(38));s.sceneHero=h.id
  }
  if(e.post&&!s.enemies.some(a=>a.post&&alive(a)))for(const a of s.enemies)if(a.aura)a.hp=0
  if(e.final){h.score+=1000;signal('finalBossDead');s.completed.push(3);stage('results',map.ending.delay+map.ending.countdown)}
  if(e.loot)drop(e.loot,e)
  if(e.arena!=null&&!s.enemies.some(a=>alive(a)&&a.arena===e.arena)){
   const r=map.arenas[e.arena]
   if(r.bonus){
    for(const k of ['str','agi','int'])h.goodsState.permanent[k]+=r.bonus
    items.refresh(h,ctx)
   }
   if(r.item)drop(r.item,e)
   if(r.unit)s.roomWins.push(e.arena)
   note(r.name+' · испытание пройдено','victory',h)
  }
  if(e.duel&&!s.enemies.some(a=>a.duel&&alive(a))){
   const id=s.event?.objective
   if(id){s.completed.push(id);note('Дополнительная цель выполнена','victory',h)}
  }
  if(!s.event&&h.arena==null&&!s.completed.includes(1))for(const q of map.duels){
   if(h[q.field]>=q.count&&!s.completed.includes(map.duels.indexOf(q)+4))signal(q.signal,{},h)
   if(s.event)break
  }
 }


 function startEvent(kind,seconds,who,objective){
  s.event={kind,end:s.time+seconds,who:who?.id,objective}
  for(const h of s.heroes)if(!who||h===who){
   h.saved={x:h.x,y:h.y,room:h.room||0};h.benched=false;heal(h)
   h.room=kind==='trial'?15+h.index:31
   place(h,around(reg(h.room),h.index,s.heroes.length,kind==='trial'?160:400))
  }
 }
 function restore(){
  s.enemies=s.enemies.filter(e=>!e.special)
  for(const h of s.heroes)if(h.saved){
   if(s.event?.kind==='survival'&&!h.benched)items.reward(h,ctx,50000,0)
   if(s.event?.kind==='trial')h.lumber=0
   place(h,h.saved);h.room=h.saved.room;delete h.saved;h.benched=false;heal(h)
  }
  s.event=null
 }
 function train(h){
  const ev=s.event
  const k=ev.units[h.training%ev.units.length]
  h.training++
  count(k,ev.count,reg(h.room),{train:true,special:true,room:h.room,target:h.id},360)
 }
 function dispatch(v,actor){
  const at=v.region?reg(v.region):base
  const props={owner:v.owner,target:v.target}
  switch(v.type){
   case 'wave':
    if(s.lastWave!==v.at){s.wave++;s.lastWave=v.at;fx('wave',at.x,at.y)}
    v.kinds.forEach((k,i)=>count(k,v.countEach,at,{...props,mult:1+(v.tier-1)*.15},110+90*i))
    break
   case 'tier':s.tier=v.tier;note('Войска противника · ранг '+v.tier,'warn');break
   case 'warning':note('Через 5 секунд вторжение','danger');break
   case 'raid':note('Вторжение '+v.number,'boss');count(v.kind,v.count,at,props);break
   case 'north':case 'reinforcement':count(v.kind,v.count,at,props);break
   case 'retaliation':count(v.kind,v.count,fixed(Number(v.from.slice(1))),props);break
   case 'elite':spawn(v.kind,at,{...props,boss:true,mult:1+v.attributes/200,level:v.level||1});break
   case 'air':case 'corridor':
    for(const n of v.regions)count(v.kind,v.countEach,reg(n),props)
    break
   case 'cast':case 'ambush':{
    const list=s.heroes.filter(alive)
    if(!list.length)break
    const h=list[order++%list.length]
    if(v.type==='cast'){fx('bolt',h.x,h.y-520,h.x,h.y);hurt(h,{x:h.x,y:h.y-500,hp:1},h.maxHp*.12)}
    else count(v.kind,v.count,h,{...props,target:h.id},350)
    break
   }
   case 'gates':
    unlock(v.open)
    if(s.stage==='defense')stage('crossing')
    else if(s.stage==='westTrial'){stage('guardian1');landmark(map.guards[0])}
    else if(s.stage==='northTrial')stage('hall')
    break
   case 'vulnerable':
    stage('towers')
    for(const n of map.north)landmark(n,{north:true,range:845})
    break
   case 'finalWarning':
    stage('countdown',v.after);base.shield=v.after;break
   case 'cinematic':
    stage('siege',v.seconds);s.summons=[];group(reg(map.spawn))
    base.hp=base.maxHp
    s.frozen=s.time+v.seconds
    break
   case 'formation':
    base.garrison=true
    for(const side of v.bySide){
     const angle=side.degreesStart+side.degreesStep*(side.rays-1)/2
     for(let i=0;i<side.rays;i++)v.radii.forEach((r,j)=>{
      spawn(side.byRadius[j],around(base,side.degreesStart+side.degreesStep*i,360,r),props)
     })
     for(let i=0;i<v.grid[0];i++)for(let j=0;j<v.grid[1];j++)
      spawn(side.gridUnit,around(base,angle+(j-2)*5,360,1450+i*v.spacing),props)
    }
    for(const a of v.extra.angles)spawn(v.extra.unit,around(base,a,360,v.extra.radius),props)
    break
   case 'entry':
    if(s.stage==='siege')stage('entry')
    break
   case 'commanders':
    v.ids.forEach((n,j)=>spawn(map.fixed[n].kind,around(base,j,4,2100),{boss:true,owner:v.owner,target:v.target}))
    break
   case 'boss':
    s.completed.push(1);stage('firstBoss');group(reg(2),500)
    landmark(v.id,{mult:1+v.attributes/10000})
    break
   case 'survivalIntro':case 'trialIntro':
    note(v.type==='survivalIntro'?'Испытание выживания':'Индивидуальные испытания','warn');break
   case 'survival':
    startEvent('survival',v.seconds)
    spawn(map.survival,reg(31),{immortal:true,boss:true,special:true,room:31,wait:s.time+v.unlockAfter,damage:280,
     patrol:map.patrol&&{start:s.time+v.unlockAfter,index:0}})
    break
   case 'trial':
    startEvent('trial',v.seconds)
    Object.assign(s.event,{count:v.count,units:v.units})
    for(const h of s.heroes){h.training=0;train(h)}
    break
   case 'duel':
    if(!actor)break
    startEvent('duel',v.limit+v.intro,actor,v.enemies.length===1?4:5)
    v.enemies.forEach((n,i)=>spawn(map.fixed[n].kind,around(reg(v.region),i,v.enemies.length,210),
     {boss:true,duel:true,room:v.region,special:true,loot:map.drops[n],wait:s.time+v.intro}))
    break
   case 'duelEnd':case 'trialEnd':case 'survivalEnd':
    restore();note('Возвращение в крепость','portal');break
  }
 }
 function toRoom(h,id){
  const a=map.arenas[id]
  if(!a||h.arena!=null||s.event||!beside(h,reg(map.arenaEntry),500)||h.spent.includes(id)||s.roomWins.includes(id))return false
  if(s.heroes.filter(u=>u.arena===id).length>=(a.copies?1:2))return false
  h.arena=id;h.room=a.region
  if(a.copies)h.spent.push(id)
  place(h,around(reg(a.region),3,4,330))
  const opts={room:a.region,arena:id,wait:s.time+map.intro,boss:true}
  if(a.copies){
   for(let i=0;i<a.copies;i++){
    let u=a.copies===1?h:s.heroes[i]
    if(!u){
     u={kind:a.pool[Math.floor(Math.random()*a.pool.length)],level:h.level}
     champ.init(u)
    }
    spawn(u.kind,around(reg(a.region),i,a.copies,300),{...opts,level:u.level,hp:u.maxHp*a.factor,damage:u.damage*a.factor,range:u.range})
   }
  }else if(!s.enemies.some(e=>alive(e)&&e.arena===id))spawn(map.fixed[a.unit].kind,reg(a.region),opts)
  fx('portal',h.x,h.y);return true
 }
 function leave(h){
  if(h.arena!=null){
   const id=h.arena
   if(map.arenas[id].copies)s.enemies=s.enemies.filter(e=>e.arena!==id)
   h.arena=null;h.room=0;home(h);return true
  }
  if(h.saved&&s.event?.kind==='duel'){signal('duelEnd');return true}
  return false
 }
 function taskTargets(){
  if(map.route[s.stage])return map.route[s.stage].map(n=>reg(n))
  if(['countdown','siege','results'].includes(s.stage))return [base]
  return s.enemies.filter(e=>alive(e)&&(e.link&&e.kind===map.source||e.north||e.slot===map.keep||map.guards.includes(e.slot)||e.slot===map.hall||e.final)).map(e=>({x:e.x,y:e.y}))
 }
 function missions(){
  if(s.completed.includes(1)&&!s.event)for(const h of s.heroes){
   if(alive(h)&&!h.room&&map.route.entry.some(n=>beside(h,reg(n),360))){
    home(h);fx('portal',h.x,h.y)
   }
  }
  const reach=map.route[s.stage]?.some(n=>s.heroes.some(h=>alive(h)&&!h.room&&beside(h,reg(n),360)))
  if(reach){
   if(s.stage==='crossing')signal('enterNorth')
   else if(s.stage==='entry')signal('enterKeep')
   else if(s.stage==='westEntry'||s.stage==='northEntry'){
    const west=s.stage==='westEntry'
    signal(west?'passA':'passB');group(reg(38));stage(west?'westTrial':'northTrial',44)
   }else if(s.stage==='hall'){
    stage('duel');landmark(map.hall,{jump:30,mult:1+(3000+250*D*s.heroes.length)/10000})
   }
  }
  if(s.stage==='firstBoss'&&transition&&s.time>=transition&&!s.enemies.some(e=>e.owner===9&&alive(e)&&beside(e,reg(2),1800))){
   signal('keepCleared');unlock([10]);s.completed.push(2);stage('westEntry')
  }
  if(s.stage==='scene'&&s.time>=s.deadline){
   stage('final')
   const a=map.last,p=reg(a.region)
   group(p,450)
   for(const n of map.posts)landmark(n,{post:true,damage:0})
   spawn(a.kind,p,{boss:true,final:true,anchored:true,mult:1+(4500+250*D*s.heroes.length)/10000})
   spawn(a.aura,p,{aura:true,immortal:true,anchored:true,damage:0})
   count(a.summons,a.count,p,{owner:9,anchored:true},800)
  }
  if(s.stage==='results'&&s.time>=s.deadline)stage('won')

  if(s.event?.kind==='trial'&&s.time<s.event.end){
   for(const h of s.heroes)if(h.saved&&!h.benched&&s.enemies.filter(e=>alive(e)&&e.room===h.room).length<=1)train(h)
  }
  if(s.event?.kind==='survival'&&s.heroes.every(h=>h.benched))signal('noSurvivors')
  s.targets=taskTargets()
 }


 function hurt(h,e,amount){
  if(!alive(h)||h.invulnerable>0||h.benched)return
  champ.hurt(h,ctx,e,amount*(h.exposed>s.time?1+h.vulnerability:1))
  if(h.hp>0)return
  h.hp=0;h.moving=false;fx('fallen',h.x,h.y)
  if(h.saved){
   h.benched=true
   if(s.event?.kind==='duel')signal('duelEnd')
   else {heal(h);place(h,reg(map.spawn));items.pickup(h,ctx,goods.revive.item)}
   return
  }
  leave(h)
  const revive=h.reviveIn>0?{seconds:h.reviveIn,home:false}:items.death(h,ctx)
  h.reviveIn=0;h.respawn=revive.seconds;h.toBase=revive.home
 }
 function move(u,p,d){
  const r=dist(u,p)
  if(r<.01)return true
  const t=Math.min(1,d/r)
  u.x+=(p.x-u.x)*t;u.y+=(p.y-u.y)*t
  return t===1
 }
 function moveHero(h,dt){
  const a={x:h.x,y:h.y},speed=h.move*dt*(h.rooted>s.time?0:h.chilled>s.time?.72:1)
  if(h.dx||h.dy){
   const x=h.x+h.dx*speed,y=h.y+h.dy*speed
   if(nav.pass(x,h.y))h.x=x
   if(nav.pass(h.x,y))h.y=y
  }else if(h.path.length&&move(h,h.path[0],speed))h.path.shift()
  if(h.room&&!beside(h,reg(h.room),h.room===31?730:830)){h.x=a.x;h.y=a.y;h.path=[]}
  if(!h.saved&&h.arena!=null&&beside(h,reg(map.arenas[h.arena].exit),128))leave(h)
  h.moving=dist(h,a)>.01
  if(h.x!==a.x)h.facing=Math.sign(h.x-a.x)
 }
 function patrol(e,dt){
  const a=e.patrol,config=map.patrol,origin=reg(e.room)
  const [offset,x,y]=config.route[a.index]
  if(s.time>=a.start+offset){
   if(x==='enrage'){e.power=config.empowered;fx('warn',e.x,e.y)}
   else if(x==='random')a.to=around(origin,Math.random(),1,config.radius*Math.sqrt(Math.random()))
   else {a.to={x:origin.x+x,y:origin.y+y};e.power=1}
   if(++a.index===config.route.length){a.start+=config.period;a.index=0}
  }
  if(a.to&&move(e,a.to,e.move*dt))a.to=null
  return !!a.to
 }
 function enemy(e,dt){
  if(!alive(e)||e.wait>s.time)return
  if(e.expires<=s.time||e.master&&!s.enemies.some(u=>u.id===e.master&&alive(u))){e.hp=0;return}
  tactics.field(e)
  if(e.immortal&&!e.special||e.structure&&!e.damage)return
  if(e.swift>s.time)dt*=1+e.haste
  if(e.stun>0){e.stun-=dt;return}
  e.hp=Math.min(e.maxHp,e.hp+e.regen*dt)
  if(e.taunt>0)e.taunt-=dt
  if(e.slow>0){e.slow-=dt;dt*=.48}
  if(e.patrol&&patrol(e,dt))return
  const can=h=>alive(h)&&!h.benched&&!h.invisible&&!h.concealed&&(h.room||0)===e.room
  let h=e.taunt>0?s.heroes.find(h=>h.id===e.tauntBy&&can(h)):null
  h??=nearest(s.heroes,e,e.boss||e.room?1900:Math.max(630,e.range),can)
  if(h&&tactics.cast(e,h))return
  if(e.jump!=null&&(e.jump-=dt)<=0&&h){
   e.jump=30;fx('warn',h.x,h.y);e.land={x:h.x,y:h.y,at:s.time+1}
  }
  if(e.land&&s.time>=e.land.at){e.x=e.land.x;e.y=e.land.y;e.land=null;fx('quake',e.x,e.y)}
  if(e.boss&&h){
   const old=e.pulse;e.pulse-=dt
   if(old>1&&e.pulse<=1)fx('warn',e.x,e.y)
   if(e.pulse<=0){
    fx('quake',e.x,e.y);e.pulse=7
    for(const a of s.heroes)if(can(a)&&beside(e,a,535))hurt(a,e,e.damage*1.35*(e.power||1))
   }
  }
  const p=h||(!e.room&&!e.anchored?(typeof e.target==='string'?s.heroes.find(a=>a.id===e.target&&can(a)):null)??(e.target===38?reg(38):base):null)
  if(!p)return
  e.attack=Math.max(0,e.attack-dt)
  if(!beside(e,p,e.range+(p===base?170:0))){
   if(!e.structure&&(!e.anchored||h))move(e,p,e.move*dt)
   return
  }
  if(e.attack>0||!e.damage||(!h&&p!==base))return
  e.attack=e.interval
  fx(e.boss?'heavy':'enemy',e.x,e.y,p.x,p.y)
  if(h)tactics.strike(e,h,e.damage*(e.power||1))
  else if(base.shield<=0){
   base.hp=Math.max(0,base.hp-e.damage*(base.garrison?cfg.garrisonDamage:1))
   fx('core',base.x,base.y)
   if(base.hp<=0){stage('lost');return}
   if(!s.defense&&D===1&&base.hp/base.maxHp<=map.rescue.threshold){
    s.defense=true;base.shield=map.rescue.seconds;note('Последний дозор · защита Сердца','danger')
    const h=s.heroes[0];summon(h,base.x,base.y,map.rescue.seconds,3500,{range:1600,targets:4,interval:.55})
   }
  }
 }
 function hero(h,dt){
  items.step(h,ctx,dt)
  if(h.benched)return
  if(h.respawn>0){
   h.respawn=Math.max(0,h.respawn-dt)
   if(h.respawn===0){if(h.toBase)home(h);heal(h);fx('respawn',h.x,h.y)}
   return
  }
  if(!alive(h))return
  champ.step(h,ctx,dt)
  if(h.stun>0){h.stun-=dt;return}
  moveHero(h,dt)
  h.attack=Math.max(0,h.attack-dt)
  const valid=e=>alive(e)&&!e.immortal&&!e.aura&&e.room===(h.room||0)&&!(e.wait>s.time)
  const focus=s.enemies.find(e=>e.id===h.focus&&valid(e))
  if(focus&&beside(h,focus,h.range+95))h.path=[]
  if(h.attack>0)return
  const e=focus&&beside(h,focus,h.range+95)?focus:nearest(s.enemies,h,h.range+95,valid)
  if(!e)return
  h.attack=Math.max(.08,h.interval)*(h.chilled>s.time?1.25:1);h.facing=Math.sign(e.x-h.x)||1
  if(h.auto)for(const [i,a] of h.skills.entries())if(a.rank&&!a.passive&&!a.cd&&!a.active&&champ.cast(h,ctx,i))break
  if(alive(e))champ.attack(h,ctx,e)
 }
 function allies(dt){
  base.attack-=dt
  if(base.garrison && !(base.pulse>0)){
   const enemies=s.enemies.filter(e=>!e.room&&alive(e)&&beside(e,base,2200))
   if(enemies.length){
    const power=cfg.garrisonPulse*(1+(s.heroes.length-1)*.025)
    fx('nova',base.x,base.y)
    for(const e of enemies)hit(s.heroes[e.id%s.heroes.length],e,power,true)
   }
   base.pulse=2
  }
  if(base.pulse>0)base.pulse-=dt
  if(base.attack<=0){
   const e=nearest(s.enemies,base,1050,a=>alive(a)&&!a.room)
   if(e){fx('bolt',base.x,base.y,e.x,e.y);hit(nearest(s.heroes,e,Infinity)??s.heroes[0],e,cfg.baseDefense,true);base.attack=.7}
  }
  for(const a of s.summons){
   const h=s.heroes.find(v=>v.id===a.owner)
   if(!h)continue
   const e=nearest(s.enemies,a,a.stationary?a.range:1000,v=>alive(v)&&v.room===(h.room||0)&&!v.immortal)
   a.attack-=dt
   if(!e){if(!a.stationary&&!beside(a,h,190))move(a,h,460*dt);continue}
   if(!beside(a,e,a.range)){if(!a.stationary)move(a,e,395*dt);continue}
   if(a.attack<=0){
    a.attack=a.interval;fx('bow',a.x,a.y,e.x,e.y)
    hit(h,e,a.damage);e.slow=Math.max(e.slow,a.slow)
    let extra=a.targets-1
    for(const v of s.enemies)if(v!==e&&v.room===e.room&&alive(v)&&(beside(v,e,a.splash)||extra>0&&beside(a,v,a.range))){
     hit(h,v,a.damage);extra--
    }
   }
  }
 }
 function switchHero(h){
  const r=h.reserve
  if(!r||h.room||s.event||!alive(h)||!alive(r))return false
  for(const k of ['id','name','index','bag','gold','lumber','score','kills','goodsKills','raids','spent','xp','next','auto','food'])r[k]=h[k]
  r.goodsState.seconds=h.goodsState.seconds
  r.reserve=h;delete h.reserve;h.bag=h.bag.map(()=>null)
  items.refresh(h,ctx);items.refresh(r,ctx)
  place(r,h);s.heroes[h.index]=r;fx('portal',r.x,r.y);return true
 }
 function command(id,c){
  const h=s.heroes.find(v=>v.id===id)
  if(!h||s.phase!=='fight'||!c||typeof c!=='object'||!alive(h)||h.benched||s.stage==='scene')return false
  const {slot,x,y}=c
  const index=Number.isInteger(slot)&&slot>=0&&slot<32
  if(h.saved===undefined&&s.event)return false
  function confirm(r){
   if(r?.message){h.notice=r.message;h.noticeAt=s.time;h.noticeSeq=++s.seq}
   return !!r?.ok
  }
  ctx.reserve=h.reserve
  switch(c.type){
   case 'objective':{
    if(!h.room&&s.completed.includes(1)&&h.y<Math.max(...map.route.entry.map(n=>reg(n).y))+360){
     const gate=nearest(map.route.entry.map(reg),h,Infinity,()=>true)
     return command(id,{type:'go',x:gate.x,y:gate.y})
    }
    const goal=nearest(s.targets,h,Infinity,()=>true)
    if(!goal||h.room)return false
    const enemy=s.enemies.find(a=>a.x===goal.x&&a.y===goal.y)
    return command(id,enemy?{type:'focus',id:enemy.id}:{type:'go',x:goal.x,y:goal.y})
   }
   case 'dir':case 'go':{
    if(!Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x)>20000||Math.abs(y)>20000)return false
    h.focus=0
    if(c.type==='dir'){
     const n=Math.max(1,Math.hypot(x,y))
     h.dx=x/n;h.dy=y/n;h.path=[]
    }else{h.path=nav.route(h,{x,y});h.dx=h.dy=0}
    return true
   }
   case 'focus':{
    const e=s.enemies.find(a=>a.id===c.id&&a.room===(h.room||0))
    if(!e)return false
    h.focus=e.id;h.path=nav.route(h,e);h.dx=h.dy=0;return true
   }
   case 'learn':return index&&!!h.skills[slot]&&champ.learn(h,slot)
   case 'cast':return index&&!!h.skills[slot]&&champ.cast(h,ctx,slot)
   case 'transform':return h.formReady&&champ.transform(h)
   case 'reserve':{
    if(!index||!roster.selectable[slot]||h.reserve||h.level!==1||h.room||s.time>60)return false
    const r={kind:roster.selectable[slot],level:1,attack:0,respawn:0,id:h.id,name:h.name}
    place(r,h);items.init(r,{difficulty:D,reserve:true});champ.init(r);h.reserve=r;return true
   }
   case 'switch':return switchHero(h)
   case 'auto':h.auto=!h.auto;return true
   case 'buy':{
    const shop=nearest([...goods.placements,...items.summoned],h,cfg.shopRange,v=>v.id===c.shop)
    if(!shop||typeof c.item!=='string')return false
    return confirm(items.buy(h,ctx,shop,c.item))
   }
   case 'books':return confirm(items.books(h,ctx))
   case 'use':{
    if(!index||!h.bag[slot])return false
    const r=items.use(h,ctx,slot)
    if(r.ok&&h.saved&&!beside(h,reg(h.room),1200)){
     if(s.event.kind==='duel')signal('duelEnd')
     else h.benched=true
    }
    if(r.ok&&h.arena!=null&&!beside(h,reg(h.room),1200))leave(h)
    return confirm(r)
   }
   case 'drop':{
    if(!index||!h.bag[slot])return false
    const r=items.drop(h,ctx,slot)
    if(r.ok)drop(r.item,h)
    return confirm(r)
   }
   case 'take':{
    const v=s.drops.find(v=>v.id===c.id)
    if(!v||!beside(h,v,360))return false
    if(!confirm(items.pickup(h,ctx,v.item)))return false
    s.drops.splice(s.drops.indexOf(v),1)
    if(s.event?.who===h.id&&map.duels.some(q=>q.loot===v.item))signal('duelEnd')
    return true
   }
   case 'portal':{
    if(!Number.isInteger(c.id))return false
    const p=map.portals[c.id]
    if(!p||!beside(h,pair(p.from),390)||h.room)return false
    place(h,pair(p.to));fx('portal',h.x,h.y);return true
   }
   case 'arena':return index&&toRoom(h,slot)
   case 'leaveArena':return h.saved?s.event?.kind==='duel'&&leaveDuel():leave(h)
   case 'extra':{
    if(h.index||s.stage!=='defense'||!schedule.flags.live)return false
    const idx=schedule.lanes.findIndex((v,i)=>!v.dead&&!v.open&&map.director.lanes[i].reopen!==false)
    if(idx<0)return false
    signal('open');openLane(map.director.lanes[idx]);s.lanes++;return true
   }
   default:return false
  }
 }
 function leaveDuel(){signal('duelEnd');return true}
 function step(dt){
  if(!Number.isFinite(dt)||dt<=0||s.phase!=='fight')return
  dt=Math.min(.1,dt);s.time+=dt
  s.fx=s.fx.filter(v=>s.time-v.at<.62)
  for(const ev of director.step(schedule,dt))dispatch(ev)
  missions()
  if(s.phase!=='fight')return
  s.drops=s.drops.filter(v=>!v.expires||v.expires>s.time)
  for(const v of items.tick(ctx))drop(v.id,v,v.expires)
  s.shops=items.summoned
  if(s.stage==='scene'||s.frozen>s.time)return
  base.shield=Math.max(0,base.shield-dt)
  tactics.tick()
  for(const h of s.heroes)if(!s.event||h.saved)hero(h,dt)
  s.summons=s.summons.filter(v=>v.until>s.time)
  if(!s.event)allies(dt)
  for(const e of s.enemies){
   if(s.event&&!e.special)continue
   enemy(e,dt)
   if(s.phase!=='fight')break
  }
  s.enemies=s.enemies.filter(alive)
 }
 dispatchAll()
 function dispatchAll(){for(const v of director.step(schedule,0))dispatch(v);missions()}
 return {state:s,command,step}
}

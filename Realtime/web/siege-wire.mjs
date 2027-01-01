// Replicate presentation only. Private simulation state, commands and paths never leave the host.
import {cues} from './cues.mjs'
import {validDraft} from './draft.mjs'
import {createTowers} from './fortifications.mjs'
import {visibleState,visionPacket,validVision} from './vision.mjs'
const keys='id name kind x y hp maxHp mana maxMana level xp next points gold lumber score kills raids damage damageMin damageMax armor move range interval attack respawn moving facing auto room arena formReady form notice noticeAt noticeSeq benched index focus'.split(' ')
const copy=(src,keys)=>Object.fromEntries(keys.map(k=>[k,src[k]]))
const finite=(x,max=1e12)=>Number.isFinite(x)&&Math.abs(x)<=max
const xy=p=>p&&finite(p.x,22000)&&finite(p.y,22000)
const point=p=>({x:Math.round(p.x),y:Math.round(p.y)})
const str=(x,n)=>typeof x==='string'&&x.length<=n
const list=(x,n,fn)=>Array.isArray(x)&&x.length<=n&&x.every(fn)
const enc=new TextEncoder()
const shotKeys=['guardShot','cannonShot','enemy','heavy','bolt','bow','sword']
const maxShots=128
export function pack(s){
 const vision=visionPacket(s)
 s=visibleState(s)
 const heroes=s.heroes.map(h=>({...copy(h,keys),...point(h),penalty:h.penalty>s.time?h.penalty:undefined,departed:h.departed||undefined,reserveKind:h.reserve?.kind,bag:h.bag.map(o=>o&&copy(o,['id','charges'])),
  skills:h.skills.map(a=>[a.id,a.rank,Math.ceil(a.cd*10),a.active?1:0,a.required??0,a.cost??0,a.max??1,a.fixed?1:0])}))
 const state={...copy(s,['time','mode','stage','wave','phase','tier','lanes','deadline','event','notes','completed','open','targets','sceneHero']),
  core:copy(s.core,['x','y','hp','maxHp','shield']),heroes,
  drops:s.drops.map(d=>({...point(d),id:d.id,item:typeof d.item==='string'?d.item:d.item.id})),
  shops:s.shops.map(p=>({...point(p),id:p.id})),fx:s.fx.map(f=>({...f,...point(f),tx:Math.round(f.tx),ty:Math.round(f.ty)})),
  summons:s.summons.map(u=>u.hp>0?{...point(u),id:u.id,defender:u.defender||undefined}:point(u)),
  support:(s.support||[]).map(u=>({...point(u),corpse:u.corpse,room:u.room})),
  tags:(s.tags||[]).map(t=>({...t,...point(t)})),
  zones:s.zones.map(z=>({...point(z),r:z.r,at:z.at,room:z.room})),
  enemies:s.enemies.map(e=>[e.id,e.kind,Math.round(e.x),Math.round(e.y),Math.ceil(e.hp),Math.ceil(e.maxHp),
    (e.boss?1:0)+(e.structure?2:0)+(e.stun>0?4:e.slow>0?8:0)+(e.final?16:0)+(e.immortal?32:0)+
    (e.echo?64:0)+((e.tint||0)<<7),e.room,e.slot||0])}
 const size=()=>enc.encode(JSON.stringify({type:'state',state})).length
 if(s.towers)state.towers=s.towers.map(t=>[t.id,t.hp,t.flash])
 if(s.projectiles?.length)state.projectiles=s.projectiles.slice(-maxShots).map(p=>[
  p.id,shotKeys.indexOf(p.key),Math.round(p.x),Math.round(p.y),Math.round(p.tx),Math.round(p.ty),
  p.arc,Math.round(p.distance),Math.round(p.progress*1000)])
 if(s.draft)state.draft=structuredClone(s.draft)
 if(s.challenge)state.challenge=s.challenge
 if(s.musicCue&&s.time-s.musicCue.at<2)state.musicCue={...s.musicCue}
 if(vision)state.vision=vision
 if(size()>62000){
  const rank=e=>e[6]&3?-1:Math.min(...heroes.map(h=>(h.x-e[2])**2+(h.y-e[3])**2))
  state.enemies.sort((a,b)=>rank(a)-rank(b))
  state.total=state.enemies.length
  while(size()>62000&&state.enemies.length)state.enemies.length=Math.floor(state.enemies.length*.83)
 }
 if(size()>65000)throw new RangeError('Превышен размер кадра')
 return state
}
// Only health and the last hit are dynamic. Keep positions, kinds and stats
// tied to the local scenario, including slots already reduced to rubble.
function readTowers(s,map){
 const posts=createTowers(map)
 if(!Array.isArray(s.towers)||s.towers.length!==posts.length)return null
 for(const [i,t] of posts.entries()){
  const row=s.towers[i]
  if(!Array.isArray(row)||row.length!==3||row[0]!==t.id||
     !finite(row[1],t.maxHp)||row[1]<0||
     !(row[2]===-1||finite(row[2])&&row[2]>=0&&row[2]<=s.time))return null
  t.hp=row[1];t.flash=row[2]
 }
 return posts
}
export function unpack(s,players,map,roster,goods){
 if(s?.musicCue!==undefined){
  const c=s.musicCue
  if(!c||!Number.isSafeInteger(c.seq)||c.seq<1||!Number.isInteger(c.index)||c.index<0||
    !map.themes?.[c.index]||!finite(c.at)||c.at>s.time||s.time-c.at>2)return null
 }
 if(s?.vision!==undefined&&!validVision(s.vision,map,players))return null
 if(s?.draft!==undefined&&!validDraft(s.draft,players.length,roster))return null
 if(s?.challenge!==undefined&&(!map.challenge||!Number.isInteger(s.challenge)||s.challenge<map.challenge.min||s.challenge>map.challenge.max))return null
 if(!s||!['fight','won','lost'].includes(s.phase)||!str(s.stage,32)||!Object.hasOwn(map.objective,s.stage)||
   !str(s.mode,32)||!Object.hasOwn(map.director.modes,s.mode)||!finite(s.time)||!finite(s.deadline)||
   ![s.wave,s.tier,s.lanes].every(x=>finite(x))||!xy(s.core)||![s.core.hp,s.core.maxHp,s.core.shield].every(x=>finite(x))||
   !list(s.support,64,u=>xy(u)&&Number.isInteger(u.room)&&typeof u.corpse==='boolean')||
   !list(s.tags,12,t=>xy(t)&&finite(t.value)&&finite(t.at)&&finite(t.life,60)&&finite(t.fade,60))||
   !list(s.zones,32,z=>xy(z)&&finite(z.at)&&finite(z.r,2500)&&z.r>0&&Number.isInteger(z.room))||
   !list(s.targets,16,xy)||!list(s.summons,96,a=>xy(a)&&(a.id===undefined||Number.isSafeInteger(a.id)||a.id==='@guard')&&
     (a.defender===undefined||a.defender===true&&a.id==='@guard'))||!list(s.open,64,Number.isInteger)||!list(s.completed,8,Number.isInteger)||
   !list(s.shops,100,p=>xy(p)&&str(p.id,12)&&Object.hasOwn(goods.shops,p.id))||
   !list(s.drops,75,d=>xy(d)&&Number.isInteger(d.id)&&str(d.item,16))||
   !list(s.notes,5,n=>n&&str(n.text,300)&&finite(n.at))||
   !list(s.fx,34,f=>xy(f)&&finite(f.tx)&&finite(f.ty)&&finite(f.at)&&Number.isSafeInteger(f.seq)&&str(f.key,18)&&Object.hasOwn(cues,f.key))||
   (s.event&&(!str(s.event.kind,24)||!finite(s.event.end))))return null
 if(map.fortifications){
  const towers=readTowers(s,map)
  if(!towers)return null
  s={...s,towers}
 }else if(s.towers!==undefined)return null
 if(s.projectiles!==undefined){
  const seen=new Set()
  if(!map.combat?.projectiles||!list(s.projectiles,maxShots,row=>{
   if(!Array.isArray(row)||row.length!==9||!row.every(Number.isFinite))return false
   const [id,k,x,y,tx,ty,arc,distance,progress]=row
   if(!Number.isSafeInteger(id)||id<1||seen.has(id)||!Number.isInteger(k)||!shotKeys[k])return false
   seen.add(id)
   return xy({x,y})&&xy({x:tx,y:ty})&&arc>=0&&arc<=2&&distance>=0&&distance<=65000&&
    Number.isInteger(progress)&&progress>=0&&progress<=1000
  }))return null
  s={...s,projectiles:s.projectiles.map(([id,k,x,y,tx,ty,arc,distance,q])=>
   ({id,key:shotKeys[k],x,y,tx,ty,arc,distance,progress:q/1000}))}
 }
 for(const a of s.fx)if(a.key==='towerDown'||a.key==='guardShot'||a.key==='cannonShot'){
  const t=s.towers?.find(p=>Math.round(p.x)===a.x&&Math.round(p.y)===a.y)
  if(!t||a.at>s.time||!finite(a.tx,22000)||!finite(a.ty,22000))return null
  if(a.key==='towerDown'){
   if(t.hp>0||a.tx!==a.x||a.ty!==a.y)return null
  }else if(a.key!==map.fortifications.types[t.kind].fx)return null
 }
 const ids=new Set()
 if(!list(s.heroes,8,h=>{
  if(!xy(h)||!str(h.kind,12)||!Object.hasOwn(roster.heroes,h.kind)||!str(h.name,32)||!players.some(p=>p.id===h.id)||ids.has(h.id))return false
  ids.add(h.id)
  if((h.damageMin!==undefined||h.damageMax!==undefined)&&
    (!finite(h.damageMin)||!finite(h.damageMax)||h.damageMin>h.damage||h.damageMax<h.damage))return false
  if(h.penalty!==undefined&&(!finite(h.penalty)||h.penalty<s.time||h.penalty>s.time+60))return false
  if(h.departed!==undefined&&(!map.departures||!h.index||h.departed!==true||!h.benched||h.hp!==0))return false
  if(s.draft&&(!Number.isInteger(h.index)||players[h.index]?.id!==h.id))return false
  const trainingKind=roster.draft?.practice
  if(trainingKind&&(h.reserveKind===trainingKind||h.kind===trainingKind&&
     (!s.draft?.training||!h.departed&&s.draft.picks[h.index]?.kind!==trainingKind)))return false
  return ['hp','maxHp','mana','maxMana','xp','next','level','score','kills','gold','lumber','points','respawn','damage','armor','move','range','interval','index','raids'].every(k=>finite(h[k]))&&
    (!h.notice||str(h.notice,512))&&(!h.reserveKind||str(h.reserveKind,12)&&Object.hasOwn(roster.heroes,h.reserveKind))&&
    list(h.bag,6,o=>!o||(str(o.id,12)&&Object.hasOwn(goods.items,o.id)&&(o.charges==null||finite(o.charges))))&&
    list(h.skills,32,a=>Array.isArray(a)&&a.length===8&&str(a[0],12)&&Object.hasOwn(roster.skills,a[0])&&a.slice(1).every(n=>finite(n)))
 })||ids.size!==players.length)return null
 if(!list(s.enemies,2000,a=>Array.isArray(a)&&a.length===9&&str(a[1],12)&&a.every((v,i)=>i===1||finite(v))&&a[5]>0))return null
 return {...s,heroes:s.heroes.map(h=>({...h,skills:h.skills.map(([id,rank,cd,active,required,cost,max,fixed])=>({id,rank,cd:cd/10,active,required,cost,max,fixed,passive:roster.skills[id].passive}))})),
 enemies:s.enemies.map(([id,kind,x,y,hp,maxHp,b,room,slot])=>({id,kind,x,y,hp,maxHp,boss:b&1,structure:b&2,stun:b&4,slow:b&8,final:b&16,immortal:b&32,echo:b&64,tint:(b>>7)&3,room,slot}))}
}

// One allied force shares a persistent explored mask. No simulation entities
// are removed when they leave sight. Projection is common to UI and transport.
const hosts=new WeakMap()
const inside=(v,p)=>v.lights.some(([x,y,r])=>(x-p.x)**2+(y-p.y)**2<=r*r)
const bytes=map=>Math.ceil(map.terrain.length*map.terrain[0].length/8)
function encode(mask){
 let binary=''
 for(const value of mask)binary+=String.fromCharCode(value)
 return btoa(binary)
}
export function validVision(v,map,players){
 if(!map.vision||!v||v.owner!==players[0]?.id||typeof v.enabled!=='boolean'||
    !Array.isArray(v.lights)||v.lights.length>160||typeof v.explored!=='string'||
    v.explored.length!==4*Math.ceil(bytes(map)/3)||!/^[a-zA-Z0-9+/]+={0,2}$/.test(v.explored))return false
 try{if(atob(v.explored).length!==bytes(map))return false}catch{return false}
 return v.lights.every(a=>Array.isArray(a)&&a.length===3&&a.every(k=>Number.isFinite(k)&&Math.abs(k)<=22000)&&a[2]>0&&a[2]<=6000)
}
export function canSee(s,p){
 const v=s.vision
 if(!v)return true
 if((p.invisible||p.hidden||p.concealed)&&!(p.revealedUntil>s.time))return false
 return !v.enabled||inside(v,p)
}
export function visibleEffect(s,a){
 return canSee(s,a)&&canSee(s,{x:a.tx,y:a.ty})
}
export function visibleState(s){
 if(!hosts.has(s))return s
 const seen=p=>canSee(s,p)
 const enemies=s.enemies.filter(seen)
 return {...s,enemies,heroes:s.heroes.map(h=>h.focus&&!enemies.some(e=>e.id===h.focus)?{...h,focus:0}:h),
  projectiles:s.projectiles?.filter(a=>visibleEffect(s,a)),
  drops:s.drops.filter(seen),zones:s.zones.filter(seen),tags:s.tags.filter(seen),fx:s.fx.filter(a=>visibleEffect(s,a))}
}
export function createVision(map,s,items){
 const cfg=map.vision
 if(!cfg)return null
 const [ox,oy]=map.origin,w=map.terrain[0].length,h=map.terrain.length,tile=map.tile
 const mask=new Uint8Array(bytes(map))
 const v=s.vision={enabled:cfg.enabled,owner:s.heroes[0].id,lights:[],explored:encode(mask)}
 function refresh(){
  const lights=[]
  function add(p,r){
   if(r>0&&lights.length<160)lights.push([Math.round(p.x),Math.round(p.y),Math.min(6000,r)])
  }
  add(s.core,cfg.core)
  for(const a of s.towers||[])if(a.hp>0)add(a,a.sight)
  for(const a of s.heroes)if(a.hp>0&&!a.benched)add(a,cfg.hero+Math.max(0,(a.vision||0)-a.range))
  const extra=cfg.stages[s.stage]
  const elapsed=s.time+(map.encounters?.scene?.duration||0)-s.deadline
  if(extra&&(extra.length===2||elapsed>=extra[2]&&elapsed<extra[3])){
   const [x,y]=map.regions[extra[0]]
   add({x,y},extra[1])
  }
  for(const spot of items.reveal)if(spot.expires>s.time)add(spot,spot.radius)
  for(const a of s.summons)if(a.until>s.time)add(a,cfg.summon)
  v.lights=lights
  if(!v.enabled)return
  let dirty=false
  for(const [x,y,r] of lights){
   const cx=(x-ox)/tile-.5,cy=(y-oy)/tile-.5,q=r/tile
   for(let j=Math.max(0,Math.ceil(cy-q));j<h&&j<=cy+q;j++){
    const dx=Math.sqrt(Math.max(0,q*q-(j-cy)**2))
    for(let i=Math.max(0,Math.ceil(cx-dx));i<w&&i<=cx+dx;i++){
     const n=j*w+i,bit=1<<(n%8)
     if(!(mask[n>>3]&bit)){mask[n>>3]|=bit;dirty=true}
    }
   }
  }
  if(dirty)v.explored=encode(mask)
 }
 hosts.set(s,refresh)
 refresh()
 function toggle(id,enabled){
  if(v.owner!==id||typeof enabled!=='boolean')return false
  v.enabled=enabled;refresh();return true
 }
 return {refresh,toggle}
}
export function visionPacket(s){
 hosts.get(s)?.()
 return s.vision&&structuredClone(s.vision)
}

// Rebuild the darkened terrain only after exploration changes. Clear circles
// on a second canvas so previously seen terrain grows dim again as units leave.
export function fogLayer(map){
 if(!map.vision)return ()=>null
 const [ox,oy]=map.origin,w=map.terrain[0].length,h=map.terrain.length
 function context(k){
  const a=document.createElement('canvas')
  a.width=w*k;a.height=h*k
  return a.getContext('2d')
 }
 const memory=context(1),fog=context(3),image=memory.createImageData(w,h)
 let key='',last=null
 return v=>{
  if(!v?.enabled)return null
  if(last===v.lights&&key===v.explored)return fog.canvas
  last=v.lights
  if(key!==v.explored){
   key=v.explored
   const raw=atob(key),data=image.data
   for(let n=0;n<w*h;n++){
    const seen=raw.charCodeAt(n>>3)&(1<<(n%8)),i=((h-1-Math.floor(n/w))*w+n%w)*4
    data[i]=4;data[i+1]=12;data[i+2]=23;data[i+3]=seen?149:255
   }
   memory.putImageData(image,0,0)
  }
  fog.globalCompositeOperation='copy'
  fog.drawImage(memory.canvas,0,0,w*3,h*3)
  fog.globalCompositeOperation='destination-out'
  for(const [x,y,r] of v.lights){
   const a=(x-ox)*3/map.tile,b=h*3-(y-oy)*3/map.tile,q=r*3/map.tile
   const gradient=fog.createRadialGradient(a,b,q*.81,a,b,q)
   gradient.addColorStop(0,'black');gradient.addColorStop(1,'transparent')
   fog.fillStyle=gradient;fog.fillRect(a-q,b-q,2*q,2*q)
  }
  return fog.canvas
 }
}

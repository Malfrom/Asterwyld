import {drawPortrait} from './portraits.mjs'
import {fogLayer,visibleState,canSee} from './vision.mjs'
const tau=2*Math.PI
const clamp=(v,l,r)=>Math.max(l,Math.min(v,r))
const hash=i=>{const x=Math.sin(i*12.33+1.723)*10164;return x-Math.floor(x)}
const circle=(c,x,y,r,b,stroke,w=1)=>{
 c.beginPath();c.arc(x,y,r,0,tau)
 if(b){c.fillStyle=b;c.fill()}
 if(stroke){c.lineWidth=w;c.strokeStyle=stroke;c.stroke()}
}
function poly(c,p,color,edge){
 c.beginPath()
 for(let n=0;n<p.length;n+=2)c.lineTo(p[n],p[n+1])
 c.closePath();c.fillStyle=color;c.fill()
 if(edge){c.lineWidth=1.2;c.strokeStyle=edge;c.stroke()}
}
function pool(c,x,y,r,color){
 const g=c.createRadialGradient(x,y,0,x,y,r)
 g.addColorStop(0,color);g.addColorStop(1,'#00000000')
 c.fillStyle=g;c.fillRect(x-r,y-r,2*r,2*r)
}
function gem(c,x,y,r,tint){
 poly(c,[x,y-r,x+r*.55,y,x,y+r,x-r*.55,y],tint,'#ffecad')
 poly(c,[x,y-r,x-r*.55,y,x,y+r],'#ffffff55')
 poly(c,[x,y,x+r*.55,y,x,y+r],'#0b172c55')
}
// A pair of adjacent posts is only 128 world units apart (30 px at default zoom).
// Keep the roof, cannon and health strip inside one cell at every camera scale.
function fort(c,p,x,y,scale,angle,time,cannon){
 const ink='#0b1824',brass='#efbd76',hp=p.hp/p.maxHp
 c.save();c.translate(x,y);c.scale(scale,scale);c.lineJoin='round'
 pool(c,1,1,19,'#030913ed')
 poly(c,[-12,2,-8,-5,8,-5,12,2,7,6,-7,6],'#263341',ink)
 if(hp<=0){
  poly(c,[-11,1,-9,-6,-5,-4,-3,-9,2,-5,3,-1,9,-4,10,2,4,4,-4,3],'#464956',ink)
  poly(c,[-9,-6,-5,-4,-3,-9,-4,-1],'#968570')
  poly(c,[2,-1,6,-4,11,-2,7,0],'#777b85')
  if(cannon){
   poly(c,[-4,-3,8,-9,10,-4,-2,2],'#695444',ink)
   circle(c,9,-6,2.7,ink,'#af8960')
  }else poly(c,[-10,1,-1,-5,-4,3],'#347776','#789593')
  pool(c,-1,0,6,'#ef5d2780');circle(c,-1,0,1,'#ffb35e')
  c.restore();return
 }
 poly(c,[-10,1,-8,-9,8,-9,10,1,6,4,-6,4],'#38475e','#a6b0ae')
 poly(c,[-9,1,-8,-8,-3,-6,-4,3],'#728491')
 poly(c,[9,1,8,-8,3,-6,4,3],'#1b2b40')
 if(cannon){
  poly(c,[-12,-5,-7,-13,7,-13,12,-5,6,0,-6,0],'#77462b',brass)
  circle(c,0,-6,7,'#222c39',ink)
  circle(c,0,-6,5,'#bd7040',brass)
  c.save();c.translate(0,-6);c.rotate(angle)
  poly(c,[-2,-4,10,-3,10,3,-2,4],'#965730',ink)
  poly(c,[-2,-3,9,-2,8,0,-2,-1],brass)
  c.fillStyle='#ffcd89';c.fillRect(6,-4,3,8)
  poly(c,[9,-4,12,-3,12,3,9,4],ink,brass)
  c.restore()
 }else{
  poly(c,[-10,-10,10,-10,9,-5,0,-3,-9,-5],'#1a2c39',brass)
  for(const u of [-5,0,5]){
   c.fillStyle='#fff5bd';c.fillRect(u-1,-9,2,3)
  }
  poly(c,[-12,-9,0,-18,12,-9,0,-7],'#186273',ink)
  poly(c,[-12,-9,0,-18,-3,-9],'#70eed8')
  poly(c,[-3,-9,0,-18,3,-9,0,-7],'#35b8b2')
  gem(c,0,-1,3,'#60fff1')
 }
 if(hp<.35)pool(c,-6,-3,9,'#fe6a33cd')
 const hit=time-p.flash
 if(hit>=0&&hit<.23){
  c.globalAlpha=1-hit/.23;pool(c,0,-4,17,'#fff6dc');c.globalAlpha=1
 }
 c.fillStyle=ink;c.fillRect(-11,6,22,4)
 c.fillStyle=hp<.35?'#ff7854':hp<.7?'#ffc664':'#7ef0c8'
 c.fillRect(-10,7,20*hp,2)
 c.restore()
}
function land(map){
 const a=document.createElement('canvas'),s=25
 const W=map.terrain[0].length,H=map.terrain.length
 a.width=W*s;a.height=H*s
 const c=a.getContext('2d')
 for(let j=0;j<H;j++)for(let i=0;i<W;i++){
  const code=map.terrain[j][i],x=i*s,y=(H-1-j)*s,k=i+j*W
  const cliff=code==='#'
  const region=j<90?'#254642':j<165?'#28364a':'#413647'
  c.fillStyle=cliff?'#12212d':region
  c.fillRect(x,y,s,s)
  if(!cliff){
   c.fillStyle='rgba(151,187,172,'+(.018+.055*hash(k))+')'
   c.fillRect(x+.6,y+.6,s-1.2,s-1.2)
   c.fillStyle='#06152224';c.fillRect(x+1,y+1,s-2,1)
   if(hash(k*5)>.74)for(let l=0;l<4;l++){
    const u=x+hash(k+l)*s,v=y+hash(k*3+l)*s
    poly(c,[u,v,u+2,v-5,u+2,v-1,u+4,v-3,u+3,v+1],'#9fb96c51')
   }
  }
 }
 for(const lane of map.director.lanes){
  const [x,y]=lane.xy,[cx,cy]=map.fixed[map.core].at
  c.beginPath();c.moveTo((x-map.origin[0])/map.tile*s,a.height-(y-map.origin[1])/map.tile*s)
  c.lineTo((cx-map.origin[0])/map.tile*s,a.height-(cy-map.origin[1])/map.tile*s)
  for(const [w,color] of [[35,'#0d1d2755'],[30,'#ae966435'],[25,'#63523a33'],[2,'#ceb98527']]){
   c.lineWidth=w;c.strokeStyle=color;c.stroke()
  }
 }
 for(let j=H-1;j>=0;j--)for(let i=0;i<W;i++){
  const x=i*s,y=(H-1-j)*s,k=i+j*W
  if(map.terrain[j][i]!=='#')continue
  let r=s*(.62+hash(k)*.47),u=x+hash(k*3)*s,v=y+hash(k*9)*s
  pool(c,u+3,v+6,r*1.52,'#030912cb')
  if(j<100&&hash(k*11)>.39){
   for(let b=0;b<3;b++){
    const z=r*(.76-b*.13),q=v-b*r*.48
    poly(c,[u,q-z*1.74,u-z,q,u-z*.58,q+z*.15,u,q+z*.34,u+z,q],['#0b2528','#123636','#235049'][b],'#0a1f2c')
    poly(c,[u-z,q,u,q-z*1.74,u-z*.25,q-z*.12],'#53927b66')
   }
  }else{
   poly(c,[u-r,v,u-r*.64,v-r,u+r*.36,v-r*1.23,u+r,v-r*.18,u+r*.37,v+r*.42,u-r*.61,v+r*.29],'#152533','#0c1926')
   poly(c,[u-r,v,u-r*.64,v-r,u+r*.36,v-r*1.23,u+.2*r,v-.35*r],'#314452')
   poly(c,[u+.2*r,v-.35*r,u+r*.36,v-r*1.23,u+r,v-r*.18],'#213545')
   poly(c,[u-r*.67,v-r,u+r*.36,v-r*1.23,u-r*.35,v-r*.86],'#74868c')
   if(hash(k*19)>.96)gem(c,u,v-r*.7,6,'#80e2d4')
  }
 }
 return a
}
export function createView(canvas,mini,map,roster,goods){
 const c=canvas.getContext('2d'),mc=mini.getContext('2d')
 const floor=land(map),scale=map.tile/25
 const fog=fogLayer(map)
 const ids=Object.keys(roster.heroes)
 const W=floor.width*scale,H=floor.height*scale
 const [x0,y0]=map.origin
 const cam={x:map.start[0],y:map.start[1],zoom:.235,track:true}
 const px=x=>640+(x-cam.x)*cam.zoom,py=y=>315-(y-cam.y)*cam.zoom
 const world=(x,y)=>({x:cam.x+(x-640)/cam.zoom,y:cam.y-(y-315)/cam.zoom})
 const move=(x,y)=>{cam.track=false;cam.x=x;cam.y=y}
 function mapPoint(x,y){return {x:x0+x*W,y:y0+(1-y)*H}}
 function ring(x,y,r,col,a=0){
  c.save();c.translate(x,y);c.rotate(a)
  circle(c,0,0,r,null,col,1.3);circle(c,0,0,r*.86,null,col,.7)
  for(let i=0;i<8;i++){c.rotate(tau/8);poly(c,[-3,r-3,0,r+5,3,r-3],col)}
  c.restore()
 }
 function bar(x,y,w,t,color){
  c.fillStyle='#050e19';c.fillRect(x-w/2-1,y-1,w+2,6)
  c.fillStyle=color;c.fillRect(x-w/2,y,w*clamp(t,0,1),4)
 }
 function label(x,y,t,col='#ffedbe',f=13){
  c.font='600 '+f+'px "Segoe UI"';c.textAlign='center'
  c.lineWidth=3.5;c.strokeStyle='#07111c';c.strokeText(t,x,y)
  c.fillStyle=col;c.fillText(t,x,y)
 }
 function tower(x,y,r,col,t){
  c.save();c.translate(x,y);c.scale(r/50,r/50)
  pool(c,0,0,100,'#08101de6')
  ring(0,0,52,col+'89',.03*t)
  for(let j=0;j<3;j++){
   const h=-j*9,w=48-j*6
   poly(c,[-w,h,-w*.53,h-20,w*.53,h-20,w,h,w*.6,h+23,-w*.6,h+23],'#182333','#8d8167')
   poly(c,[-w,h,-w*.53,h-20,w*.53,h-20,w,h,w*.48,h+14,-w*.48,h+14],'#435366')
  }
  for(const q of [-1,1]){
   c.save();c.scale(q,1)
   poly(c,[20,-10,28,-50,36,-63,41,-5,30,3],'#30394b','#cfaa73')
   poly(c,[28,-50,36,-63,30,-25],col)
   c.restore()
  }
  pool(c,0,-49,55,col+'99')
  gem(c,0,-49+3*Math.sin(t*2),35,col)
  gem(c,0,-52+3*Math.sin(t*2),14,'#fffada')
  c.restore()
 }
 function beast(e,x,y,t){
  const b=e.boss,col=e.echo?'#be91ff':e.tint===2?'#7b84ff':e.tint===1?'#ff3939':e.stun||e.slow?'#79c9ff':e.final&&!map.encounters&&e.hp<e.maxHp*.25?'#7b84ff':b?'#ff8b57':e.kind[0]==='u'?'#d1a2ed':e.kind[0]==='e'?'#86ca9b':'#e66660'
  const size=(b?1.7:1)*(e.echo?map.encounters?.scene.scale||1:1)
  c.save();c.translate(x,y);c.scale(size,size)
  circle(c,0,0,11,'#08131d8a')
  if(b)ring(0,0,17,col,.33*t)
  c.translate(0,-7+Math.sin(t*5+e.id)*1.6)
  poly(c,[-12,6,-6,-12,6,-12,12,6,0,13],'#291d34','#160f24')
  for(const sign of [-1,1]){
   c.save();c.scale(sign,1)
   poly(c,[5,-5,15,-9,12,5,5,2],col,'#221731')
   poly(c,[4,-7,14,-20,11,-7],b?'#ffd18e':'#c6af95','#301d2e')
   c.restore()
  }
  poly(c,[-9,-9,0,-16,9,-9,6,2,0,7,-6,2],'#262639',col)
  poly(c,[-7,-7,0,-1,7,-7,0,-4],'#ffdc87')
  c.restore()
  bar(x,y-(b?55:34),b?54:24,e.hp/e.maxHp,col)
  if(b)label(x,y-61,map.types[e.kind]?.name||roster.heroes[e.kind]?.name||'Тень')
 }
 function draw(s,me,t){
  s=visibleState(s)
  const mask=fog(s.vision)
  const self=s.heroes.find(h=>h.id===me)
  if(!self)return
  if(s.heroes.some(h=>h.departed))s={...s,heroes:s.heroes.filter(h=>!h.departed)}
  const scene=s.stage==='scene'&&map.encounters?.scene
  const elapsed=scene?scene.duration-(s.deadline-s.time):0
  const award=map.encounters?.podium
  const results=s.stage==='results'?map.ending.countdown-(s.deadline-s.time):-1
  const podium=award&&results>=award.delay&&results<award.delay+award.freeze
  const saved={...cam}
  if(scene||podium){
   const [x,y]=map.regions[map.last.region]
   cam.x=x;cam.y=y
   if(scene){
    const b=scene.beats
    const zoom=clamp((elapsed-b.approach)/(b.clash-b.approach),0,1)*clamp((b.assemble-elapsed)/6,0,1)
    cam.zoom=.185+.32*zoom
    cam.x+=65*zoom*Math.sin(elapsed*tau/12);cam.y+=48*zoom*Math.cos(elapsed*tau/12)
   }else cam.zoom=.62
  }else if(cam.track){cam.x=self.x;cam.y=self.y}
  c.fillStyle='#0a141c';c.fillRect(0,0,1280,720)
  c.drawImage(floor,px(x0),py(y0+H),W*cam.zoom,H*cam.zoom)
  for(const [id,p] of Object.entries(map.anchors))if(!s.open.includes(+id)){
   const x=px(p[0]),y=py(p[1]);c.fillStyle='#0b1621';c.fillRect(x-53,y-10,106,20)
   for(let i=-48;i<=48;i+=8)poly(c,[x+i-4,y+11,x+i,y-21,x+i+4,y+11],'#536370','#c6a579')
  }
  for(const p of map.portals){
   const x=px(p.from[0]),y=py(p.from[1])
   pool(c,x,y,60,'#54dfef91');ring(x,y,27,'#70f9ff',t);label(x,y-36,'Переход')
  }
  const [ax,ay]=map.regions[map.arenaEntry]
  ring(px(ax),py(ay),34,'#c89cfb',-.4*t);label(px(ax),py(ay)-43,'Испытания','#e6ceff')
  for(const a of [...goods.placements,...s.shops]){
   const x=px(a.x),y=py(a.y)
   pool(c,x,y,34,'#f1b85c85')
   poly(c,[x-15,y+9,x-15,y-11,x+15,y-11,x+15,y+9],'#5a3421','#d2aa62')
   poly(c,[x-22,y-8,x,y-26,x+22,y-8],'#ba5936','#ffd481');gem(c,x,y,8,'#ffbc3d')
  }
  for(const z of s.zones)if(z.room===(self.room||0)&&z.at-s.time<=1.5){
   const x=px(z.x),y=py(z.y),r=z.r*cam.zoom
   circle(c,x,y,r,'#ec392432','#ff9869',2)
   ring(x,y,r*Math.max(.04,1-(z.at-s.time)/1.5),'#ffdfaa',t)
  }
  for(const a of s.drops){pool(c,px(a.x),py(a.y),23,'#ffd663a8');gem(c,px(a.x),py(a.y),9,'#ffb62e')}
  const bx=px(s.core.x),by=py(s.core.y)
  const posts=s.towers?.length,unit=cam.zoom/.235
  tower(bx,by,posts?44*unit:65,'#65ead7',t)
  if(s.core.shield)ring(bx,by,posts?58*unit:93,'#73bcff',t)
  bar(bx,by+(posts?32*unit:-118),posts?84*unit:110,s.core.hp/s.core.maxHp,'#75e4c1')
  for(const p of s.towers||[]){
   const x=px(p.x),y=py(p.y)
   if(x<-40||x>1320||y<-40||y>760)continue
   const cannon=map.fortifications.types[p.kind].fx==='cannonShot'
   const shot=cannon&&s.fx.findLast(a=>a.key==='cannonShot'&&a.x===p.x&&a.y===p.y)
   const aim=shot?Math.atan2(py(shot.ty)-14-y+6*unit,px(shot.tx)-x):Math.atan2(y-by,x-bx)
   fort(c,p,x,y,unit,aim,s.time,cannon)
  }
  const captions=[]
  for(const e of s.enemies){
   const x=px(e.x),y=py(e.y)
   if(x<-100||x>1380||y<-50||y>825)continue
   if(e.structure){
    tower(x,y,42,'#ff745a',t)
    captions.push({x,y:y-90,name:map.types[e.kind]?.name??'Башня',hp:e.hp/e.maxHp,priority:e.id===self.focus})
   }
   else beast(e,x,y,t)
   if(e.id===self.focus)ring(x,y,32,'#ffce87',t)
  }
  for(const u of s.summons){
   const x=px(u.x),y=py(u.y)
   pool(c,x,y,28,'#96edffbb')
   gem(c,x,y-8,u.defender?18:11,u.defender?'#ffc974':'#758efe')
   if(u.defender)label(x,y-38,'Защитник','#ffdf94')
  }
  const occupied=[]
  function caption(x,y,name,hp,color,ink,width){
   c.font='600 13px "Segoe UI"'
   const half=Math.max(width,c.measureText(name).width)/2+5
   for(let j=0;j<12&&occupied.some(q=>Math.abs(x-q.x)<half+q.half&&Math.abs(y-q.y)<31);j++)y-=31
   occupied.push({x,y,half})
   label(x,y,name,ink)
   bar(x,y+7,width,hp,color)
  }
  for(const h of s.heroes){
   const x=px(h.x),y=py(h.y),hero=roster.heroes[h.kind],own=h===self
   c.save();c.globalAlpha=h.hp>0?1:.42
   pool(c,x,y,48,'#041020cf');ring(x,y,own?29:24,own?'#ffe5a0':hero.color,.36*t)
   const z=y-21+(h.moving?Math.sin(14*t)*3:0)
   c.save();c.beginPath();c.arc(x,z,24,0,tau);c.clip();c.translate(x-24,z-24);drawPortrait(c,hero,ids.indexOf(h.kind),48);c.restore()
   circle(c,x,z,24,null,own?'#ffc972':hero.color,2)
   c.restore()
  }
  for(const h of [self,...s.heroes.filter(u=>u!==self)]){
   const own=h===self
   caption(px(h.x),py(h.y)-62,h.name+'  '+h.level,h.hp/h.maxHp,own?'#81f59d':'#62dec9',own?'#ffe299':'#acfafa',67)
  }
  const shown=[]
  for(const a of captions.sort((a,b)=>Number(b.priority)-Number(a.priority)||a.y-b.y)){
   const repeat=shown.some(b=>a.name===b.name&&Math.hypot(a.x-b.x,a.y-b.y)<160)
   if(!repeat||a.priority||a.hp<1){
    caption(a.x,a.y,a.name,a.hp,'#ed705d','#ffedbe',78)
    shown.push(a)
   }
  }

  for(const v of s.support||[])if(v.room===self.room){
   const x=px(v.x),y=py(v.y)
   if(v.corpse){circle(c,x,y,8,'#412f29','#dab694');label(x,y+5,'✕','#eed8bb',12)}
   else{pool(c,x,y,25,'#4de5c7ba');gem(c,x,y-6,9,'#83fad6')}
  }
  for(const v of s.tags||[]){
   const age=s.time-v.at
   if(age<0||age>=v.life)continue
   c.save();c.globalAlpha=Math.min(1,(v.life-age)/Math.max(.01,v.life-v.fade))
   label(px(v.x),py(v.y)-76-age*29,String(v.value),'#bcffaa',20);c.restore()
  }
  // The host supplies the actual position of each projectile. The arc
  // only raises its sprite above the ground plane, never its hit point.
  for(const p of s.projectiles||[]){
   const shell=p.key==='cannonShot',hostile=p.key==='enemy'||p.key==='heavy'
   const color=shell?'#ffb15e':hostile?'#ff7461':'#87fff1'
   const q=p.progress,altitude=4*p.arc*p.distance*cam.zoom*q*(1-q)
   const x=px(p.x),y=py(p.y)-14-altitude
   const dx=px(p.tx)-x,dy=py(p.ty)-14-y
   const tail=(shell?13:9)*unit/Math.max(1,Math.hypot(dx,dy))
   c.beginPath();c.moveTo(x-dx*tail,y-dy*tail);c.lineTo(x,y)
   c.strokeStyle=color;c.lineWidth=shell?3:1.6;c.stroke()
   circle(c,x,y,(shell?4:2)*unit,shell?'#342636':'#fffbea',color)
  }
  for(const a of s.fx){
   const f=clamp((s.time-a.at)/.6,0,1),x=px(a.x),y=py(a.y)-14,X=px(a.tx),Y=py(a.ty)-14
   c.save();c.globalAlpha=1-f
   if(a.key==='towerDown'){
    const cy=py(a.y)
    pool(c,x,cy,32*unit,'#ffb060')
    for(let i=0;i<9;i++){
     const angle=i*tau/9,r=(6+f*(18+hash(i)*20))*unit
     circle(c,x+Math.cos(angle)*r,cy+Math.sin(angle)*r-42*unit*f*(1-f),2*unit,i%2?'#ffcd72':'#cabba9')
    }
    c.restore();continue
   }
   if(a.key==='guardImpact'||a.key==='cannonImpact'){
    const heavy=a.key==='cannonImpact',color=heavy?'#ffab54':'#77fff1'
    pool(c,x,y,(heavy?39:19)*unit,color)
    if(heavy)circle(c,x,y,42*f*unit,null,color,2)
    c.restore();continue
   }
   if(a.key==='guardShot'||a.key==='cannonShot'){
    const heavy=a.key==='cannonShot',color=heavy?'#ffab54':'#77fff1'
    if(map.combat?.projectiles){
     if(f<.25)pool(c,x,py(a.y)-6*unit,17*unit,color)
     c.restore();continue
    }
    const cy=py(a.y)-6*unit,u=Math.min(1,f*(heavy?2.4:4))
    const xAt=k=>x+(X-x)*k,yAt=k=>cy+(Y-cy)*k-(heavy?100*unit*k*(1-k):0)
    if(u<1){
     const tail=Math.max(0,u-.22)
     c.strokeStyle=color;c.lineWidth=heavy?3:1.5
     c.beginPath();c.moveTo(xAt(tail),yAt(tail));c.lineTo(xAt(u),yAt(u));c.stroke()
     circle(c,xAt(u),yAt(u),heavy?4:2,heavy?'#412d26':'#ffffff',color)
    }else{
     pool(c,X,Y,(heavy?39:19)*unit,color)
     if(heavy)circle(c,X,Y,42*f*unit,null,color,2)
    }
    c.restore();continue
   }
   const color=({freeze:'#b4faff',heal:'#85fdaa',level:'#fff296',portal:'#bc82ff',warn:'#ffb061',quake:'#ff474f',enemy:'#ff6465',heavy:'#ff984f'})[a.key]||'#ffebaf'
   if(Math.hypot(X-x,Y-y)>0){
    c.strokeStyle=color;c.lineWidth=a.key==='sword'?6:2
    const l=clamp(f*3,0,1)
    c.beginPath();c.moveTo(x,y);c.lineTo(x+(X-x)*l,y+(Y-y)*l);c.stroke()
    pool(c,X,Y,35,color)
   }else if(['nova','quake','warn','heal','freeze','level','blast','respawn','shatter'].includes(a.key)){
    const radius=(.3+f)*100
    ring(x,y,radius,color,t);pool(c,x,y,radius,color+'69')
   }else pool(c,x,y,32,color+'99')
   c.restore()
  }
  if(mask)c.drawImage(mask,px(x0),py(y0+H),W*cam.zoom,H*cam.zoom)
  for(const p of s.targets){
   const x=px(p.x),y=py(p.y),dx=x-640,dy=y-320
   const l=Math.max(1,Math.abs(dx)/568,Math.abs(dy)/209)
   c.save();c.translate(640+dx/l,320+dy/l)
   if(l>1){c.rotate(Math.atan2(dy,dx));poly(c,[-12,-11,15,0,-12,11,-7,0],'#ffdc82','#653123')}
   else gem(c,0,18+Math.sin(t*4)*4,9,'#ffb04e')
   c.restore()
  }
  const shade=c.createRadialGradient(640,312,225,640,312,730)
  shade.addColorStop(0,'#00000000');shade.addColorStop(1,'#02091abe')
  c.fillStyle=shade;c.fillRect(0,0,1280,720)
  if(self.respawn>0)label(640,310,'Возрождение через '+Math.ceil(self.respawn)+' с','#ffd692',25)
  if(self.benched)label(640,310,'Вы выбыли до конца испытания','#ffd692',25)
  else if(s.event?.kind==='duel'&&s.event.who!==self.id)label(640,190,'Дождитесь окончания поединка союзника','#ffd692',18)
  if(scene){
   const caption=scene.captions.filter(([at])=>elapsed>=at).at(-1)?.[1]
   const b=scene.beats
   if(elapsed>=b.clash&&elapsed<b.fall)ring(px(map.regions[map.last.region][0]),py(map.regions[map.last.region][1]),120,'#cfa9ff8c',elapsed*.4)
   c.fillStyle='#061322d9';c.fillRect(0,480,1280,52)
   label(640,514,caption||map.objective.scene,'#ffe2a8',21)
  }else if(s.stage==='scene')label(640,235,map.objective.scene,'#ffcc7c',29)
  if(podium){
   const sorted=s.heroes.slice().sort((a,b)=>b.score-a.score)
   const x=937,y=162
   c.fillStyle='#061322e8';c.fillRect(x,y,292,64+sorted.length*33)
   label(x+146,y+32,'Итоги осады','#ffe2a8',19)
   sorted.forEach((h,i)=>label(x+146,y+68+33*i,(i+1)+'.  '+h.name.slice(0,15)+'   ·   '+h.score,i===0?'#ffce69':'#b4e8df',15))
  }
  if(s.event)label(640,155,({trial:'Личные комнаты',survival:'Выживание',duel:'Поединок'})[s.event.kind]+' · '+Math.max(0,Math.ceil(s.event.end-s.time))+' с')
  const w=mini.width,h=mini.height
  const mx=x=>(x-x0)/W*w,my=y=>(y0+H-y)/H*h
  mc.fillStyle='#061728';mc.fillRect(0,0,w,h);mc.drawImage(floor,0,0,w,h)
  if(mask)mc.drawImage(mask,0,0,w,h)
  for(const [list,col,r] of [[s.enemies,'#ff615c',1.5],[goods.placements,'#ffc460',2],[s.heroes,'#8efaff',3],[s.targets,'#fff380',4],[[self],'#ffffff',3]]){
   for(const p of list)if(list!==goods.placements||canSee(s,p))circle(mc,mx(p.x),my(p.y),r,col)
  }
  mc.strokeStyle='#ffeda7';mc.lineWidth=1.5;mc.strokeRect(mx(cam.x-640/cam.zoom),my(cam.y+315/cam.zoom),1280/cam.zoom/W*w,610/cam.zoom/H*h)
  if(scene||podium)Object.assign(cam,saved)
 }
 return {draw,world,mapPoint,cam,move}
}

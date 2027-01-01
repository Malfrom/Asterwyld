// Pathing and rendered terrain may have different resolutions. Use each binary
// flag separately so a scenario can distinguish walking, flying and building.
export function navigation({terrain,origin:[ox,oy],tile,anchors,pathing},open){
 const W=pathing?.columns??terrain[0].length,H=pathing?.rows??terrain.length
 const step=pathing?.step??tile,mask=pathing?.blocked??1
 if(!Number.isInteger(W)||!Number.isInteger(H)||W*H>2000000||W<=0||H<=0||!(step>0))throw Error('Размер карты путей')
 const size=W*H,raw=new Uint8Array(size),closed=new Uint8Array(size)
 if(pathing){
  let n=0
  for(const [value,length] of pathing.runs){
   if(!Number.isInteger(length)||length<=0||n+length>size||!Number.isInteger(value)||value<0||value>255)throw Error('Повреждена карта путей')
   raw.fill(value,n,n+length);n+=length
  }
  if(n!==size)throw Error('Неполная карта путей')
 }else{
  const cells=terrain.join('')
  for(let i=0;i<size;i++)raw[i]=cells[i]==='#'?1:0
 }
 const xCell=x=>Math.floor((x-ox)/step),yCell=y=>Math.floor((y-oy)/step)
 const index=(x,y)=>x<0||x>=W||y<0||y>=H?-1:y*W+x
 const idx=(x,y)=>index(xCell(x),yCell(y))
 const cell=i=>({x:ox+(i%W+.5)*step,y:oy+(Math.floor(i/W)+.5)*step})
 const gates=Object.entries(anchors).map(([id,[x,y]])=>{
  // Fit a closed gate across a narrow passage. A fixed rectangle leaves
  // walkable strips when the opening is wider than the gate artwork. Only
  // expand an axis bounded on both sides by nearby impassable terrain.
  function extent(dx,dy,half){
   if(!pathing)return half
   let width=half
   for(const sign of [-1,1]){
    let d=step/2
    for(;d<=half*2;d+=step){
     const i=idx(x+sign*dx*d,y+sign*dy*d)
     if(i<0||raw[i]&mask)break
    }
    if(d>half*2)return half
    width=Math.max(width,d)
   }
   return width
  }
  const rx=extent(1,0,310),ry=extent(0,1,245)
  const cells=[]
  for(let j=yCell(y-ry);j<=yCell(y+ry);j++)for(let i=xCell(x-rx);i<=xCell(x+rx);i++){
   const n=index(i,j)
   if(n>=0&&Math.abs(cell(n).x-x)<rx&&Math.abs(cell(n).y-y)<ry)cells.push(n)
  }
  return {id:+id,cells}
 })
 let signature
 function update(){
  const key=open.join(',')
  if(signature===key)return
  signature=key;closed.fill(0)
  for(const gate of gates)if(!open.includes(gate.id))for(const i of gate.cells)closed[i]=1
 }
 function pass(x,y,flags=mask){
  update()
  const i=idx(x,y)
  return i>=0&&!closed[i]&&!(raw[i]&flags)
 }
 const prev=new Int32Array(size),seen=new Uint32Array(size),queue=new Int32Array(size)
 let stamp=0
 function route(h,t){
  update()
  const first=idx(h.x,h.y),last=idx(t.x,t.y)
  if(first<0||!Number.isFinite(t.x)||!Number.isFinite(t.y))return []
  if(++stamp>=4294967295){stamp=1;seen.fill(0)}
  queue[0]=first;seen[first]=stamp
  const tx=(t.x-ox)/step-.5,ty=(t.y-oy)/step-.5
  let best=first,range=Infinity,count=1
  function enqueue(v,u){
   if(seen[v]===stamp||closed[v]||(raw[v]&mask))return
   seen[v]=stamp;prev[v]=u;queue[count++]=v
  }
  for(let k=0;k<count;k++){
   const i=queue[k],x=i%W,y=(i-x)/W,d=(x-tx)**2+(y-ty)**2
   if(d<range){best=i;range=d}
   if(i===last)break
   if(x>0)enqueue(i-1,i)
   if(x+1<W)enqueue(i+1,i)
   if(y>0)enqueue(i-W,i)
   if(y+1<H)enqueue(i+W,i)
  }
  // Drop only collinear intermediate steps, never cut a wall corner.
  const path=[]
  let delta=0
  for(let i=best;i!==first;i=prev[i]){
   if(i-prev[i]!==delta||prev[i]===first)path.push(cell(i))
   delta=i-prev[i]
  }
  path.reverse()
  if(best===last&&pass(t.x,t.y))path.push({x:t.x,y:t.y})
  return path
 }
 return {pass,route,step}
}

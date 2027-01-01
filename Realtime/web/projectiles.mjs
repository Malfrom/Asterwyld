// Only the visual state is replicated. Targets and impact callbacks stay
// on the simulation host, independent of the lifetime of the attacker.
export function createProjectiles(s){
 const shots=s.projectiles=[]
 const flights=new Map()
 let serial=0

 function advance(p,{to,speed,homing,valid,impact},dt){
  if(homing){
   if(valid?!valid(to):to.dead||to.hp<=0)return false
   p.tx=to.x
   p.ty=to.y
  }
  const dx=p.tx-p.x,dy=p.ty-p.y
  const remaining=Math.hypot(dx,dy),travel=speed*dt
  if(!Number.isFinite(remaining))return false
  if(remaining<=travel+1e-8){
   impact(p.tx,p.ty)
   return false
  }
  const fraction=travel/remaining
  p.x+=dx*fraction
  p.y+=dy*fraction
  p.progress+=(1-p.progress)*fraction
  return true
 }

 // elapsed is the part of this tick left after the weapon's damage point.
 function launch(shot,elapsed=0){
  const {key,from,to,speed,arc=0}=shot
  if(!(speed>0)||!Number.isFinite(speed)){
   shot.impact(to.x,to.y)
   return
  }
  const p={id:++serial,key,x:from.x,y:from.y,tx:to.x,ty:to.y,arc,
   distance:Math.hypot(to.x-from.x,to.y-from.y),progress:0}
  if(advance(p,shot,Math.max(0,elapsed))){
   flights.set(p,shot)
   shots.push(p)
  }
 }

 function step(dt){
  if(!(dt>0)||!Number.isFinite(dt))return
  // An impact can launch a new shot. It starts at the end of this tick.
  for(let i=0,end=shots.length;i<end;){
   const p=shots[i]
   const shot=flights.get(p)
   if((s.event&&!shot.from.room&&!shot.from.special)||advance(p,shot,dt)){i++;continue}
   flights.delete(p)
   shots.splice(i,1)
   end--
  }
 }
 return {launch,step}
}

// Unlock a scripted hook once per party. Each campaign owns a separate set.
export function createActivations(rule){
 if(!rule)return null
 const active=new Set(),controlled=new Set(Object.values(rule.byKind))
 return {
  enter(h){
   const key=rule.byKind[h.kind]
   if(!key||active.has(key)||h.departed||h.benched)return
   if(rule.regions.some(([l,b,r,t])=>h.x>=l&&h.x<=r&&h.y>=b&&h.y<=t))active.add(key)
  },
  enabled:id=>!controlled.has(id)||active.has(id)
 }
}

// Each entry runs once for the team. The speaker and its reinforcements are
// independent entities: the script promotes the former, never the copy.
export function createRegions(config,s,{spawn,note,fx}){
 if(!config)return ()=>{}
 const waiting=new Set(config.events)
 const speakers=new Map()
 for(const a of config.initial){
  const u=spawn(a.kind,a,{level:a.level,structure:a.structure,owner:9,anchored:true,regional:true})
  speakers.set(a.kind,u)
 }
 let opening=false
 return function visit(){
  if(!opening&&s.time>=config.start){
   opening=true;note('Войска собираются у ворот','ready')
  }
  for(const entry of waiting){
   const [x0,y0,x1,y1]=entry.bounds
   const inside=u=>u.x>=x0&&u.x<=x1&&u.y>=y0&&u.y<=y1
   const p=s.heroes.find(h=>h.hp>0&&!h.benched&&inside(h))||
    (entry.allies&&s.summons.find(u=>u.until>s.time&&inside(u)))
   if(!p)continue
   waiting.delete(entry)
   note(entry.name,entry.cue,p)
   if(!entry.speaker)continue
   const original=speakers.get(entry.speaker)
   if(original?.hp>0)original.level=entry.level
   if(entry.at){
    const [x,y]=entry.at
    spawn(entry.speaker,{x,y},{owner:9,anchored:true,regional:true})
    fx('portal',x,y)
   }
  }
 }
}

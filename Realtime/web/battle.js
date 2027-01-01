// Only these commands can cross from another player into the owner's simulation.
// The transport supplies the identity separately. Never use an ID in a command.
export function guestCommand(cmd) {
  if (!cmd || typeof cmd!=='object' || Array.isArray(cmd)) return false
  const {type,x,y}=cmd
  if (type==='skill') return true
  if (type==='buy') return ['power','speed','repair'].includes(cmd.item)
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false
  if (type==='go') return x>=0 && x<=1280 && y>=0 && y<=720
  return type==='dir' && Math.abs(x)<=1 && Math.abs(y)<=1
}

const bounded=(n,min=0,max=1e8)=>Number.isFinite(n) && n>=min && n<=max
const point=(x,y)=>bounded(x,-1280,2560) && bounded(y,-720,1440)
const unit=u=>u && point(u.x,u.y) && bounded(u.maxHp,1) && bounded(u.hp,0,u.maxHp) &&
  (u.facing===1 || u.facing===-1)
function effect(f) {
  return f && ['damage','hit','heal','nova','burst','slash','arrow','bolt'].includes(f.kind) &&
    point(f.x,f.y) && point(f.tx,f.ty) && bounded(f.ttl,.001,10) && bounded(f.life,0,f.ttl) &&
    bounded(f.radius,f.kind==='nova' && f.color==='#ffaf55'?6:0,512) &&
    typeof f.color==='string' && /^#[a-f0-9]{6}$/i.test(f.color) &&
    typeof f.text==='string' && f.text.length<=16
}

// Bound all arrays before iteration. Canvas rejects negative radii and invalid
// gradient colors. No peer-controlled object may be coerced to a number or text.
export function validState(s,players,map) {
  if (!s || !['prep','fight','break','won','lost'].includes(s.phase) ||
      !bounded(s.time) || !bounded(s.timer) || s.waves!==map.waves.length ||
      !Number.isInteger(s.wave) || !bounded(s.wave,1,s.waves) ||
      s.maxCore!==map.core.hp || !bounded(s.core,0,s.maxCore) ||
      !bounded(s.kills) || !bounded(s.remaining) ||
      !Array.isArray(s.heroes) || s.heroes.length!==players.length ||
      !Array.isArray(s.enemies) || s.enemies.length>128 ||
      !Array.isArray(s.fx) || s.fx.length>52) return false
  const seen=new Set()
  for (const h of s.heroes) {
    if (!unit(h) || seen.has(h.id) || !players.some(p=>p.id===h.id && p.kind===h.kind) ||
        typeof h.name!=='string' || h.name.length>32 || typeof h.moving!=='boolean' ||
        !bounded(h.level,1) || !bounded(h.gold) || !bounded(h.damage) ||
        !bounded(h.respawn) || !bounded(h.cooldown) || h.slow!==undefined) return false
    seen.add(h.id)
  }
  for (const e of s.enemies) {
    if (!unit(e) || !Number.isSafeInteger(e.id) || seen.has(e.id) || !bounded(e.slow) ||
        !['wraith','hound','giant','boss'].includes(e.kind)) return false
    seen.add(e.id)
  }
  return s.fx.every(effect)
}

// Smooth positions between two accepted snapshots. Spawn, respawn and
// teleport changes take effect immediately. The HUD uses the latest snapshot.
export function interpolate(previous,current,received) {
  if (!previous || previous.wave!==current.wave) return null
  const span=Math.min(150,(current.time-previous.time)*1000)
  if (span<=0) return null
  const old=new Map([...previous.heroes,...previous.enemies].map(u=>[u.id,u]))
  const pairs=[]
  function prepare(u) {
    const from=old.get(u.id)
    if (!from || !!from.respawn!==!!u.respawn || Math.hypot(u.x-from.x,u.y-from.y)>80) return u
    const display={...u}
    pairs.push({from,to:u,display})
    return display
  }
  const frame={heroes:current.heroes.map(prepare),enemies:current.enemies.map(prepare),fx:current.fx}
  return now=>{
    const k=Math.max(0,(now-received)/span)
    if (k>=1) return current
    for (const {from,to,display} of pairs) {
      display.x=from.x+(to.x-from.x)*k
      display.y=from.y+(to.y-from.y)*k
    }
    return frame
  }
}

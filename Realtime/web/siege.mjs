import {createDirector} from './director.mjs'
import {createAbilities} from './abilities.mjs'
import {createForge} from './forge.mjs'

// Host API. Only the authoritative game adapter supplies world events and targets.
// Map data contains no functions. Returned events are ordered and safe to replay by seq.
export function createSiege({director,abilities,forge,ending,signals={}}) {
  const d=createDirector(director), a=createAbilities(abilities), f=createForge(forge)
  const {delay,countdown,complete,loss}=structuredClone(ending)
  if(![delay,countdown].every(v=>Number.isFinite(v)&&v>=0&&v<=86400) ||
     ![complete,loss].every(v=>typeof v==='string' && v.length>0))
    throw new TypeError('Invalid ending')
  const routes=structuredClone(signals)
  function createState(options,units,funds={}) {
    const field=a.createState(units)
    return {director:d.createState(options),field,
      packs:Object.fromEntries(units.filter(u=>u.hero).map(h=>[h.id,f.create(funds)])),
      shops:Object.fromEntries(Object.keys(forge.shops).map(id=>[id,f.createMarket(id)])),
      phase:'playing',countAt:null,winAt:null,seq:0}
  }
  function finish(s,events) {
    return events.sort((x,y)=>x.at-y.at).map(event=>{
      if(event.type===complete && s.phase==='playing') {
        s.phase='epilogue'
        s.countAt=s.director.time+Math.round(1000*delay)
        s.winAt=s.countAt+Math.round(1000*countdown)
      }
      const sound=Object.hasOwn(routes,event.type)?routes[event.type]:undefined
      return {...event,seq:++s.seq,...(typeof sound==='string'?{sound}:{})}
    })
  }
  function step(s,seconds) {
    if(!Number.isFinite(seconds)||seconds<0) throw new RangeError('Invalid interval')
    if(s.phase==='won'||s.phase==='lost') return []
    const dt=s.winAt==null?seconds:Math.min(seconds,(s.winAt-s.director.time)/1000)
    const out=[...d.step(s.director,dt),...a.step(s.field,dt)]
    if(s.phase==='epilogue' && s.director.time>=s.countAt) {
      s.phase='countdown'
      out.push({type:'countdown',at:s.countAt/1000,duration:countdown})
    }
    if(s.phase==='countdown' && s.director.time>=s.winAt) {
      s.phase='won'
      out.push({type:'victory',at:s.winAt/1000})
    }
    return finish(s,out)
  }
  function signal(s,name,payload={}) {
    if(s.phase==='won'||s.phase==='lost') return []
    if(name===loss) {
      s.phase='lost'
      return finish(s,[{type:'defeat',at:s.director.time/1000}])
    }
    return finish(s,d.signal(s.director,name,payload))
  }
  function command(s,id,cmd) {
    const no={ok:false,reason:'invalid'}
    if(s.phase==='won'||s.phase==='lost'||typeof id!=='string'||!Object.hasOwn(s.packs,id)||
       s.field.units[id].hp<=0||!cmd) return no
    const p=s.packs[id],time=s.director.time/1000
    let r
    switch(cmd.type) {
      case 'learn': r=a.learn(s.field,id,cmd.skill); break
      case 'cast': r=a.cast(s.field,id,cmd.skill,cmd.target); break
      case 'buy':
        if(typeof cmd.shop!=='string'||!Object.hasOwn(s.shops,cmd.shop)) return no
        r=f.buy(p,s.shops[cmd.shop],cmd.item,time); break
      case 'use': r=f.use(p,cmd.slot); break
      case 'drop': r=f.drop(p,cmd.slot); break
      default: return no
    }
    return r.ok?{ok:true,events:finish(s,r.events.map(e=>({...e,actor:id,at:time})))}:r
  }
  return {createState,step,signal,command,forge:f,abilities:a}
}

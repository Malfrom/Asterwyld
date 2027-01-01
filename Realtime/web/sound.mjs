import {cues} from './cues.mjs'

const combat={sword:.67,bow:.68,bolt:.57,hit:.34,enemy:.67,heavy:.72,
  death:.45,heal:.52,blast:.35,warn:1,quake:1,shatter:.81}

// Consume authoritative states, never incoming filenames or playback commands.
// The local simulation mutates heroes in place, so retain scalar values only.
export function createListener(play,heroes) {
  let prev=null, serial=0, stepAt=0
  function reset() { prev=null; serial=0; stepAt=0 }
  function update(s,id) {
    if(prev && s.time<prev.time) return
    const me=s.heroes.find(h=>h.id===id)
    if(!me) return
    const emit=(key,p,gain=1)=>play(key,p?.x ?? 640,gain)
    const boss=s.enemies.some(e=>e.kind==='boss')
    const end=s.phase==='won'||s.phase==='lost'
    if(prev?.phase!==s.phase) {
      if(s.phase==='won') emit('victory')
      if(s.phase==='lost') { emit('shatter'); emit('defeat') }
      if(s.phase==='fight') emit('wave')
      if(s.phase==='break') emit('clear')
    }
    if(!end) {
      if(boss && !prev?.boss) emit('boss')
      if(prev && s.core<prev.core) {
        emit('core')
        if(s.core<=s.maxCore*.25 && prev.core>s.maxCore*.25) emit('danger')
      }
      if(prev && s.core>prev.core) emit('repair')
      if(me.moving && me.hp>0 && s.time>=stepAt) {
        emit('step',me,.19)
        stepAt=s.time+.31
      }
      for(const h of s.heroes) {
        const old=prev?.party.get(h.id)
        if(!old) continue
        if(h.hp===0 && old.hp>0) emit('fallen',h)
        else if(h.hp>0 && old.hp===0) emit('respawn',h)
        if(h.cooldown>old.cooldown) emit(heroes[h.kind].spell,h)
        if(h.id!==id) continue
        if(old.cooldown>0 && !h.cooldown && s.phase==='fight') emit('ready',h,.32)
        if(h.gold<old.gold) emit('buy',h)
        if(h.gold>old.gold && s.phase==='fight') emit('coins',h,.26)
        if(h.level>old.level) emit('level',h,.65)
      }
    }
    for(const f of s.fx) {
      if(!Number.isSafeInteger(f.seq) || f.seq<=serial) continue
      serial=f.seq
      if(typeof f.sound==='string' && Object.hasOwn(combat,f.sound)) emit(f.sound,f,combat[f.sound])
    }
    prev={time:s.time,phase:s.phase,core:s.core,boss,party:new Map(s.heroes.map(
      ({id,hp,level,cooldown,gold})=>[id,{hp,level,cooldown,gold}]))}
  }
  return {update,reset}
}

const limit=x=>Number.isFinite(x)? Math.min(1,Math.max(0,x)):1
const important=new Set(['warn','quake','boss','danger','victory','defeat','fallen','wave','clear'])
const gaps={hit:.095,death:.23,enemy:.15,core:.35,heavy:.3,coins:.65,blast:.18,step:.24,click:.06}
export function createMixer() {
  let ac,fxBus,musicBus,bank,track,loop,playing=false,hasMusic=false,enabled=true
  let fxVolume=1,musicVolume=.66
  const last=new Map(), voices=new Set()
  function volumes() {
    if(!ac) return
    fxBus.gain.setTargetAtTime(enabled?fxVolume*.61:0,ac.currentTime,.018)
    musicBus.gain.setTargetAtTime(enabled && playing?musicVolume*.54:0,ac.currentTime,.12)
  }
  function music() {
    if(!track || !playing || loop) return
    loop=ac.createBufferSource()
    loop.buffer=track
    loop.loop=true
    loop.connect(musicBus)
    loop.start()
  }
  async function decode(file) {
    const response=await fetch(file)
    if(!response.ok) throw Error(file)
    return ac.decodeAudioData(await response.arrayBuffer())
  }
  function unlock() {
    if(!globalThis.AudioContext) return
    if(!ac) {
      try { ac=new AudioContext() } catch { return }
      const compressor=ac.createDynamicsCompressor()
      compressor.threshold.value=-14
      compressor.ratio.value=8
      compressor.attack.value=.003
      compressor.release.value=.24
      compressor.connect(ac.destination)
      fxBus=ac.createGain()
      musicBus=ac.createGain()
      fxBus.connect(compressor)
      musicBus.connect(compressor)
      volumes()
      decode('effects.wav').then(v=>bank=v).catch(()=>console.warn('Эффекты недоступны'))
      if(hasMusic) decode('music.mp3').then(v=>{track=v;music()}).catch(()=>console.warn('Музыка недоступна'))
    }
    if(ac.state==='suspended') ac.resume().catch(()=>{})
  }
  function play(key,x=640,gain=1) {
    if(!bank || !enabled || !fxVolume || ac.state!=='running' || !Object.hasOwn(cues,key)) return
    const now=ac.currentTime, priority=important.has(key)
    if(voices.size>=(priority?24:16) || now-(last.get(key)??-Infinity)<(gaps[key]??.11)) return
    last.set(key,now)
    const src=ac.createBufferSource(), vol=ac.createGain(), pan=ac.createStereoPanner()
    const [offset,length]=cues[key]
    pan.pan.value=limit(x/1280)*1.3-.65
    vol.gain.value=limit(gain)*(priority ? .77 : .57)
    src.buffer=bank
    if(!priority) src.playbackRate.value=.965+Math.random()*.07
    src.connect(vol).connect(pan).connect(fxBus)
    voices.add(src)
    src.onended=()=>voices.delete(src)
    src.start(now,offset/24000,length/24000)
  }
  function stop() {
    playing=false
    loop?.stop()
    loop=null
    for(const src of voices) src.stop()
    voices.clear()
    last.clear()
    volumes()
  }
  return {play,unlock,stop,configure:map=>{hasMusic=map.music==='music.mp3'},
    begin(){stop();playing=true;unlock();music();volumes()},
    levels(fx,score){fxVolume=limit(fx);musicVolume=limit(score);volumes()},
    mute(value){enabled=!value;volumes()}}
}
export const mixer=createMixer()

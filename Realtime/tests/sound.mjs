import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {cues} from '../web/cues.mjs'
import {createListener,createMixer} from '../web/sound.mjs'
const wav=readFileSync(new URL('../web/effects.wav',import.meta.url))
assert.equal(wav.readUInt32LE(24),24000)
assert.equal(wav.readUInt16LE(22),1)
assert.equal(wav.readUInt16LE(34),16)
let end=0
for(const [id,[offset,n]] of Object.entries(cues)){
  assert.ok(offset>=end && n>=500 && (offset+n)*2+44<=wav.length,id)
  const pcm=new Int16Array(wav.buffer,wav.byteOffset+44+offset*2,n)
  assert.ok(pcm.some(v=>Math.abs(v)>2000),id)
  assert.ok(pcm.every(v=>Math.abs(v)<30000),id)
  end=offset+n
}
const log=[], play=k=>{assert.ok(Object.hasOwn(cues,k));log.push(k)}
const listener=createListener(play,{hero:{spell:'freeze'}})
const me={id:'a',kind:'hero',hp:5,cooldown:0,level:1,gold:5,x:200}
const s={time:0,phase:'prep',heroes:[me],enemies:[],core:100,maxCore:100,fx:[]}
const send=()=>listener.update(s,'a')
send()
s.phase='fight'
s.fx=[{seq:1,sound:'sword'},{seq:2,sound:'hit'},{seq:3,sound:'../untrusted'}]
me.cooldown=3
s.time=1
send()
listener.update(structuredClone(s),'a')
listener.update({...s,time:.8,fx:[{seq:12,sound:'wave'}]},'a')
assert.deepEqual(log,['wave','freeze','sword','hit'])
s.enemies=[{kind:'boss'}]
me.hp=0
s.core=22
s.fx.push({seq:4,sound:'warn'})
send()
me.hp=5
me.level++
s.fx.push({seq:5,sound:'quake'})
send()
s.phase='won'
send()
send()
assert.deepEqual(log.slice(4),['boss','core','danger','fallen','warn','respawn','level','quake','victory'])
listener.reset()
s.time=0
s.phase='lost'
s.fx=[]
send()
assert.deepEqual(log.slice(-2),['shatter','defeat'])
console.log('OK · '+Object.keys(cues).length+' cues, repeated and out-of-order frames, boss, results and rematch')

// Inspect the Web Audio graph and its automation without opening an audio device.
const param=()=>({
  value:1,events:[],
  setTargetAtTime(v,t,k){this.events.push([v,t,k])},
  cancelScheduledValues(t){this.events=this.events.filter(e=>e[1]<t)},
  setValueAtTime(v,t){this.events.push([v,t])},
  linearRampToValueAtTime(v,t){this.events.push([v,t])},
  exponentialRampToValueAtTime(v,t){assert(v>0);this.events.push([v,t])}
})
const graph=()=>({
  connect(node){this.next=node;return node},disconnect(){this.off=true},
  start(t){this.from=t},stop(t){this.until=t;this.stopped=true}
})
const tones=[],buffers=[],loads=[]
class TestAudio {
  state='running'
  currentTime=15
  destination=graph()
  createDynamicsCompressor(){return {...graph(),threshold:param(),ratio:param(),attack:param(),release:param()}}
  createGain(){return {...graph(),gain:param()}}
  createStereoPanner(){return {...graph(),pan:param()}}
  createOscillator(){const n={...graph(),frequency:param()};tones.push(n);return n}
  createBufferSource(){const n={...graph(),playbackRate:param()};buffers.push(n);return n}
  async decodeAudioData(data){return data}
}
const originalAudio=globalThis.AudioContext,originalFetch=globalThis.fetch
try{
  globalThis.AudioContext=TestAudio
  globalThis.fetch=async file=>{loads.push(file);return {ok:true,arrayBuffer:async()=>new ArrayBuffer(16)}}
  const m=createMixer()
  const single=(notes,voice='horn',bpm=120)=>({bpm,parts:[{voice,notes}]})
  const note=[0,1,69,.9]
  const score=single([note,[1,1,72,.6]])
  assert(!m.sting(score))
  m.configure({music:'music.mp3'})
  m.begin()
  await new Promise(resolve=>setImmediate(resolve))
  const loop=buffers[0],background=loop.next,musicBus=background.next
  assert(loop.loop)
  m.levels(0,.5)
  assert.equal(musicBus.gain.events.at(-1)[0],.27)
  assert(m.sting(score))
  assert.equal(tones.length,2)
  assert.equal(tones[0].frequency.value,440)
  assert.equal(tones[1].from-tones[0].from,.25)
  assert.equal(tones[1].until-tones[0].from,.5)
  assert(background.gain.events.at(-2)[0]<1)
  assert.equal(background.gain.events.at(-1)[0],1)
  for(const bad of [null,{},single([],null),single([note],'constructor'),single([note],'bass',0),
    single([note],'bass',Infinity),single([note],'pluck',201),single([[0,1,NaN,.8]]),
    single([[0,41,69,.5]]),single([[0,.001,69,.3]]),single([[-1,1,69,.1]]),single([[0,1,120,.5]]),
    single([[0,1,68,1.3]]),single([[0,1,69,0]]),single([note,[1,1,72]]),
    single(Array(9).fill(note)),single(Array(97).fill(note)),{bpm:120,parts:Array(5).fill(score.parts[0])}]){
    assert(!m.sting(bad))
  }
  assert.equal(tones.length,2)
  assert(!tones[0].off)
  assert(m.sting(single([note],'pluck')))
  assert(tones.slice(0,2).every(t=>t.off&&t.until===15))
  m.mute(true)
  assert(tones.at(-1).off&&!m.sting(score))
  assert(!loop.stopped)
  m.mute(false)
  m.levels(1,0)
  assert(!m.sting(score))
  m.levels(1,1)
  const scores=process.argv[2]?JSON.parse(readFileSync(process.argv[2],'utf8')):[
    {bpm:112,parts:[score.parts[0],single([note],'bass').parts[0]]},single([note],'chime')]
  assert.equal(scores.length,2)
  for(const phrase of scores){
    const before=tones.length
    assert(m.sting(phrase))
    const added=tones.slice(before)
    assert.equal(added.length,phrase.parts.reduce((n,p)=>n+p.notes.length,0))
    for(const src of added){
      assert(src.frequency.value>=55&&src.frequency.value<1400)
      assert(src.from>=15&&src.until>src.from&&src.until<=25.026)
      assert.equal(src.next.next.next,musicBus)
      const points=src.next.gain.events
      assert.equal(points[0][0],0)
      assert.equal(points.at(-1)[0],0)
      assert(points.every(([v,t],i)=>v>=0&&v<=.25&&(!i||t>points[i-1][1])))
    }
    added[0].onended()
    assert(added[0].off)
  }
  m.stop()
  assert(loop.stopped&&tones.every(t=>t.off))
  assert(!m.sting(score))
  assert.deepEqual(loads,['effects.wav','music.mp3'])
  console.log('OK · music bus, note limits, envelopes, interruption, mute and stop')
}finally{
  if(originalAudio===undefined)delete globalThis.AudioContext
  else globalThis.AudioContext=originalAudio
  globalThis.fetch=originalFetch
}

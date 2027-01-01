import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {cues} from '../web/cues.mjs'
import {createListener} from '../web/sound.mjs'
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

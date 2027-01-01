import assert from 'node:assert/strict'
import { createDirector } from '../web/director.mjs'

// An independent scenario with two sources and asymmetric ranks.
const waves = {
  api:1, modes:{training:{period:1.25}}, flags:{enabled:true},
  lanes:[{id:'a',source:'oak',towers:['root']},{id:'b',source:'pine',towers:[]}],
  families:[{units:['rat','wolf']},{units:['crow','owl']}],
  ranks:[{count:1,slots:[0]},{count:2,slots:[1,0]}],
  start:['pulse','flank'],
  tasks:{
    pulse:{after:'$mode.period',every:'$mode.period',actions:[
      {op:'cycle'},{op:'lanes',actions:[{op:'emit',type:'pack',
        data:{id:'$lane.id',units:'$units',size:'$lane.count'}}]}]},
    flank:{after:1,every:0.5,rows:['left','right'],actions:[
      {op:'emit',type:'flank',data:{side:'$row'},delay:0.1}]}
  },
  signals:{
    tower:[{op:'emit',type:'loss',data:{from:'$input.id'}}],
    source:[{op:'stop',tasks:['pulse'],when:'$closed'}],
    freeze:[{op:'pause',tasks:['pulse']}],
    thaw:[{op:'resume',tasks:['pulse']}],
    boost:[{op:'flag',key:'enabled',value:false},
      {op:'emit',type:'skip',when:'$flags.enabled'},
      {op:'promote',tier:2}],
    quit:[{op:'leave'}],reopen:[{op:'open'}]
  }
}
const d=createDirector(waves)
const fresh=()=>d.createState({mode:'training',slots:2})
const copy=x=>JSON.parse(JSON.stringify(x))
{
  const a=fresh(),b=fresh()
  const all=d.step(a,10),split=[]
  for(let i=0;i<300;i++) split.push(...d.step(b,1/30))
  assert.deepEqual(all,split)
  assert.equal(all.filter(e=>e.type==='flank').length,2)
  assert.deepEqual(all[0],{type:'flank',side:'left',at:1.1})
  assert.equal(a.time,b.time)
  assert.equal(a.time,10000)
  assert.deepEqual(a.lanes,b.lanes)
}
{
  const s=fresh()
  assert.deepEqual(d.signal(s,'destroy',{id:'root'}),[{from:'root',type:'loss',at:0}])
  assert.deepEqual(d.signal(s,'destroy',{id:'root'}),[])
  d.step(s,1)
  d.signal(s,'freeze')
  const replay=copy(s)
  for(const game of [s,replay]){
    assert.deepEqual(d.step(game,2).map(e=>e.type),['flank','flank'])
    d.signal(game,'thaw')
    assert.deepEqual(d.step(game,.25),[
      {type:'pack',at:3.25,id:'a',units:['wolf','rat'],size:2},
      {type:'pack',at:3.25,id:'b',units:['rat'],size:1}])
    assert.deepEqual(d.signal(game,'boost'),[])
    assert.equal(game.lanes[1].tier,2)
    d.signal(game,'quit')
    assert.equal(game.humans,1)
    assert.equal(d.step(game,1.25).length,1)
    d.signal(game,'reopen')
    assert.equal(d.step(game,1.25).length,2)
    d.signal(game,'destroy',{id:'oak'})
    assert.equal(d.step(game,1.25).length,1)
    d.signal(game,'destroy',{id:'pine'})
    assert.deepEqual(d.step(game,60),[])
    assert.deepEqual(game.timers,{})
  }
  assert.deepEqual(s,replay)
}
{
  const cfg=copy(waves)
  cfg.start=[]
  cfg.tasks.inspect={after:3,actions:[{op:'emit',type:'check',data:{closed:'$closed'}}]}
  cfg.signals.source=[{op:'arm',tasks:['inspect'],parallel:true}]
  for(const op of ['arm','pause','resume','stop'])cfg.signals[op]=[{op,tasks:['inspect']}]
  const scheduler=createDirector(cfg)
  const begin=()=>scheduler.createState({mode:'training',slots:2})
  const {step,signal}=scheduler
  const a=begin()
  signal(a,'destroy',{id:'oak'})
  step(a,2)
  signal(a,'destroy',{id:'pine'})
  assert.deepEqual(step(copy(a),4),[{at:3,type:'check',closed:true},{at:5,type:'check',closed:true}])
  const replace=copy(a)
  signal(replace,'arm')
  assert.deepEqual(step(replace,6),[{at:5,type:'check',closed:true}])
  const cancel=copy(a)
  signal(cancel,'stop')
  assert.deepEqual(step(cancel,6),[])
  signal(a,'pause');assert.deepEqual(step(a,6),[])
  signal(a,'resume')
  assert.deepEqual(step(a,4).map(v=>v.at),[9,11])
  const b=begin()
  signal(b,'destroy',{id:'oak'})
  signal(b,'destroy',{id:'pine'})
  assert.deepEqual(step(b,3).map(v=>v.at),[3,3])
  const c=begin()
  signal(c,'destroy',{id:'oak'})
  assert.deepEqual(step(c,3),[{at:3,type:'check',closed:false}])
  signal(c,'destroy',{id:'pine'})
  assert.deepEqual(step(c,3),[{at:6,type:'check',closed:true}])
  cfg.signals.source[0].tasks=['pulse']
  assert.throws(()=>createDirector(cfg),TypeError)
}
assert.throws(()=>d.step(fresh(),-1),TypeError)
assert.throws(()=>d.createState({slots:3,mode:'training'}),TypeError)
for(const patch of [
  x=>x.tasks.pulse.every=0,x=>x.ranks[0].slots=[99],x=>x.start=['missing'],
  x=>x.lanes[0].source='pine',x=>x.tasks.pulse.actions=[{op:'arbitrary'}],
  x=>x.tasks.pulse.every='$mode.__proto__'
]){
  const x=copy(waves);patch(x);assert.throws(()=>createDirector(x),TypeError)
}
console.log('OK · independent scenario, time partition, rows, delay, replay, signals, pause and validation')

/**
 * Планировщик осады, API 1. Работает независимо от отрисовки и боевой модели.
 * createDirector(json) проверяет правила. createState({mode, slots, humans})
 * создаёт состояние для одной игры. Его можно сохранять и передавать как JSON.
 * step(state, seconds) и signal(state, name, payload) меняют состояние и
 * возвращают [{at, type, ...}] по времени в секундах. Сигналы подаёт ведущий.
 * Нулевые сроки обрабатываются step(state, 0). destroy принимает {id}.
 *
 * tasks содержит after, необязательный every и rows, actions. Строки rows
 * выполняются по одной на срабатывание. start перечисляет начальные задачи.
 * signals сопоставляет входам списки действий. Каждое действие допускает when.
 * arm заменяет таймер, parallel:true добавляет независимый срок разовой задачи.
 * pause сохраняет остатки, stop отменяет все сроки одной задачи. op:lanes
 * обходит открытые линии, cycle обновляет состав, promote меняет ранг всех.
 * op:emit выдаёт данные события. Ссылки $mode.*, $row.*, $input.*, $flags.*,
 * $lane.*, $family.*, $rank.*, $humans, $closed разрешаются только для чтения.
 * Пример определения и тесты сохранения находятся в tests/director.mjs.
 */
const check = (v, msg) => { if (!v) throw new TypeError('Director: '+msg) }
const own = (o,k) => o != null && Object.hasOwn(o,k)
const dict = x => x && typeof x === 'object' && !Array.isArray(x)
const name = x => typeof x === 'string' && /^[a-zA-Z0-9_-]+$/.test(x) &&
  !['constructor','prototype','__proto__'].includes(x)
const positiveInt = x => Number.isSafeInteger(x) && x > 0
const ms = seconds => {
  const t = Math.round(seconds*1000)
  check(Number.isFinite(seconds) && seconds >= 0 && Number.isSafeInteger(t), 'invalid time')
  return t
}
const operators = {
  add: a => a.reduce((x,y)=>x+y,0), mul: a => a.reduce((x,y)=>x*y,1),
  eq: ([a,b]) => a===b, gte: ([a,b]) => a>=b, lte: ([a,b]) => a<=b,
  and: a=>a.every(Boolean), or: a=>a.some(Boolean), not: ([a])=>!a
}
function read(value,ctx) {
  if (typeof value === 'string' && value.startsWith('$')) {
    let node=ctx
    for (const part of value.slice(1).split('.')) {
      check(name(part) && own(node,part), 'unknown field '+value)
      node=node[part]
    }
    return node
  }
  if (Array.isArray(value)) return value.map(v=>read(v,ctx))
  if (!dict(value)) return value
  if (own(value,'calc')) {
    const {calc,args}=value
    check(own(operators,calc) && Array.isArray(args) && args.length, 'invalid expression')
    const values=read(args,ctx)
    if (['add','mul','gte','lte'].includes(calc))
      check(values.every(Number.isFinite), 'expected numbers')
    const result=operators[calc](values)
    check(typeof result!=='number' || Number.isFinite(result), 'arithmetic overflow')
    return result
  }
  return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,read(v,ctx)]))
}

export function createDirector(definition) {
  const cfg=structuredClone(definition)
  check(cfg?.api===1 && dict(cfg.tasks) && dict(cfg.modes), 'expected api 1, tasks, modes')
  const {modes,lanes,families,ranks,tasks,start=[],signals={},flags={},stickyCount=false}=cfg
  check([lanes,families,ranks].every(a=>Array.isArray(a)&&a.length), 'empty roster')
  check(dict(signals) && dict(flags) && Object.keys(flags).every(name), 'invalid state keys')
  const objects=new Set(), ids=new Set()
  for (const l of lanes) {
    check(name(l.id) && !ids.has(l.id) && Array.isArray(l.towers) && l.towers.length<ranks.length,
      'invalid lane or tower count')
    ids.add(l.id)
    for(const id of [l.source,...l.towers]){
      check(name(id) && !objects.has(id),'duplicate or invalid structure')
      objects.add(id)
    }
  }
  for(const f of families) check(Array.isArray(f.units)&&f.units.every(name),'invalid family')
  for(const r of ranks) check(positiveInt(r.count) && Array.isArray(r.slots) && r.slots.length &&
    r.slots.every(i=>Number.isSafeInteger(i)&&i>=0&&families.every(f=>i<f.units.length)), 'invalid rank')
  const taskList = a=>check(Array.isArray(a)&&a.every(k=>name(k)&&own(tasks,k)), 'unknown task')
  taskList(start)
  function validate(actions) {
    check(Array.isArray(actions), 'expected actions')
    for(const a of actions){
      switch(a.op){
        case 'arm':
          taskList(a.tasks)
          if(own(a,'parallel'))check(typeof a.parallel==='boolean'&&
            (!a.parallel||a.tasks.every(key=>!own(tasks[key],'every'))),'parallel requires one-shot tasks')
          break
        case 'stop': case 'pause': case 'resume': taskList(a.tasks); break
        case 'flag': check(own(flags,a.key),'undeclared flag'); break
        case 'promote': check(positiveInt(a.tier)&&a.tier<=ranks.length,'unknown tier'); break
        case 'cycle': case 'open': case 'close': case 'leave': break
        case 'lanes': case 'group': validate(a.actions); break
        case 'emit': check(name(a.type) && dict(a.data??{}),'invalid event'); break
        default: throw new TypeError('Director: unknown action')
      }
    }
  }
  for(const a of Object.values(signals)) validate(a)
  check(Object.keys(modes).length && Object.keys(modes).every(name),'invalid modes')
  for(const [key,t] of Object.entries(tasks)){
    check(name(key)&&dict(t),'invalid task')
    validate(t.actions)
    check(!own(t,'rows') || (Array.isArray(t.rows) && t.rows.length &&
      (t.rows.length===1 || own(t,'every'))),'invalid rows')
    for(const mode of Object.values(modes)){
      check(dict(mode),'invalid mode')
      ms(read(t.after,{mode}))
      if(own(t,'every')) check(ms(read(t.every,{mode}))>0,'nonpositive interval')
    }
  }
  // Deadlines use integer milliseconds. Object key order breaks ties independently
  // of task rearming and survives round trips through a JSON snapshot.
  const order=Object.keys(tasks)
  function arm(s,key,parallel=false){
    const t=tasks[key],mode=s.tuning??modes[s.mode]
    const delay=ms(read(t.after,{mode})),clock=s.timers[key]
    if(!parallel||!clock){
      s.timers[key]={due:s.time+delay,index:0}
      return
    }
    // Offsets from the earliest deadline survive pauses and JSON snapshots.
    const remaining=clock.due===null?clock.remaining:clock.due-s.time
    const first=Math.min(remaining,delay)
    if(clock.due===null)clock.remaining=first
    else clock.due=s.time+first
    const queue=clock.queue??=[]
    if(delay<remaining)for(let i=0;i<queue.length;i++)queue[i]+=remaining-delay
    queue.push(Math.max(remaining,delay)-first)
    queue.sort((a,b)=>a-b)
  }
  function createState({mode,slots,humans=slots}){
    check(own(modes,mode) && typeof mode==='string' && positiveInt(slots) && slots<=lanes.length &&
      Number.isSafeInteger(humans)&&humans>=0&&humans<=slots,'invalid mode or players')
    const s={time:0,fraction:0,mode,limit:slots,humans,flags:structuredClone(flags),
      timers:{},pending:[],lanes:lanes.map((l,i)=>({id:l.id,open:i<slots,dead:false,
        lost:[],tier:1,count:ranks[0].count,family:-1}))}
    for(const key of start) arm(s,key)
    return s
  }
  function run(s,actions,extra,out) {
    for(const a of actions){
      const ctx={mode:s.tuning??modes[s.mode],humans:s.humans,flags:s.flags,closed:s.lanes.every(l=>!l.open),...extra}
      if(own(a,'when')&&!read(a.when,ctx)) continue
      switch(a.op){
        case 'emit': {
          const due=s.time+ms(read(a.delay??0,ctx))
          const event={...structuredClone(read(a.data??{},ctx)),type:a.type,at:due/1000}
          if(due===s.time) out.push(event)
          else {
            const pos=s.pending.findIndex(e=>e.due>due)
            s.pending.splice(pos<0?s.pending.length:pos,0,{due,event})
          }
          break
        }
        case 'flag': s.flags[a.key]=structuredClone(read(a.value,ctx)); break
        case 'group': run(s,a.actions,extra,out); break
        case 'promote': for(const lane of s.lanes) lane.tier=a.tier; break
        case 'cycle':
          for(const lane of s.lanes.slice(0,s.limit)){
            lane.family=(lane.family+1)%families.length
            if(lane.lost.length) lane.tier=1+lane.lost.length
            lane.count=Math.max(stickyCount?lane.count:0,ranks[lane.tier-1].count)
          }
          break
        case 'lanes':
          s.lanes.slice(0,s.limit).forEach((l,i)=>{
            if(!l.open) return
            const rank=ranks[l.tier-1],family=families[l.family]
            const units=family?rank.slots.map(slot=>family.units[slot]):[]
            run(s,a.actions,{...extra,lane:{...lanes[i],...l,index:i},family:family??null,rank,units},out)
          })
          break
        case 'open': {
          const i=s.lanes.findIndex((l,i)=>!l.open&&!l.dead&&lanes[i].reopen!==false)
          if(i>=0){s.lanes[i].open=true;s.limit=Math.max(s.limit,i+1)}
          break
        }
        case 'leave':
          s.humans=Math.max(0,s.humans-1)
          // A departing human may also close the last route.
          if(a.keepRoutes) break
          // falls through
        case 'close':
          if(s.lanes[s.limit-1]?.open) s.lanes[--s.limit].open=false
          break
        default:
          for(const k of a.tasks){
            const clock=s.timers[k]
            if(a.op==='arm') arm(s,k,a.parallel)
            if(a.op==='stop') delete s.timers[k]
            if(a.op==='pause'&&clock&&clock.due!==null){
              clock.remaining=clock.due-s.time; clock.due=null
            }
            if(a.op==='resume'&&clock?.due===null){
              clock.due=s.time+clock.remaining;delete clock.remaining
            }
          }
      }
    }
  }
  function signal(s,key,input={}){
    check(name(key)&&dict(input),'invalid signal')
    const out=[]
    if(key==='destroy'){
      const i=lanes.findIndex(l=>l.source===input.id||l.towers.includes(input.id))
      if(i<0) return out
      const lane=s.lanes[i]
      if(lanes[i].source===input.id){
        if(lane.dead) return out
        lane.dead=true;lane.open=false;key='source'
      }else{
        if(lane.lost.includes(input.id)) return out
        lane.lost.push(input.id);key='tower'
      }
      input={...input,lane:lane.id}
    }else if(key==='source'||key==='tower') return out
    if(own(signals,key)) run(s,signals[key],{input},out)
    return out
  }
  function step(s,seconds){
    check(Number.isFinite(seconds)&&seconds>=0,'invalid time step')
    const delta=seconds*1000+s.fraction, ticks=Math.round(delta), end=s.time+ticks
    check(Number.isSafeInteger(end),'time overflow')
    s.fraction=delta-ticks
    const out=[]
    for(let n=0;;n++){
      let next=s.pending[0]?.due??Infinity,key=null
      for(const k of order){
        const due=s.timers[k]?.due
        if(due!=null&&due<next){next=due;key=k}
      }
      if(next>end) break
      if(n>=100000) throw new RangeError('Director: event budget exceeded, check timer cycles')
      s.time=next
      if(key===null){out.push(s.pending.shift().event);continue}
      const t=tasks[key],clock=s.timers[key],index=clock.index++
      if(own(t,'every')&&(!t.rows||clock.index<t.rows.length)){
        clock.due+=ms(read(t.every,{mode:s.tuning??modes[s.mode]}))
      }else if(clock.queue?.length){
        const offset=clock.queue.shift()
        clock.due+=offset
        clock.index=0
        for(let i=0;i<clock.queue.length;i++)clock.queue[i]-=offset
        if(!clock.queue.length)delete clock.queue
      }else delete s.timers[key]
      run(s,t.actions,{index,row:t.rows?.[index]??null},out)
    }
    s.time=end
    return out
  }
  return {createState,step,signal}
}

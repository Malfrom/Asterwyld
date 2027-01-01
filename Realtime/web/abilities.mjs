/**
 * createAbilities({api:1,friendly:{protectHeroes,allowAtOrBelow},skills}).
 * createState([{id,kind,team,x,y,hp,maxHp,level,hero?,structure?}]) создаёт
 * состояние боя. У каждой сущности свой постоянный id. Координаты, здоровье
 * и уровень в s.units[id] ведущий синхронизирует перед каждым step(s,seconds).
 * learn(s,id,skill) повышает ранг на один. passives(s,id) возвращает список
 * действующих пассивных эффектов. select(s,id,{side,radius?,excludeSelf?,
 * structures?,heroes?}) выдаёт живые цели по дальности, затем по id.
 * canAttack(s,source,target) проверяет разрешение на обычную атаку.
 *
 * cast(s,id,skill,target?) вызывается после подтверждённого применения.
 * learn и cast возвращают {ok:true,events} либо {ok:false,reason}. Для навыка
 * с target нужен id цели. step возвращает массив событий за интервал.
 * Лечение, перемещение и пауза цели меняют s.units. Призыв создаёт запись
 * в s.summons до истечения срока. События order — попытки дополнительных
 * приказов. Их нельзя повторно подавать в cast. Событие amount передаёт
 * знаковую величину боевой модели. Ману, исходный удар, проходимость,
 * сопротивления и поведение призванных существ контролирует ведущий.
 * Все времена конфигурации в секундах. Состояние совместимо с JSON.
 */
const check = (v,k) => {if (!v) throw new TypeError('Abilities: '+k)}
const dict = x => x !== null && typeof x==='object' && !Array.isArray(x)
const own = (o,k) => Object.hasOwn(o,k)
const fields = (x,allowed) => dict(x) && Object.keys(x).every(k=>allowed.includes(k))
const key = k => typeof k==='string' && /^[a-zA-Z0-9_-]{1,80}$/.test(k) &&
  !own(Object.prototype,k) && k!=='prototype'
const list = (a,test) => Array.isArray(a) && a.length>0 && [...a].every(test)
const positive = n => Number.isSafeInteger(n) && n>0
const coord = n => Number.isFinite(n) && Math.abs(n)<=Number.MAX_SAFE_INTEGER
const distance = n => coord(n) && n>=0
const flag = n => typeof n==='boolean'
const duration = n => distance(n) && n<=86400 && Math.round(n*1000)>0
const ms = n => Math.round(n*1000)
const validFilter = f => fields(f,['side','radius','excludeSelf','structures','heroes']) &&
  ['ally','enemy','any'].includes(f.side) && (!own(f,'radius') || distance(f.radius)) &&
  ['excludeSelf','structures','heroes'].every(k=>!own(f,k)||flag(f[k]))
const reject = reason => ({ok:false,reason})
const success = events => ({ok:true,events})
const ops = {
  passive:['effects'], repeat:['order','count','interval'], heal:['delay','area','amounts'],
  ring:['kind','count','interval','radius','startAngle','lifetime','hold'],
  orbit:['order','count','interval','radius','startAngle','hold','blocks'],
  missingHealth:['coefficient']
}

export function createAbilities(spec) {
  const config=structuredClone(spec)
  check(fields(config,['api','friendly','skills']) && config.api===1,'api')
  const {friendly,skills}=config
  check(fields(friendly,['protectHeroes','allowAtOrBelow']) && flag(friendly.protectHeroes) &&
    distance(friendly.allowAtOrBelow) && friendly.allowAtOrBelow<=1,'friendly')
  check(dict(skills) && Object.keys(skills).length,'skills')
  for (const [k,v] of Object.entries(skills)) {
    check(key(k) && dict(v) && key(v.op) && own(ops,v.op) &&
      fields(v,['op','casters','levels','target','cooldown','shared',...ops[v.op]]),k)
    check(list(v.casters,key) && list(v.levels,positive) &&
      v.levels.every((n,i)=>i===0||n>=v.levels[i-1]),k+'.levels')
    if ('target' in v) check(validFilter(v.target) && !['passive','heal'].includes(v.op),k+'.target')
    if ('cooldown' in v) check(v.op!=='passive' && duration(v.cooldown),k+'.cooldown')
    if ('shared' in v) check(flag(v.shared) && 'cooldown' in v,k+'.shared')
    if (v.op==='passive') check(list(v.effects,key) && v.effects.length===v.levels.length,k+'.effects')
    if (v.op==='heal') check(duration(v.delay) && validFilter(v.area) &&
      distance(v.area.radius) && list(v.amounts,distance) && v.amounts.length===v.levels.length,k+'.area')
    if (['ring','orbit','repeat'].includes(v.op)) {
      check(positive(v.count) && v.count<=256 && duration(v.interval),k+'.series')
      if (v.op!=='ring') check(key(v.order),k+'.order')
    }
    if (['orbit','ring'].includes(v.op)) {
      check(v.target && v.target.excludeSelf && distance(v.radius) && coord(v.startAngle),k+'.circle')
      if ('hold' in v) check(duration(v.hold),k+'.hold')
      if ('blocks' in v) check(list(v.blocks,id=>key(id) && own(skills,id) && id!==k),k+'.blocks')
      if (v.op==='ring') check(key(v.kind) && duration(v.lifetime),k+'.summon')
    }
    if (v.op==='missingHealth') check(v.target && Number.isFinite(v.coefficient) &&
      Math.abs(v.coefficient)<=Number.MAX_SAFE_INTEGER,k+'.coefficient')
  }
  function createState(units) {
    check(Array.isArray(units),'units')
    const s={time:0,fraction:0,sequence:0,units:{},queue:[],summons:{},shared:{},blocked:{}}
    for (const u of units) {
      check(dict(u) && key(u.id) && !own(s.units,u.id) && key(u.kind) &&
        (key(u.team) || Number.isSafeInteger(u.team)) && coord(u.x) && coord(u.y) &&
        distance(u.hp) && distance(u.maxHp) && u.hp<=u.maxHp && u.maxHp>0 &&
        positive(u.level) && ['hero','structure'].every(k=>!own(u,k)||flag(u[k])),'unit')
      const {id,kind,team,x,y,hp,maxHp,level,hero=false,structure=false}=u
      s.units[id]={id,kind,team,x,y,hp,maxHp,level,hero,structure,ranks:{},ready:{},heldUntil:0}
    }
    return s
  }
  function get(s,id) {
    return key(id) && own(s.units,id) ? s.units[id] : null
  }
  function available(s,id,skill) {
    const u=get(s,id)
    return u && u.hp>0 && key(skill) && own(skills,skill) && skills[skill].casters.includes(u.kind)
  }
  function learn(s,id,skill) {
    if (!available(s,id,skill)) return reject('unavailable')
    const u=s.units[id], v=skills[skill], rank=(u.ranks[skill]??0)+1
    if (rank>v.levels.length) return reject('maxRank')
    if (u.level<v.levels[rank-1]) return reject('level')
    u.ranks[skill]=rank
    const event={type:'learn',at:s.time/1000,id,skill,rank}
    if (v.op==='passive') {
      event.remove=v.effects[rank-2]??null
      event.add=v.effects[rank-1]
    }
    return success([event])
  }
  function passives(s,id) {
    const u=get(s,id)
    check(u,'unit')
    return Object.entries(u.ranks).filter(([k])=>skills[k].op==='passive')
      .map(([k,r])=>skills[k].effects[r-1])
  }
  function accepts(u,t,f) {
    return t && t.hp>0 && !(f.excludeSelf && t.id===u.id) &&
      !(f.structures===false && t.structure) && !(f.heroes===false && t.hero) &&
      (f.side==='any'||(f.side==='ally')===(u.team===t.team)) &&
      (!own(f,'radius')||Math.hypot(u.x-t.x,u.y-t.y)<=f.radius)
  }
  function select(s,id,f) {
    const u=get(s,id)
    check(u && validFilter(f),'selection')
    const dist=t=>Math.hypot(t.x-u.x,t.y-u.y)
    return Object.values(s.units).filter(t=>accepts(u,t,f)).sort((a,b)=>
      dist(a)-dist(b) || (a.id<b.id?-1:a.id>b.id?1:0)).map(t=>t.id)
  }
  function canAttack(s,id,target) {
    const u=get(s,id), t=get(s,target)
    if (!u||!t||u===t||u.hp<=0||t.hp<=0||u.heldUntil>s.time) return false
    return u.team!==t.team || (!(friendly.protectHeroes && t.hero) && t.hp/t.maxHp<=friendly.allowAtOrBelow)
  }
  function cast(s,id,skill,target=null) {
    if (!available(s,id,skill)) return reject('unavailable')
    const u=s.units[id], v=skills[skill], rank=u.ranks[skill]
    if (!rank || v.op==='passive') return reject('inactive')
    if (u.heldUntil>s.time) return reject('held')
    if ((s.blocked[skill]??0)>s.time) return reject('blocked')
    const ready=v.shared?s.shared:u.ready
    if ((ready[skill]??0)>s.time) return reject('cooldown')
    const t=get(s,target)
    if (v.target ? !accepts(u,t,v.target) : target!==null) return reject('target')
    if (v.hold && t.heldUntil>s.time) return reject('held')
    if (s.queue.length>65536 || !Number.isSafeInteger(s.sequence+1)) return reject('capacity')
    const action={cast:++s.sequence,id,skill,target,rank}
    const events=[{...action,type:'cast',at:s.time/1000}]
    if (v.cooldown) ready[skill]=s.time+ms(v.cooldown)
    for (const other of v.blocks??[]) {
      s.blocked[other]=Math.max(s.blocked[other]??0,s.time+v.count*ms(v.interval))
    }
    if (v.op==='missingHealth') {
      const amount=(t.maxHp-t.hp)*v.coefficient
      events.push({...action,type:'amount',amount:amount||0,at:s.time/1000})
    } else {
      if (v.hold) {
        t.heldUntil=s.time+ms(v.hold)
        events.push({...action,type:'hold',at:s.time/1000,until:t.heldUntil/1000})
      }
      for (let i=0;i<(v.count??1);i++) {
        const due=s.time+ms(v.delay??v.interval)*(i+1)
        s.queue.push({...action,due,index:i,type:v.op})
        if (v.op==='ring') s.queue.push({...action,due:due+ms(v.lifetime),index:i,type:'expire'})
      }
      if (v.hold) s.queue.push({...action,due:t.heldUntil,type:'release'})
      s.queue.sort((a,b)=>a.due-b.due || a.cast-b.cast)
    }
    return success(events)
  }
  function execute(s,job,events) {
    const {id,skill,target,rank,index,type,due}=job
    const u=get(s,id),t=get(s,target),v=skills[skill]
    const event={at:due/1000,cast:job.cast,id,skill,target}
    const entity='summon-'+job.cast+'-'+index
    if (type==='expire') {
      if (own(s.summons,entity)) {
        delete s.summons[entity]
        events.push({...event,type,entity})
      }
      return
    }
    if (type==='release') {
      if (t && t.heldUntil===due) {
        t.heldUntil=0
        events.push({...event,type})
      }
      return
    }
    if (!u || u.hp<=0 || (target!==null && (!t||t.hp<=0))) return
    if (type==='heal') {
      for (const key of select(s,id,v.area)) {
        const ally=s.units[key],before=ally.hp
        ally.hp=Math.min(ally.maxHp,ally.hp+v.amounts[rank-1])
        events.push({...event,type,target:key,amount:ally.hp-before})
      }
      return
    }
    if (type==='ring' || type==='orbit') {
      const angle=(v.startAngle+index*360/v.count)*Math.PI/180
      const x=t.x+Math.cos(angle)*v.radius, y=t.y+Math.sin(angle)*v.radius
      if (type==='ring') {
        const summon={entity,kind:v.kind,team:u.team,owner:id,x,y,expires:(due+ms(v.lifetime))/1000}
        s.summons[entity]=summon
        events.push({...event,type:'summon',...summon})
        return
      }
      u.x=x
      u.y=y
      events.push({...event,type:'move',x,y})
    }
    events.push({...event,type:'order',order:v.order,index})
  }
  function step(s,seconds) {
    check(distance(seconds) && seconds<=86400,'seconds')
    const elapsed=seconds*1000+s.fraction, whole=Math.round(elapsed), end=s.time+whole
    check(Number.isSafeInteger(end) && end<=Number.MAX_SAFE_INTEGER-86400000*258,'time')
    s.fraction=elapsed-whole
    const events=[]
    let i=0
    while(i<s.queue.length && s.queue[i].due<=end) execute(s,s.queue[i++],events)
    s.queue.splice(0,i)
    s.time=end
    return events
  }
  return {createState,learn,passives,select,canAttack,cast,step}
}

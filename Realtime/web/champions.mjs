// The map owns the roster, rank curves, action parameters and unlock rules.
// Delayed actions keep their own targets and only run on the simulation host.
import {rollDice} from './combat.mjs'
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(x,hi))
const live=a=>a?.hp>0 && !a.dead && !a.benched
const sameRoom=(a,b)=>(a.room||0)===(b.room||0)
const allowed=(d,e)=>!(d.organic&&(e.structure||e.mechanical))&&!(d.nonhero&&e.hero)
const pos=a=>({x:a.x,y:a.y})
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)
const near=(units,a,r)=>units.filter(e=>live(e)&&dist(a,e)<=r)
const closest=(units,a,r)=>near(units,a,r).sort((b,c)=>dist(a,b)-dist(a,c))
const party=(h,ctx)=>(ctx.heroes?.includes(h)?ctx.heroes:[h,...ctx.heroes??[]]).filter(a=>(a.room||0)===(h.room||0))
const allies=(h,ctx,r)=>near(party(h,ctx),h,r).sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp)
const fx=(ctx,k,a,b)=>ctx.fx?.(k,a.x,a.y,b?.x,b?.y)
const add=(out,mods)=>{for(const [k,n] of Object.entries(mods))out[k]=(out[k]??0)+n}
const armorFactor=n=>n>=0?1/(1+.06*n):2-.94**(-n)
const stun=(e,t)=>{e.stun=Math.max(e.stun??0,t)}
const slow=(e,t)=>{e.slow=Math.max(e.slow??0,t)}
const heal=(a,hp)=>{if(live(a))a.hp=Math.min(a.maxHp,a.hp+hp)}
const durationOps=new Set(['stealth','rally','summon','split','mirror','storm','beacon','bind','acid','weaken','stun','silence','quake','poison','mend','drain','hex'])
const aimed=new Set(['bolt','wave','chain','cone','rain','crash','poison','drain','bind','hex','acid','ring','silence'])
const centered=new Set(['fan','challenge','quake','weaken'])
const toggle=new Set(['burn','shot'])

export function createChampions(roster,enabled=()=>true){
  const {heroes,labels={},rules:r,spellRules:rules={}}=roster
  if(r.rollWeaponDice)for(const d of Object.values(heroes)){
    if(!Number.isInteger(d.dice??0)||d.dice<0||d.dice>64||
      d.dice&&(!Number.isSafeInteger(d.sides)||d.sides<1))throw TypeError('Неверные параметры урона оружия')
  }
  // A map can define conditional skills without assigning them to any hero.
  const skills={...roster.skills}
  for(const [id,binding] of Object.entries(rules.learn??{}))if(binding.skill)skills[id]??=binding.skill
  const targetOrders=new Map()
  for(const [key,rule] of Object.entries(rules.orders??{}))
    for(const id of rule.sources??[])targetOrders.set(id,key)
  const states=new WeakMap(),summonBases=new WeakMap()
  // Shared trigger cooldowns and bodies belong to this match, never to the roster.
  const matches=new WeakMap()
  function match(ctx){
    if(!matches.has(ctx))matches.set(ctx,{repeats:new Map(),sounds:new Map(),blocks:new Map(),disabled:new Map(),transformed:new Set(),corpses:[]})
    return matches.get(ctx)
  }
  const heroKinds=new Set([...Object.keys(heroes),...rules.heroKinds??[]])
  const isHero=e=>e.hero||heroKinds.has(e.kind)||Array.isArray(e.skills)&&e.skills.some(s=>s?.rank!=null)
  const friendly=(h,ctx,e)=>ctx.heroes?.includes(e)||ctx.summons?.includes(e)||ctx.core===e||h.team!=null&&h.team===e.team
  function canAttack(h,ctx,e){
    if(!live(h)||!live(e)||h===e||!sameRoom(h,e)||h.stun>0||h.pausedUntil>ctx.time||h.disarmedUntil>ctx.time)return false
    if(!friendly(h,ctx,e))return true
    const f=rules.friendly
    return !!f&&!(f.protectHeroes&&(ctx.heroes?.includes(e)||isHero(e)))&&e.hp/e.maxHp<=f.allowAtOrBelow
  }
  function effect(ctx,caster,id){
    const cue=rules.effects?.[id]
    if(typeof cue!=='string')return false
    fx(ctx,cue,caster)
    return true
  }
  // Keep the companion skill out of the action bar. Its rank replaces the
  // previous one, and inaccessible learning events cannot grant free powers.
  function learned(h,id,n){
    const binding=rules.learn?.[id]
    if(!binding?.kinds.includes(h.kind)||!binding.helpers[n-1]||!enabled(id))return false
    h.helpers[id]=binding.helpers[n-1]
    return true
  }
  function state(h){
    if(!states.has(h))states.set(h,{timers:[],party:[h],corpses:[],pulse:1})
    return states.get(h)
  }
  const rank=s=>skills[s.id].ranks[Math.max(0,s.rank-1)]
  const op=s=>skills[s.id].op
  function sync(s){
    const d=skills[s.id],p=rank(s)
    s.cost=p.cost;s.cooldown=p.cooldown;s.required=d.required+s.rank*d.skip
    const values=[]
    if(p.impact)values.push('Удар '+p.impact)
    if(p.power)values.push('Сила '+p.power)
    if(p.count)values.push('Число '+p.count)
    if(p.targets)values.push('Цели '+p.targets)
    if(p.delay||d.windup)values.push('Задержка '+(p.delay||d.windup)+' с')
    if(p.heal)values.push('Лечение '+p.heal)
    if(p.shred)values.push('Снижение брони '+p.shred)
    if(p.stun)values.push('Оглушение '+p.stun+' с')
    if(p.fraction)values.push(Math.round(100*p.fraction)+'%')
    if(p.weak)values.push('Снижение урона '+Math.round(100*p.weak)+'%')
    for(const [k,n] of Object.entries(p.mods??{}))if(n && labels[k])values.push(labels[k]+' '+n)
    if(aimed.has(d.op)||p.single)values.push('Дальность '+p.range)
    if(centered.has(d.op)||['aura','storm','mine','beacon','rain','burn'].includes(d.op))values.push('Радиус '+p.radius)
    if(durationOps.has(d.op))values.push(p.duration+' с')
    s.description=[d.description,...values].join(' · ')
    return s
  }
  function slot(id,n=0,fixed=false){
    const {name,max,passive}=skills[id]
    return sync({id,name,max,passive,fixed,rank:Math.min(max,n),cd:0,active:false})
  }
  function prepare(h){
    const d=heroes[h.kind]
    h.skills=d.learn.map(id=>slot(id,d.initial?.[id]))
    const extra=h.level===r.maxLevel?[...d.level20,...d.extra??[]]:[]
    for(const id of [...d.fixed,...extra])if(!h.skills.some(s=>s.id===id))h.skills.push(slot(id,1,true))
    h.points=Math.max(0,h.level-h.skills.reduce((n,s)=>n+(s.fixed?0:s.rank),0))
    h.buffs={};h.form=null;h.formReady=!!d.transform && h.level===r.maxLevel
    h.helpers={}
    for(const s of h.skills)if(s.rank&&!s.fixed)learned(h,s.id,s.rank)
    h.idle=0;h.concealed=false;h.reviveIn=0
    states.delete(h)
  }
  function init(h){
    if(!Object.hasOwn(heroes,h.kind))throw new Error('Неизвестный герой')
    h.level=clamp(Math.trunc(h.level||1),1,r.maxLevel)
    h.bonuses??={}
    h.origin=h.kind
    prepare(h)
    stats(h)
    h.hp=h.maxHp;h.mana=h.maxMana
    if(h.formReady && heroes[h.kind].transform.auto)transform(h)
    return h
  }
  function learn(h,i){
    const s=h.skills[i]
    if(!Number.isInteger(i)||!s||s.fixed||s.rank>=s.max||s.required>h.level||h.points<=0)return false
    h.points--;s.rank++;learned(h,s.id,s.rank);sync(s);stats(h)
    return true
  }
  function level(h){
    if(h.level>=r.maxLevel)return false
    h.level++;h.points++
    if(h.level===r.maxLevel){
      const d=heroes[h.kind]
      for(const id of d.level20)if(!h.skills.some(s=>s.id===id))h.skills.push(slot(id,1,true))
      h.formReady=!!d.transform
      if(d.transform?.auto)return transform(h)
    }
    stats(h)
    return true
  }
  function transform(h,ctx){
    const t=heroes[h.kind]?.transform
    if(!t||h.level!==r.maxLevel||!h.formReady)return false
    if(t.once&&ctx){
      const {transformed}=match(ctx)
      if(transformed.has(h.kind))return false
      transformed.add(h.kind)
      for(const a of ctx.heroes??[])for(const unit of [a,a.reserve])if(unit?.kind===h.kind)unit.formReady=false
    }
    const hp=h.hp/h.maxHp,mana=h.mana/h.maxMana,prior=h.skills
    h.kind=t.to
    prepare(h)
    for(const s of h.skills){
      const old=prior.find(a=>a.id===s.id)
      if(!old)continue
      s.cd=old.cd
      if(!s.fixed && !heroes[h.kind].initial?.[s.id]){s.rank=old.rank;h.points=Math.max(0,h.points-s.rank);learned(h,s.id,s.rank);sync(s)}
    }
    stats(h)
    h.hp=hp*h.maxHp;h.mana=mana*h.maxMana
    return true
  }
  // Stage transitions purge active effects without reinitializing learned
  // abilities, equipment, passive helpers or accrued skill points.
  function reset(h,ctx){
    if(!roster.spellRules)return
    const st=state(h)
    st.timers=[];st.pulse=1;st.party=party(h,ctx)
    h.buffs={};h.idle=0;h.stun=0;h.reviveIn=0
    for(const k of ['rooted','chilled','weakUntil','exposed','pausedUntil','disarmedUntil','silencedUntil','invulnerable','invisible'])h[k]=0
    for(const s of h.skills){s.active=false;s.cd=0;s.lock=0}
    stats(h)
  }
  function passives(h,group,b){
    const seen=new Map()
    // The visible aura and its learned companion are separate abilities.
    // A unit without the companion can only compete for the base effect.
    function strongest(key,s,mods){
      if(s.rank>(seen.get(key)?.rank??0))seen.set(key,{rank:s.rank,mods})
    }
    for(const a of group){
      if(a!==h&&(!live(a)||!sameRoom(a,h)))continue
      for(const [id,helper] of Object.entries(a.helpers??{})){
        const rule=rules.learn[id],mods=rule.mods?.[rule.helpers.indexOf(helper)]
        if(mods&&(a===h||dist(h,a)<=rule.radius))add(b,mods)
      }
      for(const s of a.skills??[]){
        if(!s.rank||!s.passive)continue
        const p=rank(s)
        if(op(s)==='aura'){
          if(p.hostile||!(dist(h,a)<=p.radius))continue
          const rule=rules.learn?.[s.id]
          if(rule?.property){
            const {[rule.property]:value,...base}=p.mods
            strongest(s.id,s,base)
            if(a.helpers?.[s.id]===rule.helpers[s.rank-1])strongest(rule,s,{[rule.property]:value})
          }else strongest(s.id,s,p.mods)
        }else if(a===h)add(b,p.mods)
      }
    }
    for(const {mods} of seen.values())add(b,mods)
  }
  function support(h,ctx,group,dt){
    if(!rules.summonAuras)return
    for(const unit of ctx.summons??[]){
      if(unit.owner!==h.id||!sameRoom(unit,h)||!live(unit)||unit.illusion||unit.structure)continue
      if(!summonBases.has(unit))summonBases.set(unit,{damage:unit.damage,interval:unit.interval,armor:unit.armor??0})
      const base=summonBases.get(unit),b={}
      passives(unit,group,b)
      unit.damage=base.damage*(1+(b.damageRate??0)+(unit.range>200?b.ranged??0:0))
      unit.interval=base.interval/clamp(1+(b.speed??0),.1,r.maxSpeed)
      unit.armor=base.armor+(b.armor??0)
      if(b.regen||b.regenRate)heal(unit,((b.regen??0)+unit.maxHp*(b.regenRate??0))*dt)
    }
  }
  function stats(h){
    const d=heroes[h.kind],source=heroes[h.origin]??d, st=state(h),b={...h.bonuses}
    passives(h,st.party,b)
    h.form=null
    for(const buff of Object.values(h.buffs)){
      add(b,buff.mods)
      if(buff.form)h.form=buff.form
    }
    for(const [i,k] of ['str','agi','int'].entries())h[k]=Math.floor(source.stats[i]+(h.level-1)*source.growth[i]+(b[k]??0))
    const wasHp=h.maxHp,wasMana=h.maxMana
    h.maxHp=Math.max(1,d.hp+h.str*r.hpPerStr+(b.hp??0))
    h.maxMana=Math.max(0,d.mana+h.int*r.manaPerInt+(b.mana??0))
    if(wasHp&&h.hp>0)h.hp=clamp(h.hp+Math.max(0,h.maxHp-wasHp),1,h.maxHp)
    if(wasMana!=null && h.mana!=null)h.mana=clamp(h.mana+Math.max(0,h.maxMana-wasMana),0,h.maxMana)
    h.armor=d.armor+r.armorBase+r.armorPerAgi*h.agi+(b.armor??0)
    h.range=Math.max(b.range??0,d.range)
    const dice=d.dice??0,sides=d.sides??0
    st.power=d.damage+attribute(h[d.primary])+(b.damage??0)
    st.rate=1+(b.damageRate??0)+(h.range>200?b.ranged??0:0)
    h.damage=Math.round((st.power+dice*(sides+1)/2)*st.rate)
    if(r.rollWeaponDice){
      h.damageMin=Math.round((st.power+dice)*st.rate)
      h.damageMax=Math.round((st.power+dice*sides)*st.rate)
    }
    h.move=clamp((d.move+r.movePerAgi*h.agi+(b.move??0))*(1+(b.moveRate??0)),1,r.maxMove)
    h.interval=d.interval/clamp(1+r.speedPerAgi*h.agi+(b.speed??0),.1,r.maxSpeed)
    h.regen=d.regen+(r.regenPerStr??0)*h.str+(b.regen??0)+h.maxHp*(b.regenRate??0)
    h.manaRegen=d.manaRegen+h.int*r.regenPerInt+(b.manaRegen??0)
    h.concealed=!!(b.stealth || (b.fade && h.idle>=b.fade))
    h.vision=h.range+(b.vision??0)
    st.mods=b
    return h
  }
  function buff(h,id,mods,duration,form){
    h.buffs[id]={mods,left:duration,form}
    stats(h)
  }
  function later(h,delay,run,count=1,period=delay,key){
    const st=state(h)
    if(key)st.timers=st.timers.filter(t=>t.key!==key)
    if(count>0)st.timers.push({left:delay,run,count,period,key})
  }
  function schedule(h,period,duration,run,key){
    later(h,period,run,Math.floor(duration/period+1e-6),period,key)
  }
  function mark(e,id,ctx,duration,mods){
    e.debuffs??={}
    e.debuffs[id]={...mods,end:ctx.time+duration}
  }
  // Movement and attack rates can differ. These effects do not slow clocks,
  // regeneration, spell cooldowns or the duration of another effect.
  const normalPace=Object.freeze({move:1,attack:1})
  function pace(e,ctx){
    if(!e.debuffs)return normalPace
    let move=1,attack=1
    for(const d of Object.values(e.debuffs))if(d.end>ctx.time){
      move=Math.min(move,1-(d.moveSlow??0))
      attack=Math.min(attack,1-(d.attackSlow??0))
    }
    return {move:Math.max(0,move),attack:Math.max(0,attack)}
  }
  function debuffs(e,ctx){
    const b={}
    for(const [key,d] of Object.entries(e.debuffs??{})){
      if(d.end<=ctx.time)delete e.debuffs[key]
      else for(const k of ['shred','weak','expose'])if(d[k])b[k]=(b[k]??0)+d[k]
    }
    const seen=new Map()
    for(const a of ctx.heroes??[])if(live(a)&&(a.room||0)===(e.room||0))for(const s of a.skills??[]){
      if(!s.rank||op(s)!=='aura'||!rank(s).hostile||dist(a,e)>rank(s).radius)continue
      if(s.rank>(seen.get(s.id)?.rank??0))seen.set(s.id,s)
    }
    for(const s of seen.values()){
      const m=rank(s).mods
      b.shred=(b.shred??0)-(m.armor??0)
      b.weak=(b.weak??0)-(m.damageRate??0)
    }
    return b
  }
  // The host applies the target's normal armour once in hit(). Only pass
  // the relative change here, so all kills and rewards still go through hit().
  function hit(h,ctx,e,n,channel='spell'){
    if(!live(e)||!(n>0)||(e.room||0)!==(h.room||0))return 0
    const b=debuffs(e,ctx),a=e.armor??0,old=e.hp
    if(b.shred&&!ctx.combat)n*=armorFactor(a-b.shred)/armorFactor(a)
    ctx.hit(h,e,n*(1+(b.expose??0)),false,channel,b.shred??0)
    return old-Math.max(0,e.hp)
  }
  function hurt(h,ctx,e,n,channel='attack'){
    if(!live(h)||!(n>0))return 0
    const b=state(h).mods
    if(h.invulnerable>0||h.invisible>0||h.concealed||b.immune)return 0
    if((!ctx.combat||channel==='attack')&&b.evade&&(ctx.random??Math.random)()<b.evade){fx(ctx,'step',h);return 0}
    const weak=e?debuffs(e,ctx).weak??0:0
    const scale=ctx.combat?.multiplier(e,h,channel)??armorFactor(h.armor)
    const amount=Math.max(0,n*scale*Math.max(0,1-weak)*Math.max(0,1-(b.reduction??0)))
    h.hp=Math.max(0,h.hp-amount)
    if(!h.hp){
      const revive=h.skills.find(s=>s.rank&&s.cd<=0&&rank(s).mods?.revive)
      if(revive){h.reviveIn=rank(revive).mods.revive;revive.cd=revive.cooldown}
      state(h).timers=[]
      h.buffs={}
      for(const s of h.skills)s.active=false
    }
    if(live(e)&&b.frost)slow(e,b.frost)
    if(live(e)&&ctx.enemies.includes(e)&&b.reflect)hit(h,ctx,e,n*b.reflect)
    return amount
  }
  function clearBodies(ctx,room){
    const {corpses}=match(ctx)
    for(let i=corpses.length-1;i>=0;i--){
      if(corpses[i].trainingBody&&corpses[i].room===room)corpses.splice(i,1)
    }
  }
  function killed(h,e,ctx){
    if(rules.corpses&&ctx){
      if(e.structure||e.boss||e.master||e.immortal||isHero(e)||e.mechanical)return
      const {lifetime,limit}=rules.corpses
      const {corpses}=match(ctx)
      corpses.push({...pos(e),room:e.room||0,trainingBody:!!e.trainingBody,power:Math.max(1,e.damage||1),until:ctx.time+lifetime,
        unit:{kind:e.kind,range:e.range,interval:e.interval}})
      while(corpses.length&&(corpses.length>limit||corpses[0].until<=ctx.time))corpses.shift()
      return
    }
    if(!h)return
    const st=state(h)
    if(!h.skills.some(s=>s.rank&&op(s)==='raise'))return
    st.corpses.push({...pos(e),room:e.room||0,power:e.damage??h.damage,left:60})
    if(st.corpses.length>1000)st.corpses.shift()
  }
  function attribute(value){
    const bonus=value*r.attackPerPoint
    return r.rollWeaponDice?Math.floor(bonus):bonus
  }
  function weaponHit(h,ctx){
    if(!r.rollWeaponDice)return h.damage
    const d=heroes[h.kind],st=state(h)
    return Math.round((st.power+rollDice(d.dice,d.sides,ctx.random))*st.rate)
  }
  function attack(h,ctx,e){
    if(!canAttack(h,ctx,e))return false
    const b=state(h).mods,roll=p=>p>0&&(ctx.random??Math.random)()<p
    if(b.split)return false
    if(friendly(h,ctx,e)){
      e.hp=Math.max(0,e.hp-weaponHit(h,ctx)*armorFactor(e.armor??0))
      fx(ctx,'hit',e)
      return true
    }
    if(e.disarmedUntil>ctx.time)return false
    let amount=weaponHit(h,ctx)*(roll(b.critChance)?b.crit:1)
    if(b.stealth){
      amount+=b.stealth
      delete h.buffs.stealth;stats(h)
    }
    h.idle=0;h.concealed=false
    const key=h.range<=200?'sword':heroes[h.kind].look==='mage'?'bolt':'bow'
    if(ctx.fire&&ctx.combat?.profile(h).missile){
      ctx.fire(h,e,key,()=>resolveHit(h,ctx,e,b,roll,amount))
    }else{
      resolveHit(h,ctx,e,b,roll,amount)
      fx(ctx,key,h,e)
    }
    return true
  }
  function resolveHit(h,ctx,e,b,roll,amount){
    if(h.bonuses.bash&&roll(h.bonuses.bash))stun(e,1)
    if(b.chill||b.slow)slow(e,b.chill||1)
    if(b.shred)mark(e,'gear',ctx,5,{shred:Math.abs(b.shred)})
    if(b.shock)hit(h,ctx,closest(ctx.enemies,e,500).find(x=>x!==e),b.shock)
    for(const s of h.skills){
      if(!s.rank)continue
      const p=rank(s)
      if(op(s)==='shot'&&s.active && h.mana>=p.cost){
        h.mana-=p.cost;amount+=p.power
        if(p.splash)for(const x of near(ctx.enemies,e,p.radius))if(x!==e)hit(h,ctx,x,p.power*p.splash)
      }
      if(op(s)!=='trait'||!allowed(skills[s.id],e))continue
      const m=p.mods
      if(m.feedback){
        const spent=Math.min(m.feedback,e.mana??0)
        if(spent>0){e.mana-=spent;amount+=spent}
      }
      if(m.targets&&s.cd<=0){
        s.cd=s.cooldown
        for(const x of closest(ctx.enemies,h,p.radius).filter(x=>x!==e).slice(0,m.targets))hit(h,ctx,x,h.damage*m.fraction)
      }
      if(m.poison){
        slow(e,p.duration)
        schedule(h,1,p.duration,c=>live(e)?hit(h,c,e,m.poison):false,e)
      }
      if(roll(m.chance)){
        if(m.mult)amount*=m.mult
        if(m.bash)stun(e,isHero(e)?p.heroStun??m.bash:m.bash)
        if(m.extra){
          amount+=m.extra
          if(m.radius)for(const x of near(ctx.enemies,e,m.radius))if(x!==e)hit(h,ctx,x,m.extra)
        }
      }
      if(m.splash)for(const x of near(ctx.enemies,e,p.radius))if(x!==e)hit(h,ctx,x,amount*m.splash)
    }
    if(h.bonuses.splash)for(const x of near(ctx.enemies,e,250))if(x!==e)hit(h,ctx,x,amount*h.bonuses.splash)
    const dealt=hit(h,ctx,e,amount,'attack')
    if(b.lifesteal&&live(h))heal(h,dealt*b.lifesteal)
  }
  function enemies(h,ctx){
    return ctx.enemies.filter(e=>live(e)&&!e.immortal&&!e.aura&&!(e.wait>ctx.time)&&(e.room||0)===(h.room||0))
  }
  // Scripted orders may be supplied by map events. They do not create an
  // additional player skill, nor bypass mana, range or recovery checks.
  function order(h,ctx,key,e){
    const o=rules.orders?.[key],{blocks}=match(ctx)
    if(!o||o.kind!==h.kind||!live(h)||h.stun>0||e?.pausedUntil>ctx.time||
       !enemies(h,ctx).includes(e)||blocks.get(key)>ctx.time)return false
    const i=h.skills.findIndex(s=>s.id===o.skill&&s.rank)
    if(i<0)return false
    const duration=o.count*o.interval
    e.pausedUntil=ctx.time+duration
    blocks.set(key,e.pausedUntil);blocks.set(o.skill,e.pausedUntil)
    stun(e,duration)
    for(let j=1;j<=o.count;j++)later(h,o.interval*j,c=>{
      if(!live(e)||!sameRoom(h,e)||!c.enemies.includes(e))return
      const a=j*o.step*Math.PI/180,x=e.x+o.radius*Math.cos(a),y=e.y+o.radius*Math.sin(a)
      if(!c.pass||c.pass(x,y)){
        fx(c,'step',h,{x,y})
        h.x=x;h.y=y;h.path=[];h.dx=h.dy=0;h.facing=Math.sign(e.x-x)||1
      }
      cast(h,c,i,e,true)
    })
    return true
  }
  function cast(h,ctx,i,target,echo=false){
    const s=h.skills[i]
    if(!Number.isInteger(i)||!live(h)||h.stun>0||h.pausedUntil>ctx.time||h.silencedUntil>ctx.time||!s?.rank||s.passive||s.cd>0||state(h).mods.split)return false
    const p=rank(s),action=op(s),d=skills[s.id]
    const {repeats,sounds,blocks,disabled,corpses}=match(ctx)
    // Variants can issue the same order. Their casts keep separate costs
    // and cooldowns, but the scripted repeat targets the order's base slot.
    const key=rules.echoAliases?.[s.id]??s.id
    const rule=rules.echoes?.[key],repeat=skills[key]?.echo,ban=disabled.get(h.owner)
    if(ban?.id===s.id&&ctx.time+1e-8>=ban.from&&ctx.time<ban.until)return false
    if(toggle.has(action)&&s.active){s.active=false;return true}
    if(h.mana<p.cost+(p.reserve??0))return false
    const foes=enemies(h,ctx).filter(x=>!x.spellImmune&&allowed(d,x)&&!(d.nonhero&&isHero(x)))
    const friends=d.nonhero?[]:allies(h,ctx,p.range)
    if(d.structures){
      for(const a of [...ctx.summons??[],ctx.core])if(live(a)&&sameRoom(h,a)&&dist(h,a)<=p.range&&!friends.includes(a))friends.push(a)
      friends.sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp)
    }
    const direct=aimed.has(action)||p.single,reach=direct||action==='coil'?p.range:p.radius
    const list=closest(foes,h,reach)
    const allyTarget=target&&friends.includes(target)
    const e=target&&!allyTarget?target:list.find(x=>x.id===h.focus)??list[0]
    if(allyTarget&&(direct||centered.has(action)))return false
    if((direct||centered.has(action))&&(!e||!list.includes(e)))return false
    if(action==='ring'&&(e.pausedUntil>ctx.time||e.paused))return false
    if(target&&['heal','mend','recovery'].includes(action)&&!allyTarget)return false
    const ally=allyTarget?target:friends[0]??h,wounded=friends.filter(a=>a.hp<a.maxHp)
    if(allyTarget&&wounded.includes(target))wounded.unshift(...wounded.splice(wounded.indexOf(target),1))
    if(['heal','mend','recovery'].includes(action)&&!wounded.length)return false
    if(action==='repair'&&!allies(h,ctx,p.radius).some(a=>a.mana<a.maxMana))return false
    if(action==='coil'){
      if(target&&!allyTarget){if(!list.includes(target))return false;wounded.length=0}
      if(!wounded.length&&!list.includes(e))return false
    }
    const bodies=action==='raise'?[...corpses,...state(h).corpses].filter(a=>
      (a.until==null||a.until>ctx.time)&&sameRoom(a,h)&&dist(h,a)<=p.radius).slice(-p.count):[]
    if(action==='raise'&&!bodies.length)return false
    if(action==='drain'&&h.buffs.drain)return false
    const repeated=repeat?.kind===h.kind&&!echo&&!(blocks.get(key)>ctx.time+1e-8)&&!(repeats.get(key)>ctx.time+1e-8)
    if(repeated&&s.lock>1e-8)return false
    if(action!=='shot')h.mana-=p.cost
    s.cd=p.cooldown;h.idle=0;h.concealed=false
    if(rule?.sound&&repeat?.kind===h.kind&&!(sounds.get(key)>ctx.time)){
      sounds.set(key,ctx.time+rule.gap);fx(ctx,rule.sound,h)
      if(rule.owners?.includes(h.owner))disabled.set(h.owner,{id:s.id,from:ctx.time+repeat.delay*(repeat.count+1),until:ctx.time+rule.gap})
    }
    const area=(center,radius,units=foes)=>near(units,center,radius)
    const summon=(at,n)=>{for(let j=0;j<n;j++){
      const a=2*Math.PI*j/n,r=n>1?95:0
      ctx.summon(h,at.x+r*Math.cos(a),at.y+r*Math.sin(a),p.duration,p.power,p.unit)
    }}
    let cue='nova',point=h
    switch(action){
      case 'burn':case 'shot':
        if(action==='shot')for(const q of h.skills)if(op(q)==='shot')q.active=false
        s.active=true;break
      case 'heal':case 'mend':case 'coil':{
        cue='heal'
        if(!wounded.length){hit(h,ctx,e,p.power/2);cue='bolt';point=e;break}
        for(const a of wounded.slice(0,p.targets)){
          if(action==='mend')schedule(h,1,p.duration,()=>heal(a,p.power/p.duration),s.id)
          else heal(a,p.power)
          point=a
        }
        break
      }
      case 'repair':
        for(const a of allies(h,ctx,p.radius))a.mana=Math.min(a.maxMana,a.mana+a.maxMana*p.fraction)
        cue='heal';break
      case 'recovery':
        later(h,p.delay,c=>{
          if(!live(ally)||!sameRoom(h,ally)||dist(h,ally)>p.range)return
          const amount=(d.wounds?.coefficient??-p.fraction)*(ally.maxHp-ally.hp)
          heal(ally,-amount);fx(c,'heal',ally);effect(c,h,s.id)
          if(d.wounds)c.textTag?.(ally,Math.trunc(amount),d.wounds.fade,d.wounds.lifetime)
        });point=ally;break
      case 'reset':
        for(const q of ally.skills)if(q!==s&&!q.passive)q.cd=0
        buff(ally,s.id,p.mods,p.duration);point=ally;cue='level';break
      case 'stealth':
        buff(h,'stealth',{stealth:p.power,moveRate:p.moveRate},p.duration)
        cue='step';break
      case 'challenge':
        for(const x of list){x.taunt=p.duration;x.tauntBy=h.id}
        cue='heavy';break
      case 'rally':
        for(const a of p.group?allies(h,ctx,p.radius):[p.ally?ally:h]){
          buff(a,s.id,p.mods,p.duration,p.form)
          if(p.mods.shield)schedule(h,1,p.duration,c=>{
            if(!live(a))return false
            for(const x of near(enemies(a,c),a,p.radius))hit(h,c,x,p.mods.shield)
          },s.id)
          point=a
        }
        cue=p.form?'portal':'level';break
      case 'split':case 'summon':case 'crash':{
        if(action==='split')buff(h,s.id,{split:1,immune:1},p.duration)
        if(action==='crash'){
          point=e
          for(const x of area(e,p.radius)){stun(x,p.stun);hit(h,ctx,x,p.impact)}
        }
        if(p.unit.stationary && e)point=e
        summon(point,p.count)
        if(p.burn){
          const at=pos(point)
          for(const x of area(at,p.burnRadius))hit(h,ctx,x,p.burn)
          schedule(h,1,p.duration,c=>{for(const x of near(enemies(h,c),at,p.burnRadius))hit(h,c,x,p.burn)})
        }
        cue='portal';break
      }
      case 'mirror':{
        const u=heroes[h.kind],source=heroes[h.origin]??u,mode=rules.illusions
        const base=key=>{
          const i=['str','agi','int'].indexOf(key)
          return Math.floor(source.stats[i]+(h.level-1)*source.growth[i])
        }
        const weapon=u.damage+(u.dice??0)*((u.sides??0)+1)/2
        const damage=mode?.attackBonus===false?Math.round(weapon+attribute(base(u.primary))):h.damage
        const interval=mode?.speedBonus===false?u.interval/clamp(1+r.speedPerAgi*base('agi'),.1,r.maxSpeed):h.interval
        const armor=mode?.armorBonus===false?u.armor+r.armorBase+r.armorPerAgi*base('agi'):h.armor
        for(let j=0;j<p.count;j++)ctx.summon(h,h.x+80*Math.cos(j*2.4),h.y+80*Math.sin(j*2.4),p.duration,damage*p.fraction,{range:h.range,interval,armor,illusion:true})
        cue='portal';break
      }
      case 'raise':{
        for(const body of bodies)ctx.summon(h,body.x,body.y,p.duration,body.power,body.unit)
        const used=new Set(bodies)
        for(let j=corpses.length-1;j>=0;j--)if(used.has(corpses[j]))corpses.splice(j,1)
        state(h).corpses=state(h).corpses.filter(x=>!used.has(x))
        cue='respawn';break
      }
      case 'mine':{
        const at=pos(closest(foes,h,p.range)[0]??h)
        const room=h.room||0
        point=at
        later(h,p.delay,c=>{
          if((h.room||0)!==room)return
          const group=near(enemies(h,c),at,p.radius)
          if(group.some(x=>dist(x,at)<=p.trigger)){
            for(const x of group)hit(h,c,x,dist(x,at)<=p.inner?p.power:p.outer)
              if(enabled(s.id))for(const k of d.detonation??['blast'])fx(c,k,at)
            return false
          }
        },Math.ceil((p.duration-p.delay)/.1),.1)
        cue='ready';break
      }
      case 'ring':{
        stun(e,p.stun);point=e
        if(d.pillars)e.pausedUntil=ctx.time+p.stun
        for(let j=1;j<=p.count;j++)later(h,j*p.delay,c=>{
          if(!sameRoom(h,e))return
          const a=j*2*Math.PI/p.count
          c.summon(h,e.x+p.radius*Math.cos(a),e.y+p.radius*Math.sin(a),p.duration,p.power,d.pillars??{range:p.range,stationary:true,interval:1})
        })
        cue='freeze';break
      }
      case 'beacon':{
        const at=pos(h)
        schedule(h,1,p.duration,c=>{
          for(const a of near(party(h,c),at,p.radius))heal(a,a.maxHp*p.fraction)
          fx(c,'heal',at)
        })
        cue='heal';break
      }
      case 'fan':case 'wave':case 'cone':{
        const dx=e.x-h.x,dy=e.y-h.y,n=Math.hypot(dx,dy)||1
        let remaining=p.limit??Infinity,count=p.targets??Infinity
        for(const x of list){
          const u=x.x-h.x,v=x.y-h.y,along=(dx*u+dy*v)/n,across=Math.abs(dx*v-dy*u)/n
          if(action==='wave'&&(along<0||across>p.radius+(p.width-p.radius)*along/p.range))continue
          if(action==='cone'&&x!==e&&(along<0||across>p.radius*along/p.range))continue
          const amount=Math.min(remaining,p.power)
          hit(h,ctx,x,amount);remaining-=amount
          if(--count<=0||remaining<=0)break
        }
        cue=action==='fan'?'volley':'wave';point=e;break
      }
      case 'chain':{
        let from=h,to=e
        const used=new Set()
        while(to&&used.size<p.targets){
          hit(h,ctx,to,p.power);fx(ctx,'bolt',from,to);used.add(to)
          from=to;to=closest(foes,from,p.radius).find(x=>!used.has(x))
        }
        cue=null;break
      }
      case 'stun':case 'quake':case 'weaken':case 'silence':{
        const xs=p.single?[e]:action==='silence'?area(e,p.radius):list
        for(const x of xs){
          if(action==='stun')stun(x,p.duration)
          if(action==='quake')slow(x,p.duration)
          if(d.silenceSpells)x.silencedUntil=Math.max(x.silencedUntil||0,ctx.time+p.duration)
          else if(p.weak||p.shred||action==='silence')mark(x,s.id,ctx,p.duration,{weak:action==='silence'?1:p.weak,shred:p.shred})
          hit(h,ctx,x,p.power)
        }
        cue=action==='stun'?'freeze':'quake';break
      }
      case 'bolt':
        stun(e,p.stun);hit(h,ctx,e,p.power);point=e;cue='bolt';break
      case 'storm':{
        if(p.immune)buff(h,s.id,{immune:1},p.duration)
        if(p.heal&&enabled(s.id)&&(!d.healer||h.kind===d.healer))later(h,p.delay,c=>{
          const amount=rank(s).heal
          for(const a of near([...party(h,c),...c.summons??[]],h,p.radius)){
            if(a.structure||!sameRoom(h,a))continue
            heal(a,amount);fx(c,'heal',a)
          }
        })
        const pulse=c=>{
          const xs=closest(enemies(h,c),h,p.radius)
          if(p.blast){
            for(let j=0;j<p.count&&xs.length;j++)for(const x of near(xs,xs[j%xs.length],p.blast))hit(h,c,x,p.power)
          }else{
            for(const x of xs.slice(0,p.targets??xs.length)){
              const amount=hit(h,c,x,p.power)
              if(p.leech)heal(h,amount*p.leech)
            }
          }
        }
        pulse(ctx)
        later(h,p.period,pulse,Math.ceil(p.duration/p.period)-1,p.period)
        cue='nova';break
      }
      case 'rain':{
        const at=pos(e)
        const pulse=c=>{
          for(const x of near(enemies(h,c),at,p.radius)){
            if(p.stun)stun(x,p.stun)
            hit(h,c,x,p.power+p.fraction*x.maxHp)
          }
          fx(c,'blast',at)
        }
        pulse(ctx);later(h,p.period,pulse,p.count-1,p.period)
        cue=null;break
      }
      case 'poison':case 'bind':case 'hex':case 'drain':{
        if(d.windup){
          let landed=false
          later(h,d.windup,c=>{
            if(!live(e)||e.spellImmune||!allowed(d,e)||!sameRoom(h,e)||!c.enemies.includes(e)||dist(h,e)>p.range||h.stun>0)return
            landed=true
            if(p.moveSlow!=null||p.attackSlow!=null)
              mark(e,s.id,c,p.duration,{moveSlow:p.moveSlow,attackSlow:p.attackSlow})
            else slow(e,p.duration)
            hit(h,c,e,p.power);fx(c,'bolt',h,e);effect(c,h,s.id)
          })
          later(h,d.windup+p.period,c=>landed&&live(e)&&sameRoom(h,e)?hit(h,c,e,p.dot):false,Math.floor(p.duration/p.period),p.period)
          cue='ready';break
        }
        if(action==='bind')stun(e,p.duration)
        if(d.disarm)e.disarmedUntil=Math.max(e.disarmedUntil||0,ctx.time+p.duration)
        if(action==='poison'){slow(e,p.duration);hit(h,ctx,e,p.power)}
        if(action==='hex'){slow(e,p.duration);mark(e,s.id,ctx,p.duration,{expose:p.expose})}
        if(action==='drain')buff(h,'drain',{},p.duration)
        if(action!=='hex')schedule(h,p.period??1,p.duration,c=>{
          if(!live(e)||(action==='drain'&&dist(h,e)>p.range)){
            if(action==='drain')delete h.buffs.drain
            return false
          }
          const amount=hit(h,c,e,action==='poison'?p.dot:p.power)
          if(action==='drain')heal(h,amount)
        })
        point=e;cue=action==='bind'?'freeze':'bolt';break
      }
      case 'acid':{
        const xs=area(e,p.radius)
        for(const x of xs)if(p.shred)mark(x,s.id,ctx,p.duration,{shred:p.shred})
        const pulse=c=>{for(const x of xs)if(live(x))hit(h,c,x,x===e?p.power:p.other)}
        pulse(ctx)
        if(p.power||p.other)later(h,1,pulse,p.duration-1,1)
        point=e;cue='blast';break
      }
      default:throw new Error('Неизвестный тип умения '+action)
    }
    if(cue)fx(ctx,cue,h,point)
    if(action!=='recovery'&&!d.windup)effect(ctx,h,s.id)
    if(direct&&!echo&&targetOrders.has(s.id))order(h,ctx,targetOrders.get(s.id),e)
    if(repeated){
      const index=key===s.id?i:h.skills.findIndex(a=>a.id===key&&a.rank)
      s.lock=repeat.delay*(repeat.count+1)
      if(rule)repeats.set(key,ctx.time+s.lock)
      if(index>=0)later(h,repeat.delay,c=>{cast(h,c,index,direct?e:undefined,true)},repeat.count,repeat.delay)
    }
    return true
  }
  function step(h,ctx,dt){
    if(!(dt>0)||!Number.isFinite(dt))return
    if(h.formReady&&heroes[h.kind].transform?.once&&match(ctx).transformed.has(h.kind))h.formReady=false
    const st=state(h)
    for(const s of h.skills){
      s.cd=Math.max(0,s.cd-dt)
      if(s.lock)s.lock=Math.max(0,s.lock-dt)
    }
    if(!live(h))return
    st.party=party(h,ctx)
    support(h,ctx,st.party,dt)
    h.idle+=dt
    for(const [id,b] of Object.entries(h.buffs))if((b.left-=dt)<=1e-8)delete h.buffs[id]
    stats(h)
    heal(h,h.regen*dt)
    h.mana=Math.min(h.maxMana,h.mana+h.manaRegen*dt)
    for(const s of h.skills)if(s.active&&op(s)==='burn'){
      const cost=rank(s).drain*dt
      if(h.mana>=cost)h.mana-=cost
      else s.active=false
    }
    st.corpses=st.corpses.filter(x=>(x.left-=dt)>0)
    st.pulse-=dt
    while(st.pulse<=1e-8){
      st.pulse++
      for(const s of h.skills)if(s.rank){
        const p=rank(s),power=op(s)==='burn'&&s.active?p.power:p.mods?.burn
        if(power)for(const e of near(enemies(h,ctx),h,p.radius))if(allowed(skills[s.id],e))hit(h,ctx,e,power)
      }
    }
    const queued=st.timers
    st.timers=[]
    for(const t of queued){
      t.left-=dt
      while(t.left<=1e-8&&t.count>0){
        if(t.run(ctx)===false){t.count=0;break}
        t.left+=t.period;t.count--
      }
      if(t.count>0)st.timers.push(t)
    }
  }
  return {init,stats,learn,level,transform,step,cast,attack,hurt,killed,clearBodies,canAttack,effect,order,reset,pace,debuffs}
}

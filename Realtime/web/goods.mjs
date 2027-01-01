import {createForge} from './forge.mjs'

const reasons={
  state:'Не удалось проверить инвентарь.',market:'Лавка недоступна.',time:'Неверное время покупки.',
  unavailable:'У этого торговца нет такого товара.',stock:'Товар ещё не поступил.',
  funds:'Не хватает золота или дерева.',full:'Освободите ячейку в сумке.',limit:'Достигнут предел.',
  passive:'Действует при ношении.',empty:'Пустая ячейка.',index:'Нет такой ячейки.',
  item:'Неизвестный предмет.',resources:'Неверное количество ресурсов.',overflow:'Кошелёк полон.',
  cooldown:'Предмет перезаряжается.',dead:'Герой пал.',target:'Нет подходящей цели.',
  rebirth:'Сработает при гибели.',level:'Герой уже достиг высшего уровня.'
}
const fail=reason=>({ok:false,reason,message:reasons[reason]})
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)
const alive=h=>h.hp>0 && !h.dead
const party=(h,ctx)=>[...new Set([h,...(ctx.heroes??[])])].filter(a=>(a.room||0)===(h.room||0))
const initial=()=>({str:0,agi:0,int:0,hp:0,mana:0,damage:0,armor:0,speed:0,move:0,regen:0,
  manaRegen:0,moveRate:0,damageRate:0,critChance:0,crit:0,evade:0,lifesteal:0,splash:0,bash:0,reflect:0})
function add(target,stats){
  for(const [k,n] of Object.entries(stats))target[k]=(target[k]??0)+n
}

// Each simulation owns one instance. All hero-side state survives JSON round trips.
export function createGoods(goods){
  const {slots,resources,shops,recipes,start,income,cycle,revive}=goods
  const items={...goods.items,...goods.runes}
  const forge=createForge({
    api:goods.api,slots,resources,recipes,
    shops:Object.fromEntries(Object.entries(shops).map(([k,ids])=>[k,[...new Set(ids)]])),
    items:Object.fromEntries(Object.entries(items).map(([k,v])=>[k,
      Object.fromEntries(['cost','bonus','charges','pickup','stock','limit','use'].filter(p=>p in v).map(p=>[p,v[p]]))]))
  })
  const markets=new Map(),summoned=[],wards=[],reveal=[]
  let periods=0,runes=0
  function state(h){
    return {slots:h.bag,resources:{...h.goodsState.permanent,gold:h.gold,lumber:h.lumber}}
  }
  function save(h,s){
    const {gold,lumber,...permanent}=s.resources
    h.gold=gold;h.lumber=lumber;h.bag=s.slots;h.goodsState.permanent=permanent
  }
  function bonuses(h,ctx,changed=false){
    const g=h.goodsState
    if(changed){
      g.gear=forge.bonuses(state(h))
      g.auras=[]
      for(const slot of h.bag){
        const aura=items[slot?.id]?.aura
        if(aura)g.auras.push(aura)
      }
      // Critical hits and dodge use only the strongest item of their class.
      for(const k of ['critChance','crit','evade']){
        if(g.gear[k])g.gear[k]=Math.max(...h.bag.map(s=>items[s?.id]?.bonus?.[k]??0))
      }
    }
    const b=initial()
    add(b,g.gear)
    for(const k of ['str','agi','int'])b[k]+=g.permanent[k]
    for(const buff of Object.values(g.buffs))add(b,buff.stats)
    const field={}
    for(const ally of party(h,ctx)){
      if(!alive(ally) || !ally.goodsState)continue
      for(const {radius,stats} of ally.goodsState.auras){
        if(distance(h,ally)>radius)continue
        for(const [k,n] of Object.entries(stats))field[k]=Math.max(field[k]??0,n)
      }
    }
    add(b,field)
    if(changed || Object.keys({...h.bonuses,...b}).some(k=>h.bonuses[k]!==b[k])){
      h.bonuses=b
      ctx.stats?.(h)
    }
  }
  function init(h,{difficulty=1,random=false,reserve=false,practice=false}={}){
    const s=forge.create({gold:reserve?0:random?start.randomGold:start.manualGold})
    if(!reserve&&!practice)for(const id of start.starter)forge.pickup(s,id)
    if(!practice)for(let i=0;i<(start.tomesByInitialDifficulty[difficulty]??1);i++)forge.pickup(s,start.tome)
    h.goodsState={buffs:{},cooldowns:{},seconds:0,permanent:{},auras:[],burn:0}
    h.goodsKills=0;h.bonuses=initial()
    h.invulnerable=0;h.invisible=0;h.food=0
    save(h,s)
    bonuses(h,{},true)
    return h
  }
  function reward(h,ctx,gold=0,lumber=0){
    const s=state(h),r=forge.grant(s,{gold,lumber})
    if(!r.ok)return fail(r.reason)
    save(h,s)
    return {...r,message:'Золото +'+gold+' · Дерево +'+lumber}
  }
  // Campaign maps can tie milestones to the visible leaderboard count.
  function kill(h,ctx,gold=0,lumber=0,n=h.goodsKills+1){
    const extra=ctx.noKillBonus?0:(income.killBonuses[n]??0)
    const result=reward(h,ctx,gold+extra,lumber)
    if(result.ok)h.goodsKills=n
    return {...result,extra}
  }
  function step(h,ctx,dt){
    if(!Number.isFinite(dt)||dt<=0)return
    const g=h.goodsState
    const before=Math.floor(g.seconds+1e-7)
    g.seconds+=dt
    const after=Math.floor(g.seconds+1e-7)
    if(after>before){
      const sums=t=>{const n=Math.floor(t/300);return n*(n+1)/2}
      reward(h,ctx,(after-before)*income.perSecond+(sums(after)-sums(before))*income.per300sFactor)
      h.food=Math.floor(after/60)
    }
    for(const k of ['invulnerable','invisible'])h[k]=Math.max(0,h[k]-dt)
    for(const [key,buff] of Object.entries(g.buffs))if((buff.left-=dt)<=0)delete g.buffs[key]
    bonuses(h,ctx)
    if(!alive(h))return
    if(h.bonuses.burn){
      g.burn+=dt
      if(g.burn>=1){
        const n=Math.floor(g.burn);g.burn-=n
        for(const e of ctx.enemies??[])if(e.hp>0 && distance(h,e)<=250)ctx.hit?.(h,e,n*h.bonuses.burn,false,'spell')
      }
    }
    for(const w of wards){
      if(ctx.time<w.expires && distance(h,w)<=w.radius)h.hp=Math.min(h.maxHp,h.hp+h.maxHp*w.rate*dt)
    }
  }
  function tick(ctx){
    const t=ctx.time,result=[]
    for(const list of [summoned,wards,reveal])for(let i=list.length-1;i>=0;i--)if(list[i].expires<=t)list.splice(i,1)
    for(const spot of reveal)for(const e of ctx.enemies??[])if(distance(e,spot)<=spot.radius){
      if(!ctx.sharedSight){e.invisible=0;e.hidden=false}
      e.revealedUntil=Math.max(e.revealedUntil||0,spot.expires)
    }
    const {period,repeat,sequence}=cycle
    while((periods+1)*period<=t){
      periods++
      for(const id of repeat.items)result.push({id,x:repeat.x,y:repeat.y})
    }
    while(runes<sequence.items.length && (runes+1)*period+sequence.delay<=t){
      const id=sequence.items[runes++],expires=(runes+1)*period
      if(runes===sequence.items.length || t<expires)
        result.push({id,x:sequence.x,y:sequence.y,...runes<sequence.items.length&&{expires}})
    }
    return result
  }
  function apply(h,ctx,action,target){
    const allies=action.radius?party(h,ctx).filter(a=>distance(h,a)<=action.radius):[h]
    const living=allies.filter(alive)
    const spot={owner:h.id,x:h.x,y:h.y,radius:action.radius,expires:ctx.time+action.seconds}
    switch(action.type){
      case 'heal':
      case 'restore':
        for(const a of living){
          const cap=a!==h?action.allyLimit??Infinity:Infinity
          a.hp=Math.min(a.maxHp,a.hp+Math.min(cap,action.hp??(action.type==='restore'?a.maxHp:0)))
          a.mana=Math.min(a.maxMana,a.mana+Math.min(cap,action.mana??(action.type==='restore'?a.maxMana:0)))
          ctx.fx?.('heal',a.x,a.y)
        }
        break
      case 'buff':
        for(const a of living)if(a.goodsState){
          a.goodsState.buffs[action.group]={stats:action.stats,left:action.duration}
          bonuses(a,ctx)
        }
        break
      case 'invulnerable':
      case 'invisible':
        h[action.type]=Math.max(h[action.type],action.seconds)
        break
      case 'home':
        if(ctx.home)ctx.home(h)
        else Object.assign(h,goods.home)
        ctx.fx?.('portal',h.x,h.y)
        break
      case 'blink':{
        const dest=Number.isFinite(target?.x)&&Number.isFinite(target?.y)?target:goods.home
        const factor=Math.min(1,action.range/(distance(h,dest)||1))
        h.x+=(dest.x-h.x)*factor;h.y+=(dest.y-h.y)*factor
        ctx.fx?.('portal',h.x,h.y)
        break
      }
      case 'summon':ctx.summon?.(h,h.x,h.y,action.duration,h.damage*action.ratio);break
      case 'slow':target.slow=Math.max(target.slow??0,action.seconds);break
      case 'ward':wards.push({...spot,rate:action.rate});ctx.fx?.('heal',h.x,h.y);break
      case 'reveal':reveal.push(spot);ctx.fx?.('nova',h.x,h.y);break
      case 'shop':summoned.push({id:action.shop,owner:h.id,x:h.x,y:h.y,expires:spot.expires});break
      case 'revive':
        for(const ally of allies)if(!alive(ally)){
          if(ctx.revive)ctx.revive(ally)
          else {ally.hp=ally.maxHp;ally.mana=ally.maxMana;ally.dead=0;ally.respawn=0}
        }
        break
      case 'lottery':{
        const roll=1+Math.floor((ctx.random?.()??Math.random())*goods.lottery.at(-1).to)
        const prize=goods.lottery.find(v=>v.to>=roll).gold
        h.gold=Math.max(0,h.gold+prize)
        return 'Жребий · '+(prize>=0?'+':'')+prize
      }
    }
  }
  function receive(h,ctx,id,s,r,count=1){
    if(!r.ok)return fail(r.reason)
    const levels=s.resources.levelBooks-h.goodsState.permanent.levelBooks
    save(h,s)
    for(let i=0;i<levels && h.level<20;i++)ctx.level?.(h)
    bonuses(h,ctx,true)
    const reserve=h.reserve??ctx.reserve
    if(reserve?.goodsState && reserve!==h && start.mirror[id]){
      for(const stat of ['str','agi','int'])reserve.goodsState.permanent[stat]+=start.mirror[id]*count
      bonuses(reserve,ctx,true)
    }
    const o=items[id]
    const message=o.effect?apply(h,ctx,o.effect):null
    const result=r.events.filter(e=>e.type==='craft').map(e=>items[e.output].name)
    ctx.fx?.('buy',h.x,h.y)
    return {...r,message:message??(result.length?'Собрано · '+result.join(', '):o.manual?o.description:o.name)}
  }
  function buy(h,ctx,shop,id){
    const vendor=typeof shop==='string'?shop:shop?.id
    if(!Object.hasOwn(shops,vendor))return fail('market')
    if(!shops[vendor].includes(id))return fail('unavailable')
    if(!alive(h))return fail('dead')
    if(items[id].availableAt>ctx.time)return fail('stock')
    if(items[id].pickup?.levelBooks && h.level>=20)return fail('level')
    const key=typeof shop==='string'?shop:[vendor,shop.x,shop.y].join('/')
    if(!markets.has(key))markets.set(key,forge.createMarket(vendor))
    const s=state(h)
    return receive(h,ctx,id,s,forge.buy(s,markets.get(key),id,ctx.time))
  }
  function pickup(h,ctx,item){
    if(!alive(h))return fail('dead')
    const id=typeof item==='string'?item:item?.id
    const charges=item?.charges
    if(!Object.hasOwn(items,id))return fail('item')
    if(charges!==undefined && !(Number.isInteger(charges)&&charges>0&&charges<=items[id].charges))return fail('item')
    const s=state(h),r=forge.pickup(s,id)
    if(r.ok && charges!==undefined){
      const slot=s.slots[r.events[0].index]
      if(slot?.id===id)slot.charges=charges
    }
    return receive(h,ctx,id,s,r)
  }
  function drop(h,ctx,index){
    const s=state(h),r=forge.drop(s,index)
    if(!r.ok)return fail(r.reason)
    const item=h.bag[index]
    save(h,s);bonuses(h,ctx,true)
    return {...r,item,message:'Оставлено · '+items[item.id].name}
  }
  function use(h,ctx,index,target){
    if(!alive(h))return fail('dead')
    if(!Number.isInteger(index)||index<0||index>=slots)return fail('index')
    const id=h.bag[index]?.id
    if(!id)return fail('empty')
    const {action,cooldown,name,charges}=items[id]
    if(!action)return fail('passive')
    if(action.type==='rebirth')return fail('rebirth')
    const key=action.group??action.type
    const timers=h.goodsState.cooldowns
    if(timers[key]>ctx.time)return {...fail('cooldown'),remaining:timers[key]-ctx.time}
    if(action.type==='slow'){
      target=(ctx.enemies??[]).filter(e=>e.hp>0 && distance(h,e)<=action.range).sort((a,b)=>distance(a,h)-distance(b,h))[0]
      if(!target)return fail('target')
    }
    if(action.type==='revive'&&!party(h,ctx).some(a=>!alive(a)&&distance(h,a)<=action.radius))return fail('target')
    let r={ok:true,events:[{type:'use',index,id}]}
    if(charges){
      const s=state(h);r=forge.use(s,index)
      if(!r.ok)return fail(r.reason)
      save(h,s)
      if(!h.bag[index])bonuses(h,ctx,true)
    }
    if(cooldown)timers[key]=ctx.time+cooldown
    apply(h,ctx,action,target)
    return {...r,message:name}
  }
  function books(h,ctx){
    const {id,max}=goods.bulk
    const count=Math.min(max,Math.floor(h.gold/items[id].cost.gold))
    if(!alive(h))return fail('dead')
    if(!count)return fail('funds')
    // Stage the entire purchase, then refresh both heroes and play the sound once.
    const s=state(h),events=[]
    for(let i=0;i<count;i++){
      s.resources.gold-=items[id].cost.gold
      const result=forge.pickup(s,id)
      if(!result.ok)return fail(result.reason)
      events.push(...result.events)
    }
    receive(h,ctx,id,s,{ok:true,events},count)
    return {ok:true,count,events,message:items[id].name+' × '+count}
  }
  function death(h,ctx){
    const index=h.bag.findIndex(s=>s?.id===revive.item)
    if(index>=0){
      const s=state(h),r=forge.use(s,index)
      if(!r.ok)return fail(r.reason)
      save(h,s)
      return {...r,seconds:items[revive.item].action.seconds,home:false,message:items[revive.item].name}
    }
    h.gold=Math.max(0,h.gold-revive.cost)
    return {ok:true,seconds:revive.seconds,home:true,message:'Возвращение к крепости'}
  }
  function removeOwner(id){
    for(const list of [summoned,wards,reveal])for(let i=list.length-1;i>=0;i--){
      if(list[i].owner===id)list.splice(i,1)
    }
  }
  return {init,reward,kill,death,step,tick,buy,books,use,pickup,drop,summoned,removeOwner,reveal,
    refresh:(h,ctx)=>bonuses(h,ctx,true)}
}

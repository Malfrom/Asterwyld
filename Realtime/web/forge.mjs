/**
 * createForge({api:1, slots, resources:[id], items:{id:{cost?, pickup?, charges?,
 * use?, bonus?, limit?, stock?}}, shops:{id:[itemId]}, recipes:[{input,output}]}).
 * cost, pickup и use — словари ресурсов. pickup действует сразу без слота,
 * charges расходуются по одному за use. bonus действует при ношении. limit
 * ограничивает число экземпляров. stock:{max,interval} задаёт пополнение.
 *
 * create({gold:100}) создаёт кошелёк и слоты, createMarket(shopId) — общую
 * витрину для покупателей одного магазина. Время buy задаёт сервер в секундах.
 * buy(state,market,id,time), pickup(state,id), use(state,index), drop(state,index)
 * и grant(state,amounts) меняют переданные данные лишь при успехе и возвращают
 * {ok:true, events} либо {ok:false, reason}. bonuses(state) суммирует экипировку.
 * Слоты с нуля. Состояние совместимо с JSON. Внешние эффекты применяет игра
 * по событиям. Доступность магазина и право выдавать добычу проверяет сервер.
 */
export function createForge(spec) {
  const record = x => x !== null && typeof x === 'object' && !Array.isArray(x)
  const id = k => typeof k === 'string' && /^[a-zA-Z0-9_-]+$/.test(k) && !Object.hasOwn(Object.prototype,k)
  const uint = n => Number.isSafeInteger(n) && n >= 0
  const positive = n => uint(n) && n > 0
  const time = n => Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER
  const keys = (v,allowed) => record(v) && Object.keys(v).every(k => allowed.includes(k))
  const check = (v,where) => { if (!v) throw new TypeError('Forge: ' + where) }
  const fail = reason => ({ok:false,reason})
  const rules = structuredClone(spec)
  check(keys(rules,['api','resources','slots','items','shops','recipes']) && rules.api === 1,'api')
  const {slots, resources, items, shops, recipes} = rules
  check(positive(slots) && slots <= 256,'slots')
  check(Array.isArray(resources) && resources.length && [...resources].every(id) &&
    resources.length === new Set(resources).size,'resources')
  const amounts = v => keys(v,resources) && Object.values(v).every(uint)
  const known = k => id(k) && Object.hasOwn(items,k)
  check(record(items) && Object.keys(items).length,'items')
  for (const [k,v] of Object.entries(items)) {
    check(id(k) && keys(v,['cost','pickup','charges','use','bonus','limit','stock']),k)
    for (const prop of ['cost','pickup','use']) {
      if (Object.hasOwn(v,prop)) check(amounts(v[prop]),k+'.'+prop)
    }
    if ('pickup' in v) check(!['charges','bonus','use','limit'].some(p => p in v),k+'.pickup')
    if ('charges' in v || 'use' in v) check(positive(v.charges) && amounts(v.use),k+'.charges')
    if ('limit' in v) check(positive(v.limit) && v.limit <= slots,k+'.limit')
    if ('bonus' in v) check(record(v.bonus) && Object.entries(v.bonus).every(([key,n]) =>
      id(key) && Number.isFinite(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER / slots),k+'.bonus')
    if ('stock' in v) check(keys(v.stock,['max','interval']) && positive(v.stock.max) &&
      positive(v.stock.interval),k+'.stock')
  }
  check(record(shops),'shops')
  for (const [shop,ids] of Object.entries(shops)) {
    check(id(shop) && Array.isArray(ids) && ids.length === new Set(ids).size &&
      [...ids].every(k => known(k) && items[k].cost),'shop '+shop)
  }
  check(Array.isArray(recipes),'recipes')
  const signatures = new Set()
  for (const r of recipes) {
    check(keys(r,['input','output']) && known(r.output) && Array.isArray(r.input) &&
      r.input.length >= 2 && r.input.length <= slots &&
      [...r.input].every(k => known(k) && !items[k].pickup),'recipe')
    const sig = JSON.stringify([...r.input].sort())
    check(!signatures.has(sig),'duplicate recipe')
    signatures.add(sig)
  }

  function create(initial={}) {
    check(amounts(initial),'initial')
    return {resources:Object.fromEntries(resources.map(k => [k,initial[k] ?? 0])), slots:Array(slots).fill(null)}
  }
  function createMarket(shop) {
    check(id(shop) && Object.hasOwn(shops,shop),'shop')
    const stock = {}
    for (const k of shops[shop]) if (items[k].stock) stock[k] = {left:items[k].stock.max,since:0}
    return {shop,time:0,stock}
  }
  function validState(s) {
    if (!record(s) || !amounts(s.resources) || !resources.every(k => Object.hasOwn(s.resources,k)) ||
        !Array.isArray(s.slots) || s.slots.length !== slots) return false
    const count = new Map()
    for (const slot of s.slots) {
      if (slot === null) continue
      if (!record(slot) || !known(slot.id)) return false
      const def = items[slot.id]
      if (def.pickup || (def.charges ? !positive(slot.charges) || slot.charges > def.charges : slot.charges !== undefined)) return false
      const n = (count.get(slot.id) ?? 0) + 1
      if (n > (def.limit ?? slots)) return false
      count.set(slot.id,n)
    }
    return true
  }
  function bonuses(s) {
    check(validState(s),'state')
    const out = {}
    for (const slot of s.slots) if (slot) {
      for (const [k,v] of Object.entries(items[slot.id].bonus ?? {})) out[k] = (out[k] ?? 0) + v
    }
    return out
  }
  function transact(s,action) {
    if (!validState(s)) return fail('state')
    const next = structuredClone(s), events = []
    const reason = action(next,events)
    if (reason) return fail(reason)
    s.resources = next.resources
    s.slots = next.slots
    return {ok:true,events}
  }
  function credit(s,gain) {
    for (const [k,n] of Object.entries(gain)) {
      s.resources[k] += n
      if (!uint(s.resources[k])) return 'overflow'
    }
  }
  function grant(s,gain) {
    if (!amounts(gain)) return fail('resources')
    return transact(s,(next,events) => {
      events.push({type:'grant',gain:{...gain}})
      return credit(next,gain)
    })
  }
  function put(s,k,events) {
    const def = items[k]
    if (def.pickup) {
      events.push({type:'consume',id:k})
      return credit(s,def.pickup)
    }
    if (def.limit && s.slots.filter(v => v?.id === k).length >= def.limit) return 'limit'
    const index = s.slots.indexOf(null)
    if (index < 0) return 'full'
    s.slots[index] = def.charges ? {id:k,charges:def.charges} : {id:k}
    events.push({type:'pickup',id:k,index})
  }
  function receive(s,k,events) {
    const error = put(s,k,events)
    if (error) return error
    // Each match strictly reduces the occupied slot count. Order defines priority.
    while (true) {
      const available = new Map()
      s.slots.forEach((v,i) => {
        if (!v) return
        if (!available.has(v.id)) available.set(v.id,[])
        available.get(v.id).push(i)
      })
      const r = recipes.find(({input}) => {
        const used = new Map()
        return input.every(key => {
          const n = (used.get(key) ?? 0)+1
          used.set(key,n)
          return n <= (available.get(key)?.length ?? 0)
        })
      })
      if (!r) return
      for (const key of r.input) s.slots[available.get(key).shift()] = null
      events.push({type:'craft',input:[...r.input],output:r.output})
      const reason = put(s,r.output,events)
      if (reason) return reason
    }
  }
  function pickup(s,k) {
    if (!known(k)) return fail('item')
    return transact(s,(next,events) => receive(next,k,events))
  }
  function buy(s,market,k,now) {
    if (!record(market) || !id(market.shop) || !Object.hasOwn(shops,market.shop) ||
        !record(market.stock) || !time(market.time)) return fail('market')
    if (!time(now) || now < market.time) return fail('time')
    if (!known(k) || !shops[market.shop].includes(k)) return fail('unavailable')
    const {cost,stock} = items[k]
    let updated
    if (stock) {
      const old = market.stock[k]
      if (!record(old) || !uint(old.left) || old.left > stock.max ||
          !time(old.since) || old.since > market.time) return fail('market')
      const refill = Math.floor((now-old.since)/stock.interval)
      const count = Math.min(stock.max,old.left+refill)
      if (!count) return fail('stock')
      updated = {left:count-1,since:count === stock.max ? now : old.since+refill*stock.interval}
    }
    const result = transact(s,(next,events) => {
      for (const [key,n] of Object.entries(cost)) {
        if (next.resources[key] < n) return 'funds'
        next.resources[key] -= n
      }
      events.push({type:'buy',id:k,shop:market.shop,cost:{...cost}})
      return receive(next,k,events)
    })
    if (result.ok) {
      market.time = now
      if (updated) market.stock[k] = updated
    }
    return result
  }
  function remove(s,index,activate) {
    if (!uint(index) || index >= slots) return fail('index')
    return transact(s,(next,events) => {
      const slot = next.slots[index]
      if (!slot) return 'empty'
      if (activate) {
        const gain = items[slot.id].use
        if (!gain) return 'passive'
        const reason = credit(next,gain)
        if (reason) return reason
        events.push({type:'use',index,id:slot.id})
        if (--slot.charges) return
      } else {
        events.push({type:'drop',index,...slot})
      }
      next.slots[index] = null
    })
  }
  return {create,createMarket,buy,pickup,grant,bonuses,
    use:(s,i)=>remove(s,i,true),drop:(s,i)=>remove(s,i,false)}
}

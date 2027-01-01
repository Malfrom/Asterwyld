import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createGoods} from '../web/goods.mjs'

const goods=JSON.parse(readFileSync(new URL('../../../Asterwyld-Map-StarfallBastion/map/goods.json',import.meta.url)))
const ok=r=>assert.equal(r.ok,true,r.message)
const create=(opts={})=>{
  const game=createGoods(goods)
  const hero=game.init({x:0,y:0,hp:100,mana:100,maxHp:20000,maxMana:15000,level:1,damage:100},opts)
  const ctx={time:0,enemies:[{x:1,y:2,hp:100,slow:0}],heroes:[hero],
    random:()=>0,level:h=>h.level++,hit:(_,e,n)=>e.hp-=n,
    summon:(h,x,y,duration,damage)=>{ctx.pet={duration,damage}}}
  return [game,hero,ctx]
}
assert.equal(Object.keys(goods.items).length,110)
assert.equal(new Set(Object.values(goods.items).map(i=>i.name)).size,110)
assert.equal(goods.recipes.length,18)
assert.equal(goods.placements.length,12)
assert.equal(Object.keys(goods.shops).length,12)
for(const difficulty of [1,2,3,4,5]){
  const [g,h,c]=create({difficulty,random:difficulty===2})
  assert.equal(h.gold,difficulty===2?5000:1000)
  assert.equal(h.bonuses.str,[0,75,50,50,25,25][difficulty])
  assert.deepEqual(h.bag.map(s=>s?.charges??0),[15,5,20,0,0,0])
  g.step(h,c,299.99);assert.equal(h.food,4)
  const before=h.gold
  g.step(h,c,300.01)
  assert.equal(h.gold-before,15000+602)
  assert.equal(h.food,10)
  const start=h.gold
  for(let i=0;i<2001;i++)ok(g.kill(h,c,1,1))
  assert.equal(h.gold-start,81000+2001)
  assert.equal(h.lumber,2001)
}
{
  const [g,h,c]=create()
  for(let i=0;i<5;i++){
    assert.equal(g.death(h,c).seconds,8)
    assert.equal(h.gold,1000)
  }
  assert.equal(h.bag[1],null)
  assert.equal(g.death(h,c).seconds,120)
  assert.equal(h.gold,0)
  ok(g.reward(h,c,20000));assert.equal(g.death(h,c).home,true)
  assert.equal(h.gold,10000)
  assert.equal(g.reward(h,c,-1).reason,'resources')
  assert.equal(g.reward(h,c,Number.MAX_SAFE_INTEGER).reason,'overflow')
  assert.equal(h.gold,10000)
}
{
  const [g,h,c]=create()
  ok(g.use(h,c,2));assert.equal(h.hp,5100)
  const {item}=g.drop(h,c,2)
  assert.deepEqual(item,{id:'pghe',charges:19})
  assert.equal(g.pickup(h,c,{...item,charges:999}).reason,'item')
  ok(g.pickup(h,c,item));assert.deepEqual(h.bag[2],item)
  assert.equal(g.use(h,c,1).reason,'rebirth')
  assert.equal(g.use(h,c,4).reason,'empty')
  assert.equal(g.buy(h,c,'n01K','kysn').reason,'funds')
  assert.equal(g.buy(h,c,'ngme','kysn').reason,'unavailable')
  assert.equal(g.buy(h,c,'toString','kysn').reason,'market')
  assert.equal(g.pickup(h,c,'__proto__').reason,'item')
  ok(g.reward(h,c,999000,200))
  for(let i=0;i<3;i++)ok(g.buy(h,c,'ngme','pgma'))
  const before=structuredClone(h)
  assert.equal(g.buy(h,c,'n01K','kysn').reason,'full')
  assert.deepEqual(h,before)
  ok(g.buy(h,c,'n01K','I00G'))
  assert.equal(h.gold,before.gold+100000)
  ok(g.buy(h,c,'n01K','I00H'))
  assert.equal(h.gold,before.gold)
  ok(g.buy(h,c,'ngme','tkno'))
  assert.equal(h.level,2)
  ok(g.drop(h,c,4))
  ok(g.buy(h,c,'n01K','kysn'))
  const other=structuredClone(h)
  ok(g.reward(other,c,0,200))
  ok(g.drop(other,c,4))
  assert.equal(g.buy(other,c,'n01K','kysn').reason,'stock')
  c.time=1
  ok(g.buy(other,c,'n01K','kysn'))
}
for(const recipe of goods.recipes){
  const [g,h,c]=create()
  for(const id of recipe.input)ok(g.pickup(h,c,id))
  assert.deepEqual(h.bag.slice(3),[{id:recipe.output},null,null])
  assert.ok(goods.items[recipe.output].bonus || goods.items[recipe.output].aura)
}
// All six end items must be obtainable through ordinary market transactions.
for(const output of ['bzbe','ktrm','wtlg','k3m3','I014','thle']){
  const [g,h,c]=create()
  ok(g.drop(h,c,2))
  ok(g.reward(h,c,1049000))
  for(let i=0;i<6;i++)ok(g.buy(h,c,'n01K','I00H'))
  function craft(id){
    const r=goods.recipes.find(r=>r.output===id)
    if(r)return r.input.forEach(craft)
    const vendor=goods.placements.find(s=>goods.shops[s.id].includes(id))
    c.time++
    ok(g.buy(h,c,vendor,id))
  }
  craft(output)
  assert.equal(h.bag[2].id,output)
  assert.equal(h.gold,0)
  assert.equal(h.lumber,0)
  assert.equal(h.bonuses.str,output==='k3m3'?3075:75)
  ok(g.drop(h,c,2))
  assert.equal(h.bonuses.str,75)
  assert.equal(h.bonuses.armor,0)
}
for(const [id,item] of Object.entries({...goods.items,...goods.runes})){
  const [g,h,c]=create()
  assert.ok(item.description && item.name,id)
  ok(g.pickup(h,c,id))
  if(item.pickup){assert.equal(h.bag[3],null);continue}
  assert.equal(h.bag[3].id,id)
  if(item.action?.type==='revive')c.heroes.push({...h,hp:0,dead:1})
  const r=g.use(h,c,3)
  if(!item.action)assert.equal(r.reason,'passive')
  else if(item.action.type==='rebirth')assert.equal(r.reason,'rebirth')
  else {
    ok(r)
    if(item.charges===1)assert.equal(h.bag[3],null)
    else if(item.charges)assert.equal(h.bag[3].charges,item.charges-1)
    else assert.equal(h.bag[3].id,id)
  }
  g.step(h,c,.1)
  assert.ok(Object.values(h.bonuses).every(Number.isFinite),id)
}
{
  const [g,h,c]=create()
  ok(g.pickup(h,c,'I00F'))
  ok(g.use(h,c,3))
  assert.equal(g.summoned[0].id,'n016')
  assert.equal(g.tick({time:299}).length,0)
  assert.deepEqual(g.tick({time:300}).map(t=>t.id),['gold','rdis'])
  assert.equal(g.summoned.length,0)
  assert.deepEqual(g.tick({time:301}).map(t=>t.id),['rhe2'])
  assert.equal(g.tick({time:301}).length,0)
  for(const [i,id] of ['rman','rspd','I00A','rspl'].entries())
    assert.equal(g.tick({time:601+300*i}).at(-1).id,id)
  assert.equal(g.tick({time:1801}).length,2)
  ok(g.pickup(h,c,'I00D'))
  ok(g.use(h,c,3))
  assert.deepEqual(c.pet,{duration:60,damage:100})
  ok(g.pickup(h,c,'I00N'))
  ok(g.use(h,c,3,{x:1800,y:0}))
  assert.equal(h.x,800)
  assert.equal(g.use(h,c,3).reason,'cooldown')
  assert.equal(h.bag[3].id,'I00N')
  ok(g.pickup(h,c,'I007'))
  assert.equal(h.gold,501000)
}
{
  const [g,h,c]=create()
  const ally=structuredClone(h)
  c.heroes.push(ally)
  ok(g.pickup(h,c,'ward'));ok(g.pickup(h,c,'gopr'))
  g.step(ally,c,1)
  assert.equal(ally.bonuses.damageRate,1.5)
  h.x=1001
  g.step(ally,c,1)
  assert.equal(ally.bonuses.damageRate,0)
  ok(g.pickup(h,c,'I00A'))
  assert.equal(ally.bonuses.armor,100)
  g.step(ally,c,61)
  assert.equal(ally.bonuses.armor,0)
  c.reserve=g.init({...h},{reserve:true})
  ok(g.reward(h,c,2000000))
  const n=g.books(h,c)
  assert.equal(n.count,20)
  assert.equal(h.gold,1001000)
  assert.equal(h.bonuses.str,2075)
  assert.equal(c.reserve.bonuses.str,2075)
}
console.log('goods · 110 items, 4 runes, 12 vendors, 18 recipes, 6 full shopping paths, rewards and combat effects OK')

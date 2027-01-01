import assert from 'node:assert/strict'
import {createForge} from '../web/forge.mjs'

const spec = {
  api:1, slots:4, resources:['ore','energy'],
  shops:{stall:['ember','vial','badge','charge']},
  items:{
    ember:{cost:{ore:2,energy:1},stock:{max:2,interval:3}},
    vial:{cost:{ore:1},charges:2,use:{energy:2}},
    badge:{cost:{ore:0},limit:1,bonus:{speed:1}},
    charge:{cost:{ore:1},pickup:{energy:3}},
    alloy:{}, crown:{limit:1,bonus:{speed:4}}
  },
  recipes:[{input:['ember','ember'],output:'alloy'},{input:['alloy','badge'],output:'crown'}]
}
const f = createForge(spec)
const s = f.create({ore:20,energy:3}), m = f.createMarket('stall')
const ok = result => {assert.equal(result.ok,true,result.reason);return result.events}
function refuse(reason,action) {
  const before = structuredClone([s,m])
  assert.deepEqual(action(),{ok:false,reason})
  assert.deepEqual([s,m],before)
}
ok(f.buy(s,m,'badge',1))
refuse('limit',()=>f.buy(s,m,'badge',1))
refuse('unavailable',()=>f.buy(s,m,'alloy',1))
refuse('unavailable',()=>f.buy(s,m,'__proto__',1))
refuse('item',()=>f.pickup(s,'missing'))
refuse('time',()=>f.buy(s,m,'ember',0))
refuse('passive',()=>f.use(s,0))
refuse('empty',()=>f.use(s,1))
refuse('index',()=>f.drop(s,-1))
refuse('resources',()=>f.grant(s,{ore:-1}))
refuse('resources',()=>f.grant(s,{unknown:0}))
refuse('overflow',()=>f.grant(s,{ore:Number.MAX_SAFE_INTEGER}))
ok(f.buy(s,m,'ember',1))
assert.equal(s.slots[1].id,'ember')
const events = ok(f.buy(s,m,'ember',2))
assert.deepEqual(events.filter(e=>e.type==='craft').map(e=>e.output),['alloy','crown'])
assert.deepEqual(s.resources,{ore:16,energy:1})
assert.deepEqual(f.bonuses(s),{speed:4})
refuse('stock',()=>f.buy(s,m,'ember',3.99))
const other = f.create()
assert.equal(f.buy(other,m,'ember',3).reason,'stock')
assert.equal(f.buy(other,m,'ember',4).reason,'funds')
ok(f.buy(s,m,'ember',4))
assert.deepEqual(m.stock.ember,{left:0,since:4})
refuse('funds',()=>f.buy(s,m,'ember',7))
ok(f.buy(s,m,'vial',7))
ok(f.use(s,2))
assert.equal(s.slots[2].charges,1)
ok(f.buy(s,m,'badge',7))
assert.deepEqual(f.bonuses(s),{speed:5})
refuse('full',()=>f.buy(s,m,'ember',7))
ok(f.buy(s,m,'charge',7)) // Instant pickup still works in a full inventory.
assert.deepEqual(s.resources,{ore:12,energy:5})
ok(f.use(s,2))
assert.equal(s.slots[2],null)
refuse('limit',()=>f.buy(s,m,'ember',7)) // Last step of synthesis fails, rollback both steps.
ok(f.drop(s,0))
const restored = JSON.parse(JSON.stringify([s,m]))
ok(f.buy(s,m,'ember',7))
ok(f.buy(...restored,'ember',7))
assert.deepEqual([s,m],restored)
assert.deepEqual(f.bonuses(s),{speed:4})
ok(f.grant(s,{ore:1}))
assert.equal(s.resources.ore,11)
for (const patch of [
  x=>x.slots=0,x=>x.resources.push('ore'),x=>x.items.ember.cost.ore=-1,
  x=>x.items.badge.limit=5,x=>x.items.ember.stock.interval=0,
  x=>x.items.vial.charges=0,x=>x.items.vial.use.energy=NaN,
  x=>x.shops.stall.push('alloy'),x=>x.recipes[0].input=['ember'],
  x=>x.recipes[0].input=['charge','badge'],x=>x.recipes[0].output='absent',
  x=>x.recipes.push({input:['badge','alloy'],output:'ember'}),
  x=>x.items.ember.cost=JSON.parse('{"__proto__":1}')
]) {
  const bad = structuredClone(spec)
  patch(bad)
  assert.throws(()=>createForge(bad),TypeError)
}
console.log('Forge OK')

import assert from 'node:assert/strict'
import {readFileSync as read} from 'node:fs'
import {createCampaign} from '../web/campaign.mjs'
const [map,r,g]=['campaign','roster','goods'].map(v=>JSON.parse(read(new URL('../../../Asterwyld-Map-StarfallBastion/map/'+v+'.json',import.meta.url))))
map.director.start=['startSurvive']
const players=r.selectable.slice(0,2).map((kind,i)=>({kind,name:kind,id:String(i)}))
function begin(){
 const game=createCampaign(map,r,g,players)
 const {state:s,command}=game
 const advance=t=>{for(let i=0;i<Math.round(t*20);i++)game.step(.05)}
 advance(9.1)
 assert.equal(s.event.kind,'survival')
 const [h,u]=s.heroes
 h.invulnerable=u.invulnerable=300
 h.bag[3]={id:'wolg'}
 return {s,h,u,advance,command}
}
{
 const {s,h,u,advance,command}=begin()
 const [x,y]=map.regions[31]
 const use=(a,b)=>command(h.id,{type:'use',slot:3,x:a,y:b})
 assert(!use(NaN,y));assert(!use(x,Infinity))
 assert(use(x+150,y))
 assert.equal(h.x,x+150)
 assert(!h.returnAt)
 advance(.2)
 assert(use(x+2000,y))
 assert(h.returnAt)
 advance(.95)
 assert(h.x>x+576&&!h.benched)
 assert(!use(x,y))
 advance(.05)
 assert.deepEqual([h.x,h.y],[x,y])
 assert(!h.returnAt&&!h.benched)
 const gold=h.gold
 assert(command(h.id,{type:'use',slot:0}))
 assert(h.benched&&!u.benched)
 advance(140)
 assert.equal(s.event,null)
 assert(!h.benched&&!h.room)
 assert(h.gold<gold+g.income.eventSurvivor)
 assert(u.gold>=gold+g.income.eventSurvivor)
}
{
 const {s,h,u,advance,command}=begin()
 for(const a of [h,u])assert(command(a.id,{type:'use',slot:0}))
 advance(11);assert.equal(s.event,null)
}
{
 const {s,advance}=begin()
 const boss=s.enemies.find(a=>a.patrol)
 assert.equal(boss.level,30)
 assert.deepEqual([boss.str,boss.agi,boss.int],[2000,2000,2000])
 assert.equal(boss.lives.count,5)
 assert.equal(boss.traits.find(a=>a.id==='AHbh').power,3000)
 assert.equal(boss.traits.find(a=>a.id==='A02P').radius,200)
 assert.deepEqual([boss.damage,boss.armor,boss.maxHp,boss.maxMana,boss.interval,boss.move],[13007,405,150000,20000,.4,r.rules.maxMove])
 advance(14.7);assert.equal(boss.patrol.index,0)
 advance(.4);assert.equal(boss.patrol.index,1)
 const [x,y]=map.regions[31]
 assert.deepEqual(boss.patrol.to,{x:x-300,y:y-300})
 advance(45);assert(boss.power>1)
 assert.deepEqual([boss.damage,boss.armor,boss.maxHp,boss.spellImmune],[53007,5405,225000,true])
 assert.equal(boss.skills.find(v=>v.id===map.patrol.combat.form).rank,2)
 advance(5);assert.equal(boss.patrol.index,0)
 const [x0,y0,x1,y1]=map.patrol.bounds
 const p=boss.patrol.to
 assert(p.x>=x0&&p.x<=x1&&p.y>=y0&&p.y<=y1)
 advance(11);assert.equal(boss.damage,53007)
}
{
 // Run the full introduction, including the three separate pre-combat cues.
 const config=structuredClone(map)
 config.director.start=['survival']
 config.director.tasks.survival.after=.1
 const game=createCampaign(config,r,g,players),s=game.state
 const [h,u]=s.heroes
 const until=t=>{while(s.time+1e-8<t)game.step(.05)}
 Object.assign(h,{hp:0,respawn:100,gold:12345})
 const stones=()=>h.bag.filter(v=>v?.id===g.revive.item).length
 const before=stones()
 until(.1)
 assert(h.hp===h.maxHp&&!h.respawn)
 assert.equal(h.gold,12345-g.revive.eventCost)
 assert.equal(stones(),before+1)
 until(3.05);assert(!s.enemies.some(e=>e.patrol))
 until(3.1)
 const d=s.enemies.find(e=>e.patrol)
 assert(d&&!s.event&&d.wait>s.time)
 until(6.1)
 assert.equal(s.event.kind,'survival')
 const [x,y]=map.regions[31]
 assert(Math.abs(h.x-x-400*Math.SQRT1_2)<.001)
 assert(Math.abs(h.y-y-400*Math.SQRT1_2)<.001)
 assert(Math.abs(u.x-x)<.001&&Math.abs(u.y-y-400)<.001)
 assert(!game.command(h.id,{type:'auto'}))
 h.goodsState.permanent.str=3000
 h.attack=300;u.invulnerable=300
 until(15.05);assert.equal(d.focus,undefined)
 const times={quake:[],bolt:[],sword:[]}
 for(let i=0;i<98;i++){
  game.step(.05)
  for(const f of s.fx)if(f.at===s.time&&f.x===d.x&&f.y===d.y)times[f.key]?.push(Math.round(s.time*100))
 }
 assert.equal(d.focus,h.id)
 assert.deepEqual(times.quake,[1550,1630,1710])
 assert.equal(times.sword.length,1)
 assert.equal(times.bolt.length,3)
 assert.deepEqual(times.bolt.map(t=>t-times.bolt[0]),[0,60,120])
 assert(h.stun>0&&!u.stun&&u.hp===u.maxHp)
 assert(d.mana<d.maxMana)
 h.invulnerable=300
 until(129.15)
 assert(s.frozen>s.time&&s.event)
 until(139.2)
 assert.equal(s.event,null);assert(!s.enemies.includes(d))
}
{
 const {s,h,advance}=begin()
 const d=s.enemies.find(a=>a.patrol)
 advance(15.1)
 assert.equal(d.patrol.index,1)
 // Attack-move must be interruptible. The previous movement-only order
 // ignored even a point-blank target until the destination was reached.
 h.invulnerable=0;h.attack=300
 h.x=d.x;h.y=d.y
 const before=d.x
 advance(.1)
 assert.equal(d.focus,h.id);assert.equal(d.x,before)
 h.x=map.patrol.bounds[2]+100
 h.returnAt=s.time+map.patrol.resetAfter
 advance(.55)
 assert(d.x<before&&!d.focus)
}
{
 const {s,h,advance}=begin()
 const boss=s.enemies.find(a=>a.patrol)
 advance(6.1)
 h.x=boss.x;h.y=boss.y;h.attack=0
 boss.hp=1;boss.armor=0
 advance(.05)
 assert.equal(boss.lives.count,4)
 h.attack=300
 advance(7.9);assert(boss.wait>s.time)
 advance(.2);assert(boss.wait<=s.time)
 assert.equal(boss.hp,boss.maxHp)
}
console.log('OK · survival staging, rewards, pursuit, transformation, spell timing, revival and patrol clock')

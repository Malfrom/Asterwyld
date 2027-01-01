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
 advance(14.7);assert.equal(boss.patrol.index,0)
 advance(.4);assert.equal(boss.patrol.index,1)
 advance(45);assert(boss.power>1)
 advance(5);assert.equal(boss.patrol.index,0)
}
console.log('OK · survival orders, blink containment, scroll exit, rewards and patrol clock')

import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRewards} from '../web/rewards.mjs'
import {createGoods} from '../web/goods.mjs'
import {createCombat} from '../web/combat.mjs'
import {createCampaign} from '../web/campaign.mjs'

const read=k=>JSON.parse(readFileSync(new URL('../../../Asterwyld-Map-StarfallBastion/map/'+k+'.json',import.meta.url)))
const map=read('campaign'),goods=read('goods')
const enemy=(changes={})=>({kind:'ugho',level:1,owner:11,x:0,y:0,room:0,gold:90,...changes})
function match(n=1,random=()=>0,m=map){
 const items=createGoods(goods),combat=createCombat(m.combat,m.difficulty.maxLevel)
 const heroes=Array.from({length:n},(_,i)=>items.init({id:'hero'+i,level:1,x:0,y:0,room:0,hp:100,
  xp:0,next:combat?.cost(1)??m.difficulty.startingXp,kills:0,score:0,raids:0}))
 const s={heroes,completed:[]}
 const {grant}=createRewards(m,s,{items,combat,random,level:h=>h.level++,ctx:{heroes}})
 return {s,heroes,grant}
}
const tower={id:'tower',owner:8,defender:true}
{
 const {heroes:[a,b,c],grant}=match(3)
 b.x=1200;c.x=1201
 for(let i=0;i<8;i++)assert.deepEqual(grant(tower,enemy({owner:10})),{counted:false,raid:false})
 assert.deepEqual([a.xp,b.xp,c.xp],[16,16,0])
 for(const h of [a,b,c])assert.deepEqual([h.gold,h.kills,h.goodsKills,h.raids,h.score],[1000,0,0,0,0])
 assert.equal(tower.kills,undefined)
 grant(c,enemy())
 grant(c,enemy({kind:'ucry',gold:120}))
 assert.deepEqual([a.gold,b.gold,c.gold,c.kills,c.xp],[1000,1000,1210,2,0])
}
{
 const {heroes,grant}=match(8)
 grant(tower,enemy())
 assert(heroes.every(h=>h.xp===0&&h.pendingXp===0))
 for(let i=1;i<32;i++)grant(tower,enemy())
 assert(heroes.every(h=>h.xp===0&&h.pendingXp===0&&h.kills===0))
 grant(tower,enemy({level:2}))
 assert(heroes.every(h=>h.xp===1&&h.pendingXp===0))
}
{
 const {heroes:[a,b,c,d],grant}=match(4)
 a.hp=0;b.departed=true;c.benched=true;d.x=1800
 grant(tower,enemy())
 assert.deepEqual([a.xp,b.xp,c.xp,d.xp],[0,0,0,5])
 assert.equal(d.pendingXp,0)
 grant(tower,enemy({master:1,gold:0}))
 assert.equal(d.pendingXp,0)
 d.x=0;a.hp=100;a.level=20
 grant(tower,enemy())
 assert.deepEqual([a.xp,d.xp,d.pendingXp],[0,9,0])
}
{
 const {heroes:[h],grant}=match()
 for(const [count,bonus] of [[100,1000],[500,5000],[1000,25000],[2000,50000]]){
  h.kills=count-1
  const before=h.gold
  grant(tower,enemy())
  grant(h,enemy())
  grant(h,enemy())
  assert.deepEqual([h.kills,h.goodsKills,h.gold-before],[count+1,count+1,180+bonus])
 }
}
{
 const {heroes:[h],grant,s}=match()
 h.kills=99
 s.event={kind:'trial'}
 grant(h,enemy({owner:9,train:true}))
 assert.deepEqual([h.kills,h.goodsKills,h.gold,h.lumber],[99,0,1090,1])
 s.event=null
 assert.deepEqual(grant(h,enemy({owner:10})),{counted:true,raid:true})
 assert.deepEqual([h.kills,h.goodsKills,h.gold,h.raids],[100,100,2180,1])
 s.completed.push(1)
 assert.deepEqual(grant(h,enemy({owner:10})),{counted:true,raid:false})
 assert.deepEqual([h.kills,h.raids,h.gold],[101,1,2270])
 grant(h,enemy({owner:8}))
 assert.deepEqual([h.kills,h.raids,h.gold],[101,1,2270])
}
{
 let i=0
 const {heroes:[h],grant}=match(1,()=>i++%2?.999:0)
 grant(h,enemy({kind:'Hpal',gold:100}))
 assert.equal(h.gold,1000)
 grant(h,enemy({kind:'Obla',gold:100}))
 assert.equal(h.gold,1046)
 grant(h,enemy({kind:'N001',gold:10000}))
 assert.deepEqual([h.gold,h.lumber,i],[16096,15050,208])
 grant(h,enemy({kind:'N001',master:1,gold:0}))
 assert.deepEqual([h.gold,h.lumber,i],[16096,15050,208])
}
{
 const {heroes:[h],grant}=match()
 for(let i=0;i<39;i++)grant(tower,enemy())
 assert.deepEqual([h.level,h.xp,h.pendingXp,h.next],[1,195,0,200])
 assert.deepEqual([h.kills,h.score,h.gold],[0,0,1000])
 const building={id:'tower1',structure:true}
 grant(building,enemy())
 assert.deepEqual([h.level,h.xp,h.gold,h.kills],[2,0,1000,0])
 assert.equal(building.kills,undefined)
}
{
 const archived=structuredClone(map)
 delete archived.combat.experience.award
 const {heroes:[h],grant}=match(1,undefined,archived)
 for(let i=0;i<39;i++)grant(tower,enemy())
 assert.deepEqual([h.level,h.xp,h.pendingXp],[2,4,.75])
}
{
 const {heroes:[h],grant}=match(1,undefined,{...map,rewards:undefined,combat:undefined,encounters:undefined})
 grant(h,enemy({owner:42,kind:'Obla',boss:true,gold:7}))
 assert.deepEqual([h.kills,h.score,h.gold,h.xp],[1,500,1007,2])
}
{
 const cfg=structuredClone(map)
 cfg.director.start=['raid']
 cfg.director.tasks.raid.after=.05
 const players=['Hpal','Udre'].map(kind=>({kind,id:kind,name:kind}))
 const game=createCampaign(cfg,read('roster'),goods,players,'normal')
 game.step(.05)
 const state=game.state,[near,owner]=state.heroes
 const foe=state.enemies.find(e=>e.kind===cfg.director.tasks.raid.rows[0].unit)
 state.enemies=[foe]
 near.attack=owner.attack=10
 near.x=foe.x;near.y=foe.y;owner.x=foe.x+2000;owner.y=foe.y
 state.summons.push({id:9000,owner:owner.id,room:0,x:foe.x,y:foe.y,damage:10000,
  attack:0,until:20,range:440,interval:1,stationary:true,splash:0,targets:1,slow:0})
 game.step(.05)
 assert.deepEqual([near.gold,near.kills,near.raids],[1000,0,0])
 assert.deepEqual([owner.gold,owner.kills,owner.raids],[1500,1,1])
 assert(near.xp>0&&owner.xp===0)
}
console.log('rewards · personal bounties, summons, defenders, shared XP, trials, milestones, raid timing and legacy maps OK')

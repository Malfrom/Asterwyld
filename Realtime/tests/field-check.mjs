// Numeric checkpoints from a solo session. Keep the unupgraded object separate.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createChampions} from '../web/champions.mjs'
import {createCampaign} from '../web/campaign.mjs'
import {createCombat} from '../web/combat.mjs'
import {pack,unpack} from '../web/siege-wire.mjs'

const [map,r,g]=['campaign','roster','goods'].map(k=>JSON.parse(readFileSync(
 new URL('../../../Asterwyld-Map-StarfallBastion/map/'+k+'.json',import.meta.url))))
const players=[{kind:'Hpal',name:'A',id:'a'}]
const {state:s}=createCampaign(map,r,g,players,'normal')
const h=s.heroes[0], kit=createChampions(r)
const stats=a=>[a.maxHp,a.maxMana,a.str,a.agi,a.int,Math.round(a.armor),a.damageMin,a.damageMax,a.damage]
const sample=level=>kit.init({kind:'Hpal',id:'a',level,x:0,y:0,bonuses:{str:75,agi:75,int:75}})
assert.deepEqual(stats(h),[2425,5950,95,95,95,29,244,254,249])
assert.equal(h.gold,1000)
assert.deepEqual(h.bag.map(x=>x?.charges??0),[15,5,20,0,0,0])
const preview=kit.init({kind:'Hpal',id:'a',level:1,x:0,y:0})
assert.deepEqual([preview.hp,preview.mana,preview.damageMin,preview.damageMax],[550,5200,132,142])
assert.deepEqual(stats(sample(2)),[2550,6000,100,100,100,30,252,262,257])
const a=sample(1),e={x:1,y:0,hp:5000},hits=[],rolls=[0,0,.999,.999,.999,0]
const ctx={heroes:[a],enemies:[e],time:0,random:()=>rolls.shift(),hit:(_,target,n)=>hits.push(n)}
for(let i=0;i<3;i++)assert(kit.attack(a,ctx,e))
assert.deepEqual(hits,[244,254,249])
assert.equal(rolls.length,0)
const legacy=structuredClone(r)
delete legacy.rules.rollWeaponDice
const fixed=createChampions(legacy),b=fixed.init({kind:'Hpal',level:1,bonuses:{str:75}})
assert.equal(b.damage,250)
assert.equal(b.damageMin,undefined)
legacy.rules.rollWeaponDice=true
legacy.heroes.Hpal.dice=1e9
assert.throws(()=>createChampions(legacy),TypeError)
const core=s.core, combat=createCombat(map.combat,20)
assert.equal(map.types[core.kind].armor,1000)
assert.deepEqual([core.hp,core.armor,core.mana],[125000,10000,100000])
assert(Math.abs(6010*combat.multiplier(core,core,'attack')-7)<1e-8)
const old=structuredClone(map)
delete old.fixed[old.core].armorLevels
assert.equal(createCampaign(old,r,g,players,'normal').state.core.armor,1000)
const frame=JSON.parse(JSON.stringify(pack(s)))
const remote=unpack(frame,players,map,r,g)
assert.deepEqual([remote.heroes[0].damageMin,remote.heroes[0].damageMax],[244,254])
frame.heroes[0].damageMin=255
assert.equal(unpack(frame,players,map,r,g),null)
delete frame.heroes[0].damageMin
delete frame.heroes[0].damageMax
assert(unpack(frame,players,map,r,g))
const wave=map.director.tasks.raid.rows[0],unit=map.types[wave.unit],dice=map.combat.types[wave.unit]
assert.deepEqual([unit.hp,unit.mana,unit.armor,unit.damage+dice.dice,unit.damage+dice.dice*dice.sides],[5000,300,10,451,454])
assert.deepEqual([map.types.earc.gold,map.types.esen.gold],[90,120])
// Run a real raid order and resolve the first hit against the hero. The
// panel rounds armor, but mitigation uses the full 29.25 value.
for(const [roll,raw] of [[0,451],[.99999,454]]){
 const cfg=structuredClone(map)
 cfg.director.start=['raid']
 cfg.director.tasks.raid.after=.05
 const game=createCampaign(cfg,r,g,players,'normal',{random:()=>roll})
 game.step(.05)
 const state=game.state,hero=state.heroes[0],raider=state.enemies.find(v=>v.kind===wave.unit)
 state.enemies=[raider]
 for(const tower of state.towers)tower.hp=0
 Object.assign(raider,{attack:0,x:hero.x-200,y:hero.y})
 const before=hero.hp
 game.step(.05)
 assert.equal(hero.armor,29.25)
 const arrow=state.projectiles.find(p=>p.key==='enemy')
 assert.equal(arrow.distance,200)
 for(let i=0;i<4;i++)game.step(.05)
 assert.equal(hero.hp,before)
 assert.equal(arrow.progress,.9)
 game.step(.05)
 // Regeneration follows the impact in this same simulation tick.
 assert(Math.abs(before-hero.hp+hero.regen*.05-raw*.5/(1+.06*29.25))<1e-8)
}
{
 const cfg=structuredClone(map)
 cfg.director.start=['raid']
 cfg.director.tasks.raid.after=.05
 const game=createCampaign(cfg,r,g,[{...players[0],kind:'Emoo'}],'normal')
 const state=game.state,hero=state.heroes[0]
 for(const tower of state.towers)tower.hp=0
 game.step(.05)
 const enemy=state.enemies.find(v=>v.kind===wave.unit)
 state.enemies=[enemy]
 Object.assign(enemy,{x:hero.x+270,y:hero.y,stun:5,regen:0})
 hero.attack=0
 game.step(.05)
 const hp=enemy.hp
 assert.equal(state.projectiles.length,1)
 assert.equal(state.projectiles[0].distance,270)
 for(let i=0;i<5;i++)game.step(.05)
 assert.equal(enemy.hp,hp)
 game.step(.05)
 assert(enemy.hp<hp)
}
console.log('OK · solo checkpoints · hero, damage, gear, upgrades, wire, raid and bounties')

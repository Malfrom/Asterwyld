import assert from 'node:assert/strict'
import {readFileSync as read} from 'node:fs'
import {createCampaign} from '../web/campaign.mjs'
import {pack,unpack} from '../web/siege-wire.mjs'
const [map,r,g]=['campaign','roster','goods'].map(v=>JSON.parse(read(new URL('../../../Asterwyld-Map-StarfallBastion/map/'+v+'.json',import.meta.url))))
const team=r.selectable.slice(0,8).map((kind,i)=>({kind,name:kind,id:String(i)}))
for(const h of team){
 const game=createCampaign(map,r,g,team)
 assert(!game.command(h.id,{type:'music',index:2}))
 assert(game.command(h.id,{type:'music',index:0}))
 assert(!game.command(h.id,{type:'music',index:1}))
 const packet=pack(game.state)
 assert.equal(unpack(packet,team,map,r,g).musicCue.index,0)
 packet.musicCue.index=-1
 assert.equal(unpack(packet,team,map,r,g),null)
 for(let i=0;i<201;i++)game.step(.05)
 assert.equal(pack(game.state).musicCue,undefined)
 assert(game.command(h.id,{type:'music',index:1}))
}
for(const mode of ['normal','extreme1']){
 const config=structuredClone(map)
 config.director.start=[]
 const game=createCampaign(config,r,g,team.slice(0,1),mode),s=game.state
 const until=t=>{while(s.time<t&&s.phase==='fight')game.step(.05)}
 const attack=()=>s.enemies.push({id:9000,kind:'test',ambient:[],x:s.core.x,y:s.core.y,hp:1e6,maxHp:1e6,room:0,damage:100,attack:0,interval:3,range:300,regen:0,armor:0})
 s.heroes[0].benched=true
 // This fixture starts after the defense line has fallen.
 for(const t of s.towers)t.hp=0
 s.core.hp=s.core.maxHp*.30
 s.enemies=[]
 attack()
 game.step(.05)
 assert.equal(s.defense,mode==='normal')
 if(mode!=='normal')continue
 const d=s.summons.find(a=>a.defender)
 assert.deepEqual([d.str,d.agi,d.int,d.level],[5000,5000,5000,30])
 assert.equal(d.lives.count,5)
 assert(!s.core.shield)
 until(5.2)
 assert(s.core.shield>0)
 const hp=s.enemies[0].hp
 until(9.9)
 assert.equal(s.enemies[0].hp,hp)
 until(12)
 assert(s.enemies[0]?.hp<hp||!s.enemies.length)
 assert.equal(s.heroes[0].kills,0)
 assert.deepEqual([d.spellImmune,d.damage,d.armor,d.maxHp],[true,57507,5855,300000])
 s.enemies=[]
 for(const [i,n] of map.rescue.route.entries()){
  until(17.2+i*7)
  assert.equal(d.destination,n)
 }
 until(52.3)
 assert(!s.summons.includes(d))
 assert(!s.core.shield)
 attack();game.step(.05)
 assert(!s.summons.some(a=>a.defender))
}
{
 const config=structuredClone(map)
 config.director.start=[]
 const game=createCampaign(config,r,g,team.slice(0,1)),s=game.state
 const until=t=>{while(s.time+1e-8<t)game.step(.05)}
 const [h]=s.heroes
 const [x,y]=map.regions[config.rescue.spawn]
 s.enemies=[{id:9123,kind:'test',ambient:[],onHit:[],casts:[],x:s.core.x,y:s.core.y,
  hp:1e6,maxHp:1e6,room:0,damage:10000,attack:0,interval:1,range:300,regen:0,armor:0,move:300}]
 h.benched=true;s.core.hp=s.core.maxHp*.30
 for(const t of s.towers)t.hp=0
 game.step(.05)
 const d=s.summons.find(a=>a.defender),foe=s.enemies[0]
 Object.assign(foe,{x:x+40,y,attack:0,damage:1000000})
 // Regeneration is self-only despite its nonzero area.
 const ally={id:1234,x,y,room:0,hp:3,maxHp:1234,until:60}
 s.summons.push(ally)
 until(10.3)
 assert.equal(d.focus,foe.id)
 assert(d.hp<d.maxHp)
 assert.equal(ally.hp,3)
 s.enemies=[]
 until(11.25)
 assert.equal(d.hp,d.maxHp)
 assert.equal(ally.hp,3)
 d.hp=0;until(11.4)
 assert(d.reviveAt>s.time)
 until(19.2);assert.equal(d.hp,0)
 until(19.5);assert.equal(d.hp,d.maxHp)
 assert.equal(d.lives.count,4)
 assert(!d.spellImmune)
 assert.equal(d.destination,map.rescue.route[0])
}
{
 const config=structuredClone(map)
 config.director.start=[]
 const game=createCampaign(config,r,g,team.slice(0,2)),s=game.state
 const [h,ally]=s.heroes
 s.enemies=[]
 Object.assign(h,{x:s.core.x,y:s.core.y})
 const unit={x:h.x,y:h.y,hp:100,maxHp:100,armor:0,id:99,room:0,until:20,owner:h.id}
 s.summons.push(unit)
 const cmd=target=>game.command(h.id,{type:'allyAttack',target})
 assert(!cmd(99));assert.equal(unit.hp,100)
 unit.hp=40;assert(cmd(99));assert(!s.summons.includes(unit))
 h.attack=0
 s.summons.push({...unit,id:'@guard',hp:100,defender:true,kind:'Hmbr'})
 const hp=h.hp
 assert(cmd('@guard'));assert.equal(h.hp,hp)
 assert(cmd('core'));assert.equal(s.core.hp,s.core.maxHp)
 assert(!game.command(h.id,{type:'auto'}));assert(game.command(ally.id,{type:'auto'}))
 const packet=pack(s)
 assert.equal(unpack(packet,team.slice(0,2),config,r,g).heroes[0].penalty,60)
 packet.heroes[0].penalty=61;assert.equal(unpack(packet,team.slice(0,2),config,r,g),null)
 for(let i=0;i<1201;i++)game.step(.05)
 assert(game.command(h.id,{type:'auto'}))
}
console.log('OK · rescue, patrol, alliance rules, penalty, eight music requests and wire checks')

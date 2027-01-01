import assert from 'node:assert/strict'
import {createEngine} from '../web/engine.mjs'

// A synthetic training arena. No assets, files or names from a particular map are required.
const hero = {hp:100,damage:12,interval:1,move:100,range:140,cd:5,reach:160,targets:2,
  attackType:'cleave',spell:'nova',multiplier:2,heal:0,color:'#abc123'}
const scenario = {
  api:1, heroes:{knight:hero,ranger:hero,mage:hero},
  shop:{power:{cost:10,bonus:.2},speed:{cost:20,bonus:.3},repair:{cost:5,amount:50}},
  monsters:{wraith:{hp:10,move:10,damage:1,interval:1,gold:7,xp:25}},
  core:{x:640,y:360,hp:500}, home:[[730,360],[730,390],[300,360],[640,200]],
  lanes:[[[800,360],[640,360]]],
  waves:Array.from({length:2},()=>({count:1,interval:1,health:1,damage:1,paths:[0],pattern:['wraith'],cadence:[1]})),
  rules:{gold:0,prepare:5,rest:5,bonus:3,respawn:4,extraCount:0,extraBoss:0,extraHealth:0,levelDamage:.5,levelHealth:.1}
}
const players=['a','b','c','d'].map(id=>({id,kind:'knight',name:id}))
function session(progression, patch={}) {
  const map=structuredClone(scenario)
  if (progression!==undefined) map.rules.progression=progression
  Object.assign(map.monsters.wraith,patch)
  const api=createEngine(map)
  const state=api.createGame(players)
  return {api,state}
}
function wave({api,state}) {
  assert.ok(api.input(state,'a',{type:'next'}))
  api.step(state,1/30)
  assert.equal(state.enemies.length,0)
}
const xp={thresholds:[10,20,40],gold:'killer',experience:'nearby',radius:100}
{
  const game=session(xp)
  wave(game)
  const heroes=game.state.heroes
  assert.deepEqual(heroes.map(h=>h.gold),[10,3,3,3])
  assert.deepEqual(heroes.map(h=>h.level),[3,3,1,1])
  assert.deepEqual(heroes.map(h=>h.xp),[25,25,0,0])
  assert.equal(heroes[0].maxHp,120)
  assert.equal(heroes[0].damage,24)
  const replay={api:game.api,state:JSON.parse(JSON.stringify(game.state))}
  wave(game)
  wave(replay)
  assert.deepEqual(game.state,replay.state)
  assert.equal(game.state.phase,'won')
  assert.equal(heroes[0].xp,40)
  assert.equal(heroes[0].level,4)
  assert.equal(heroes[2].xp,0)
}
{
  const game=session()
  wave(game)
  for(const h of game.state.heroes) {
    assert.equal(h.gold,10)
    assert.equal(h.level,2)
    assert.equal(Object.hasOwn(h,'xp'),false)
  }
}
{
  const game=session({gold:'nearby',radius:30})
  wave(game)
  assert.deepEqual(game.state.heroes.map(h=>h.gold),[10,3,3,3])
  assert.equal(game.state.heroes[0].level,2)
}
{
  const game=session({thresholds:[5,10],experience:'killer',waveXp:5},{xp:5})
  wave(game)
  assert.deepEqual(game.state.heroes.map(h=>h.xp),[10,5,5,5])
  assert.deepEqual(game.state.heroes.map(h=>h.level),[3,2,2,2])
}
{
  const game=session({thresholds:[5],experience:'team'},{xp:5})
  game.state.wave=2
  const down=game.state.heroes[2]
  down.hp=0; down.respawn=3
  game.state.heroes[0].hp=70
  wave(game)
  assert.equal(down.hp,0)
  assert.equal(down.level,2)
  assert.equal(game.state.heroes[0].hp,80)
}
for (const bad of [null, [], {thresholds:[]}, {thresholds:[10,10]}, {thresholds:[-1]}, {gold:'all'},
  {gold:'nearby'}, {thresholds:[3],waveXp:-1}, {waveXp:1}, {experience:'team'}, {thresholds:[1],level:2}])
  assert.throws(()=>session(bad),TypeError)
assert.throws(()=>session(xp,{xp:-1}),TypeError)
console.log('OK · independent kill rewards, XP thresholds, wave bonus, cap, respawn, replay and legacy behaviour')

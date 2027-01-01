import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createCombat,rollDice} from '../web/combat.mjs'
const map=JSON.parse(readFileSync(new URL('../../../Asterwyld-Map-StarfallBastion/map/campaign.json',import.meta.url)))
const c=createCombat(map.combat,20)
const weapon=(kind,attrs={})=>{
 const u={kind,...attrs}
 c.arm(u,map.types[kind],attrs,1.5)
 return u
}
const low=()=>0,high=()=>.99999
assert.equal(rollDice(100,100,high),10000)
assert.throws(()=>rollDice(101,6))
assert.throws(()=>rollDice(2,0))
for(const [kind,min,max] of [['uktn',451,454],['ugho',27,29],['unec',5001,5002],['ndt2',100020,100400],['uzg1',0,0],['hcas',0,0]]){
 const u=weapon(kind)
 assert.equal(c.strike(u,low),min,kind)
 assert.equal(c.strike(u,high),max,kind)
 assert.equal(u.damage,(min+max)/2)
}
const e=weapon('uktn')
e.damage+=100
assert.equal(c.strike(e,low),551)
const elite=weapon('Othr',{str:10,int:75,extraDamage:15})
assert.equal(c.strike(elite,low),114)
const copy=weapon('uktn',{damage:44})
assert.equal(c.strike(copy,high),44)
const mixed=[0,.999]
assert.equal(c.strike(weapon('ugho'),()=>mixed.shift()),28)
assert.equal(mixed.length,0)
const old=createCombat({...map.combat,nativeWeapons:false},20)
assert.equal(old.strike({damage:16},high),16)
console.log('OK · independent damage rolls, primary stats, passive bonuses, unarmed structures, legacy and overrides')

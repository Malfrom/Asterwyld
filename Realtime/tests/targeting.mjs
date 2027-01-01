import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {canAttack,chooseTarget,preferTarget,targetable} from '../web/targeting.mjs'

const map=JSON.parse(readFileSync(new URL('../../../Asterwyld-Map-StarfallBastion/map/campaign.json',import.meta.url)))
const types=map.combat.types
const unit=(kind,x,extra={})=>({kind,x,y:0,hp:100,...extra})
const guard=unit('hgtw',0),cannon=unit('hctw',0),keep=unit('hcas',5)
const knight=unit('Hpal',100),ghoul=unit('ugho',60),flying=unit('ufro',200)
for(const [id,p] of Object.entries(types)){
 assert.equal(p.threat,1,id)
 assert.equal(p.targets.length===0,!!p.unarmed,id)
 assert(Array.isArray(p.targetAs),id)
}
for(const kind of ['n00R','n00S','n00T','n00U','n00V']){
 const assassin=unit(kind,10)
 assert.deepEqual(types[kind].targets,['hero'])
 assert.equal(chooseTarget(map,assassin,[guard,keep,cannon,ghoul]),null)
 assert.equal(chooseTarget(map,assassin,[guard,keep,knight]),knight)
 assert.equal(chooseTarget(map,guard,[assassin,ghoul]),ghoul)
 assert.equal(chooseTarget(map,guard,[assassin]),assassin)
}
assert(!canAttack(map,keep,ghoul))
assert(!canAttack(map,cannon,keep))
assert(canAttack(map,cannon,flying))
assert(!canAttack(map,unit('Uear',1),flying))
assert(canAttack(map,unit('Orex',1),flying)) // Second weapon is enabled.
assert(!canAttack(map,unit('E001',1),guard)) // Second weapon is disabled.
assert(!canAttack(map,guard,unit('u00J',1)))
assert(canAttack(map,guard,unit('o003',1)))
assert(canAttack(map,guard,keep))
assert(canAttack({},guard,ghoul))

const near=unit('ugho',10),other=unit('ugho',-10)
assert.equal(chooseTarget(map,guard,[keep,near,flying]),near)
assert.equal(chooseTarget(map,guard,[flying,near,keep]),near)
assert.equal(chooseTarget(map,guard,[near,other]),near)
assert.equal(chooseTarget(map,guard,[other,near]),other)
assert.equal(chooseTarget(map,guard,[near,flying],{lock:flying}),flying)
assert.equal(chooseTarget(map,guard,[near,flying],{lock:flying,valid:u=>u.x<=100}),near)
assert.equal(chooseTarget(map,guard,[near],{lock:flying}),near)
assert.equal(chooseTarget(map,guard,[keep]),keep)
assert.equal(chooseTarget(map,ghoul,[keep,knight,guard]),knight)
assert(preferTarget(map,ghoul,guard,knight,0,guard))
assert(!preferTarget(map,ghoul,knight,guard,0,guard))
assert.equal(chooseTarget(map,ghoul,[knight,keep,guard],{lock:guard}),guard)

for(const attrs of [{damage:0},{stun:1},{disarmedUntil:5},{pausedUntil:5}]){
 const disabled={...near,...attrs}
 assert.equal(chooseTarget(map,guard,[disabled,flying],{time:4}),flying)
 assert.equal(chooseTarget(map,guard,[disabled],{time:4}),disabled)
}
assert.equal(chooseTarget(map,guard,[{...near,disarmedUntil:5},flying],{time:5}).x,near.x)
for(const attrs of [{hp:0},{dead:true},{departed:true},{benched:true},{room:1},{aura:true},
 {immortal:true},{invulnerable:1},{wait:5},{ward:5},{hidden:true},{invisible:1},
 {concealed:true},{expires:4},{until:4}]){
 const invalid={...near,...attrs}
 assert.equal(chooseTarget(map,guard,[invalid,flying],{lock:invalid,time:4}),flying)
}
assert(targetable(guard,{...near,invisible:1,revealedUntil:5},4))
assert(!targetable(guard,{...near,invisible:1,revealedUntil:5},5))
console.log('Target acquisition passed for weapon masks, retaliation, locks and invalid targets')

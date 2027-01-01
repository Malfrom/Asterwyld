import assert from 'node:assert/strict'
import {createProjectiles} from '../web/projectiles.mjs'

const s={}
const queue=createProjectiles(s)
const from={x:0,y:0}
const to={x:300,y:400,hp:1}
const hits=[]
const shot={key:'missile',from,to,speed:1000,arc:.15,homing:true,
 impact:(x,y)=>hits.push([x,y])}

// A 125 ms windup on a 50 ms tick leaves 25 ms for the first movement.
queue.launch(shot,.025)
queue.launch({...shot,key:'shell',homing:false},.025)
assert.deepEqual(structuredClone(s.projectiles),['missile','shell'].map((key,i)=>({
 id:i+1,key,x:15,y:20,tx:300,ty:400,arc:.15,distance:500,progress:.05
})))
from.x=100
to.x=15
to.y=220
queue.step(.175)
assert.equal(s.projectiles[0].x,15)
assert.equal(s.projectiles[0].y,195)
assert.equal(s.projectiles[1].x,120)
assert.equal(s.projectiles[1].y,160)
assert.deepEqual(hits,[])
queue.step(.025)
assert.deepEqual(hits,[[15,220]])
assert.equal(s.projectiles.length,1)
to.hp=0
queue.step(.275)
assert.deepEqual(hits,[[15,220],[300,400]])
assert.equal(s.projectiles.length,0)

// Both arrivals must resolve, and a shot triggered by the first impact
// must not inherit the tick that caused that impact.
to.hp=1
const next={...shot,from:{x:15,y:120}}
queue.launch({...next,impact(){queue.launch(next)}})
queue.launch(next)
queue.step(.1)
assert.equal(hits.length,3)
assert.equal(s.projectiles.length,1)
assert.equal(s.projectiles[0].progress,0)
queue.step(.1)
assert.equal(hits.length,4)
assert.equal(s.projectiles.length,0)

queue.launch(next,.11)
assert.equal(hits.length,5)
assert.equal(s.projectiles.length,0)
queue.launch(next)
to.hp=0
queue.step(.1)
assert.equal(hits.length,5)
assert.equal(s.projectiles.length,0)
console.log('Projectile timing, tracking, snapshots and simultaneous arrivals passed')

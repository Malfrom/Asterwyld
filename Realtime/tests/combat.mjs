import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createCombat} from '../web/combat.mjs'
import {createChampions} from '../web/champions.mjs'
import {createCampaign} from '../web/campaign.mjs'
import {pack,unpack} from '../web/siege-wire.mjs'

const read=k=>JSON.parse(readFileSync(new URL('../../../Asterwyld-Map-StarfallBastion/map/'+k+'.json',import.meta.url)))
const [m,r,g]=['campaign','roster','goods'].map(read)
const c=createCombat(m.combat,20)
assert.deepEqual([1,2,3,4,5].map(c.cost),[200,200,300,400,500])
const h={kind:'Hpal',armor:10,x:0,y:0,hp:1,level:1}
const wall={kind:'hcas',armor:1000}
const u={kind:'ugho',x:1200,y:0,level:1}
assert.equal(c.multiplier(h,wall,'attack'),.5/61)
assert.equal(c.multiplier(u,wall,'attack'),1.5/61)
assert.equal(c.multiplier(u,h,'spell'),.7)
assert.equal(c.multiplier(u,{...h,spellImmune:true},'spell'),0)
assert.equal(c.multiplier(u,h,'attack'),.5/1.6)
assert.equal(c.multiplier(h,h,'attack',-2),2-.94**2)
assert.equal(Object.values(c.damage).flatMap(Object.values).length,56)
const other={...h,x:-1}
assert.deepEqual(c.grant(u,[h,other]),[[h,5]])
assert.deepEqual(c.grant({...u,x:1300},[h,other]),[[h,2],[other,2]])
assert.deepEqual(c.grant({...u,level:3,master:1},[h]),[[h,6]])
assert.deepEqual(c.grant({...u,kind:'Hmbr',level:6},[h]),[[h,84]])
assert.deepEqual(c.grant({...u,kind:'uzg1',structure:true},[h]),[])
assert.deepEqual(c.grant({...u,kind:'ndt2',structure:true},[h]),[[h,5]])
const noTowers=createCombat({...m.combat,experience:{...m.combat.experience,buildingKills:false}},20)
assert.deepEqual(noTowers.grant(u,[h],{structure:true}),[])
assert.deepEqual(noTowers.grant(u,[h],h),[[h,5]])
const guard={postOrigin:{x:0,y:0},x:601,y:0}
assert(!c.returnToPost(guard,1))
guard.lastHit=4
assert(!c.returnToPost(guard,6))
assert(c.returnToPost(guard,9))
guard.x=500;assert(c.returnToPost(guard,10))
guard.x=0;assert(!c.returnToPost(guard,11))
guard.x=1001;assert(c.returnToPost(guard,12))

const kit=createChampions(r)
const caster=kit.init({id:'h',kind:'Harf',level:20,x:0,y:0})
const target={x:1,y:0,hp:1e6,stun:0}
let chance=.99
const ctx={random:()=>chance,heroes:[caster],enemies:[target],time:0,hit(){}}
assert(kit.learn(caster,caster.skills.findIndex(a=>a.id==='A011')))
kit.attack(caster,ctx,target)
assert.equal(target.stun,0)
chance=.01;kit.attack(caster,ctx,target)
assert.equal(target.stun,1)

const players=r.selectable.slice(0,8).map((kind,i)=>({kind,name:kind,id:String(i)}))
const game=createCampaign(m,r,g,players,'normal',{draft:true})
const cmd=(id,type,extra={})=>game.command(String(id),{type,...extra})
const s=game.state
assert(!cmd(7,'training'))
assert(!cmd(7,'practice',{training:true}))
assert(cmd(0,'training'))
assert(!cmd(0,'training'))
for(let i=0;i<7;i++){
 assert(cmd(i,'practice'))
 const a=s.heroes[i]
 assert.equal(a.kind,'Udea')
 assert.equal(a.gold,1e9)
 assert.equal(a.level,1)
 assert.deepEqual([a.x,a.y],[100,-8700])
 assert(a.bag.every(v=>!v))
 assert.equal(a.skills[0].id,'A04F')
 assert.deepEqual([a.str,a.agi,a.int],[23,12,17])
 assert(s.draft.waiting)
}
assert(cmd(7,'draft',{action:'select',kind:'Hpal'}))
assert(cmd(7,'draft',{action:'select',kind:'Hpal',elapsedMs:150}))
assert(!s.draft.waiting)
const original=s.heroes[7]
assert(cmd(7,'practice'))
assert.equal(s.heroes[7],original)
assert.equal(original.gold,1e9)
assert(!cmd(7,'practice'))
assert(cmd(0,'learn',{slot:0}))
const trainee=s.heroes[0],victim={hp:1e8,x:105,y:-8700}
let hit=0
kit.stats(trainee)
kit.attack(trainee,{...ctx,heroes:[trainee],enemies:[victim],hit:(a,e,n)=>hit=n},victim)
// At .01 both dice roll one and the critical hit doubles the minimum.
assert.equal(hit,trainee.damageMin*2)
assert(cmd(0,'buy',{shop:'ngme',item:'pghe'}))
assert(trainee.gold<1e9&&cmd(0,'practice'))
assert.equal(trainee.gold,1e9)
game.step(.05)
const frame=JSON.parse(JSON.stringify(pack(s)))
assert(unpack(frame,players,m,r,g))
delete frame.draft.training
assert.equal(unpack(frame,players,m,r,g),null)
for(const p of frame.draft.picks)p.kind='Hpal'
assert.equal(unpack(frame,players,m,r,g),null)
const regular=createCampaign(m,r,g,players,'normal',{draft:true})
assert(regular.command('0',{type:'draft',action:'quick'}))
assert(!regular.command('0',{type:'training'}))
assert(!regular.command('0',{type:'practice'}))
assert(!regular.command('1',{type:'practice'}))
assert(!regular.command('0',{type:'draft',action:'select',kind:'Udea'}))
// Returning from the market after the keep has opened must use an active
// portal. A direct route otherwise terminates at the foot of the wall.
const runner=regular.state.heroes[0]
regular.state.completed.push(1)
regular.state.open.push(13,14,10)
Object.assign(runner,{x:272,y:-3728})
assert(regular.command('0',{type:'go',x:0,y:4096}))
const gate=runner.path.at(-1)
assert(Math.abs(gate.x-2048)<=96&&Math.abs(gate.y+4032)<=96)

// A fixture drives the ordinary director through the siege and global unpause.
const copy=structuredClone(m)
copy.director.start=['final']
copy.director.tasks.final.after=0
copy.director.tasks.final.actions.unshift({op:'emit',type:'finalWarning',data:{after:62}})
const lock=createCampaign(copy,r,g,players.slice(0,1))
const state=lock.state
assert.equal(state.lockAt,2)
state.heroes[0].penalty=60
for(let i=0;i<1201;i++)lock.step(.05)
assert(!lock.command('0',{type:'auto'}))
for(let i=0;i<622;i++)lock.step(.05)
assert(lock.command('0',{type:'auto'}))
console.log('OK · typed damage, experience, pursuit, bash, siege penalties, eight-player practice and normal room isolation')

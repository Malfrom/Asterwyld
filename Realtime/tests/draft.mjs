import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createCampaign} from '../web/campaign.mjs'
import {pack,unpack} from '../web/siege-wire.mjs'
import {visibleRoster,canRepick} from '../web/draft.mjs'

const read=k=>JSON.parse(readFileSync(new URL('../../../Asterwyld-Map-StarfallBastion/map/'+k+'.json',import.meta.url)))
const [map,r,g]=['campaign','roster','goods'].map(read)
const pool=visibleRoster(r),cfg=r.draft
assert.equal(pool.length,24)
assert(!pool.includes(cfg.hidden))
const team=Array.from({length:8},(_,i)=>({id:'p'+i,kind:pool[0],name:'Странник '+i}))
{
 const players=team.map((p,i)=>({...p,kind:pool[i]}))
 const {state:s,command,step}=createCampaign(map,r,g,players,undefined,{draft:true})
 assert(!command('p1',{type:'draft',action:'quick'}))
 assert(command('p0',{type:'draft',action:'quick'}))
 assert(!command('p0',{type:'draft',action:'quick'}))
 assert.equal(s.draft.mode,'unique')
 assert(!s.draft.waiting)
 assert.deepEqual(s.heroes.map(h=>h.kind),pool.slice(0,8))
 assert(command('p2',{type:'buy',shop:'ngme',item:'pghe'}))
 assert(command('p2',{type:'go',x:-1400,y:-8000}))
 for(let i=0;i<820&&!s.wave;i++)step(.05)
 assert(s.wave>0)
 assert(s.heroes[2].x < -900)
 const repeated=session(8)
 assert(repeated.send(0,'quick'))
 assert.equal(repeated.s.draft.mode,'repeat')
 assert(!repeated.s.draft.waiting)
 const bad=createCampaign(map,r,g,[{...players[0],kind:cfg.hidden}],undefined,{draft:true})
 assert(!bad.command('p0',{type:'draft',action:'quick'}))
}
function session(count=1,random=()=>0,difficulty='normal'){
 const players=team.slice(0,count)
 const {state:s,command,step}=createCampaign(map,r,g,players,difficulty,{draft:true,random})
 const send=(i,action,params={})=>command(players[i].id,{type:'draft',action,...params})
 const select=(i,kind,elapsedMs)=>send(i,'select',{kind,elapsedMs})
 const pick=(i,kind)=>{assert(select(i,kind));assert(select(i,kind,135))}
 const mode=mode=>assert(send(0,'mode',{mode}))
 const roundTrip=()=>{
  const frame=JSON.parse(JSON.stringify(pack(s)))
  const decoded=unpack(frame,players,map,r,g)
  assert.deepEqual(decoded?.draft,s.draft)
  assert(Buffer.byteLength(JSON.stringify(frame))<65536)
  return frame
 }
 return {s,send,select,pick,mode,roundTrip,step,command}
}
{
 const {s,send,select,step,roundTrip,command}=session(2)
 assert(!send(1,'mode',{mode:'random'}))
 assert(!send(0,'mode',{mode:'fake'}))
 assert(!send(0,'random'))
 assert(!command('p0',{type:'auto'}))
 assert(!command('unknown',{type:'draft',action:'random'}))
 roundTrip()
 for(let n=0;n<150;n++)step(.1)
 assert.equal(s.draft.mode,'unique')
 assert.equal(s.time,0)
 assert(!send(0,'mode',{mode:'repeat'}))
 assert(!select(0,cfg.hidden))
 assert(!send(0,'down'))
 assert(select(0,pool[1]))
 step(.029);select(0,pool[1])
 assert.equal(s.draft.picks[0].kind,null)
 step(.1);select(0,pool[1])
 assert.equal(s.heroes[0].kind,pool[1])
 assert(!select(1,pool[1]))
 assert(select(1,pool[2]))
 assert(select(1,pool[2],331))
 assert.equal(s.draft.picks[1].kind,null)
 assert(select(1,pool[2],330))
 assert(!s.draft.waiting)
 step(.1);assert(s.time>0)
 assert(!command('p0',{type:'reserve',slot:3}))
 assert(!send(1,'random'))
 const frame=roundTrip()
 frame.draft.picks[1].kind=pool[1]
 assert.equal(unpack(frame,team.slice(0,2),map,r,g),null)
 frame.draft.picks[1].kind='bad'
 assert.equal(unpack(frame,team.slice(0,2),map,r,g),null)
}
{
 const {s,send,pick,roundTrip,step,command}=session(2)
 const h=()=>s.heroes[0]
 send(0,'mode',{mode:'repeat'})
 pick(0,pool[2]);pick(1,pool[2])
 assert(!s.draft.waiting)
 assert.equal(h().gold,1000)
 assert.equal(h().goodsState.permanent.str,75)
 h().hp=0;assert(!send(0,'repick'))
 h().hp=1
 const bag=h().bag
 h().bag=[];assert(!send(0,'repick'));h().bag=bag
 h().kills=61;h().lumber=29
 for(const a of s.heroes){
  const id=12000+a.index
  s.drops.push({id,item:'I00F',x:a.x,y:a.y})
  assert(command(a.id,{type:'take',id}))
  assert(command(a.id,{type:'use',slot:a.bag.findIndex(o=>o?.id==='I00F')}))
 }
 step(.05)
 assert.deepEqual(s.shops.map(p=>p.owner),['p0','p1'])
 s.summons.push({owner:'p0'},{owner:'p1'})
 assert(send(0,'repick'))
 assert.deepEqual(s.shops.map(p=>p.owner),['p1'])
 assert.equal(h().hp,0)
 assert.deepEqual(s.summons,[{owner:'p1'}])
 s.summons=[]
 step(.1)
 assert.equal(s.draft.picks[0].kind,null)
 pick(0,pool[7])
 assert.equal(h().kills,61)
 assert.equal(h().lumber,29)
 assert(send(0,'repick'))
 pick(0,pool[2])
 s.tier=2
 for(let i=0;i<42;i++)step(.1)
 assert(!s.draft.open)
 assert(!send(0,'repick'))
 roundTrip()
}
{
 const {s,mode,send,select}=session(2)
 mode('repeat')
 for(const i of [1,0]){
  assert(select(i,cfg.keyHero));assert(send(i,'down'))
  assert.equal(s.heroes[i].kind,cfg.hidden)
 }
 assert(!s.draft.waiting)
}
{
 const {s,send,select,mode,pick}=session(3)
 mode('unique')
 assert(send(0,'random'));assert.equal(s.heroes[0].gold,5000)
 select(1,cfg.keyHero);assert(send(1,'down'))
 assert.equal(s.heroes[1].kind,cfg.hidden)
 assert.equal(s.heroes[1].gold,0)
 assert.equal(s.heroes[0].gold,1000)
 select(2,cfg.keyHero);assert(!send(2,'down'))
 pick(2,pool[1])
 assert(!s.draft.waiting)
}
{
 const {s,mode,send,roundTrip}=session(8)
 mode('random')
 assert(!s.draft.waiting)
 assert.equal(new Set(s.heroes.map(h=>h.kind)).size,8)
 assert(s.heroes.every(h=>h.gold===5000))
 s.heroes[0].gold=4999
 assert(!send(0,'repick'))
 s.heroes[0].gold=7000
 assert(send(0,'repick'))
 assert.equal(s.heroes[0].gold,1000)
 assert.equal(s.draft.picks[0].flag,2)
 s.heroes[0].gold=7000
 assert(!canRepick(s,s.heroes[0],g,cfg))
 assert(!send(0,'repick'))
 roundTrip()
}
{
 const {s,mode,roundTrip}=session(8,()=>.9999)
 mode('random')
 assert(s.heroes.every(h=>h.kind===cfg.hidden))
 roundTrip()
}
{
 const {s,send,select,pick,mode,command,roundTrip}=session(8,()=>0,'extreme4')
 mode('double')
 assert(!send(0,'random'))
 for(let i=0;i<8;i++){
  pick(i,pool[i])
  assert(!select(i,pool[i]))
  assert(select(i,pool[i+8]))
  assert.equal(s.heroes[i].reserve.goodsState.permanent.str,25)
  assert(s.heroes[i].reserve.bag.every(v=>!v))
 }
 assert(!s.draft.waiting)
 assert(!send(1,'repick'))
 const bag=structuredClone(s.heroes[0].bag)
 assert(command('p0',{type:'switch'}))
 assert.equal(s.heroes[0].kind,pool[8])
 assert.deepEqual(s.heroes[0].bag,bag)
 assert.equal(s.heroes[0].gold,1000)
 assert(command('p0',{type:'switch'}))
 assert.equal(s.heroes[0].kind,pool[0])
 const h=s.heroes[0]
 for(const [idx,item] of ['tpow','I00C','tkno'].entries()){
  const id=12000+idx
  s.drops.push({id,item,x:h.x,y:h.y})
  assert(command(h.id,{type:'take',id}))
 }
 assert.equal(h.reserve.goodsState.permanent.str,25+10+100)
 assert.equal(h.level,2)
 assert.equal(h.reserve.level,2)
 roundTrip()
 h.room=15;h.saved={x:h.x,y:h.y,room:0};h.training=3
 s.event={kind:'trial',end:90}
 assert(command(h.id,{type:'switch'}))
 assert.equal(s.heroes[0].room,15)
 assert.equal(s.heroes[0].training,3)
 assert.equal(s.heroes[0].saved.room,0)
 assert.equal(s.heroes[0].reserve.saved,undefined)
}
{
 const legacy=structuredClone(r)
 delete legacy.draft
 const players=team.slice(0,1)
 for(const game of [createCampaign(map,legacy,g,players,undefined,{draft:true}),createCampaign(map,r,g,players)]){
  assert(!game.state.draft)
  assert(game.command('p0',{type:'reserve',slot:1}))
  game.step(.05);assert.equal(game.state.time,.05)
 }
}
console.log('OK · выбор героев, 4 режима, окно двойного нажатия, скрытый выбор, запасной, перевыбор и сеть')

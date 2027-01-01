import {createEngine} from './engine.mjs'
import {drawUnits} from './render.js'
import {$, icon, element, toast, tone} from './ui.js'

const map=await (await fetch('scenario.json')).json()
const {createGame,step,input,HEROES,SHOP}=createEngine(map)
const ctx=$('field').getContext('2d')
document.title=map.title+' · Asterwyld'
document.querySelector('#heroMenu h1').textContent=map.title
document.querySelector('#heroMenu p').textContent=map.objective
document.querySelector('#guide p').textContent=map.guide
document.querySelector('#boss span').textContent=map.monsters.boss.name
document.querySelector('.menuFoot span:last-child').textContent='Прототип '+map.version
const keys=new Set(), classes=['knight','ranger','mage'], items=['power','speed','repair']
let selection='knight', room=null, socket=null, me='solo', state=null, ended=false
let lastTime=0, carry=0, sent=0, lastPhase='', lastKills=0, lastCooldown=0
const leading=()=> !room || room.host===me
const playing=()=> state && !ended && $('overlay').hidden
const send=msg=>{ if(socket?.readyState===WebSocket.OPEN) socket.send(JSON.stringify(msg)) }
const waveText=element('span',''), goldText=element('span','')
$('wave').append(waveText)
$('wallet').append(goldText)

function select(kind) {
  selection=kind
  for (const id of ['cards','pick']) Array.from($(id).children).forEach((el,i)=>
    el.setAttribute('aria-pressed',String(classes[i]===kind)))
  $('skillInfo').textContent=HEROES[kind].description
}
for(const kind of classes) {
  const {name,skill}=HEROES[kind]
  const card=element('button','card '+kind,element('span','portrait'),element('span','selected',icon('check')),
    element('span','heroText',element('span','emblem',icon(kind)),name,element('small','',skill)))
  card.onclick=()=>select(kind)
  $('cards').append(card)
  const pick=element('button','',icon(kind),name)
  pick.onclick=()=>send({type:'pick',kind})
  $('pick').append(pick)
}
select(selection)
for(const [i,item] of items.entries()) {
  const {cost,name,description}=SHOP[item]
  const button=element('button','',element('b','',cost+' ◈'),(i+1)+' · '+name,element('small','',description))
  button.onclick=()=>act({type:'buy',item})
  $('offers').append(button)
}

function modal(id,title) {
  stopMoving()
  $('overlay').hidden=!id
  for(const name of ['guide','network','confirm']) $(name).hidden=name!==id
  $('modalTitle').textContent=title || ''
  $('home').inert=$('match').inert=document.querySelector('nav').inert=!!id
  if (id) $('close').focus()
}
function disconnect() {
  const old=socket
  socket=null
  old?.close()
  room=null
  me='solo'
  $('create').disabled=$('join').disabled=false
}
function closeModal() {
  if (!$('network').hidden && !room) disconnect()
  modal(null)
}
function menu() {
  state=null
  ended=false
  disconnect()
  modal(null)
  $('home').hidden=$('heroMenu').hidden=false
  $('lobby').hidden=$('match').hidden=$('pause').hidden=$('result').hidden=true
}
$('quit').onclick=$('leaveLobby').onclick=$('exitResult').onclick=menu
$('close').onclick=$('resume').onclick=$('understood').onclick=closeModal
$('help').onclick=()=>modal('guide','Как играть')
$('pause').onclick=()=>{
  $('pauseInfo').textContent=!room?'Бой приостановлен.':leading()?
    'Бой продолжается. Если вы выйдете, комната закроется для всех.':'Бой продолжается. После выхода вернуться в эту партию нельзя.'
  modal('confirm',room?'Меню отряда':'Пауза')
}
$('solo').onclick=()=>begin()
$('retry').onclick=()=>room?send({type:'start'}):begin()
$('team').onclick=()=>{
  $('netInfo').textContent='На одном ПК откройте этот адрес во второй вкладке. Для игры в одной сети ведущий запускает EXE с параметром --lan и передаёт друзьям адрес из окна сервера и код комнаты.'
  $('netError').textContent=''
  modal('network','С друзьями')
  $('name').select()
}
$('create').onclick=()=>connect('create')
$('join').onclick=()=>connect('join')
$('ticket').onkeydown=e=>{ if(e.key==='Enter') $('join').click() }
$('launch').onclick=()=>send({type:'start'})
$('code').onclick=async()=>{
  try { await navigator.clipboard.writeText(room.code); toast('Код скопирован') }
  catch {
    const range=document.createRange()
    range.selectNodeContents($('code'))
    getSelection().removeAllRanges()
    getSelection().addRange(range)
    toast('Нажмите Ctrl+C, чтобы скопировать код')
  }
}

function roster(msg) {
  room=msg
  if (!$('match').hidden) {
    if (leading() && state) state.heroes=state.heroes.filter(h=>room.players.some(p=>p.id===h.id))
    return
  }
  modal(null)
  $('heroMenu').hidden=true
  $('lobby').hidden=false
  $('code').textContent=room.code
  $('launch').disabled=!leading()
  $('launch').textContent=leading()?'Начать бой':'Ждём ведущего'
  $('members').replaceChildren()
  for (const p of room.players) {
    if (p.id===me) select(p.kind)
    $('members').append(element('div','member '+p.kind,element('div','face '+p.kind),
      element('strong','',p.name+(p.id===me?' · вы':'')),
      element('small','',HEROES[p.kind].name+(room.host===p.id?' · ведущий':''))))
  }
}
function connect(type) {
  const name=$('name').value.trim(),code=$('ticket').value.trim()
  if (!name || (type==='join' && code.length!==6)) {
    $('netError').textContent=!name?'Введите имя игрока':'В коде комнаты 6 символов'
    return
  }
  $('create').disabled=$('join').disabled=true
  $('netError').textContent='Подключение…'
  const ws=socket=new WebSocket('ws://'+location.host+'/ws')
  ws.onopen=()=>{ if (socket===ws) send({type,code,name,kind:selection}) }
  ws.onclose=()=>{
    if (socket!==ws) return
    if (room) {menu(); toast('Соединение с ведущим прервано')}
    else {disconnect(); $('netError').textContent='Сервер недоступен. Проверьте окно приложения.'}
  }
  ws.onmessage=e=>{
    if (socket!==ws) return
    const m=JSON.parse(e.data)
    switch(m.type) {
      case 'self': me=m.id; break
      case 'room': roster(m); break
      case 'closed': menu(); toast('Ведущий закрыл комнату'); break
      case 'error':
        if (room) toast(m.message)
        else {disconnect(); $('netError').textContent=m.message}
        break
      case 'start': begin(); break
      case 'input':
        if (state && leading() && m.input.type!=='next') input(state,m.id,m.input)
        break
      case 'state':
        if (!leading() && !$('match').hidden) { state=m.state; hud() }
        break
    }
  }
}

function begin() {
  modal(null)
  ended=false
  $('home').hidden=$('result').hidden=true
  $('match').hidden=$('pause').hidden=false
  $('next').hidden=!leading()
  $('retry').hidden=!leading()
  state=leading()?createGame(room?.players ?? [{id:me,kind:selection,name:'Странник'}]):null
  lastTime=performance.now()
  sent=carry=lastKills=lastCooldown=0
  lastPhase=''
  ctx.clearRect(0,0,1280,720)
  if (state) hud()
}
function act(cmd) {
  if (!playing()) return
  if (!leading()) {send({type:'input',input:cmd}); return}
  const ok=input(state,me,cmd)
  if (!ok && cmd.type==='skill') toast('Подойдите ближе к врагам')
  hud()
}
$('next').onclick=()=>act({type:'next'})
$('cast').onclick=()=>act({type:'skill'})
$('field').oncontextmenu=e=>e.preventDefault()
$('field').onpointerdown=e=>{
  if (e.button!==0 && e.button!==2) return
  keys.clear()
  const b=e.currentTarget.getBoundingClientRect()
  act({type:'go',x:(e.clientX-b.left)*1280/b.width,y:(e.clientY-b.top)*720/b.height})
}
const directionKeys=['KeyW','KeyS','KeyA','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight']
function walk() {
  const down=i=>Number(keys.has(directionKeys[i])||keys.has(directionKeys[i+4]))
  act({type:'dir',x:down(3)-down(2),y:down(1)-down(0)})
}
function stopMoving() {
  if (keys.size) {keys.clear(); walk()}
}
addEventListener('blur',stopMoving)
addEventListener('keyup',e=>{ if(keys.delete(e.code)) walk() })
addEventListener('keydown',e=>{
  if (e.code==='Escape' && !e.repeat) {
    if (!$('overlay').hidden) closeModal()
    else if (playing()) $('pause').click()
    return
  }
  if (!playing() || e.ctrlKey || e.metaKey || e.altKey) return
  if (directionKeys.includes(e.code)) {
    e.preventDefault()
    if (!keys.has(e.code)) {keys.add(e.code); walk()}
  } else if (['Space','KeyQ'].includes(e.code)) {
    e.preventDefault()
    if(!e.repeat) $('cast').click()
  } else if (!e.repeat && /^Digit[123]$/.test(e.code) && !$('store').hidden)
    $('offers').children[Number(e.code.at(-1))-1].click()
})

function meter(id,value,max) { $(id).style.width=(100*value/max)+'%' }
function hud() {
  const s=state,h=s.heroes.find(p=>p.id===me)
  if(!h || ended) return
  if (['won','lost'].includes(s.phase)) {
    ended=true
    modal(null)
    const win=s.phase==='won'
    $('outcome').textContent=win?'Бастион выстоял!':'Ядро разрушено'
    $('score').textContent='Волна '+s.wave+' из '+s.waves+' · Побеждено врагов — '+s.kills+
      (leading()?'':' · Ждём решения ведущего')
    $('result').hidden=false
    $('pause').hidden=true
    tone(win?784:110,.85,.1)
    return
  }
  const fight=s.phase==='fight',hero=HEROES[h.kind]
  if (lastPhase!==s.phase) {
    tone(fight?196:660,.48,.08)
    lastPhase=s.phase
  }
  if(s.kills!==lastKills) tone(275,.075,.025)
  if(h.cooldown>lastCooldown) tone(880,.3)
  lastCooldown=h.cooldown
  lastKills=s.kills
  waveText.textContent='Волна '+s.wave+' / '+s.waves
  $('incoming').textContent=fight?'Осталось врагов — '+(s.enemies.length+s.remaining):
    s.phase==='prep'?'Подготовка':'Передышка'
  $('core').textContent=s.core+' / '+s.maxCore
  meter('coreLife',s.core,s.maxCore)
  const boss=s.enemies.find(e=>e.kind==='boss')
  $('boss').hidden=!boss
  if (boss) meter('bossLife',boss.hp,boss.maxHp)
  $('avatar').className='face '+h.kind
  $('heroName').textContent=hero.name+' · ур. '+h.level
  meter('life',h.hp,h.maxHp)
  $('health').textContent=h.hp+' / '+h.maxHp+'  ·  Урон '+h.damage
  goldText.textContent=h.gold
  $('buff').hidden=h.respawn<=0
  $('buff').textContent='Возрождение через '+Math.ceil(h.respawn)+' с'
  $('ability').textContent=hero.skill
  $('cd').textContent=h.cooldown>0?Math.ceil(h.cooldown)+' с':'Пробел'
  $('cast').disabled=!fight || h.cooldown>0 || h.respawn>0
  $('store').hidden=fight
  $('hint').hidden=s.time>17 || s.wave>1
  if(!fight) {
    $('timeLeft').textContent='Улучшения · '+Math.ceil(s.timer)+' с'
    items.forEach((key,i)=>$('offers').children[i].disabled=h.gold<SHOP[key].cost ||
      (key==='repair' && s.core>=s.maxCore))
  }
}

// Only the owner advances time. A slow guest never blocks simulation.
setInterval(()=>{
  const now=performance.now(), elapsed=Math.min(1.5,(now-lastTime)/1000)
  lastTime=now
  if(!state || !leading() || ended || (!room && !$('overlay').hidden)) return
  carry+=elapsed
  while(carry>=1/30) {step(state,1/30);carry-=1/30}
  const final=state.phase==='won'||state.phase==='lost'
  if (room && (final || (now-sent>=50 && socket.bufferedAmount<131072))) {
    send({type:'state',state})
    sent=now
  }
  hud()
},1000/30)

function draw(time) {
  requestAnimationFrame(draw)
  if (!state || ended || (!room && !$('overlay').hidden)) return
  const t=time/1000
  ctx.clearRect(0,0,1280,720)
  ctx.save()
  ctx.fillStyle='#ffdf86'
  for(let i=0;i<32;i++) {
    const phase=(i*.123+t*.21)%1
    ctx.globalAlpha=Math.sin(phase*Math.PI)*.83
    ctx.beginPath()
    ctx.arc(map.core.x+Math.sin(i*53+t*.6)*64,map.core.y-18-105*phase,1.5,0,2*Math.PI)
    ctx.fill()
  }
  ctx.restore()
  drawUnits(ctx,state,me,t)
}
requestAnimationFrame(draw)

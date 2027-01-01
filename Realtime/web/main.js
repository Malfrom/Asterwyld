import {createListener,mixer} from './sound.mjs'
import {createEngine} from './engine.mjs'
import {drawUnits} from './render.js'
import {$, icon, element, toast, volume} from './ui.js'
import {guestCommand, validState, interpolate} from './battle.js'

const scenario=await (await fetch('scenario.json')).json()
if(scenario.siege) {
  try { await (await import('./siege-ui.mjs')).start(scenario) }
  catch(error) {
    console.error(error)
    const back=document.createElement('button')
    back.textContent='Вернуться'
    back.onclick=()=>{
      if(window.chrome?.webview)window.chrome.webview.postMessage({type:'exit'})
      else location.reload()
    }
    document.body.textContent='Ошибка загрузки осады · '+String(error.message).slice(0,200)
    document.body.append(back)
  }
} else {
const bridge=location.origin==='https://game.asterwyld.invalid' && window.chrome?.webview
const nav=document.querySelector('nav')
let closed=false
function leave() {
  if (closed) return
  closed=true
  mixer.stop()
  bridge.postMessage({type:'exit'})
}
if (bridge) {
  $('cancelWait').hidden=false
  $('cancelWait').onclick=leave
  $('screen').onclick=()=>bridge.postMessage({type:'fullscreen'})
}
function failure(message) {
  mixer.stop()
  $('waiting').hidden=false
  $('waitTitle').textContent='Бой недоступен'
  $('waitInfo').textContent=message
  nav.hidden=$('overlay').hidden=$('match').hidden=true
  $('cancelWait').focus()
}
let map, engine
try {
  map=scenario
  engine=createEngine(map)
} catch (error) {
  failure('Не удалось загрузить карту. Проверьте файлы игры.')
  throw error
}
const {createGame,step,input,HEROES,SHOP}=engine
mixer.configure(map)
const sounds=createListener(mixer.play,HEROES)
const ctx=$('field').getContext('2d')
document.title=map.title+' · Asterwyld'
document.querySelector('#heroMenu h1').textContent=map.title
document.querySelector('#heroMenu p').textContent=map.objective
document.querySelector('#guide p').textContent=map.guide
document.querySelector('#boss span').textContent=map.monsters.boss.name
document.querySelector('.menuFoot span:last-child').textContent='Прототип '+map.version
const keys=new Set(), classes=['knight','ranger','mage'], items=['power','speed','repair']
let selection='knight', room=null, socket=null, me='solo', state=null, ended=false
let soloPlayer=null, smooth=null, lastUpdate=0
let lastTime=0, carry=0, sent=0
const leading=()=> !room || room.host===me
const playing=()=> state && !ended && !closed && $('overlay').hidden
function send(msg) {
  if (bridge) {
    if (!closed && room && ['state','input','hello'].includes(msg.type))
      bridge.postMessage({type:'battle',data:msg})
  } else if (socket?.readyState===WebSocket.OPEN) socket.send(JSON.stringify(msg))
}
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
  $('home').inert=$('match').inert=nav.inert=!!id
  if (id) $('close').focus()
  else if (playing()) $('field').focus()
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
  mixer.stop()
  if (bridge) return leave()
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
    (bridge?'Бой продолжается. При выходе весь отряд вернётся в лобби.':
      'Бой продолжается. Если вы выйдете, комната закроется для всех.'):
    (bridge?'При выходе вы покинете отряд. Бой для остальных игроков завершится.':
      'Бой продолжается. После выхода вернуться в эту партию нельзя.')
  modal('confirm',room?'Меню отряда':'Пауза')
}
$('solo').onclick=()=>begin()
$('retry').onclick=()=>{
  if (!room) begin()
  else if (!bridge && leading()) send({type:'start'})
}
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
  if (bridge) return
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
        if (state && leading() && guestCommand(m.input)) input(state,m.id,m.input)
        break
      case 'state':
        if (!leading() && !$('match').hidden && !ended) acceptState(m.state)
        break
    }
  }
}

function begin(first=null) {
  modal(null)
  ended=false
  smooth=null
  $('waiting').hidden=true
  nav.hidden=false
  $('home').hidden=$('result').hidden=true
  $('match').hidden=$('pause').hidden=false
  $('next').hidden=!leading()
  $('retry').hidden=room ? !!bridge || !leading() : false
  state=leading()?createGame(room?.players ?? [soloPlayer ?? {id:me,kind:selection,name:'Странник'}]):first
  lastTime=performance.now()
  sent=carry=0
  sounds.reset()
  mixer.begin()
  ctx.clearRect(0,0,1280,720)
  $('field').focus()
  if (state) hud()
}
function acceptState(snapshot) {
  if (!validState(snapshot,room.players,map) || (state && snapshot.time<state.time)) return
  lastUpdate=performance.now()
  if (!state && bridge) return begin(snapshot)
  smooth=interpolate(state,snapshot,lastUpdate)
  state=snapshot
  hud()
}
function act(cmd) {
  if (!playing()) return
  if (!leading()) {
    if (guestCommand(cmd)) send({type:'input',input:cmd})
    return
  }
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
// Virtual keyboards can supply only the logical key. Physical codes still work on Russian layouts.
function codeFor(e) {
  if (e.code && e.code!=='Unidentified') return e.code
  if (/^[123]$/.test(e.key)) return 'Digit'+e.key
  if (/^[wasdq]$/i.test(e.key)) return 'Key'+e.key.toUpperCase()
  return e.key===' '?'Space':e.key
}
let lastMenu=-Infinity
function menuKey() {
  const now=performance.now()
  if (now-lastMenu<120) return
  lastMenu=now
  if (bridge && (!$('waiting').hidden || ended)) leave()
  else if (!$('overlay').hidden) closeModal()
  else if (playing()) $('pause').click()
}
addEventListener('keyup',e=>{ if(keys.delete(codeFor(e))) walk() })
addEventListener('keydown',e=>{
  const code=codeFor(e)
  if (code==='Escape' || e.key==='Escape') {
    e.preventDefault()
    if (!e.repeat) menuKey()
    return
  }
  if (bridge && code==='F11') {
    e.preventDefault()
    if (!e.repeat) $('screen').click()
    return
  }
  if (!playing() || e.ctrlKey || e.metaKey || e.altKey) return
  if (directionKeys.includes(code)) {
    e.preventDefault()
    if (!keys.has(code)) {keys.add(code); walk()}
  } else if (['Space','KeyQ'].includes(code)) {
    e.preventDefault()
    if(!e.repeat) $('cast').click()
  } else if (!e.repeat && /^Digit[123]$/.test(code) && !$('store').hidden)
    $('offers').children[Number(code.at(-1))-1].click()
})

function meter(id,value,max) { $(id).style.width=(100*value/max)+'%' }
function hud() {
  const s=state,h=s.heroes.find(p=>p.id===me)
  if(!h || ended) return
  sounds.update(s,me)
  if (['won','lost'].includes(s.phase)) {
    ended=true
    modal(null)
    const win=s.phase==='won'
    $('outcome').textContent=win?'Бастион выстоял!':'Ядро разрушено'
    $('score').textContent='Волна '+s.wave+' из '+s.waves+' · Побеждено врагов — '+s.kills+
      (leading() || bridge?'':' · Ждём решения ведущего')
    $('result').hidden=false
    $('exitResult').focus()
    $('pause').hidden=true
    return
  }
  const fight=s.phase==='fight',hero=HEROES[h.kind]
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
  const xp=map.rules.progression?.thresholds
  if (xp && Number.isFinite(h.xp)) {
    $('heroBar').title='Опыт · '+h.xp+' / '+(xp[h.level-1] ?? 'максимум')
    $('heroBar').style.borderBottomWidth='4px'
    const start=xp[h.level-2] ?? 0
    const percent=xp[h.level-1] ? 100*(h.xp-start)/(xp[h.level-1]-start) : 100
    $('heroBar').style.borderImage='linear-gradient(to right,#91e7df '+percent+'%,#a38854 '+percent+'%) 1'
  }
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
  if(!state || !leading() || closed || ended || (!room && !$('overlay').hidden)) return
  carry+=elapsed
  while(carry>=1/30) {step(state,1/30);carry-=1/30}
  const final=state.phase==='won'||state.phase==='lost'
  const interval=1000/12
  if (room && (final || (bridge ? now>=sent : now-sent>=50 && socket.bufferedAmount<131072))) {
    send({type:'state',state})
    sent=bridge ? Math.max(sent+interval,now+interval/2) : now
  }
  hud()
},1000/30)

function draw(time) {
  requestAnimationFrame(draw)
  if (!state || closed || ended || (!room && !$('overlay').hidden)) return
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
  drawUnits(ctx,smooth ? smooth(time) : state,me,t)
}
requestAnimationFrame(draw)

// One WebView document lives for exactly one lobby launch. Local retries
// reuse the chosen hero. Online matches always go back through WPF.
function attachBattle() {
  let initialized=false, failed=false, deadline=performance.now()+30000
  const ready=new Set()
  function fail(message) {
    failed=true
    state=smooth=null
    failure(message)
  }
  function waitForTeam() {
    if (ready.size===room.players.length) return begin()
    $('waitInfo').textContent='Готовы к бою — '+ready.size+' из '+room.players.length
  }
  function init(m) {
    initialized=true
    const invalid=()=>fail('Не удалось получить состав отряда. Вернитесь в меню и повторите запуск.')
    if (!Array.isArray(m.players) || m.players.length>4 || typeof m.solo!=='boolean') return invalid()
    try { createGame(m.players) } catch { return invalid() }
    const player=m.players.find(p=>p.id===m.id)
    if (!player || !m.players.some(p=>p.id===m.host) || (m.solo && m.players.length!==1)) return invalid()
    me=player.id
    volume(m.volume,m.musicVolume)
    if (m.solo) {
      soloPlayer=player
      return begin()
    }
    room={host:m.host,players:m.players}
    deadline=performance.now()+45000
    const label=leading()?'Вернуться в лобби':'Покинуть отряд'
    for (const id of ['quit','exitResult','cancelWait']) $(id).textContent=label
    $('waitTitle').textContent='Сбор отряда'
    if (leading()) {
      ready.add(me)
      waitForTeam()
    } else {
      $('waitInfo').textContent='Ждём начала боя у ведущего…'
      send({type:'hello'})
    }
  }
  bridge.addEventListener('message',event=>{
    const m=event.data
    if (!closed && m?.type==='menu') return menuKey()
    if (closed || failed || ended || !m) return
    if (!initialized && m.type==='init') return init(m)
    if (!room || m.type!=='battle' || !m.data || m.id===me) return
    const {id,data}=m
    if (!leading()) {
      if (id===room.host && data.type==='state') acceptState(data.state)
      return
    }
    if (!room.players.some(p=>p.id===id)) return
    if (!state && data.type==='hello') {
      ready.add(id)
      waitForTeam()
    } else if (state && data.type==='input' && guestCommand(data.input)) {
      input(state,id,data.input)
    }
  })
  setInterval(()=>{
    if (closed || ended || failed) return
    const now=performance.now()
    if (!state) {
      if (now>deadline) fail('Время ожидания истекло. Выйдите и запустите бой снова.')
      else if (room && !leading()) send({type:'hello'})
    } else if (!leading() && now-lastUpdate>15000) {
      fail('Связь с ведущим потеряна. Выйдите и подключитесь к отряду заново.')
    }
  },750)
  $('waitInfo').textContent='Получаем данные отряда…'
  bridge.postMessage({type:'ready'})
}
if (bridge) attachBattle()
else {
  $('waiting').hidden=true
  $('home').hidden=nav.hidden=false
}
}

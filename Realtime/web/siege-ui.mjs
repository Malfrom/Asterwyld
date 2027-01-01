import {createCampaign} from './campaign.mjs'
import {draftUI} from './draft-ui.mjs'
import {visibleRoster} from './draft.mjs'
import {canSee,visibleEffect} from './vision.mjs'
import {pack,unpack} from './siege-wire.mjs'
import {createView} from './siege-view.mjs'
import {drawPortrait,drawGlyph} from './portraits.mjs'
import {mixer} from './sound.mjs'
const $=id=>document.getElementById(id)
const node=(tag,cls,text='')=>{const el=document.createElement(tag);el.className=cls;el.textContent=text;return el}
const btn=(label,fn,cls='')=>{const b=node('button',cls,label);b.onclick=fn;return b}
const time=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')
const distance=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y)
const round=x=>Math.round(x).toLocaleString('ru')


function art(size,draw){
 const canvas=document.createElement('canvas')
 canvas.width=canvas.height=size
 draw(canvas.getContext('2d'))
 return canvas
}
export async function start(scenario){
 const [map,r,g]=await Promise.all(['campaign','roster','goods'].map(async name=>(await fetch(name+'.json')).json()))
 mixer.configure(scenario)
 const bridge=location.origin==='https://game.asterwyld.invalid'&&window.chrome?.webview
 const list=Object.keys(r.heroes),paths=Object.keys(map.director.modes)
 const portrait=(id,size)=>art(size,c=>drawPortrait(c,r.heroes[id],list.indexOf(id),size))
 const glyph=(id,item=false)=>art(84,c=>drawGlyph(c,(item?g.items:r.skills)[id],id,84,item))
 const css=node('link','')
 css.rel='stylesheet';css.href='siege.css'
 const loaded=new Promise((yes,no)=>{css.onload=yes;css.onerror=no})
 document.head.append(css)
 await loaded
 const stage=$('stage')
 // The legacy UI installs a shared click listener before the map is read.
 document.querySelectorAll('link[href="style.css"]').forEach(v=>v.disabled=true)
 stage.className='siege'
 stage.innerHTML='<section id="landing"><div class="top"><img src="star.svg"> ASTERWYLD <span id="scenarioLabel"></span><button id="full">⛶</button></div><div class="picker"><div><h1>Выберите героя</h1><div id="roster"></div></div><aside><div id="face"></div><h2 id="hero"></h2><p id="desc"></p><div id="preview"></div><div id="session"><div class="row"><input id="alias" maxlength="24" placeholder="Имя игрока" value="Странник"><select id="difficulty"></select></div><button id="solo" class="primary">Начать поход</button><div class="row"><button id="create">Создать</button><input id="ticket" maxlength="6" placeholder="Код"><button id="join">Войти</button></div></div><div id="party" hidden><div id="members"></div><div class="row"><button id="code"></button><button id="launch" class="primary">Начать</button><button id="leave">Выйти</button></div></div></aside></div></section>'+
 '<section id="arena" hidden><canvas id="scene" width="1280" height="720"></canvas><div id="head"><div class="brand"><img src="star.svg"><div><b>Сердце Зорепада</b><div class="meter"><i id="core"></i></div><small id="integrity"></small></div></div><button id="task"></button><div class="headend"><span id="clock"></span><button id="speed">×1</button><button id="quiet">♫</button><button id="menu">☰</button></div></div><div id="partyBar"></div><div id="alert"></div><div id="context"></div><div id="tray"><canvas id="mini" width="180" height="280"></canvas><button id="self"></button><div class="details"><b id="name"></b><div class="meter"><i id="hp"></i><span id="health"></span></div><div class="meter"><i id="mp"></i><span id="mana"></span></div><div class="meter xp"><i id="xp"></i></div><small id="stats"></small></div><div id="abilities"><div class="row"><span id="points"></span><button id="book">Умения</button><button id="auto"></button></div><div id="spells"></div></div><div id="storage"><button id="shop"></button><div id="bag"></div></div></div></section>'+
 '<section id="overlay" hidden><div id="panel"><div class="row heading"><h2 id="caption"></h2><button id="close">×</button></div><div id="content"></div></div></section><div id="tip" hidden></div><div id="flash" hidden></div>'
 $('scenarioLabel').textContent=scenario.title.toUpperCase()+'　·　'+scenario.version
 const view=createView($('scene'),$('mini'),map,r,g)
 let me='solo',players=[],host='solo',ws=null,game=null,s=null,choice=r.selectable[0],paused=false,speed=1,muted=false,closed=false,wait=0
 let serial=0,prevNote=-1,lastTime=performance.now(),lag=0,lastSent=-1,lastFrame=0,ended=false,tab='',pageKey='',lastHUD=0,lastNotice,menuShop
 const ready=new Set(),pressed=new Set()
 const departures=map.departures===true,departed=new Set()
 const lead=()=>host===me,solo=()=>!ws&&players.length===1
 const mine=()=>s?.heroes.find(h=>h.id===me)
 const el=(id,text)=>{if($(id).textContent!==String(text))$(id).textContent=text}
 let flashId
 function flash(text){
  el('flash',text);$('flash').hidden=false
  clearTimeout(flashId);flashId=setTimeout(()=>$('flash').hidden=true,2600)
 }
 function tooltip(b,text){
  b.title=text
  b.onmouseenter=()=>{
   const q=b.getBoundingClientRect(),a=stage.getBoundingClientRect(),k=1280/a.width
   const x=(q.left-a.left)*k,y=(q.top-a.top)*k
   el('tip',b.title);$('tip').hidden=false
   Object.assign($('tip').style,{left:Math.min(949,Math.max(14,x-40))+'px',top:(y>300?y-8:y+q.height*k+6)+'px',transform:y>300?'translateY(-100%)':''})
  }
  b.onmouseleave=()=>{$('tip').hidden=true}
  return b
 }
 function send(data){
  if(bridge)bridge.postMessage({type:'battle',data})
  else if(ws?.readyState===1)ws.send(JSON.stringify(data))
 }
 function act(c){
  if(!s||ended||closed)return false
  if(!lead()){send({type:'input',input:c});return true}
  if(c.type==='mode'&&s.time<10&&paths.includes(c.mode)){
   begin(c.mode);return true
  }
  const ok=game.command(me,c)
  if(!ok&&!['dir','go'].includes(c.type))flash(mine()?.noticeAt===s.time?mine().notice:'Сейчас недоступно · проверьте цель, расстояние и перезарядку')
  return ok
 }
 const poolIds=visibleRoster(r)
 const draft=r.draft?draftUI({stage,r,g,map,node,btn,portrait,tooltip,lead,act,exit,
  hide:()=>{if(tab!=='dismiss')hide()},manage:departures?manage:null}):null
 if(draft)$('landing').querySelector('h1').textContent='Герои · выбор после старта'
 function select(id){
  choice=id
  for(const [i,b] of [...$('roster').children].entries())b.classList.toggle('chosen',poolIds[i]===id)
  const d=r.heroes[id]
  $('face').replaceChildren(portrait(id,168));el('hero',d.name);el('desc',d.description)
  $('preview').replaceChildren(...d.learn.map(k=>tooltip(glyph(k),r.skills[k].name+' · '+r.skills[k].description)))
 }
 poolIds.forEach(id=>{
  const b=btn('',()=>{select(id);if(ws)send({type:'pick',kind:id})})
  b.append(portrait(id,116),node('span','',r.heroes[id].name.split(',')[0]))
  $('roster').append(b)
 })
 paths.forEach((v,i)=>$('difficulty').add(new Option(map.modes[i],v)))
 select(choice)
 function fullscreen(){if(bridge)bridge.postMessage({type:'fullscreen'});else if(document.fullscreenElement)document.exitFullscreen();else document.documentElement.requestFullscreen().catch(()=>flash('Нажмите F11'))}
 $('full').onclick=fullscreen
 function exit(){
  draft?.close()
  mixer.stop()
  ready.clear();departed.clear()
  if(bridge){closed=true;bridge.postMessage({type:'exit'});return}
  const prev=ws;ws=null;prev?.close()
  game=s=null;me=host='solo';players=[];wait=0;ended=false
  hide()
  $('arena').hidden=$('party').hidden=true;$('landing').hidden=$('session').hidden=false
 }
 function begin(mode=$('difficulty').value){
  draft?.close()
  game=lead()?createCampaign(map,r,g,players,mode,{draft:true,solo:solo()}):null
  if(game)for(const id of departed)game.depart(id)
  s=game?.state??null;wait=0;lastTime=lastFrame=performance.now();lastSent=-1
  serial=0;lastNotice=0;prevNote=-1;over=stepsAt=0;lag=0;pageKey='';speed=1;ended=false
  view.cam.track=true
  mixer.begin();hide()
  $('landing').hidden=true;$('arena').hidden=false;$('speed').hidden=!solo()
  el('speed','×1');$('self').replaceChildren()
  $('partyBar').replaceChildren(...players.map(p=>tooltip(btn(p.name,()=>follow(p.id)),p.name+' · '+r.heroes[p.kind].name)))
  $('partyBar').hidden=players.length===1
  if(s?.draft)draft.show(s,mine(),players.find(p=>p.id===me)?.kind)
 }
 function follow(id){
  const u=s?.heroes.find(v=>v.id===id)
  if(u&&!u.departed&&!departed.has(id)){view.move(u.x,u.y);view.cam.track=id===me}
 }
 function failure(reason){
  draft?.close()
  if(bridge){$('landing').hidden=true;open('error','Бой остановлен');$('content').append(node('p','',reason),btn('Вернуться',exit));return}
  exit();flash(reason)
 }
 function checkReady(){
  if(wait&&lead()&&players.every(p=>ready.has(p.id)||departed.has(p.id)))begin()
 }
 function depart(id){
  if(!departures||closed||id===host||id===me||departed.has(id)||!players.some(p=>p.id===id))return
  departed.add(id)
  if(lead()&&game)game.depart(id)
  else checkReady()
 }
 function receive(id,data){
  if(!data||closed||departed.has(id)||!players.some(p=>p.id===id)||id===me)return
  if(lead()){
   if(data.type==='hello'&&wait){
    ready.add(id);checkReady()
   }else if(data.type==='input'&&game)game.command(id,data.input)
  }else if(id===host&&data.type==='state'){
   const next=unpack(data.state,players,map,r,g)
   if(next){
    if(wait||$('arena').hidden)begin(next.mode)
    if(s&&next.time<s.time&&next.mode===s.mode)return
    if(s?.mode!==next.mode){serial=0;pageKey=''}
    lastFrame=performance.now();s=next
   }
  }
 }
 function connect(type){
  if(ws)return
  const name=$('alias').value.trim(),code=$('ticket').value.trim()
  if(!name||type==='join'&&code.length!==6)return flash('Нужны имя и шестизначный код комнаты')
  const sock=ws=new WebSocket('ws://'+location.host+'/ws')
  sock.onopen=()=>send({type,name,kind:choice,code})
  sock.onclose=()=>{if(sock===ws)failure('Соединение с комнатой закрыто')}
  sock.onmessage=ev=>{
   if(sock!==ws)return
   const m=JSON.parse(ev.data)
   if(m.type==='self')me=m.id
   if(m.type==='room'){
    // Wire snapshots use the original slot order, even before the first state arrives.
    if(departures&&!$('arena').hidden){
     for(const p of players)if(!m.players.some(q=>q.id===p.id))depart(p.id)
     return
    }
    if(s&&m.players.length!==players.length){failure('Состав отряда изменился. Начните новый бой.');return}
    players=m.players;host=m.host
    $('session').hidden=true;$('party').hidden=false
    $('members').replaceChildren(...players.map(p=>node('div','',p.name+' · '+r.heroes[p.kind].name.split(',')[0])))
    el('code',m.code);$('launch').disabled=!lead()
   }
   if(m.type==='start'){
    if(departed.size){players=players.filter(p=>!departed.has(p.id));departed.clear()}
    begin()
   }
   if(departures&&m.type==='dismissed')return failure('Ведущий исключил вас из отряда.')
   if(departures&&m.type==='error'&&m.action==='dismiss')return flash(m.message)
   if(m.type==='error')failure(m.message)
   if(m.type==='closed')failure('Ведущий вышел')
   if(m.type==='input'||m.type==='state')receive(m.id??host,m)
  }
 }
 $('create').onclick=()=>connect('create');$('join').onclick=()=>connect('join')
 $('launch').onclick=()=>send({type:'start'})
 $('code').onclick=()=>navigator.clipboard.writeText($('code').textContent).then(()=>flash('Код скопирован')).catch(()=>flash($('code').textContent))
 $('leave').onclick=exit
 $('solo').onclick=()=>{players=[{id:me,kind:choice,name:$('alias').value.trim()||'Странник'}];begin()}
 if(bridge){
  $('landing').hidden=true
  bridge.addEventListener('message',ev=>{
   const m=ev.data
   if(m.type==='departed'){depart(m.id);return}
   if(m.type==='menu'){menu();return}
   if(m.type==='init'){
    me=m.id;host=m.host;players=m.players
    mixer.levels(m.volume,m.musicVolume)
    if(m.solo)begin()
    else{
     wait=performance.now()+45000;ready.add(me)
     open('waiting','Сбор отряда');$('content').append(node('p','','Ожидаем подключения игроков…'),btn('Выйти',exit))
     checkReady()
    }
   }else if(m.type==='battle')receive(m.id,m.data)
  })
  bridge.postMessage({type:'ready'})
 }

 function hide(){
  paused=false;tab='';$('overlay').hidden=$('tip').hidden=true
 }
 function open(id,caption){
  if(pressed.size){pressed.clear();act({type:'dir',x:0,y:0})}
  tab=id;paused=solo();$('overlay').hidden=false
  $('overlay').style.zIndex=id==='dismiss'?'5':''
  $('close').hidden=['end','error','waiting'].includes(id)
  el('caption',caption);$('content').replaceChildren()
  $('content').scrollTop=0
  return $('content')
 }
 $('close').onclick=hide
 function canDismiss(p){
  return departures&&lead()&&!solo()&&!closed&&!ended&&s?.phase==='fight'&&p.id!==host&&
   !departed.has(p.id)&&s.heroes.some(h=>h.id===p.id&&!h.departed)
 }
 function manage(){
  if(!players.some(canDismiss))return flash('В отряде больше нет других игроков.')
  const box=open('dismiss','Кого исключить из отряда?')
  for(const [i,p] of players.entries())if(canDismiss(p)){
   const label=(i+1)+' · '+p.name
   const row=node('div','row')
   row.append(btn(label,()=>{
    const confirm=open('dismiss','Исключить игрока '+label+'?')
    confirm.append(node('p','','Игрок не сможет вернуться в этот бой.'),btn('Отмена',hide),btn('Исключить',()=>{
     hide()
     if(!canDismiss(p))return flash('Игрок уже покинул отряд.')
     const command={type:'dismiss',id:p.id}
     if(bridge)bridge.postMessage(command)
     else send(command)
    }))
   }))
   box.append(row)
  }
 }
 function menu(){
  if(tab==='dismiss')return hide()
  if(!s||ended||draft?.active)return
  if(tab)return hide()
  const h=mine(),box=open('menu',solo()?'Игра приостановлена':'Отряд в бою')
  box.append(node('p','','Щелчок по земле — идти. По врагу — атаковать. Стрелки или WASD — движение. Цифры 1–6 — способности, Shift с цифрой — повысить ранг. Z X C V B N — предметы. M — лавка. Пробел — к цели. F — вернуться к герою. Колесо — масштаб.'))
  const row=node('div','row')
  row.append(btn('В бой',hide,'primary'),btn('Цели',tasks),btn('Полный экран',fullscreen),btn('Выйти',exit))
  box.append(row)
  if(players.some(canDismiss))box.append(btn('Исключить игрока',manage))
  if(map.themes){
   const music=node('div','row')
   music.append(node('span','','Музыка для отряда'))
   map.themes.forEach((v,index)=>music.append(btn(v.name,()=>{if(act({type:'music',index}))hide()})))
   box.append(music)
  }
  if(s.vision?.owner===me)box.append(btn(s.vision.enabled?'Снять туман войны':'Вернуть туман войны',()=>{
   if(act({type:'fog',enabled:!s.vision.enabled}))hide()
  }))
  if(lead()&&s.stage==='defense'){
   const lanes=node('div','row')
   if(s.lanes<map.maxPlayers)lanes.append(btn('Открыть направление',()=>{act({type:'extra'});hide()}))
   if(s.lanes>1)lanes.append(btn('Закрыть направление',()=>{act({type:'closeLane'});hide()}))
   box.append(lanes)
   if(s.mode===map.challenge?.mode&&!s.challenge){
    const field=node('input','')
    field.type='number';field.min=map.challenge.min;field.max=map.challenge.max;field.value=field.min
    field.setAttribute('aria-label','Уровень испытания')
    const group=node('div','row')
    group.append(field,btn('Задать уровень · 5–999',()=>{if(field.reportValidity()&&act({type:'challengeLevel',level:field.valueAsNumber}))hide()}))
    box.append(group)
   }
   if(map.practice&&solo()&&!s.practice&&!s.draft?.training)box.append(btn('Тренировка · получить 1 млрд золота',()=>{act({type:'practice'});hide()}))
   if(!s.draft&&s.time<10){
    box.append(node('p','','Выбор сложности заново начинает бой. Доступно в первые 10 секунд.'))
    const levels=node('div','row')
    paths.forEach((v,i)=>levels.append(btn(map.modes[i],()=>{act({type:'mode',mode:v});hide()})))
    box.append(levels)
   }
  }
  if(s.draft?.training&&h.gold!==map.practice.gold)box.append(btn('Тренировка · восстановить 1 млрд золота',()=>{act({type:'practice'});hide()}))
  if(h.formReady)box.append(btn('Принять новую форму',()=>{act({type:'transform'});hide()}))
  if(h.reserve||h.reserveKind)box.append(btn('Сменить героя · '+r.heroes[h.reserve?.kind??h.reserveKind].name,()=>{act({type:'switch'});hide()}))
  else if(s.draft)draft.menu(box,s,h)
  else if(h.level===1&&s.time<60){
   box.append(node('p','','Выберите одного запасного героя на первом уровне в течение первой минуты. После выбора можно переключаться через меню.'))
   const pool=node('div','pool')
   r.selectable.forEach((id,slot)=>{
    const b=tooltip(btn('',()=>{act({type:'reserve',slot});hide()}),r.heroes[id].name)
    b.append(portrait(id,62));pool.append(b)
   });box.append(pool)
  }
 }
 function tasks(){
  const h=mine(),box=open('tasks','Журнал похода')
  const rows=[...map.main,...map.duels.map(a=>a.name+' · '+Math.min(h[a.field],a.count)+' / '+a.count)]
  rows.forEach((t,i)=>box.append(node('p',s.completed.includes(i+1)?'done':'',(s.completed.includes(i+1)?'✓  ':'◇  ')+t)))
  if(s.time>=1&&s.heroes.length>1){
   box.append(node('h3','','Отряд · убийства / вторжения'))
   for(const u of [...s.heroes].sort((a,b)=>b.kills-a.kills||a.index-b.index))
    box.append(node('div','',u.name+'　·　'+u.kills+' / '+u.raids))
  }
  box.append(node('b','',map.objective[s.stage]),node('p','','Золотая стрелка указывает путь к цели. На левой карте голубым отмечены союзники, красным — противники. Щелчок переносит камеру, правая кнопка отправляет героя.'))
  const row=node('div','row')
  row.append(btn('Идти к цели',()=>{hide();follow(me);act({type:'objective'})},'primary'),
   btn('К испытаниям',()=>{const [x,y]=map.regions[map.arenaEntry];hide();act({type:'go',x,y})}),
   btn('К переходу на рынок',()=>{const [x,y]=map.portals[h.y>0?2:1].from;hide();act({type:'go',x,y})}))
  box.append(row)
 }
 function detail(a){
  const k=r.skills[a.id],rank=k.ranks[Math.max(0,a.rank-1)]??{}
  return k.name+' · '+(a.passive?'пассивно':(a.cost||0)+' маны · '+(rank.cooldown||0)+' с')+'\n'+(a.description||k.description)
 }
 function book(){
  const h=mine(),box=open('book','Умения · '+h.points+' очк.')
  h.skills.forEach((a,slot)=>{
   const row=node('div','record')
   row.append(glyph(a.id),node('p','',detail(a)),node('b','',a.rank+'/'+a.max))
   if(!a.fixed&&a.rank<a.max){
    const b=btn(a.required>h.level?'Ур. '+a.required:'+ Ранг',()=>{if(act({type:'learn',slot})){if(lead())book();else hide()}})
    b.disabled=!h.points||h.level<a.required
    row.append(b)
   }else if(!a.passive)row.append(btn('Применить',()=>{hide();act({type:'cast',slot})}))
   box.append(row)
  })
  if(h.formReady)box.prepend(btn('Принять новую форму',()=>{act({type:'transform'});hide()},'primary'))
 }
 function shop(id){
  const h=mine(),box=open('shop','Лавки · '+round(h.gold)+' ◈　'+h.lumber+' ♣')
  const spots=[...g.placements,...s.shops].sort((a,b)=>distance(a,h)-distance(b,h))
  menuShop=id??spots[0].id
  const head=node('div','vendors'),seen=new Set()
  for(const spot of spots){
   if(seen.has(spot.id))continue
   seen.add(spot.id)
   const far=distance(spot,h)>map.difficulty.shopRange
   head.append(btn((far?'↗ ':'')+g.shopNames[spot.id],()=>shop(spot.id),menuShop===spot.id?'primary':''))
  }
  box.append(head)
  const spot=spots.find(a=>a.id===menuShop)
  if(!spot)return
  const far=distance(h,spot)>map.difficulty.shopRange
  if(far)box.append(btn('Показать лавку на карте',()=>{hide();view.move(spot.x,spot.y);flash('К торговцам на юго-востоке ведёт бирюзовый переход у базы')}))
  else box.append(btn('Книги характеристик · 50 000 ◈',()=>{act({type:'books'});shop(menuShop)}))
  for(const item of new Set(g.shops[menuShop])){
   const d=g.items[item],cost=d.cost??{}
   const row=node('div','record'),b=btn(round(cost.gold||0)+' ◈'+(cost.lumber?' '+cost.lumber+' ♣':''),()=>{
    const scroll=box.scrollTop
    if(act({type:'buy',shop:menuShop,item})){if(lead()){shop(menuShop);box.scrollTop=scroll}else hide()}
   })
   b.disabled=far||h.gold<(cost.gold||0)||h.lumber<(cost.lumber||0)
   const title=node('p','',d.description);title.prepend(node('strong','',d.name))
   row.append(glyph(item,true),title,b);box.append(row)
  }
 }
 function contextual(h){
  const row=$('context'),actions=[]
  if(h.room&&(!s.event||s.event.kind==='duel'))actions.push(btn('Выйти с арены',()=>act({type:'leaveArena'})))
  if(!h.room&&distance(h,{x:map.regions[map.arenaEntry][0],y:map.regions[map.arenaEntry][1]})<500)
   map.arenas.forEach((a,slot)=>actions.push(btn(a.name,()=>act({type:'arena',slot}))))
  map.portals.forEach(({from:[x,y]},id)=>{if(distance(h,{x,y})<=390)actions.push(btn('Перейти через портал',()=>{act({type:'portal',id});follow(me)}))})
  const d=s.drops.find(d=>distance(d,h)<=360)
  if(d){const k=typeof d.item==='string'?d.item:d.item.id;actions.push(btn('Взять · '+(g.items[k]??g.runes[k])?.name,()=>act({type:'take',id:d.id})))}
  if(h.formReady)actions.push(btn('Преображение',()=>act({type:'transform'})))
  const key=actions.map(b=>b.textContent).join()+':'+d?.id
  if(key!==row.dataset.key){row.dataset.key=key;row.replaceChildren(...actions)}
 }
 function useSkill(slot,learn=false){
  const a=mine()?.skills[slot]
  if(a)act({type:learn||!a.rank?'learn':'cast',slot})
 }
 function icons(h){
  $('self').replaceChildren(portrait(h.kind,100))
  const spells=$('spells'),bag=$('bag')
  spells.replaceChildren();bag.replaceChildren()
  h.skills.forEach((a,slot)=>{
   const b=tooltip(btn('',()=>useSkill(slot),'tile'),detail(a))
   b.dataset.slot=slot
   b.oncontextmenu=e=>{e.preventDefault();useSkill(slot,true)}
   b.append(glyph(a.id),node('small','',slot<6?slot+1:''),node('span','rank',a.rank||'–'),node('i','cd'))
   if(!a.rank)b.classList.add('unknown')
   if(!a.fixed&&h.points>0&&a.rank<a.max&&h.level>=a.required)b.classList.add('can')
   if(a.active)b.classList.add('on')
   spells.append(b)
  })
  for(let i=0;i<6;i++){
   const o=h.bag[i],b=btn('',()=>act({type:'use',slot:i}),'tile')
   if(o){
    const d=g.items[o.id];tooltip(b,d.name+'\n'+d.description+(d.action?.type==='blink'&&map.patrol?.bounds?'\nКлавиша предмета · скачок к курсору':'')+'\nПКМ · положить на землю')
    b.append(glyph(o.id,true),node('span','rank',o.charges??''))
    b.oncontextmenu=e=>{e.preventDefault();act({type:'drop',slot:i})}
   }
   b.append(node('small','','ZXCVBN'[i]));bag.append(b)
  }
 }
 function hud(){
  const h=mine()
  if(!h)return
  if(draft?.show(s,h,players.find(p=>p.id===me)?.kind))return
  if(s.draft||departures)for(const [i,b] of [...$('partyBar').children].entries()){
   const ally=s.heroes[i]
   if(ally.departed||departed.has(ally.id)){
    if(!b.disabled){b.disabled=true;b.textContent='Вышел · '+ally.name;b.title=ally.name+' · покинул отряд'}
   }else if(s.draft)b.title=ally.name+' · '+(s.draft.picks[i].kind?r.heroes[ally.kind].name:'выбирает героя')
  }
  const key=[h.kind,h.points,h.level,h.skills.map(a=>a.id+'-'+a.rank+'-'+a.active),h.bag.map(o=>o?.id+':'+o?.charges)].join('|')
  if(key!==pageKey){pageKey=key;icons(h)}
  const percent=(id,n,d)=>$(id).style.width=Math.max(0,Math.min(100,n*100/d))+'%'
  percent('hp',h.hp,h.maxHp);percent('mp',h.mana,h.maxMana||1);percent('xp',h.xp,h.next);percent('core',s.core.hp,s.core.maxHp)
  el('integrity',round(s.core.hp)+' / '+round(s.core.maxHp))
  el('health',round(h.hp)+' / '+round(h.maxHp));el('mana',round(h.mana)+' / '+round(h.maxMana))
  el('name',r.heroes[h.kind].name.split(',')[0]+' · ур. '+h.level)
  const damage=h.damageMin<h.damageMax?round(h.damageMin)+'–'+round(h.damageMax):round(h.damage)
  el('stats',h.penalty>s.time?'Штраф · '+Math.ceil(h.penalty-s.time)+' с':'⚔ '+damage+'　◆ '+round(h.armor)+'　☠ '+h.kills)
  el('points','Развитие · '+h.points);el('auto',h.auto?'Авто ✓':'Авто')
  el('shop','Лавка　'+round(h.gold)+' ◈　'+h.lumber+' ♣')
  el('clock',time(s.time)+'　·　'+(s.wave?'Волна '+s.wave:'Сбор'))
  el('task','◇　'+map.objective[s.stage]+(s.deadline>s.time?'　'+time(s.deadline-s.time):''))
  const last=s.notes[0]
  el('alert',last&&s.time-last.at<4?last.text:s.time<12?'Стрелки или WASD — движение　·　1–6 — умения　·　Пробел — идти к цели':'')
  if(h.noticeSeq&&lastNotice!==h.noticeSeq){flash(h.notice);lastNotice=h.noticeSeq}
  contextual(h)
  for(const b of $('spells').children){
   const a=h.skills[+b.dataset.slot]
   b.lastChild.textContent=a.cd>0?Math.ceil(a.cd):''
  }
  if(s.phase!=='fight'&&!ended){
   ended=true
   const box=open('end',map.objective[s.stage])
   for(const a of [...s.heroes].sort((a,b)=>b.score-a.score))box.append(node('p','',a.name+(a.departed?' · вышел':'')+'　·　'+a.kills+' побед　·　'+round(a.score)+' очков'))
   if(solo())box.append(btn('Ещё раз',()=>begin(s.mode),'primary'))
   box.append(btn('Вернуться',exit))
  }
 }

 $('task').onclick=tasks;$('menu').onclick=menu;$('self').onclick=()=>follow(me)
 $('book').onclick=book;$('shop').onclick=()=>shop()
 $('quiet').onclick=()=>{muted=!muted;mixer.mute(muted);el('quiet',muted?'×':'♫')}
 $('auto').onclick=()=>act({type:'auto'})
 $('speed').onclick=()=>{if(solo()){speed=speed===1?2:speed===2?4:1;el('speed','×'+speed)}}
 function dir(){
  const p=(a,b)=>Number(pressed.has(a)||pressed.has(b))
  act({type:'dir',x:p('KeyD','ArrowRight')-p('KeyA','ArrowLeft'),y:p('KeyW','ArrowUp')-p('KeyS','ArrowDown')})
 }
 const moves=['KeyD','KeyA','KeyS','KeyW','ArrowLeft','ArrowUp','ArrowDown','ArrowRight']
 let cursor
 $('scene').onpointermove=e=>{
  const b=e.currentTarget.getBoundingClientRect()
  cursor=[(e.clientX-b.left)*1280/b.width,(e.clientY-b.top)*720/b.height]
 }
 $('scene').onpointerleave=()=>cursor=null
 document.addEventListener('keydown',e=>{
  if(draft?.active){
   if(tab==='dismiss'){if(e.code==='Escape')hide();return}
   if(e.code==='ArrowDown'){e.preventDefault();if(!e.repeat)draft.down()}
   return
  }
  if(e.code==='Escape'){menu();return}
  if(!s||tab||ended||closed||e.ctrlKey||e.altKey||e.metaKey)return
  if(e.repeat){e.preventDefault();return}
  if(moves.includes(e.code)){
   pressed.add(e.code);dir();view.cam.track=true
  }else if(e.code==='KeyF')follow(me)
  else if(e.code==='KeyM')shop()
  else if(e.code==='KeyK')book()
  else if(e.code==='Space'){act({type:'objective'});follow(me)}
  else if(/^Digit[1-6]$/.test(e.code))useSkill(Number(e.code.slice(-1))-1,e.shiftKey)
  else if(/^Key[ZXCVBN]$/.test(e.code)){
   const slot='ZXCVBN'.indexOf(e.code[3])
   const aim=cursor&&map.patrol?.bounds&&g.items[mine()?.bag[slot]?.id]?.action?.type==='blink'
   act({type:'use',slot,...(aim?view.world(...cursor):{})})
  }
  else return
  e.preventDefault()
 })
 document.addEventListener('keyup',e=>{if(pressed.delete(e.code))dir()})
 window.addEventListener('blur',()=>{if(pressed.size){pressed.clear();dir()}})
 $('scene').onwheel=e=>{view.cam.zoom=Math.min(.42,Math.max(.115,view.cam.zoom*(e.deltaY>0?.89:1.12)))}
 function pointer(e){
  if(!s||tab||ended)return
  const b=e.currentTarget.getBoundingClientRect(),x=(e.clientX-b.left)/b.width,y=(e.clientY-b.top)/b.height
  const mini=e.currentTarget===$('mini')
  const p=mini?view.mapPoint(x,y):view.world(x*1280,y*720)
  if(mini&&!e.button){view.move(p.x,p.y);return}
  if(!mini){
   if(e.altKey&&r.spellRules?.friendly?.basePenalty){
    const u=s.summons.find(a=>a.id!=null&&distance(a,p)<95)
    if(u){act({type:'allyAttack',target:u.id});return}
    if(distance(s.core,p)<190){
     const box=open('penalty','Атаковать Сердце?')
     box.append(node('p','','База не получит урон. Ваш герой и его отряд остановятся на '+r.spellRules.friendly.basePenalty+' секунд.'),
      btn('Отмена',hide,'primary'),btn('Подтвердить атаку',()=>{hide();act({type:'allyAttack',target:'core'})}))
     return
    }
   }
   const enemy=s.enemies.find(u=>canSee(s,u)&&distance({...u,y:u.y+60},p)<(u.boss||u.structure?185:90))
   if(enemy){act({type:'focus',id:enemy.id});return}
   const market=[...g.placements,...s.shops].find(v=>canSee(s,v)&&distance(v,p)<115)
   if(market){shop(market.id);return}
  }
  act({type:'go',...p})
 }
 for(const id of ['scene','mini']){
  $(id).onpointerdown=pointer;$(id).oncontextmenu=e=>e.preventDefault()
 }
 let lastHello=-1,over=0,stepsAt=0
 function tick(){
  if(closed)return
  const now=performance.now(),delta=Math.max(0,Math.min(.6,(now-lastTime)/1000))
  lastTime=now
  if(wait){
   if(now>wait){wait=0;failure('Время ожидания отряда истекло');return}
   if(!lead()&&now-lastHello>500){lastHello=now;send({type:'hello'})}
  }
  if(!s||paused)return
  if(lead()&&!ended){
   lag+=delta*speed
   while(lag>=.05){game.step(.05);lag-=.05}
   if(!solo()&&(now-lastSent>=100||s.phase!=='fight')){
    send({type:'state',state:pack(s)});lastSent=now
   }
  }else if(!lead()&&!ended&&now-lastFrame>16000){
   failure('Связь с ведущим потеряна');return
  }
  if(now-lastHUD>90){lastHUD=now;hud()}
  if(ended&&lead()&&!solo()&&over<5&&now-lastSent>250){over++;lastSent=now;send({type:'state',state:pack(s)})}
  const h=mine()
  if(!h)return
  if(s.musicCue&&s.musicCue.seq>prevNote&&s.time-s.musicCue.at<2){
   prevNote=s.musicCue.seq;mixer.sting(map.themes[s.musicCue.index])
  }
  if(h.moving&&s.time>stepsAt){stepsAt=s.time+.32;mixer.play('step',640,.18)}
  for(const f of s.fx)if(f.seq>serial&&visibleEffect(s,f)){
   serial=f.seq
   const gap=distance(h,f),priority=['victory','defeat','boss','warn','clear','danger','wave'].includes(f.key)
   mixer.play(f.key,640+(f.x-h.x)*.22,priority?1:Math.max(.03,1-gap/3300))
  }
 }
 setInterval(tick,25)
 function draw(now){
  if(closed)return
  if(s&&!paused&&!draft?.active)view.draw(s,me,now/1000)
  requestAnimationFrame(draw)
 }
 requestAnimationFrame(draw)
}

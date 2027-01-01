import {visibleRoster,available,canRepick,choosing} from './draft.mjs'

const modes={
 unique:['Без повторов','Каждый герой достанется одному игроку.'],
 repeat:['С повторами','Можно выбрать того же героя, что и союзник.'],
 random:['Общий случайный','Каждый получает случайного героя и повышенный запас золота.'],
 double:['Двойной','Выберите двух разных героев. Менять их можно через меню.']
}
const gold=n=>n.toLocaleString('ru')+' ◈'
export function draftUI({stage,r,g,map,node,btn,portrait,tooltip,lead,act,exit,hide,manage}){
 const root=node('section','')
 root.id='draft';root.hidden=true;stage.append(root)
 const style=node('style','',`
 #draft{position:absolute;inset:0;z-index:4;padding:40px 72px;background:linear-gradient(115deg,#05121afc,#0d2535ed),url(arena.png) center/cover}
 #draft .row{justify-content:space-between}
 #draft h1{margin:8px 0}
 #draft h2{margin:6px 0;font-size:23px}
 #draft small{color:var(--mint);letter-spacing:1px}
 #draft .options{width:848px;margin:24px auto}
 #draft .options button{display:block;width:100%;text-align:left;margin:12px auto;padding:13px 25px}
 #draft .options #draft-quick{text-align:center}
 #draft .options button:disabled{opacity:.82}
 #draft .options button strong{display:block;font:normal 23px Georgia;color:var(--accent);margin-bottom:5px}
 #draft .cards{display:grid;grid-template-columns:repeat(6,123px);gap:10px}
 #draft .cards button{height:115px;padding:0;position:relative;overflow:hidden}
 #draft .cards button:disabled{filter:grayscale(1);opacity:.4}
 #draft .cards canvas{width:100%;margin-top:-8px}
 #draft .cards span{position:absolute;inset:auto 0 0;padding:16px 3px 6px;background:linear-gradient(transparent,#07101bfd 40%);font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
 #draft .cards .chosen{border:2px solid var(--accent);box-shadow:0 0 10px #ffeacc66}
 #draft .squad{width:320px;align-self:stretch;border-left:1px solid var(--edge);padding:4px 0 0 23px}
 #draft .squad p{height:64px;color:#d0dddd;font-size:15px}
 #draft .squad div{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:15px;line-height:30px}
 #draft .squad button{width:100%;margin:12px 0}
 #draft .squad b{color:var(--mint)}
 `)
 document.head.append(style)
 const pool=visibleRoster(r),cfg=r.draft
 let key='',last=null,down=null
 const send=(action,data={})=>act({type:'draft',action,...data})
 function close(){
  root.hidden=true;key='';last=down=null
 }
 function show(s,h,preferred){
  const d=s.draft
  if(!d||s.phase!=='fight'||!choosing(d,h.index)){
   if(!root.hidden){close();hide()}
   return false
  }
  const signature=JSON.stringify([s.mode,d.mode,d.picks,d.secret,s.heroes.map(a=>!!a.departed)])
  if(signature===key){
   if(!d.mode)root.querySelector('small').textContent=countdown(d)
   return true
  }
  key=signature
  hide();root.hidden=false;down=null
  const head=node('div','row'),subtitle=node('small','')
  const active=s.heroes.filter(a=>!a.departed)
  head.append(subtitle)
  if(lead()&&!d.mode&&map.practice?.shared){
   const training=btn('Тренировка с золотом',()=>act({type:'training'}))
   training.title='Для всего отряда. Герои могут повторяться. Каждый может взять миллиард золота.'
   head.append(training)
  }
  if(manage&&lead()&&active.length>1)head.append(btn('Исключить игрока',manage))
  head.append(btn('Выйти',exit))
  root.replaceChildren(head)
  const difficulty=Object.keys(map.director.modes)
  const title=map.modes[difficulty.indexOf(s.mode)]
  if(!d.mode){
   subtitle.textContent=countdown(d)
   const box=node('div','options'),row=node('div','row')
   row.append(node('h1','',lead()?'Как выбираем героев?':'Ведущий выбирает режим'))
   if(lead()){
    const level=node('select','')
    level.setAttribute('aria-label','Сложность')
    difficulty.forEach((v,i)=>level.add(new Option(map.modes[i],v)))
    level.value=s.mode
    level.onchange=()=>act({type:'mode',mode:level.value})
    row.append(level)
   }else row.append(node('b','',title))
   box.append(row)
   for(const mode of cfg.modes){
    const [name,info]=modes[mode]
    const b=btn('',()=>send('mode',{mode}))
    b.append(node('strong','',name),info)
    b.disabled=!lead();box.append(b)
   }
   if(lead()&&active.every(a=>pool.includes(a.kind))){
    const repeats=new Set(active.map(a=>a.kind)).size<active.length
    const text=active.length===1?'В бой · '+r.heroes[h.kind].name:'В бой составом из лобби'+(repeats?' · с повторами':'')
    const quick=btn(text,()=>send('quick'),'primary')
    quick.id='draft-quick';box.append(quick)
   }
   root.append(box)
   return true
  }
  const p=d.picks[h.index],second=p.kind&&d.mode==='double'&&!p.reserve
  const done=p.kind&&!second
  subtitle.textContent=title+'　·　'+(d.training?'Тренировка с золотом · с повторами':modes[d.mode][0])
  root.append(node('h1','',done?'Ожидаем отряд':second?'Выберите запасного героя':'Выберите героя'))
  root.append(node('p','',done?'Когда все будут готовы, начнётся оборона.':second?'Нажмите один раз на портрет другого героя. Инвентарь у них общий.':'Дважды нажмите на портрет. Начальный запас — '+gold(g.start.manualGold)+'.'))
  const row=node('div','row'),cards=node('div','cards'),side=node('div','squad')
  const name=node('h2',''),info=node('p','')
  side.append(name,info,node('b','','Отряд'))
  const label=k=>r.heroes[k].name.split(',')[0]
  for(const [i,slot] of d.picks.entries()){
   const text=s.heroes[i].departed?'вышел':slot.kind?[slot.kind,slot.reserve].filter(Boolean).map(label).join(' / '):'выбирает…'
   const member=node('div','',s.heroes[i].name+' · '+text)
   member.title=member.textContent
   if(i===h.index)member.style.color='var(--accent)'
   side.append(member)
  }
  if(!done&&d.mode!=='double')side.append(btn('Случайный · '+gold(g.start.randomGold),()=>send('random'),'primary'))
  if(!done&&d.training)side.append(btn(label(cfg.practice)+' · 1 млрд золота',()=>act({type:'practice'})))
  function preview(k){
   name.textContent=r.heroes[k].name;info.textContent=r.heroes[k].description
   for(const [i,b] of [...cards.children].entries())b.classList.toggle('chosen',pool[i]===k)
  }
  for(const kind of pool){
   const b=btn('',()=>{
    preview(kind)
    const at=performance.now(),elapsedMs=last?.kind===kind?Math.round(at-last.at):0
    last={kind,at}
    send('select',{kind,elapsedMs})
   })
   b.disabled=!!done||!available(d,kind)
   b.append(portrait(kind,128),node('span','',label(kind)))
   tooltip(b,r.heroes[kind].name+'\n'+r.heroes[kind].learn.map(id=>r.skills[id].name).join(' · '))
   cards.append(b)
  }
  preview(p.kind||last?.kind||(pool.includes(preferred)?preferred:pool[0]))
  down=()=>{if(!p.kind&&last?.kind===cfg.keyHero&&d.secret)send('down')}
  row.append(cards,side);root.append(row)
  return true
 }
 const countdown=d=>'Через '+Math.ceil(d.left)+' с · '+modes[cfg.defaultMode][0]
 function menu(box,s,h){
  if(!s.draft?.open||s.draft.picks[h.index].flag===2)return
  const random=s.draft.picks[h.index].flag===1
  const b=btn(random?'Сменить случайного героя':'Выбрать героя заново',()=>{
   if(send('repick'))hide()
  })
  b.disabled=!canRepick(s,h,g,cfg)
  const hint='Нужен живой герой с предметом «'+g.items[g.revive.item].name+'»'+(random?' и '+gold(cfg.rerollGold):'')+'. Уровень и вещи сбросятся, призванные существа исчезнут.'+(random?' Останется '+gold(g.start.manualGold)+'.':'')
  box.append(node('p','',hint),b)
 }
 return {show,close,menu,down:()=>down?.(),get active(){return !root.hidden}}
}

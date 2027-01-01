// Coordinates in the artwork use a 120-unit square. The same painter is used
// for selection, the party bar and combat. Repeated small portraits are cached.
const paths=new Map(),painted=new Map()
const glyphs=new Map()
const glyphPalettes=['#4cefa9','#56c2fd','#fa814a','#bf8ffe','#f8cb61','#f3577d','#9bd854','#7e94ff','#2ad7cd','#dc8cd2']
function symbol(def,isItem){
  const {name='',op,action,effect,pickup,bonus:b={},aura}=def
  const act=action??effect
  if(isItem){
    if(def.manual)return 'scroll'
    if(pickup?.gold)return 'coin'
    if(pickup?.lumber)return 'wood'
    if(pickup?.str||pickup?.levelBooks)return 'book'
    if(act?.type==='rebirth')return 'phoenix'
    if(act?.type==='home'&&def.charges)return 'portal'
    if(act?.type==='shop')return 'tent'
    if(act?.type==='lottery')return 'dice'
    if(act?.type==='reveal')return 'eye'
    if(act?.type==='summon')return 'paw'
    if(act?.type==='blink')return 'blink'
    if(act?.type==='ward')return 'staff'
    if(act?.type==='revive')return 'phoenix'
    if(act?.type==='heal'||act?.type==='restore'||def.charges)return 'potion'
    if(aura)return 'banner'
    if(b.str)return 'cup'
    if(b.hp&&b.mana&&!b.damage)return 'gem'
    if(b.move||act?.type==='home')return 'boot'
    if(b.speed||b.evade)return 'wing'
    if(b.armor)return 'shield'
    if(b.hp)return 'heart'
    if(b.mana)return 'drop'
    if(b.damage||b.crit)return 'sword'
    if(/ключ/i.test(name))return 'key'
    if(/печать/i.test(name))return 'seal'
    return 'gem'
  }
  if(op==='heal'||op==='mend'||op==='recovery')return 'heal'
  if(op==='summon'){
    if(/стая|охот|рощи|егерь/.test(name))return 'paw'
    if(/стрел|тени|сест|трап|луч/.test(name))return 'arrow'
    if(/плам|свет|угол/.test(name))return 'fire'
    return 'summon'
  }
  if(op==='rally'||op==='aura'||op==='trait'){
    if(/скорост|бег|ход|шаг|ветер|быстр|поступ/.test(name))return 'wing'
    if(/желез|[Сс]тал|оплот|панцир|стена|кож|лат|брон|доспех|защит|сердце|пластин|закал|отраж/.test(name))return 'shield'
    if(/вз[оё]р|зрени|зорк|точн|чуть[её]|точк/i.test(name))return 'eye'
    if(/кров|голод|восход|источни|рассвет/i.test(name))return 'heart'
    if(/гроз|разряд|раскат|молн/i.test(name))return 'bolt'
    if(/зим|мороз|л[её]д/i.test(name))return 'ice'
    if(/воли|сосредот|сумка|опыт/i.test(name))return 'book'
    if(/огн|жар|угл|пеп|вулкан|тлеющ/i.test(name))return 'fire'
    if(/кислот|ядов|зелий|катализ/.test(name))return 'poison'
    if(/замах|рассеч|остри|разрез|бой|металл/i.test(name))return 'sword'
    if(/тени|пелен|завес/i.test(name))return 'moon'
    return op==='aura'?'seal':op==='rally'?'banner':'spark'
  }
  if(/льд|снеж|снег|ледя|мороз|буран/i.test(name))return 'ice'
  if(/огн|горящ|угл|жар|пыла|зола/i.test(name))return 'fire'
  if(/гром|[Гг]роз|молни/i.test(name))return 'bolt'
  return ({repair:'hammer',drain:'drop',coil:'moon',challenge:'shield',reset:'portal',stealth:'moon',
    split:'mirror',mirror:'mirror',mine:'mine',ring:'seal',beacon:'staff',fan:'fan',wave:'wave',
    stun:'stun',crash:'hammer',quake:'hammer',silence:'eye',bolt:'meteor',chain:'bolt',cone:'bolt',
    storm:'storm',rain:'rain',poison:'poison',bind:'chain',hex:'skull',acid:'poison',weaken:'skull',
    burn:'fire',raise:'phoenix',shot:'arrow'})[op]??'spark'
}
export function drawGlyph(ctx,def,id,size,isItem=false){
  if(!(size>0))return
  const o=def??{},type=symbol(o,isItem),key=(isItem?'i':'s')+id+type
  if(typeof OffscreenCanvas!=='undefined' && size<=112){
    let thumb=glyphs.get(key)
    if(!thumb){
      thumb=new OffscreenCanvas(128,128)
      paintGlyph(thumb.getContext('2d'),o,id,type,128)
      if(glyphs.size>=384)glyphs.delete(glyphs.keys().next().value)
      glyphs.set(key,thumb)
    }
    ctx.save();ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high'
    ctx.drawImage(thumb,0,0,size,size);ctx.restore()
  }else paintGlyph(ctx,o,id,type,size)
}
function paintGlyph(c,def,id,type,size){
  let seed=1531
  for(const s of String(id))seed=(Math.imul(seed,157)+s.charCodeAt(0))>>>0
  const palette=({heal:[0,8,6],staff:[0,4],fire:[2,4,5],ice:[1,8,7],heart:[5,2],bolt:[4,1,7],
    poison:[6,0],coin:[4],wood:[2],portal:[7,3,8],shield:[1,4,7],skull:[6,3],phoenix:[2,4],
    sword:[2,5,4,7],wave:[1,8],moon:[3,7],drop:[1,8],key:[4],potion:def.action?.mana?[1]:def.action?.hp?[5]:[0,3,8,4,7]})[type]
  const a=glyphPalettes[palette?.[seed%palette.length]??seed%glyphPalettes.length]
  const hi=mix(a,'#ffffff',.68),mid=mix(a,ink,.5),dark=mix(a,ink,.82),gold='#ffc568'
  const colors=['#ffe2a1','#c4dafa','#c1face','#ffd2eb']
  const alt=colors[(seed>>>5)%4]
  c.save();c.scale(size/80,size/80);c.translate(40,40)
  c.beginPath();c.rect(-40,-40,80,80);c.clip();c.lineJoin='round';c.lineCap='round'
  function p(d,fill,edge=ink,w=2){
    let path=paths.get(d)
    if(!path)paths.set(d,path=new Path2D(d))
    if(fill){c.fillStyle=fill;c.fill(path)}
    if(edge){c.lineWidth=w;c.strokeStyle=edge;c.stroke(path)}
  }
  function line(d,col=hi,w=2){p(d,null,col,w)}
  function el(x,y,r,fill,edge,w=1,ry=r){
    c.beginPath();c.ellipse(x,y,r,ry,0,0,tau)
    if(fill){c.fillStyle=fill;c.fill()}
    if(edge){c.strokeStyle=edge;c.lineWidth=w;c.stroke()}
  }
  function at(x,y,r,s,fn){
    c.save();c.translate(x,y);c.rotate(r);c.scale(s,s);fn();c.restore()
  }
  function fan(n,fn){
    for(let i=0;i<n;i++)at(0,0,tau*i/n,1,fn)
  }
  function mirror(fn){fn();c.save();c.scale(-1,1);fn();c.restore()}
  function gradient(...colors){
    const g=c.createLinearGradient(-14,-24,13,26)
    colors.forEach((v,n)=>g.addColorStop(n/(colors.length-1),v))
    return g
  }
  const g=gradient(hi,a,mid),metal=gradient(bone,alt,gold,'#764134')
  const star=()=>p('M0 -25 L6 -6 22 0 6 6 0 25 -6 6 -22 0 -6 -6Z',bone,null)
  const bg=c.createRadialGradient(-4,-2,2,0,0,52)
  bg.addColorStop(0,a);bg.addColorStop(.49,mid);bg.addColorStop(.81,dark);bg.addColorStop(1,ink)
  c.fillStyle=bg;c.fillRect(-40,-40,80,80)
  at(0,0,(seed%7)/7,1,()=>fan(5+seed%5,()=>p('M0 0 L-8 -50 2 -24 7 -50Z',a+'35',null)))
  el(0,0,31,null,hi+'77',.8)
  if(def.passive||def.manual)el(0,0,27,null,hi+'98',1.8)
  function crystal(){
    p('M0 -29 L22 -10 15 15 0 28 -15 15 -22 -10Z',g)
    p('M0 -27 L-8 -8 -20 -10Z M-7 -7 L0 21 5 -8Z',hi,null)
    p('M7 -8 L20 -10 0 26Z',mid,null)
    line('M-19 -9 L19 -9 M-7 -9 L0 -26 7 -9',bone,1.3)
  }
  function arrow(){
    p('M-3 -10 L-3 15 -8 19 -8 30 0 26 8 30 8 19 3 15 3 -10Z',metal)
    p('M0 -33 L13 -5 0 -10 -13 -5Z',g)
    p('M0 -30 L0 -12 -10 -7Z',bone,null)
  }
  function shield(){
    p('M0 -29 L25 -21 22 8 Q19 21 0 32 Q-20 21 -22 8 L-25 -21Z',metal)
    p('M0 -22 L19 -16 16 7 Q14 16 0 24 Q-14 16 -16 7 L-19 -16Z',g)
    p('M0 -21 L17 -15 14 6 0 22Z',mid,null)
    at(0,-1,seed%2*.8,.7,star)
  }
  function book(){
    at(0,0,.24,.98,()=>{
      p('M-23 -22 L13 -30 24 -23 24 22 -13 30 -23 23Z',mid)
      p('M-20 -21 L12 -27 20 -22 -13 -16Z',bone)
      p('M-13 -16 L23 -23 23 22 -13 30Z',g)
      line('M-10 -12 L19 -18 19 18 -10 24Z',gold,2)
      p('M-22 -8 L-14 -3 -14 2 -22 -3Z M-22 11 L-14 16 -14 21 -22 16Z',gold,null)
      at(4,3,.1,.56,star)
    })
  }
  function flame(){
    p('M-6 28 Q-30 20 -19 -9 L-13 1 Q-9 -6 -15 -19 Q-4 -15 0 -6 Q8 -13 2 -32 Q25 -18 16 3 L24 -5 Q29 18 9 28Z',g)
    p('M-2 28 Q-14 22 -7 5 L-3 12 Q6 4 7 -9 Q22 17 4 28Z',bone,null)
  }
  function bolt(){
    p('M-3 -30 L21 -30 4 -7 21 -10 -14 34 -5 6 -21 9Z',g)
    p('M-2 -28 L12 -28 -11 1 4 -1 -9 24 -3 4 -18 6Z',bone,null)
  }
  function wing(){
    p('M-23 23 Q-21 -10 -6 -14 L30 -29 Q25 -13 5 -8 L23 -10 Q18 2 -2 6 L13 5 Q6 15 -8 17 L-19 30Z',g)
    p('M-22 21 Q-18 -9 0 -14 L23 -24 7 -14 -7 -8Z',bone,null)
    line('M-15 12 Q-6 3 10 -1 M-11 17 L3 10',mid,2)
  }
  function skull(){
    p('M-10 26 L-12 15 Q-28 10 -22 -9 Q-22 -28 0 -28 Q26 -28 23 -4 Q25 13 12 15 L10 26Z',metal)
    mirror(()=>{
      p('M-16 -6 L-3 -2 Q-5 10 -15 5Z',ink)
      el(-10,1,3,a)
    })
    p('M0 6 L5 13 -5 13Z',ink,null)
    line('M-4 18 L-4 26 M4 18 L4 26',ink,2)
  }
  function potion(){
    at(0,1,.28*(seed%3-1),1,()=>{
      p('M-7 -30 L7 -30 6 -14 Q31 -1 19 19 Q11 32 -10 26 Q-32 19 -21 -3 L-7 -14Z',g)
      p('M-10 -30 L10 -30 10 -19 -10 -19Z',metal)
      p('M-18 2 Q-9 -4 0 2 T18 2 Q24 26 0 25 Q-25 23 -18 2Z',a,mid,1)
      line('M-9 -10 Q-19 -3 -16 6',bone,3)
      el(-11,11,3,hi);el(7,6,2,bone)
      at(1,12,0,.4,star)
    })
  }
  switch(type){
    case 'scroll':
      at(0,0,.33,1,()=>{
        p('M-19 -24 L16 -24 19 22 -17 22Z',metal)
        p('M-23 -28 H23 V-18 H-23Z M-21 17 H23 V27 H-21Z',g)
        line('M-11 -9 H9 M-11 -2 H4 M-11 5 H-4',mid,2.4)
        el(11,10,9,a,ink,2);at(11,10,0,.32,star)
      })
      break
    case 'book':book();break
    case 'sword':
      at(0,0,.76,1,()=>{
        p('M-4 10 V32 H4 V10Z',mid)
        p('M0 -37 L9 -21 6 15 -6 15 -9 -21Z',g)
        p('M0 -34 L0 11 -4 11 -7 -20Z',bone,null)
        p('M-18 6 L0 11 18 6 15 15 0 20 -15 15Z',metal)
        el(0,15,4,a,ink,1)
      })
      break
    case 'cup':
      p('M-22 -26 H22 Q21 0 4 8 V19 L16 24 V28 H-16 V24 L-4 19 V8 Q-21 2 -22 -26Z',metal)
      mirror(()=>line('M-20 -19 Q-37 -12 -14 1',gold,4))
      at(0,-12,0,.38,crystal)
      break
    case 'coin':
      for(let j=0;j<4;j++)el(-6,19-7*j,22,metal,ink,1.6,8)
      el(10,-6,19,gold,ink,2);el(10,-6,14,'#dc7e32',bone,1.5)
      at(10,-6,0,.52,star)
      break
    case 'wood':
      for(let j=0;j<3;j++)at(-10+j*10,-5+j*6,.68,1,()=>{
        p('M-7 -24 H7 V22 H-7Z',metal)
        el(0,22,7,bone,ink,1.7)
        el(0,22,4,null,mid,1.4)
        line('M-6 2 H6',a,4)
      })
      break
    case 'dice':
      at(0,0,-.34,1,()=>{
        p('M-23 -23 H23 V23 H-23Z',metal)
        for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)if(Math.abs(x)===Math.abs(y))el(x*13,y*13,4,mid)
      })
      break
    case 'tent':
      p('M0 -30 L30 16 20 24 -24 24 -30 16Z',g)
      p('M0 -30 L5 -35 19 -32 18 -22 1 -23Z',gold)
      p('M-13 24 L0 -15 14 24Z',ink)
      line('M0 -22 L-22 14 M0 -22 L21 14',bone,2)
      break
    case 'shield':shield();break
    case 'wing':wing();break
    case 'gem':crystal();break
    case 'key':
      at(0,-1,.73,1,()=>{
        p('M-4 -7 L-4 33 12 33 12 26 5 26 5 21 11 21 11 15 4 15 4 -7Z',metal)
        el(0,-15,14,metal,ink,2);el(0,-15,7,mid,ink,2)
        at(0,-15,0,.3,star)
      })
      break
    case 'boot':
      p('M-19 -25 L7 -28 2 6 22 13 Q29 17 25 25 L-22 25 -15 4Z',g)
      p('M-23 -28 L10 -31 9 -21 -22 -17Z M-20 16 L26 19 24 26 -23 25Z',metal)
      line('M-11 -9 L4 -3 M-11 -2 L3 4',bone)
      break
    case 'eye':
      p('M-32 0 Q0 -34 32 0 Q0 32 -32 0Z',bone)
      el(0,0,14,g,ink,2);el(0,0,5,ink);el(-5,-5,3,bone)
      line('M-23 -16 L-27 -22 M0 -22 V-31 M23 -16 L27 -22',a,3.8)
      break
    case 'potion':potion();break
    case 'poison':skull();at(20,14,.32,.5,potion);break
    case 'skull':skull();break
    case 'fire':flame();break
    case 'bolt':bolt();break
    case 'phoenix':
      mirror(()=>at(10,-1,.05,.79,wing))
      at(0,8,0,.81,flame)
      break
    case 'drop':
      p('M0 -32 C3 -16 22 -6 21 8 C20 36 -20 36 -21 8 Q-22 -3 0 -32Z',g)
      line('M-6 -9 Q-23 14 -5 20',bone,3)
      at(6,5,0,.39,star)
      break
    case 'heal':
      p('M-8 -28 H8 V-8 H28 V8 H8 V28 H-8 V8 H-28 V-8 H-8Z',g)
      p('M-4 -25 H1 V0 H-23 V-4 H-4Z',bone,null)
      at(0,0,.77,.71,star)
      break
    case 'hammer':
      at(1,1,.68,1,()=>{
        p('M-5 -7 H5 V32 H-5Z',metal)
        p('M-26 -24 H26 V-3 H-26Z',g)
        line('M-20 -20 H20 M-16 -22 V-5 M16 -22 V-5',bone,2)
        at(0,-13,0,.34,star)
      })
      break
    case 'banner':
      line('M-18 30 V-29',gold,5)
      p('M-17 -23 Q2 -30 26 -18 L16 -7 24 9 Q2 0 -17 7Z',g)
      el(-18,-29,5,bone,ink,1.7);at(1,-9,0,.48,star)
      break
    case 'heart':
      p('M0 29 C-50 -7 -18 -37 0 -17 C19 -37 50 -7 0 29Z',g)
      line('M-18 -5 Q-17 -18 -8 -15',bone,3)
      line('M-28 4 H-10 L-5 -4 2 13 8 3 H29',hi,2.6)
      break
    case 'moon':
      p('M13 -27 C-37 -37 -42 29 1 28 Q22 28 29 3 C9 21 -26 -7 13 -27Z',g)
      at(11,-9,0,.64,star)
      break
    case 'paw':
      p('M-20 23 Q-28 17 -8 0 Q0 -8 9 0 Q37 31 11 24 Q0 19 -9 24Z',g)
      for(let n=0;n<4;n++)el(-23+n*15,n===0||n===3?-9:-19,6,hi,ink,2,8)
      break
    case 'summon':
      p('M-26 20 L-17 9 -7 6 -17 -7 -12 -23 0 -29 14 -24 17 -7 7 6 20 10 28 22 0 29Z',g)
      p('M-19 -21 L0 -12 19 -21 12 -5 0 4 -13 -5Z',dark)
      line('M-11 -10 L-5 -7 M11 -10 L5 -7',bone,2)
      at(0,15,0,.43,star)
      break
    case 'portal':case 'blink':
      el(0,0,18,ink,a,5,28);el(0,0,13,mid,hi,2,24)
      if(type==='blink')at(2,1,1.2,.93,arrow)
      else at(0,0,0,.73,star)
      break
    case 'mirror':
      at(-13,2,-.4,.74,crystal);at(13,2,.4,.74,crystal);at(0,-4,0,.74,crystal);break
    case 'mine':
      fan(8,()=>p('M-5 -14 L0 -30 5 -14Z',metal))
      el(0,0,19,g,ink,2);el(0,0,11,mid,bone,1.6);at(0,0,0,.45,star);break
    case 'staff':
      at(0,0,.62,1,()=>{
        line('M0 34 V-8',gold,6)
        p('M-17 -23 L0 -8 17 -23 12 -7 0 3 -12 -7Z',metal)
        at(0,-19,0,.5,crystal)
      })
      break
    case 'arrow':at(0,0,.68,1,arrow);break
    case 'fan':for(let k=-1;k<=1;k++)at(k*11,2+Math.abs(k)*6,k*.56,.8,arrow);break
    case 'wave':
      p('M-31 13 Q-1 16 -5 -12 Q-7 -29 -19 -19 C-7 -42 31 -21 22 8 L32 3 Q19 40 -31 13Z',g)
      line('M-13 15 Q12 11 7 -12 M-9 20 Q12 20 19 3',bone,2)
      break
    case 'storm':
      fan(5,()=>p('M0 -2 Q-3 -28 25 -20 Q6 -13 0 -2Z',g,hi,1))
      at(0,0,.5,.5,star);break
    case 'rain':
      for(let k=-1;k<=1;k++)at(k*15,-4+k*5,3.68,.7,arrow)
      break
    case 'stun':
      for(let k=1;k<=3;k++)el(0,11,k*10,null,k%2?a:hi,3,k*4)
      at(0,-9,0,.9,star);break
    case 'meteor':
      p('M-25 -4 L13 -31 10 -18 31 -27 16 -6 26 -8 -1 23Z',g)
      el(-12,10,16,mid,hi,3);at(-12,10,0,.6,star);break
    case 'chain':
      at(0,0,.73,1,()=>{
        for(let k=-1;k<=1;k++)el(0,k*17,8,null,k===0?gold:hi,4,14)
      })
      break
    case 'ice':
      fan(6,()=>line('M0 0 V-30 M-7 -23 L0 -15 7 -23',hi,3))
      at(0,0,0,.42,crystal)
      break
    case 'seal':
      fan(6+seed%3,()=>p('M0 -31 L7 -14 0 -4 -7 -14Z',g,ink,1))
      el(0,0,11,mid,bone,2);at(0,0,0,.42,star);break
    default:
      at(0,0,.75,1,star);at(0,0,0,1.35,star);el(0,0,5,a);break
  }
  for(let n=0;n<5;n++){
    const angle=(seed%137+n*79)*tau/137
    at(Math.cos(angle)*32,Math.sin(angle)*32,0,n===0?.21:.07+(n%2)*.05,star)
  }
  c.restore()
}
const ink='#100f21',bone='#fff5cf',tau=Math.PI*2
const designs=[
  'sun','wind','trap','ram','magma','storm','saint','wolf','echo','ice',
  'oni','oracle','raven','blizzard','scout','shade','dusk','rose','dew',
  'oak','tide','fumes','smith','spark','coal','phoenix','thunder','zenith'
]
const tones=[
  ['#ffd4ad','#db8059','#723946'],['#b97d56','#88443b','#482030'],
  ['#92654f','#68383b','#351c30'],['#d5e0fc','#9285ca','#493d7a'],
  ['#9de9ed','#46a8ca','#28507a'],['#a9d4bf','#4c9298','#25455d']
]
const manes=[
  ['#ffe6b4','#d58444','#662938'],['#ffb479','#cb4729','#571e37'],
  ['#ad8392','#53354c','#211931'],['#fffdf3','#abd2ef','#4b5a93'],
  ['#a0e3c9','#299f8b','#173554'],['#dbb8ff','#9367be','#32265e']
]
const metallic=['#fff8cb','#e2a554','#874029','#3a2231']
const silver=['#f2ffff','#a2c3dd','#455180','#211d39']
function mix(a,b,f){
  return '#'+[1,3,5].map(i=>Math.round(parseInt(a.slice(i,i+2),16)*(1-f)+parseInt(b.slice(i,i+2),16)*f).toString(16).padStart(2,'0')).join('')
}
export function drawPortrait(ctx,hero,index,size){
  if(!(size>0))return
  const i=designs[index]?index:({knight:0,ranger:14,mage:13}[hero?.look]??0)
  const accent=/^#[0-9a-f]{6}$/i.test(hero?.color)?hero.color:'#f1ca67'
  if(typeof OffscreenCanvas!=='undefined' && size<=224){
    const key=i+accent
    let thumb=painted.get(key)
    if(!thumb){
      thumb=new OffscreenCanvas(320,320)
      paint(thumb.getContext('2d'),accent,i,320)
      if(painted.size>=64)painted.delete(painted.keys().next().value)
      painted.set(key,thumb)
    }
    ctx.save();ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high'
    ctx.drawImage(thumb,0,0,size,size);ctx.restore()
  }else paint(ctx,accent,i,size)
}
function paint(c,a,i,size){
  c.save()
  c.scale(size/120,size/120)
  c.beginPath();c.rect(0,0,120,120);c.clip()
  c.lineJoin='round';c.lineCap='round'
  const kind=designs[i]
  const is=(...k)=>k.includes(kind)
  const bright=mix(a,'#ffffff',.65),shade=mix(a,ink,.56),deep=mix(a,ink,.81)
  const metal=is('wind','storm','echo','ice','blizzard','dusk','tide','thunder','zenith')?silver:metallic
  function p(d,fill,edge=ink,width=1.6){
    let path=paths.get(d)
    if(!path)paths.set(d,path=new Path2D(d))
    if(fill){c.fillStyle=fill;c.fill(path)}
    if(edge){c.lineWidth=width;c.strokeStyle=edge;c.stroke(path)}
  }
  function grad(y1,y2,...colors){
    const g=c.createLinearGradient(36,y1,61,y2)
    colors.forEach((v,n)=>g.addColorStop(n/(colors.length-1),v))
    return g
  }
  function ellipse(x,y,rx,ry,col,edge,w=.8){
    c.beginPath();c.ellipse(x,y,rx,ry,0,0,tau)
    if(col){c.fillStyle=col;c.fill()}
    if(edge){c.lineWidth=w;c.strokeStyle=edge;c.stroke()}
  }
  function both(fn){
    fn()
    c.save();c.translate(120,0);c.scale(-1,1);fn();c.restore()
  }
  function at(x,y,r,scale,fn){
    c.save();c.translate(x,y);c.rotate(r);c.scale(scale,scale);fn();c.restore()
  }
  function gem(x,y,r,col=a){
    at(x,y,0,r,()=>{
      p('M0 -1.32 L.85 0 0 1.32 -.85 0Z',col,ink,.23)
      p('M0 -1.3 L0 0 -.83 0Z','#ffffffcd',null)
      p('M0 1.3 L0 0 .83 0Z','#14152b99',null)
    })
  }
  function star(x,y,r,col=bone){
    at(x,y,0,r,()=>p('M0 -1 L.14 -.18 .82 0 .14 .16 0 1 -.14 .16 -.82 0 -.14 -.18Z',col,null))
  }
  function glow(x,y,r,col){
    const g=c.createRadialGradient(x,y,0,x,y,r)
    g.addColorStop(0,col);g.addColorStop(1,col.slice(0,7)+'00')
    ellipse(x,y,r,r,g)
  }
  const steel=grad(25,84,...metal),cloth=grad(22,108,a,shade,deep,ink)
  const voidG=grad(15,77,shade,'#29223c',ink)
  c.fillStyle=grad(-10,120,'#111127',deep,shade,'#161225')
  c.fillRect(0,0,120,120)
  glow(56,60,63,a+'b3')
  ellipse(60,61,49,49,null,bright+'9b',.7)
  ellipse(60,61,45,45,null,a+'76',1.8)
  for(let n=0;n<24;n++)at(60,61,n*tau/24,1,()=>{
    p('M-1 -49 L0 -53 1 -49 0 -45Z',n%3===0?bright:a+'8f',null)
  })
  for(let n=0;n<32;n++)star((i*71+n*47)%120,(n*n*17+i*53+n*3)%111,n%5?.7:2,bright+'bd')
  const flame=(x,y,r,s,col,tip)=>at(x,y,r,s,()=>{
    p('M0 1 C-15 -4 -5 -18 -11 -28 Q-4 -26 -4 -21 C-3 -35 7 -33 4 -46 Q17 -32 8 -19 Q13 -20 14 -25 Q17 -6 0 1Z',col,null)
    p('M0 0 Q-6 -6 -3 -20 L1 -15 Q7 -19 6 -28 Q15 -10 0 0Z',tip,null)
  })
  if(is('spark','magma','oni','coal','phoenix'))both(()=>{
    flame(31,83,-.47,1.52,'#ba353b','#f98a41')
    flame(27,89,-.59,.88,'#ffb03d',bone)
    flame(47,45,-.5,1.01,'#f15634','#ffd077')
  })
  function feather(x,y,rot,s,col,light){
    at(x,y,rot,s,()=>{
      p('M0 0 Q-15 -11 0 -40 Q6 -29 6 -20 L3 -16 7 -17 Q9 -7 0 0Z',col,ink,1.1)
      p('M0 -1 Q-7 -18 0 -38 L-2 -18 4 -24 -2 -12Z',light,null)
    })
  }
  function wings(col,light){
    both(()=>{
      feather(30,53,-.57,1.35,col,light)
      feather(30,61,-.87,1.03,col,light)
      feather(28,66,-1.02,.76,col,light)
    })
  }
  function horns(){
    both(()=>{
      p('M42 39 C20 34 8 20 10 5 Q-1 35 17 51 L31 62Z',steel)
      p('M10 9 Q5 33 33 44 L24 50 Q5 41 10 9Z',metal[0],null)
      p('M15 42 L23 34 M21 47 L29 37 M26 51 L35 40',null,ink,1.2)
    })
  }
  function antlers(){
    both(()=>{
      p('M44 44 Q26 28 27 9 L22 23 Q13 18 13 5 Q9 18 19 29 Q9 28 3 19 Q7 35 24 36 L36 53Z',steel)
      p('M35 42 Q21 31 16 21 L27 30Z',bone,null)
    })
  }
  if(is('wind','oni','echo','thunder'))horns()
  if(is('oak','dew'))antlers()
  if(is('sun','storm','raven','dusk','zenith','phoenix'))wings(is('raven')?deep:steel,is('raven')?shade:metal[0])
  if(is('saint','zenith','thunder'))for(let n=0;n<13;n++)
    at(60,60,(n-6)*.23,1,()=>p('M0 -60 L2 -45 0 -32 -2 -45Z',bone,null))
  if(is('wind','scout','shade')){
    p('M48 38 C38 -5 72 0 95 19 Q110 36 118 16 Q114 49 81 36 L93 43Z',grad(2,42,a,shade,ink))
    p('M52 22 Q65 4 87 20 Q73 14 67 21 Q75 12 52 22Z',bright,null)
  }
  if(is('scout','rose','trap','spark'))for(let n=0;n<3;n++)at(23+n*3,84,-.25+n*.16,1,()=>{
    p('M-1 -36 L-1 14 2 14 2 -36Z',metal[1],ink,1)
    p('M-4 -45 L0 -40 4 -45 4 -34 0 -30 -4 -34Z',a,ink,1)
  })
  // Collar, mantle and layered shoulder plates.
  p('M-8 128 Q-4 93 29 85 L17 68 Q48 72 60 81 Q74 72 104 66 L92 85 Q125 95 128 128Z',voidG)
  both(()=>{
    p('M1 118 L5 96 24 85 35 88 60 114 60 126Z',cloth)
    p('M24 85 L11 97 5 113 1 98Z',a,null)
    p('M18 96 L4 121 18 113 28 122 38 107Z',deep)
    p('M3 121 L17 103 34 117',null,metal[1],2)
    p('M60 106 Q39 101 17 77 Q37 82 48 78 L60 93Z',steel)
    p('M60 115 L29 92 44 110Z',a,null)
  })
  const mantle=is('storm','saint','ice','oracle','raven','blizzard','dew','tide','coal','zenith')
  const fur=is('ram','wolf','scout','smith','thunder','rose')
  if(mantle){
    p('M-3 124 L-2 104 Q10 88 34 85 L61 103 83 84 Q102 82 124 102 L124 124Z',voidG)
    both(()=>{
      p('M-4 122 Q9 107 12 94 L39 83 58 112 50 126Z',cloth)
      p('M5 120 Q22 94 33 93 L18 109 34 102 29 111Z',shade,null)
      p('M-2 105 Q25 84 54 106 L60 114 Q32 93 -2 109Z',metal[1],ink,1)
      for(let n=0;n<6;n++)ellipse(8+n*7,105+Math.pow(n-2,2)*.7,1.2,1.4,metal[0])
    })
  }else if(fur){
    const pale=is('smith','thunder','wolf','rose')
    const f=pale?'#eee9d9':'#cb955c',g=pale?'#928899':'#804634'
    both(()=>{
      p('M60 107 L35 84 2 76 9 88 -6 92 7 96 -9 114 14 109 10 119 27 114 42 125 60 124Z',grad(86,119,f,g,deep))
      p('M6 80 L20 96 10 93 27 108 22 101 43 114 31 98Z',f,null)
      p('M13 85 L23 91 19 83 45 97 38 101 51 115 31 105Z',g,null)
    })
  }else if(is('trap','shade','fumes','spark','wind')){
    p('M-4 122 L1 97 13 83 46 92 86 83 117 91 127 125Z',grad(84,127,'#93634a','#453443',ink))
    both(()=>{
      p('M0 109 L13 95 47 103 52 117 16 107 -3 120Z',metal[2])
      p('M23 104 L33 107 36 97 26 94Z',metal[1])
      p('M6 84 Q12 71 30 77 L53 92 61 114 Q14 106 6 84Z',cloth)
      p('M14 79 Q12 88 36 99 L24 86Z',a,null)
    })
  }else if(is('oak','phoenix','dusk','echo')){
    both(()=>{
      for(let n=0;n<3;n++)feather(37+n*2,110+n*7,-.85,.99,cloth,bright)
    })
  }else{
    both(()=>{
      p('M-5 119 Q0 77 19 82 Q43 90 44 109 L8 105Z',steel)
      p('M0 100 Q13 75 29 92 L15 87Z',bone,null)
      p('M-1 116 Q14 86 43 111',null,metal[2],4)
      gem(18,96,4)
    })
  }
  function veil(col=cloth){
    p('M32 64 Q60 76 88 64 L80 88 62 103 42 94Z',col)
    p('M33 67 Q50 79 82 70 Q58 84 47 88 L59 96 42 90Z',shade,null)
    p('M38 71 Q56 77 76 72',null,a,1.1)
    p('M48 85 L78 75 58 86Z',ink,null)
  }
  function eyes(z=60,col=a){
    both(()=>{
      glow(46,z,12,col+'a6')
      at(45,z,.17,1,()=>{
        p('M-10 -2 L10 -1 Q4 7 -6 2Z',col,ink,.9)
        p('M-7 -1 L8 0 Q2 3 -5 1Z',bone,null)
      })
    })
  }
  function hood(){
    p('M14 101 L22 70 Q11 29 61 10 Q108 29 98 68 L110 104 81 89 60 98 35 88Z',cloth)
    p('M22 93 Q21 43 60 27 Q94 44 98 93 L74 82 60 94 40 85Z',ink)
    p('M20 78 Q23 39 60 22 Q94 38 100 77',null,a,2)
    p('M21 57 Q24 27 60 13 L49 25 42 25Z',bright,null)
  }
  function crown(n,col=steel,top=bone){
    for(let k=-n;k<=n;k++)at(60,56,k*.245,k%2?.88:1,()=>{
      p('M0 -52 L8 -26 0 -10 -8 -26Z',col,ink,1.1)
      p('M0 -50 L0 -26 -6 -26Z',top,null)
    })
    p('M30 35 Q56 38 60 45 Q74 37 90 35 L61 53Z',steel)
    gem(60,44,5.3)
  }
  function moon(x,y,r){
    at(x,y,0,r,()=>{
      p('M-1 -.8 C-1.6 1.4 1.5 1.4 1 -.8 C.81 .43 -.8 .43 -1 -.8Z',bone,ink,.11)
    })
    star(x,y-r*.21,r*.56,a)
  }
  function face(skin,hair,style='long',female=true){
    const [hi,mid,dark]=tones[skin],[sheen,hue,low]=manes[hair]
    const locks=grad(20,86,sheen,hue,low)
    if(style!=='hood'){
      p('M22 98 L28 67 Q10 15 62 17 Q109 17 94 72 L101 102 83 92 77 105 53 89 25 109 33 90Z',locks)
      both(()=>p('M27 86 L34 62 47 76 24 100 30 88Z',hue,null))
    }
    if(is('storm','scout','dew','tide','dusk','zenith','ice','oracle'))both(()=>{
      p('M37 54 L10 42 Q17 63 38 71Z',mid)
      p('M33 58 L17 48 29 63Z',dark,null)
      ellipse(28,66,2.1,3,metal[1],ink)
      gem(28,73,2.4)
    })
    p('M45 73 L44 90 60 103 76 90 73 70Z',dark)
    p(female?'M33 44 Q35 27 59 26 Q88 25 87 49 L82 72 Q76 85 60 91 Q42 84 38 72Z':
      'M31 43 Q31 24 57 21 Q89 23 89 47 L84 75 73 88 59 93 41 85 34 75Z',grad(30,87,hi,mid,dark))
    p('M35 46 L65 37 57 56 59 66 45 68 38 64Z',hi+'99',null)
    p('M79 44 L67 51 84 55 76 64 79 69 70 82 81 74 87 48Z',dark+'bc',null)
    both(()=>{
      p('M36 58 Q42 52 55 58 L53 64 43 64Z',dark+'93',null)
      p(female?'M36 55 Q46 57 50 58 L55 61 Q47 67 36 55Z':'M37 57 L55 60 Q48 67 37 57Z',bone,ink,1)
      ellipse(47,60.3,2.85,3.05,a,ink,.8)
      ellipse(47,60.4,1.25,2.4,ink)
      ellipse(46,59.2,.9,.85,bone)
      p(female?'M36 54 Q42 48 55 55 L54 57 43 53Z':'M34 50 Q42 47 56 55 L54 58 39 54Z',low,null)
      p('M40 65 L46 68 41 68Z',hi,null)
      if(is('scout','trap','spark'))for(let j=0;j<3;j++)ellipse(42+j*3,68+j%2, .75,.75,dark)
    })
    p('M60 57 L64 69 59 71 55 69 60 68Z',dark+'bf',null)
    p('M57 64 L59 59 59 68 56 68Z',hi,null)
    p('M52 76 L59 74 62 75 69 74 Q60 81 52 76Z',female?'#913552':dark,null)
    p('M55 77 Q60 78 65 76',null,hi,1)
    p('M56 82 Q60 84 65 81 L60 86Z',mid,null)
    if(style==='hood')return
    if(style==='curl'){
      for(let j=0;j<11;j++){
        const t=(j-5)*.32,x=60+30*Math.sin(t),y=51-27*Math.cos(t)
        ellipse(x,y,10+j%3,12,grad(y-12,y+10,sheen,hue,low),ink,1)
        pCurl(x,y,sheen)
      }
    }else if(style==='crop'){
      p('M31 54 L24 30 32 32 29 20 38 23 44 11 56 19 67 9 73 18 86 13 83 27 96 25 88 53 79 42 66 37 51 46 53 38 39 43 Z',locks)
      p('M30 24 L46 31 46 15 53 28 70 16 61 30 80 20 65 33 41 36Z',sheen,null)
    }else if(style==='bob'){
      p('M26 80 Q14 11 61 17 Q104 15 94 81 L83 73 77 43 74 51 61 46 59 35 52 47 39 48 36 72Z',locks)
      p('M32 57 Q32 25 54 24 L45 30 49 30 36 46Z',sheen,null)
      p('M73 27 Q89 37 88 60 L86 42Z',sheen,null)
    }else{
      p('M23 91 Q29 75 25 54 Q17 19 56 17 Q98 12 94 58 L98 84 Q77 76 75 35 Q68 47 49 49 L58 42 Q36 49 37 67 Q40 85 29 92 L32 80Z',locks)
      p('M27 59 Q29 24 65 23 L53 31 61 30 Q42 37 33 51 L40 38Z',sheen,null)
      p('M80 34 L94 76 86 65Z',hue,null)
    }
  }
  function pCurl(x,y,col){at(x,y,.2,1,()=>p('M-7 -2 Q-6 -11 3 -8 L-1 -7 5 -6 Q-3 -6 -7 -2Z',col,null))}
  function goggles(y,col){
    at(60,y,0,1,()=>{
      p('M-36 -6 L37 -6 37 5 -36 5Z',deep)
      for(const x of [-15,15]){
        ellipse(x,0,12,11,metal[2],ink,2)
        ellipse(x,-1,11,10,metal[1],ink,1)
        const lens=c.createLinearGradient(x-6,-7,x+5,5)
        lens.addColorStop(0,bright);lens.addColorStop(.4,col);lens.addColorStop(1,deep)
        ellipse(x,-1,8.5,8,lens,ink,1.3)
        at(x,0,0,1,()=>p('M-6 0 Q-6 -7 2 -7 L-3 -3 1 -4Z',bone,null))
      }
    })
  }
  function beard(n){
    const [light,hue,low]=manes[n]
    both(()=>{
      p('M31 59 L39 71 Q48 76 60 77 L60 117 44 105 46 110 26 97 34 94 26 79 32 80Z',grad(62,107,hue,low),ink,1.3)
      p('M32 71 Q44 78 43 83 L39 84 51 101 33 90 41 92Z',hue,null)
      p('M59 72 Q50 68 42 78 L34 82 Q49 84 60 77Z',light)
    })
    p('M49 85 L60 80 72 84 65 102 60 116 52 100Z',grad(80,109,light,hue,low))
    p('M54 87 L59 87 60 105Z',light,null)
    if(is('smith','thunder'))p('M51 94 L69 94 67 100 53 100Z',metal[1])
  }
  function helm(col=steel){
    p('M29 76 L28 50 Q27 17 61 19 Q94 23 92 55 L89 78 72 94 59 100 42 89Z',col)
    p('M32 50 Q38 27 54 27 L44 36 54 31 45 43Z',metal[0],null)
    p('M32 52 L59 58 89 51 82 73 61 84 40 74Z',ink)
    both(()=>{
      p('M22 44 L56 55 52 60 27 53 33 70 44 76 48 95 27 84Z',col)
      p('M23 45 L50 54 33 51Z',bright,null)
      p('M33 73 L43 80 44 90Z',deep,null)
    })
    eyes(62)
    p('M59 54 L73 73 60 96 47 73Z',col)
    p('M60 58 L60 87 52 72Z',metal[0],null)
    p('M47 70 L60 82 72 70 67 90 60 97 53 90Z',deep)
    p('M51 76 L56 81 56 90 M69 76 L64 81 64 90',null,a,1.2)
    gem(60,48,5)
  }
  function beak(col=steel){
    p('M41 73 L60 60 79 73 66 91 60 105 53 88Z',col)
    p('M60 63 L60 99 53 82 47 74Z',metal[0],null)
    p('M49 73 L55 72 52 76Z M71 73 L65 72 68 76Z',ink,null)
  }
  function beast(){
    p('M30 52 L10 42 16 62 36 69 39 82 32 95 60 109 86 96 82 81 87 70 105 61 110 42 90 53 Q89 19 60 21 Q30 23 30 52Z',voidG)
    both(()=>{
      p('M16 49 L37 58 33 65 23 61Z',shade,null)
      p('M30 45 L57 56 53 64 31 56Z',steel)
      p('M37 63 L53 69 40 83 32 75Z',shade,null)
    })
    eyes(62)
    p('M35 73 Q59 59 85 73 L81 89 Q60 103 39 90Z',grad(61,95,shade,deep,ink))
    p('M43 83 Q60 75 77 83 L69 91 51 91Z',ink)
    both(()=>{
      p('M40 89 Q26 81 27 66 Q33 77 46 78Z',bone)
      p('M44 74 L52 75 54 79Z',ink,null)
    })
  }
  switch(kind){
    case 'sun':
      helm()
      p('M60 53 L44 11 60 19 76 11Z',steel)
      p('M60 49 L53 19 60 26Z',bone,null)
      gem(60,35,7,'#eb642b')
      break
    case 'wind':
      helm(voidG);veil()
      p('M59 47 Q30 49 17 10 Q21 56 60 55 Q102 54 104 10 Q90 48 59 47Z',steel)
      gem(60,47,5)
      break
    case 'trap':face(2,1,'curl');goggles(37,'#4de1da');break
    case 'ram':
      beast()
      both(()=>{
        p('M48 38 C34 5 1 13 4 46 C6 69 33 71 32 46 Q16 58 17 38 Q21 26 34 50Z',steel)
        p('M9 49 Q4 24 25 22 Q10 29 9 49Z',bone,null)
        p('M12 17 L20 33 M24 15 L26 32 M34 20 L31 37 M5 32 L16 36',null,metal[2],1.6)
      })
      gem(60,43,9)
      break
    case 'magma':
      flame(60,65,.04,1.4,'#ff4a24','#ffc93e')
      helm(voidG)
      p('M31 24 L48 33 60 17 72 38 90 23 79 46 64 53 59 67 45 43Z',deep)
      p('M58 25 L54 41 65 40 59 61 M34 42 L42 47 39 51 M76 52 L84 41',null,a,2)
      break
    case 'storm':
      face(3,3,'bob')
      p('M23 32 L52 37 64 22 70 33 98 28 63 45 58 37 47 44Z',steel)
      p('M66 21 L54 39 61 39 55 54 70 33 63 33Z',bone,shade,1)
      break
    case 'saint':hood();face(2,3,'crop',false);beard(3);star(60,43,7);break
    case 'wolf':
      hood();face(1,2,'hood',false)
      p('M19 11 L43 24 Q60 19 77 24 L101 11 87 54 80 43 60 53 40 43 32 55Z',grad(4,48,'#ede5cf','#847c74','#382f40'))
      both(()=>p('M26 21 L40 30 32 41Z',deep))
      eyes(36)
      p('M51 43 L69 43 60 52Z',ink)
      veil()
      break
    case 'echo':
      helm()
      both(()=>p('M57 51 L35 45 21 21 35 29 46 17Z',voidG))
      p('M42 69 L49 86 52 73 M78 69 L71 86 68 73',bone,ink,1)
      moon(60,34,11)
      break
    case 'ice':face(4,3);crown(3,grad(10,48,bone,a,shade));break
    case 'oni':beast();crown(1,voidG,a);break
    case 'oracle':
      hood();face(1,5,'hood')
      p('M28 49 Q55 58 92 47 L86 63 59 68 32 62Z',voidG)
      p('M30 52 Q53 61 91 50 M34 61 L60 66 85 62',null,metal[1],1.4)
      gem(60,58,5)
      both(()=>gem(42,68,2.5))
      moon(60,30,12)
      break
    case 'raven':
      hood();eyes(55);beak()
      for(let n=-2;n<=2;n++)feather(60+n*8,46,n*.34,1-n%2*.08,voidG,a)
      gem(60,42,6)
      break
    case 'blizzard':
      face(0,3,'long',false);beard(3)
      p('M6 48 Q18 37 32 37 L43 16 87 4 103 19 79 16 88 39 Q103 40 115 52 Q60 43 6 48Z',cloth)
      p('M32 38 L35 31 85 30 88 39Z',metal[1])
      p('M9 47 Q62 39 110 51',null,a,2)
      gem(62,36,6)
      break
    case 'scout':
      face(1,0)
      p('M27 31 Q54 45 94 27 L89 40 Q62 53 27 42Z','#bd4132')
      gem(54,41,4)
      feather(80,38,.68,1,a,bright)
      break
    case 'shade':
      hood();face(5,2,'hood',false);veil()
      p('M26 33 Q63 13 94 32 L87 58 32 43Z',voidG)
      p('M33 35 Q65 28 90 45 L74 41 82 46Z',a,null)
      p('M60 50 L93 51 82 69 63 66Z',ink)
      p('M77 52 L69 68',null,a,1.5)
      break
    case 'dusk':case 'zenith':
      face(3,kind==='dusk'?5:3)
      if(kind==='dusk')veil()
      else crown(2)
      moon(60,32,14)
      both(()=>p('M33 60 L43 66 37 72Z',a,ink,.8))
      break
    case 'rose':
      hood();face(0,1,'hood')
      both(()=>{
        p('M22 47 L26 10 47 28 34 51Z',cloth)
        p('M28 20 L39 31 29 39Z',bright,null)
        p('M26 35 L54 55 33 52 46 70 24 62Z',shade)
      })
      gem(60,34,6)
      break
    case 'dew':
      face(2,4)
      both(()=>{
        for(let n=0;n<5;n++)at(36,37,n*tau/5,1,()=>ellipse(0,-5,3.5,6,bone,shade,.7))
        ellipse(36,37,3,3,metal[1])
        gem(45,69,2)
      })
      break
    case 'oak':
      beast()
      both(()=>{
        p('M39 17 L57 39 57 70 49 63 24 53 34 49 23 24 43 38Z',grad(21,62,'#efa960','#754735','#382734'))
        p('M39 25 L49 51 31 39 40 52 53 56Z',a,null)
        feather(44,40,-.7,.76,shade,a)
      })
      p('M42 68 L60 76 79 68 68 100 61 112 56 100 53 105Z',grad(65,105,'#c3844c','#58382f'))
      gem(60,80,5)
      break
    case 'tide':
      face(4,4,'bob')
      both(()=>{
        p('M31 49 L7 27 12 53 30 67Z',cloth)
        p('M30 57 L9 32 M31 60 L14 50',null,a,1.3)
      })
      p('M25 25 Q39 48 60 27 Q75 47 96 23 Q78 55 60 44 Q37 52 25 25Z',steel)
      ellipse(60,37,6,8,bright,shade,1.2)
      break
    case 'fumes':
      hood()
      p('M25 34 L35 23 39 28 53 10 60 23 81 14 79 26 92 26 81 45 36 49Z',steel)
      goggles(55,a);veil(voidG)
      for(const x of [44,76]){
        ellipse(x,80,9,10,metal[1],ink,1.8)
        ellipse(x,80,6,7,deep,ink,1)
        for(let k=-1;k<=1;k++)ellipse(x+3*k,80,.8,4,a)
      }
      gem(60,72,5)
      break
    case 'smith':case 'thunder':
      face(1,kind==='smith'?1:3,'crop',false)
      beard(kind==='smith'?1:3)
      p('M24 56 L23 38 33 40 Q37 16 60 17 Q85 17 88 39 L97 36 95 55 60 48Z',steel)
      p('M38 33 L56 16 52 30Z',bone,null)
      if(kind==='smith')goggles(37,a)
      else {crown(2);eyes(59)}
      break
    case 'spark':
      face(0,1,'crop',false)
      p('M25 46 L24 33 43 36 60 27 78 37 96 29 90 46 60 41Z',steel)
      gem(60,38,7,'#f75427')
      veil()
      break
    case 'coal':
      hood()
      p('M24 51 L13 16 40 35 60 12 80 35 107 16 96 51 60 40Z',voidG)
      p('M39 48 L48 69 43 75 56 93 M84 45 L68 73 78 71 61 99',null,a,1.6)
      eyes(56,'#ff8641')
      flame(60,47,.1,.76,'#db3f28','#ffeb86')
      break
    case 'phoenix':
      helm(voidG);beak()
      for(let n=-2;n<=2;n++)flame(60+n*9,51,n*.4,1,'#ff7229','#ffe26f')
      gem(60,43,7,'#ee4025')
      break
  }
  if(!is('blizzard','saint','smith','thunder','oak','raven','phoenix')){
    p('M47 111 L60 104 74 111 60 120Z',metal[1])
    gem(60,111,5)
  }
  glow(14,32,48,bright+'23')
  glow(102,97,46,a+'39')
  star(16,87,4);star(105,28,2.7)
  c.restore()
}

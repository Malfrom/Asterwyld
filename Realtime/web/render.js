// Hand-drawn sprites. Local coordinates are relative to the feet, facing right.
// Cache geometry, not painted pixels, so details stay sharp at any camera scale.
const paths = new Map()
const TAU = Math.PI * 2, ink = '#100f23', light = '#fff6d2'
const {sin, cos, min, max, abs, atan2, PI} = Math
function path(c,d,fill,edge=ink,width=2) {
  let p = paths.get(d)
  if (!p) paths.set(d,p = new Path2D(d))
  if (edge) { c.strokeStyle=edge; c.lineWidth=width; c.stroke(p) }
  if (fill) { c.fillStyle=fill; c.fill(p) }
}
function oval(c,x,y,rx,ry,col) {
  c.beginPath(); c.ellipse(x,y,rx,ry,0,0,TAU); c.fillStyle=col; c.fill()
}
function ring(c,x,y,r,col,w=1,start=0,end=TAU) {
  c.beginPath(); c.arc(x,y,r,start,end)
  c.strokeStyle=col; c.lineWidth=w; c.stroke()
}
function shade(c,top,bottom,a,b) {
  const g=c.createLinearGradient(-5,top,5,bottom)
  g.addColorStop(0,a); g.addColorStop(1,b)
  return g
}
function glow(c,x,y,r,color,strength=.5) {
  c.save()
  c.globalAlpha *= strength
  c.globalCompositeOperation='lighter'
  const g=c.createRadialGradient(x,y,0,x,y,r)
  g.addColorStop(0,color); g.addColorStop(1,'transparent')
  c.fillStyle=g; c.fillRect(x-r,y-r,2*r,2*r)
  c.restore()
}
function star(c,x,y,r,col,angle=0) {
  c.save(); c.translate(x,y); c.rotate(angle); c.scale(r,r)
  path(c,'M0 -1 L.19 -.19 1 0 .19 .19 0 1 -.19 .19 -1 0 -.19 -.19Z',col,null)
  c.restore()
}
function boots(c,stride,trim) {
  for(const s of [-1,1]) {
    c.save(); c.translate(s*(6+stride),min(0,s*stride*.74))
    path(c,'M-4 -14 L4 -14 4 -6 Q10 -4 7 0 L-5 0Z','#333047')
    path(c,'M-5 -12 L5 -12 4 -7 0 -5 -5 -8Z',trim)
    path(c,'M-4 -11 L3 -11 -4 -9Z',light,null)
    c.restore()
  }
}
function knight(c,t,action) {
  const gold=shade(c,-52,-31,'#fff2a1','#bd6625')
  const mail=shade(c,-49,-32,'#ecfbff','#6986ac')
  // Cuirass, gorget, pauldron and sword arm.
  path(c,'M-13 -32 L13 -32 10 -19 14 -11 4 -9 0 -14 -5 -9 -15 -12 -10 -21Z','#d59239')
  path(c,'M-11 -29 L11 -29 8 -20 1 -16 -8 -20Z','#ffffcf')
  path(c,'M0 -27 L12 -31 9 -21 1 -17Z','#e7a545',null)
  path(c,'M-8 -17 L8 -17 7 -6 0 -3 -7 -6Z','#194275')
  star(c,0,-12,4,'#ffd475')
  oval(c,13,-24,7,7,ink); oval(c,13,-24,6,6,'#edb243')
  c.save(); c.translate(18,-16); c.rotate(.31+action*1.52+.04*sin(t*3))
  path(c,'M-2 7 L-2 -6 -5 -10 -3 -27 0 -34 4 -27 5 -10 2 -6 2 7Z','#b7dae8',ink,3)
  path(c,'M0 -32 L0 -8 -4 -11 -3 -26Z','white',null)
  path(c,'M-9 -10 L0 -6 9 -10 7 -4 0 -3 -8 -4Z','#ffd16b')
  oval(c,0,0,5,4,ink); oval(c,0,-1,4,3,'#574057')
  star(c,0,-6,3,'#4cfff3')
  c.restore()
  // Wind-swept azure plume.
  c.save(); c.translate(-3,-48); c.rotate(.07*sin(5*t))
  path(c,'M2 -1 Q-2 -21 -16 -13 L-25 -5 -17 -7 -22 3 Q-12 -7 -2 0Z','#2675c2')
  path(c,'M0 -6 Q-9 -17 -20 -8 Q-9 -19 -2 -12Z','#78f7ff',null)
  c.restore()
  path(c,'M-15 -28 L-17 -41 Q-16 -54 0 -54 Q17 -54 17 -38 L16 -29 4 -24Z',mail,ink,3)
  path(c,'M-13 -43 Q-10 -52 1 -52 L-2 -42Z','white',null)
  path(c,'M-12 -40 L5 -37 18 -41 17 -34 6 -29 -9 -33Z','#101d37')
  path(c,'M-7 -38 L1 -36 2 -34 -6 -35Z M9 -36 L16 -39 15 -36 9 -34Z','#83ffff',null)
  path(c,'M-17 -46 L2 -40 3 -54 8 -53 8 -40 18 -46 18 -41 8 -36 6 -27 2 -35 -16 -41Z',gold)
  path(c,'M-15 -35 L-4 -32 4 -27 15 -33 15 -27 4 -23 -12 -27Z',gold)
  star(c,5,-41,4,light)
  // Kite shield in the foreground.
  c.save(); c.translate(-14,-18); c.rotate(-.16-.07*sin(4*t))
  path(c,'M-12 -8 L0 -13 12 -8 Q12 9 0 15 Q-12 9 -12 -8Z','#ffcb5c',ink,3)
  path(c,'M-9 -6 L0 -10 9 -6 Q8 6 0 11 Q-9 5 -9 -6Z','#15457d')
  path(c,'M0 -9 L8 -6 Q7 5 0 10Z','#216fb2',null)
  star(c,0,-1,8,'#ffec99'); star(c,0,-1,4,'white')
  c.restore()
}

// The two unarmored heroes share a silhouette, with distinct headgear and weapons.
function mystic(c,t,action,mage) {
  const bright=mage?'#f7baff':'#94fff2', base=mage?'#8f51df':'#10977d'
  const dark=mage?'#442468':'#10464a', trim='#ffd075'
  if(mage) {
    path(c,'M-14 -39 Q-26 -21 -16 -12 Q-21 -23 -9 -24 L11 -27 Q17 -19 20 -22 L12 -45Z','#e7c4ff')
    path(c,'M-10 -31 Q-7 -21 -19 -7 L-10 -8 -12 -3 0 -7 13 -4 17 -8 Q8 -18 10 -30Z',shade(c,-24,-8,base,dark))
    path(c,'M-7 -19 L-11 -7 -1 -11 9 -7 6 -19Z','#ecd0ff')
  } else {
    path(c,'M-14 -9 L-9 -32 10 -32 12 -12 4 -14 -3 -7Z',base)
    path(c,'M-12 -26 L-9 -30 11 -19 10 -15Z','#a76038')
    path(c,'M-10 -18 L11 -19 11 -15 -10 -14Z','#653746')
  }
  path(c,'M-10 -31 Q-20 -29 -17 -16 L-10 -16 -5 -25Z',base)
  oval(c,-13,-15,4,4,ink); oval(c,-13,-16,3,3,trim)
  path(c,'M8 -29 L19 -23 18 -15 7 -19Z',dark)
  c.save(); c.translate(18+action*5,-19-action*5)
  if (mage) {
    c.rotate(.15+action*.74)
    path(c,'M-2 17 L-2 -18 -8 -27 0 -22 8 -27 2 -17 1 17Z',trim)
    c.translate(0,-29+sin(t*4)*1.5)
    glow(c,0,0,19,'#ea66ff',.7)
    path(c,'M0 -9 L6 -1 0 7 -6 -1Z',bright,'#7328be',3)
    star(c,0,-1,6,'white',t)
  } else {
    const draw=action*12
    c.beginPath(); c.moveTo(-2,-24); c.lineTo(-8-draw,0); c.lineTo(-2,24)
    c.strokeStyle=light; c.lineWidth=1; c.stroke()
    path(c,'M-6 -27 Q22 -9 8 13 L-6 27 Q14 1 -6 -27Z',trim)
    path(c,'M0 -19 Q13 -11 11 0 L6 -5Z M0 20 Q12 11 11 0 L6 6Z',bright)
    c.save(); c.translate(-draw,0)
    path(c,'M-10 -1 L13 -1 12 -4 20 0 12 4 13 1 -10 1Z',bright)
    c.restore()
  }
  c.restore()
  oval(c,16+action*5,-19-action*5,4,4,ink); oval(c,16+action*5,-20-action*5,3,3,trim)
  // Hood, cheeks, bangs, brows.
  path(c,'M-16 -27 Q-22 -48 -5 -55 Q19 -52 17 -30 L11 -25 -5 -23Z',shade(c,-50,-29,base,dark),ink,3)
  path(c,'M-11 -39 Q-8 -50 12 -44 L16 -36 Q15 -24 4 -24 Q-10 -24 -11 -39Z',shade(c,-37,-25,'#da856b','#ffdc9a'))
  const hair=mage?'#efe3ff':'#572d35'
  path(c,'M-11 -31 L-9 -40 -6 -36 2 -43 1 -38 9 -43 16 -37 14 -47 -2 -51 -13 -44Z',hair)
  for(const x of [-1,11]) {
    oval(c,x,-34,2,3,ink); oval(c,x+.5,-35,1,1,'white')
    oval(c,x-1,-30,2,1,'#f08976')
  }
  if(mage) {
    path(c,'M-22 -43 L-11 -51 Q-13 -65 -25 -59 Q-11 -74 6 -56 L12 -48 22 -45 Q14 -39 1 -44 Q-12 -40 -22 -43Z',shade(c,-64,-45,'#bc7aff','#502180'),ink,3)
    path(c,'M-13 -52 L3 -49 10 -53 13 -49 4 -45 -12 -48Z',trim)
    star(c,3,-49,7,light)
    star(c,-23,-58,4,trim,t)
  } else {
    path(c,'M-22 -49 L-17 -43 Q-16 -55 -8 -59 L5 -54 Q15 -51 18 -41 L7 -46 -3 -42 -12 -31 -15 -26 -20 -34Z',base)
    path(c,'M-15 -28 L-5 -44 6 -49 17 -43 6 -45 -4 -40Z',bright,null)
    path(c,'M-15 -35 Q-29 -42 -26 -54 L-11 -41Z',trim)
    path(c,'M-10 -30 Q4 -26 15 -31 L11 -24 3 -20 -11 -25Z',dark)
  }
  star(c,-10,-26,5,trim)
}

function wraith(c,t) {
  c.translate(0,-sin(t*4)*3)
  c.save(); c.rotate(.14*sin(t*5))
  path(c,'M-9 -26 Q-18 -14 -23 -13 L-17 -14 Q-11 -4 -22 0 Q-10 2 -3 -8 L-5 -2 Q8 -3 10 -19Z',shade(c,-24,0,'#753769','#e54364'))
  c.restore()
  path(c,'M-16 -34 L-8 -31 Q-4 -41 7 -36 L16 -39 13 -29 18 -20 11 -21 7 -10 1 -15 -11 -11 -8 -19 -20 -16 -12 -26Z',shade(c,-38,-14,'#975293','#321740'),ink,3)
  path(c,'M-7 -26 L4 -32 14 -26 8 -18 -2 -18Z','#110c24')
  path(c,'M-6 -26 L2 -24 2 -21 -3 -22Z M7 -24 L13 -26 10 -22 7 -21Z','#ff8457',null)
  glow(c,4,-22,13,'#ff3159',.48)
  star(c,3,-12,4,'#ffae79')
}
function hound(c,t) {
  c.translate(0,-abs(sin(t*9))*3)
  c.save(); c.rotate(.16*sin(t*9))
  path(c,'M-9 -18 Q-24 -12 -30 -26 L-29 -16 -34 -19 Q-32 -6 -14 -9Z','#dc4852')
  c.restore()
  for(const s of [-1,1]){
    c.save(); c.translate(s*11,-10); c.rotate(.65*s*cos(t*9))
    path(c,'M-5 -4 L3 -4 3 6 8 10 -3 10Z','#593047')
    c.restore()
  }
  path(c,'M-20 -14 Q-17 -21 -4 -21 L-11 -29 5 -25 16 -24 15 -9 -2 -8 -13 -5Z',shade(c,-25,-6,'#ac4664','#2e1b34'),ink,3)
  path(c,'M-3 -18 L-12 -24 2 -23 -2 -34 11 -26 17 -32 18 -20 25 -15 20 -9 11 -8 12 -5 0 -9 4 -12 -8 -12Z','#492339')
  path(c,'M2 -23 L15 -18 11 -15 7 -16Z M-1 -29 L7 -24 4 -23Z','#ff8958',null)
  path(c,'M14 -10 L16 -6 18 -11Z',light,null)
  glow(c,11,-17,9,'#ff4821')
}

function brute(c,t,boss) {
  const fire=boss?'#ff8b29':'#ff5166'
  const plate=shade(c,-56,-16,boss?'#993947':'#8c7c97','#291e36')
  if(boss) {
    for(const s of [-1,1]) {
      c.save(); c.scale(s,1); c.translate(10,-36); c.rotate(.1*sin(4*t))
      path(c,'M1 3 Q12 -27 36 -20 L27 -15 Q38 -4 36 15 Q24 4 22 17 Q18 6 11 20Z','#811f36',ink,3)
      path(c,'M5 6 Q17 -15 30 -18 L23 -16 33 4 21 -10 19 6 16 -5Z','#f76126',null)
      c.restore()
    }
  }
  boots(c,4*sin(6*t),fire)
  c.translate(0,-abs(sin(t*6))*2)
  path(c,'M-23 -36 L22 -36 14 -17 20 -8 3 -5 -18 -9 -12 -18Z',plate,ink,3)
  path(c,'M-15 -28 L1 -22 15 -28 11 -19 1 -14 -11 -19Z','#26182a')
  path(c,'M-12 -26 L1 -21 12 -26 2 -17Z',fire,null)
  for(const s of [-1,1]) {
    c.save(); c.scale(s,1); c.translate(0,s*3*sin(t*6))
    path(c,'M12 -34 L27 -28 30 -10 24 -6 15 -10Z',plate,ink,3)
    path(c,'M11 -34 L16 -47 20 -39 31 -44 28 -34 35 -26 21 -23Z',plate,ink,3)
    path(c,'M14 -35 L23 -27 31 -28 22 -24Z M17 -17 L28 -19 28 -16 18 -13Z',fire,null)
    c.restore()
  }
  path(c,'M-16 -32 L-14 -50 2 -56 16 -49 17 -31 5 -24Z',plate,ink,3)
  path(c,'M-11 -44 L4 -40 15 -45 15 -32 5 -27 -10 -32Z','#1b101e')
  for(const s of [-1,1]) {
    c.save(); c.translate(2,0); c.scale(s,1)
    if(boss) {
      path(c,'M7 -50 Q29 -48 24 -71 Q39 -53 14 -40Z','#eb6a23',ink,3)
      path(c,'M12 -49 Q26 -48 26 -64 Q31 -53 14 -44Z','#ffdc5e',null)
    } else {
      path(c,'M7 -49 L22 -57 16 -42Z','#c7bcd1')
    }
    c.restore()
  }
  path(c,'M-11 -42 L1 -38 -2 -35 -8 -37Z M7 -38 L16 -42 12 -36 8 -35Z',light,null)
  path(c,'M-6 -33 L0 -31 1 -34 5 -30 11 -34 9 -29 4 -27Z',fire,null)
  glow(c,4,-37,22,fire,.45)
  if(boss) {
    c.translate(0,sin(5*t))
    path(c,'M-10 -52 L-13 -65 -4 -59 2 -72 8 -59 16 -66 12 -51 2 -46Z','#ff681e')
    star(c,2,-56,8,'#fff380')
  }
}

const colors={knight:'#ffd36a',ranger:'#53f7cd',mage:'#dfa2ff'}
const sizes={wraith:.86,hound:.86,giant:.92,boss:1.26}
const heights={wraith:37,hound:32,giant:56,boss:95,knight:57,ranger:50,mage:57}
const clamp=v=>max(0,min(1,v))
function ground(c,u,local,t) {
  c.save(); c.translate(u.x,u.y); c.scale(1,.44)
  const hero=colors[u.kind], r=hero?23:u.kind==='boss'?40:u.kind==='giant'?25:15
  oval(c,0,1,r+4,r+4,'#0e071441'); oval(c,0,1,r,r,'#0e071479')
  if(hero && !u.respawn) {
    c.globalAlpha=local?1:.72
    ring(c,0,0,r,ink,4)
    ring(c,0,0,r,hero,local?2.7:1.5)
    if(local) {
      c.rotate(t*.9)
      for(let j=0;j<4;j++) {
        c.rotate(PI/2); ring(c,0,0,r+4,light,2,0,.7)
        star(c,r+4,0,5,light)
      }
    }
  } else if (u.slow>0) {
    ring(c,0,0,r,'#8eefff',2)
    for(let i=0;i<5;i++) { c.rotate(TAU/5); star(c,r,0,5,'#ceffff',t) }
  }
  c.restore()
}
function sprite(c,u,fx,clock) {
  const t=clock+String(u.id).charCodeAt(0)*.46, hero=colors[u.kind]
  c.save(); c.translate(u.x,u.y)
  const scale=hero ? .84 : sizes[u.kind]||1
  c.scale((u.facing<0?-1:1)*scale,scale)
  if(hero) {
    if(u.respawn>0) {
      glow(c,0,-12,28,hero)
      star(c,0,-15,14,hero,t*.6)
    } else {
      const stride=u.moving?5*sin(t*13):0
      let action=0
      for(const f of fx) {
        if(['arrow','bolt','slash'].includes(f.kind) && Math.hypot(u.x-f.x,u.y-f.y)<18)
          action=max(action,sin(PI*clamp(f.life/f.ttl)))
      }
      c.save(); c.translate(-6,-29); c.rotate(.09*sin(t*7)+(u.moving ? .45 : 0))
      path(c,'M4 0 Q-14 -3 -20 21 L-11 17 -10 26 6 18Z',shade(c,0,26,hero,u.kind==='knight'?'#16408b':ink))
      c.restore()
      boots(c,stride,hero)
      c.translate(action*3,-abs(stride)*.6+sin(t*3)*.95)
      if(u.kind==='knight') knight(c,t,action)
      else mystic(c,t,action,u.kind==='mage')
    }
  } else if(u.kind==='wraith') wraith(c,t)
  else if(u.kind==='hound') hound(c,t)
  else brute(c,t,u.kind==='boss')
  c.restore()
}
function label(c,u,me) {
  const hero=colors[u.kind], boss=u.kind==='boss'
  if(!hero && !boss && u.hp>=u.maxHp) return
  const w=hero?54:boss?86:u.kind==='giant'?40:28
  const x=u.x-w/2, y=u.y-(heights[u.kind]||45)-6
  if(hero) {
    const name=u.respawn>0? (Math.ceil(u.respawn)+' с') : u.name
    c.font='bold 13px "Segoe UI", sans-serif'
    c.lineWidth=4; c.strokeStyle='#100c1e'
    c.strokeText(name,u.x,y-5,106); c.fillStyle=me?'#fff5bf':'white'
    c.fillText(name,u.x,y-5,106)
    if(u.respawn>0) return
  }
  c.fillStyle='#160f20'; c.fillRect(x-1,y-1,w+2,6)
  c.fillStyle=hero?'#69eda3':boss?'#ff8728':'#ff5360'
  const width=w*clamp(u.hp/u.maxHp)
  c.fillRect(x,y,width,4)
  c.fillStyle='#fff9ce88'; c.fillRect(x,y,width,1)
}

function blast(c,f,boss) {
  const p=clamp(1-f.life/f.ttl), size=f.radius
  const warn=f.kind==='nova' && f.color==='#ffaf55'
  const color=f.color, r=size*(1-(1-p)**3)
  c.save()
  c.translate(warn&&boss?boss.x:f.x,warn&&boss?boss.y:f.y)
  if(warn) {
    // The boss keeps walking while winding up. Track the true hit area.
    oval(c,0,0,size,size,'#ee331a30')
    ring(c,0,0,size,'#671917',6)
    ring(c,0,0,size,color,3)
    ring(c,0,0,size-6,'#fff6b8',4,-PI/2,-PI/2+TAU*p)
    ring(c,0,0,r,'#ff5537',3)
    for(let i=0;i<16;i++){
      c.rotate(PI/8)
      c.save(); c.translate(size-16+4*sin(19*p),0)
      path(c,'M-6 0 L6 -5 3 0 6 5Z',color,'#711808')
      c.restore()
    }
  } else {
    c.globalAlpha=1-p
    glow(c,0,0,size,color,.44)
    ring(c,0,0,r,color,2+5*(1-p))
    ring(c,0,0,r*.95,light,1.5)
    c.rotate(p*1.6)
    for(let i=0;i<12;i++){
      c.rotate(TAU/12)
      ring(c,0,0,r*.84,color,3,0,.32)
      star(c,r,0,4+i%4,color,p*TAU)
      star(c,r*(.58+i%3*.08),0,3,light,p*3)
    }
  }
  c.restore()
}

function effect(c,f) {
  const {kind,color,radius}=f, p=clamp(1-f.life/f.ttl)
  c.save(); c.translate(f.x,f.y-19)
  c.globalAlpha=min(1,(1-p)*3)
  if(kind==='damage') {
    c.font='900 '+Math.round(15+4*sin(p*PI))+'px "Segoe UI", sans-serif'
    c.lineWidth=3.5; c.strokeStyle=ink
    c.translate(10*sin(f.x*2)*p,-16-33*p)
    c.strokeText(f.text,0,0); c.fillStyle=color; c.fillText(f.text,0,0)
  } else if (kind==='hit'||kind==='heal') {
    const healing=kind==='heal'
    glow(c,0,0,radius,color,.74*(1-p))
    if(!healing) star(c,0,0,radius*(1-p),light,p)
    for(let i=0;i<10;i++){
      const a=i*TAU/10+f.x, d=radius*(.15+.85*p)
      const x=cos(a)*d,y=sin(a)*d-(healing?20*p:0)
      star(c,x,y,2+i%5,i%3?color:'#fff',healing?0:a+p)
    }
  } else {
    const dx=f.tx-f.x,dy=f.ty-f.y,d=Math.hypot(dx,dy)
    c.rotate(atan2(dy,dx))
    if(kind==='slash') {
      c.rotate((p-.5)*1.5)
      const r=max(radius,d)
      ring(c,0,0,r,color,6,-1,.88)
      ring(c,0,0,r,light,3,-.89,.78)
      ring(c,0,0,r*.78,color,2,-1.16,.47)
      star(c,r,0,15,light,p*PI)
      glow(c,r,0,24,color)
    } else {
      const travel=d*min(1,p*1.22)
      c.translate(travel,0)
      const tail=c.createLinearGradient(-max(1,travel),0,0,0)
      tail.addColorStop(0,'transparent'); tail.addColorStop(1,color)
      c.fillStyle=tail; c.fillRect(-travel,-1.5,travel,3)
      if(kind==='arrow') {
        path(c,'M-27 -5 L-19 -1 0 -1 -4 -6 10 0 -4 6 0 1 -19 1 -27 5 -24 0Z',color)
        star(c,2,0,6,'white')
      } else {
        for(let i=1;i<9;i++)
          star(c,-i*6,sin(i+p*9)*5,6-i*.5,color,i+p)
        glow(c,0,0,23,color,.91)
        star(c,0,0,13,color,p*PI); star(c,0,0,9,'white',-p*PI)
      }
    }
  }
  c.restore()
}

export function drawUnits(ctx,s,myId,clock) {
  const units=s.enemies.concat(s.heroes).sort((a,b)=>a.y-b.y)
  const boss=s.enemies.find(u=>u.kind==='boss')
  ctx.save()
  ctx.lineJoin='round'; ctx.lineCap='round'
  ctx.textAlign='center'; ctx.textBaseline='alphabetic'
  for(const f of s.fx) if(f.kind==='nova'||f.kind==='burst') blast(ctx,f,boss)
  for(const u of units) ground(ctx,u,u.id===myId,clock)
  for(const u of units) sprite(ctx,u,s.fx,clock)
  for(const f of s.fx) if(f.kind!=='nova'&&f.kind!=='burst'&&f.kind!=='damage') effect(ctx,f)
  for(const u of units) label(ctx,u,u.id===myId)
  for(const f of s.fx) if(f.kind==='damage') effect(ctx,f)
  ctx.restore()
}

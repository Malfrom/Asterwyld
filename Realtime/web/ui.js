const paths = {
  sword:'M3 21l6-6m-5-3 8 8m-5-5L18 3l3 0 0 4L10 17',
  party:'M2 21v-2a6 6 0 0112 0v2M12 7a4 4 0 11-8 0 4 4 0 018 0M16 4a3.5 3.5 0 010 7m1 3a5 5 0 015 5v2',
  knight:'M12 2l9 4v5q0 7-9 11Q3 18 3 11V6Z M12 6v11m-4-7h8',
  ranger:'M3 4Q19 4 20 21L3 4m3 14L21 3m-6 0h6v6M4 16v4h4',
  mage:'M12 1l2.5 8L22 12l-7.5 3L12 23l-2.5-8L2 12l7.5-3ZM4 2v4M2 4h4m12 16h4m-2-2v4',
  check:'M5 12l5 5 9-10', crystal:'M12 2l8 7-8 13L4 9ZM4 9h16M12 2L9 9l3 13 3-13Z',
  coin:'M21 12a9 9 0 11-18 0 9 9 0 0118 0ZM12 7l4 5-4 5-4-5Z',
  sound:'M3 9h4l5-5v16l-5-5H3ZM16 9q3 3 0 6M19 5q6 7 0 14',
  mute:'M3 9h4l5-5v16l-5-5H3ZM16 9l6 6m0-6-6 6',
  help:'M22 12a10 10 0 11-20 0 10 10 0 0120 0ZM9 9a3 3 0 116 0c0 3-3 2-3 5m0 3v.2',
  full:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  menu:'M4 6h16M4 12h16M4 18h16', close:'M5 5l14 14m0-14L5 19'
}
export const $ = id => document.getElementById(id)
export function icon(key) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg')
  svg.setAttribute('viewBox','0 0 24 24')
  svg.setAttribute('aria-hidden','true')
  const path = document.createElementNS(svg.namespaceURI,'path')
  for (const [k,v] of Object.entries({d:paths[key],fill:'none',stroke:'currentColor',
      'stroke-linecap':'round','stroke-linejoin':'round','stroke-width':'1.8'})) path.setAttribute(k,v)
  svg.append(path)
  return svg
}
for (const el of document.querySelectorAll('[data-icon]')) el.prepend(icon(el.dataset.icon))
const fit = () => document.documentElement.style.setProperty('--scale',Math.min(innerWidth/1280,innerHeight/720))
addEventListener('resize',fit)
fit()

let timer, audio, enabled=true
export function toast(text) {
  $('toast').textContent=text
  $('toast').hidden=false
  clearTimeout(timer)
  timer=setTimeout(()=> $('toast').hidden=true,2400)
}
export function tone(hz, duration=.11, volume=.045) {
  if (!enabled || !audio || audio.state!=='running') return
  const o=audio.createOscillator(), envelope=audio.createGain(), now=audio.currentTime
  o.frequency.value=hz
  o.type='triangle'
  envelope.gain.setValueAtTime(.0001,now)
  envelope.gain.exponentialRampToValueAtTime(volume,now+.009)
  envelope.gain.exponentialRampToValueAtTime(.0001,now+duration)
  o.connect(envelope).connect(audio.destination)
  o.start(); o.stop(now+duration)
}
document.addEventListener('click',e=>{
  if (!e.target.closest('button') || !window.AudioContext) return
  audio ??= new AudioContext()
  if (audio.state==='suspended') audio.resume()
  tone(530)
})
$('audio').onclick=()=>{
  enabled=!enabled
  $('audio').replaceChildren(icon(enabled?'sound':'mute'))
  $('audio').setAttribute('aria-pressed',String(enabled))
}
$('screen').onclick=async()=>{
  try {
    if(document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch { toast('Для полноэкранного режима нажмите F11') }
}
export function element(tag,cls,...content) {
  const node=document.createElement(tag)
  node.className=cls
  node.append(...content)
  return node
}

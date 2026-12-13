/* HERo — питч: единица u, сцена (вечерний город → фиолетовый → ночь), линза с рябью, вход hero,
 * reveal, навигация, режим презентации. 3D-устройство — в hero-scroll3d.js. */
(function () {
'use strict';
const root = document.documentElement;
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = s => document.querySelector(s);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const params = new URLSearchParams(location.search);

/* ---------------- единица u ---------------- */
function setU() { const w = root.clientWidth; root.style.setProperty('--u', (w / (w > 820 ? 1440 : 390)) + 'px'); }
setU(); addEventListener('resize', setU);

/* ---------------- общий курсор (линза и наклон камеры) ---------------- */
const ptr = window.HeroPointer = { u: .5, v: .5, tx: 0, ty: 0, inside: false };
addEventListener('pointermove', e => {
  ptr.u = e.clientX / innerWidth; ptr.v = 1 - e.clientY / innerHeight;
  ptr.tx = ptr.u * 2 - 1; ptr.ty = ptr.v * 2 - 1; ptr.inside = true;
}, { passive: true });
root.addEventListener('pointerleave', () => { ptr.inside = false; ptr.tx = ptr.ty = 0; });

/* ---------------- сцена: кроссфейд слоёв ---------------- */
const dusk = $('#layerDusk'), violet = $('#layerViolet'), night = $('#layerNight'), nav = $('#nav'), endSec = $('#end');
let toViolet = 0;
function crossfade() {
  const h = innerHeight, y = scrollY;
  toViolet = smooth(.15 * h, 1.05 * h, y);
  const endTop = endSec.getBoundingClientRect().top + y;
  const toNight = smooth(endTop - 1.1 * h, endTop - .1 * h, y);
  dusk.style.opacity = 1 - toViolet;
  dusk.style.transform = `scale(${1 + .08 * toViolet}) translateY(${(-.06 * y).toFixed(1)}px)`;
  violet.style.opacity = toViolet * (1 - toNight);
  night.style.opacity = toNight;
  nav.classList.toggle('scrolled', y > .5 * h);
}
addEventListener('scroll', crossfade, { passive: true }); addEventListener('resize', crossfade);

/* ---------------- вечерний город: процедурный шейдер + линза с рябью ---------------- */
(function city() {
  const cv = $('#cityfx');
  const gl = cv.getContext('webgl', { antialias: false, alpha: false, premultipliedAlpha: false });
  if (!gl) return;                              /* без WebGL остаётся CSS-градиент слоя */
  const VS = 'attribute vec2 p; varying vec2 vUv; void main(){ vUv = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }';
  const FS = `
precision highp float;
varying vec2 vUv;
uniform float uTime, uPresence, uAspect;
uniform vec2 uMouse, uTilt;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
const float HZ = .27;                                   /* линия горизонта */
vec3 lights(vec2 uv, float sc, float speed, float dens, float soft, float gain){
  vec2 p = vec2(uv.x * uAspect, uv.y) * sc + vec2(uTime * speed, uTime * speed * .12);
  vec2 c = floor(p), f = fract(p); vec3 acc = vec3(0.);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 id = c + vec2(float(i), float(j));
    float r = hash(id);
    if (r > dens) continue;
    vec2 o = vec2(float(i), float(j)) + vec2(hash(id + 1.3), hash(id + 7.1));
    float rad = mix(.12, .42, hash(id + 3.7));
    float d = length(f - o);
    float tw = .75 + .25 * sin(uTime * (.6 + hash(id + 9.2)) + r * 40.);
    float k = smoothstep(rad, rad * soft, d) * tw;
    float hc = hash(id + 5.5);
    vec3 col = hc < .35 ? vec3(1., .72, .45) : hc < .65 ? vec3(1., .52, .74) : hc < .85 ? vec3(.72, .58, 1.) : vec3(1., .9, .86);
    acc += col * k;
  }
  return acc * gain;
}
vec3 scene(vec2 uv){
  float t = clamp((uv.y - HZ) / (1. - HZ), 0., 1.);
  vec3 c = mix(vec3(1., .58, .74), vec3(.42, .16, .45), smoothstep(0., .3, t));     /* у горизонта розовый */
  c = mix(c, vec3(.13, .06, .27), smoothstep(.22, .75, t));
  c = mix(c, vec3(.06, .035, .15), smoothstep(.7, 1., t));                            /* сверху тёмно-фиолетовый */
  float col = floor(uv.x * uAspect * 26.);                                            /* силуэт города */
  float bh = HZ + .015 + hash(vec2(col, 2.)) * .07 * (.45 + .55 * hash(vec2(floor(col / 3.), 5.)));
  float town = smoothstep(bh + .012, bh - .01, uv.y);                                 /* размытые края */
  vec3 cityCol = mix(vec3(.3, .12, .3), vec3(.07, .035, .13), smoothstep(HZ + .08, HZ - .3, uv.y));
  c = mix(c, cityCol, town * .7);
  c += vec3(1., .55, .75) * exp(-abs(uv.y - HZ) * 18.) * .22;                         /* свечение горизонта */
  float below = smoothstep(HZ + .1, HZ - .06, uv.y);
  c += lights(uv, 6., .016, .4, .05, .2) * below;                                    /* крупные размытые огни */
  c += lights(uv, 13., .026, .38, .15, .22) * below;
  c += lights(uv, 26., .04, .3, .3, .2) * smoothstep(HZ + .03, HZ - .2, uv.y);
  c += lights(uv + 3.1, 11., .01, .1, .1, .07) * smoothstep(HZ + .1, 1., uv.y);           /* редкие огни в небе */
  return c;
}
void main(){
  vec2 uv = vUv + uTilt;
  float dist = distance(vUv, uMouse);
  float ripple = sin(dist * 20. - uTime * 5.) * .006;
  float strength = smoothstep(.2, 0., dist) * uPresence;
  vec3 col;
  if (strength > .0005) {
    vec2 off = normalize(vUv - uMouse + 1e-5) * ripple * strength;
    col.r = scene(uv + off + vec2(.005, 0.) * strength).r;
    col.g = scene(uv + off).g;
    col.b = scene(uv + off - vec2(.005, 0.) * strength).b;
  } else col = scene(uv);
  gl_FragColor = vec4(col, 1.);
}`;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn('cityfx: шейдер не собрался, остаётся CSS-фон'); return; }
  gl.useProgram(prog);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = n => gl.getUniformLocation(prog, n);
  const uTime = U('uTime'), uPres = U('uPresence'), uAsp = U('uAspect'), uMouse = U('uMouse'), uTilt = U('uTilt');
  function size() {
    const r = Math.min(devicePixelRatio || 1, 1.5);
    cv.width = Math.round(innerWidth * r); cv.height = Math.round(innerHeight * r);
    gl.viewport(0, 0, cv.width, cv.height); gl.uniform1f(uAsp, innerWidth / innerHeight); drawOnce = true;
  }
  let t = 0, last = performance.now(), pres = 0, tx = 0, ty = 0, mx = .5, my = .5, drawOnce = true;
  size(); addEventListener('resize', size);
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    if (toViolet >= .999 && !drawOnce) return;    /* фон не виден — не рисуем */
    if (RM && !drawOnce) return;                  /* меньше движения: одна неподвижная картинка */
    if (!RM) t += dt;
    pres += ((ptr.inside && !RM ? 1 : 0) - pres) * (1 - Math.exp(-6 * dt));
    if (ptr.inside) { mx = ptr.u; my = ptr.v; }
    const k = RM ? 1 : 1 - Math.exp(-dt / .1);
    tx += ((ptr.inside ? ptr.tx : 0) - tx) * k; ty += ((ptr.inside ? ptr.ty : 0) - ty) * k;
    gl.uniform1f(uTime, t + 20.); gl.uniform1f(uPres, pres); gl.uniform2f(uMouse, mx, my);
    gl.uniform2f(uTilt, tx * .009, ty * .009);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    if (drawOnce) { cv.classList.add('on'); drawOnce = false; }
  }
  requestAnimationFrame(frame);
})();

/* ---------------- 3D-устройство ---------------- */
const devHead = $('.dev-head'), specs = $('.specs');
const dev = window.HeroScroll3D ? window.HeroScroll3D.mount({
  layer: '#deviceLayer', labels: '#deviceLabels',
  /* подписи разбора не заходят на заголовок и чипы секции «Устройство» */
  labelBounds: () => ({ top: devHead.getBoundingClientRect().bottom + 16, bottom: specs.getBoundingClientRect().top - 16 }),
}) : null;

/* ---------------- «Как носить»: своя сцена; общий слой с устройством на это время гаснет ---------------- */
const wearSec = $('#wear'), devLayer = $('#deviceLayer'), devLabels = $('#deviceLabels');
const wear = window.HeroWear ? window.HeroWear.mount({ section: '#wear', stage: '#wearStage' }) : null;
function wearFade() {
  const h = innerHeight, y = scrollY, t0 = wearSec.getBoundingClientRect().top + y, t1 = t0 + wearSec.offsetHeight - h;
  const o = clamp(1 - smooth(t0 - .95 * h, t0 - .25 * h, y) + smooth(t1 + .1 * h, t1 + .65 * h, y), 0, 1);
  devLayer.style.opacity = devLabels.style.opacity = o < 1 ? o.toFixed(3) : '';
  if (dev) dev.paused = o === 0;
}
addEventListener('scroll', wearFade, { passive: true }); addEventListener('resize', wearFade);

/* ---------------- вход hero (Web Animations) ---------------- */
function entrance() {
  if (RM || params.has('at') || !document.body.animate) { root.classList.remove('anim'); return; }
  const E = 'cubic-bezier(.2,.75,.2,1)';
  const run = (sel, from, delay, dur) => { const el = $(sel); if (el) el.animate([from, { opacity: 1, transform: 'none' }], { duration: dur, delay, easing: E, fill: 'backwards' }); };
  run('#nav', { opacity: 0, transform: 'translateY(-14px)' }, 0, 900);
  run('.h-hero .mask > span', { opacity: 0, transform: 'translateY(105%)' }, 250, 1100);
  run('.slogan', { opacity: 0, transform: 'translateY(12px)' }, 480, 900);
  run('.sub', { opacity: 0, transform: 'translateY(12px)' }, 620, 900);
  run('.hero-btns', { opacity: 0, transform: 'translateY(14px)' }, 740, 900);
  run('.scrollcard', { opacity: 0, transform: 'translateY(40px) scale(.96)' }, 880, 1100);
  requestAnimationFrame(() => root.classList.remove('anim'));
}
entrance();
setTimeout(() => root.classList.remove('anim'), 3000);

/* ---------------- reveal ---------------- */
const reveals = document.querySelectorAll('.reveal');
if (RM || !('IntersectionObserver' in window)) reveals.forEach(el => el.classList.add('in'));
else {
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: .15 });
  reveals.forEach(el => io.observe(el));
}

/* ---------------- секции, точки, «Как работает» ---------------- */
const sections = [...document.querySelectorAll('main > section')];
const dotsEl = $('#dots');
sections.forEach(s => {
  const b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-label', s.dataset.title || s.id);
  const sp = document.createElement('span'); sp.textContent = s.dataset.title || s.id; b.appendChild(sp);
  b.onclick = () => go(top(s)); dotsEl.appendChild(b);
});
const dots = [...dotsEl.children];
const top = el => el.getBoundingClientRect().top + scrollY;
const howSec = $('#how'), howSteps = [...document.querySelectorAll('#howSteps li')], howState = $('#howState');
const HOW_TXT = { idle: 'Дежурный режим', ask: '«Ты в порядке?» · 10 с', alarm: 'Тревога ушла доверенным людям', help: 'Помощь идёт' };
function progressOf(sec) { return clamp((scrollY - top(sec)) / Math.max(1, sec.offsetHeight - innerHeight), 0, 1); }
function onScroll() {
  const y = scrollY + innerHeight * .5;
  let idx = 0; sections.forEach((s, i) => { if (top(s) <= y) idx = i; });
  dots.forEach((d, i) => d.classList.toggle('on', i === idx));
  const p = progressOf(howSec), n = Math.min(3, Math.floor(p * 4));
  howSteps.forEach((li, i) => { li.classList.toggle('shown', i <= n); li.classList.toggle('active', i === n); });
  const st = ['idle', 'ask', 'alarm', 'help'][n];
  if (howState.dataset.s !== st) { howState.dataset.s = st; howState.lastChild.textContent = HOW_TXT[st]; }
}
addEventListener('scroll', onScroll, { passive: true }); addEventListener('resize', onScroll);

/* ---------------- плавная прокрутка ---------------- */
let anim = 0;
function go(target, durHint) {
  target = clamp(Math.round(target), 0, root.scrollHeight - innerHeight);
  cancelAnimationFrame(anim);
  if (RM) { scrollTo(0, target); return; }
  const from = scrollY, d = target - from, dur = durHint || clamp(Math.abs(d) / innerHeight * 420, 600, 1300), t0 = performance.now();
  const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const step = now => { const t = clamp((now - t0) / dur, 0, 1); scrollTo(0, from + d * ease(t)); if (t < 1) anim = requestAnimationFrame(step); };
  anim = requestAnimationFrame(step);
}
document.querySelectorAll('[data-go]').forEach(a => a.addEventListener('click', e => {
  const s = document.getElementById(a.dataset.go); if (!s) return;
  e.preventDefault(); go(a.dataset.go === 'hero' ? 0 : top(s));
}));

/* ---------------- режим презентации ---------------- */
/* остановки: начало каждой секции; в «Как работает» — каждое состояние, в «Устройстве» — собранное и разобранное */
function stops() {
  const H = innerHeight, list = [];
  sections.forEach(s => {
    const t0 = s.id === 'hero' ? 0 : top(s), len = s.offsetHeight - H;
    if (s.id === 'how') [0, .375, .625, .875].forEach(p => list.push(t0 + p * len));
    else if (s.id === 'device') [0, .7].forEach(p => list.push(t0 + p * len));
    else if (s.id === 'wear') [0, 3.98, 7.95].forEach(v => list.push(t0 + v / window.HeroWear.S_TOTAL * len));
    else list.push(s.id === 'end' ? Math.min(t0, root.scrollHeight - H) : t0);
  });
  return list.map(Math.round);
}
addEventListener('keydown', e => {
  if (e.target.closest && e.target.closest('input,textarea,select,[contenteditable]')) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const next = (e.key === ' ' && !e.shiftKey) || e.key === 'PageDown' || e.key === 'ArrowRight';
  const prev = (e.key === ' ' && e.shiftKey) || e.key === 'PageUp' || e.key === 'ArrowLeft';
  if (next || prev) {
    e.preventDefault();
    const y = scrollY, s = stops();
    const tgt = next ? s.find(v => v > y + 4) : [...s].reverse().find(v => v < y - 4);
    /* внутри «Как носить» едем медленно, чтобы крепление успело проиграться */
    const w0 = top(wearSec), w1 = w0 + wearSec.offsetHeight - innerHeight, inW = v => v > w0 - 4 && v < w1 + 4;
    const slow = tgt != null && inW(tgt) && inW(y) ? clamp(Math.abs(tgt - y) / innerHeight * 950, 1200, 4200) : 0;
    if (tgt != null) go(tgt, slow); else if (prev) go(0);
  } else if (e.key === 'f' || e.key === 'F' || e.key === 'а' || e.key === 'А') {
    if (document.fullscreenElement) document.exitFullscreen(); else if (root.requestFullscreen) root.requestFullscreen().catch(() => {});
  }
});

/* ---------------- для проверки: /?at=device&p=.7 ставит прокрутку сразу ---------------- */
function jumpFromQuery() {
  const id = params.get('at'); if (!id) return;
  const s = document.getElementById(id); if (!s) return;
  const p = parseFloat(params.get('p') || '0');
  const len = s.offsetHeight - innerHeight;
  const y = (id === 'hero' ? 0 : top(s)) + (len > 0 ? p * len : 0) + (params.has('dy') ? parseFloat(params.get('dy')) * innerHeight : 0);
  root.style.scrollBehavior = 'auto'; scrollTo(0, y);
  reveals.forEach(el => el.classList.add('in'));
  if (dev && dev.measure) dev.measure();
  crossfade(); onScroll(); wearFade();
}
crossfade(); onScroll(); wearFade();
addEventListener('load', () => { jumpFromQuery(); crossfade(); onScroll(); wearFade(); });
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { jumpFromQuery(); crossfade(); onScroll(); });
})();

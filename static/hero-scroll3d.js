/* HERo — 3D-устройство на весь экран для питч-страницы.
 * Один прозрачный canvas поверх фона; модель та же, что в симуляции (hero-model.js).
 * Поза (место, размер, поворот), состояние свечения и «разбор» задаются прокруткой по секциям.
 *
 *   <script src="/static/three.min.js"></script>
 *   <script src="/static/hero-model.js"></script>
 *   <script src="/static/hero-scroll3d.js"></script>
 *   HeroScroll3D.mount({ layer: '#deviceLayer', labels: '#deviceLabels' });
 *
 * Без WebGL вместо модели показывается static/hero-device.png, позы и состояния сохраняются.
 */
(function () {
'use strict';
/* папка этого скрипта: картинки-заглушки лежат рядом (работает и с сервером, и на статическом хостинге) */
const BASE = document.currentScript && document.currentScript.src ? document.currentScript.src.replace(/[^/?#]*([?#].*)?$/, '') : 'static/';

/* x, y — доли полуэкрана (вправо/вверх), s — размер в долях высоты экрана, yaw/pitch/roll — радианы */
const POSES = [
  { id: 'hero',    x: .38,  y: .02, s: .55, yaw: .6,  pitch: -.15, roll: .05, state: 'idle' },
  { id: 'problem', x: -.62, y: -.4, s: .3,  yaw: 2.2, pitch: .2,   roll: -.1, state: 'idle' },
  { id: 'shock',   x: .58,  y: .32, s: .32, yaw: 3.6, pitch: -.1,  roll: .08, state: 'dim' },
  { id: 'how',     x: .45,  y: 0,   s: .45, yaw: 6.3, pitch: .1,   roll: 0,   hold: true,
    state: p => p < .25 ? 'idle' : p < .5 ? 'ask' : p < .75 ? 'alarm' : 'help' },
  { id: 'device',  x: 0,    y: 0,   s: .62, yaw: 7.0, pitch: -.2,  roll: .05, hold: true, state: 'idle',
    explode: p => Math.min(1, p / .6) },
  { id: 'wear',    x: 0,    y: -.05, s: .45, yaw: 7.0, pitch: -.1,  roll: 0,   hold: true, state: 'idle' },   /* слой скрыт: своя сцена */
  { id: 'compare', x: -.62, y: .5,  s: .28, yaw: 8.4, pitch: 0,    roll: 0,   state: 'idle' },
  { id: 'privacy', x: .6,   y: -.42, s: .3, yaw: 9.2, pitch: 0,    roll: 0,   state: 'hidden' },
  { id: 'end',     x: 0,    y: .22, s: .5,  yaw: 12.6, pitch: 0,   roll: 0,   state: 'help', last: true },
];
/* телефон (≤820px): x в пределах ±.35, размер ≤ .32, в секции «Устройство» .5;
 * по y модель уводится в свободную от текста часть экрана (текст на телефоне идёт в одну колонку) */
const PHONE_Y = { hero: .4, problem: -.72, shock: -.55, how: -.42, compare: -.6, privacy: -.62, end: .55 };
const phonePose = p => Object.assign({}, p, {
  x: Math.max(-.35, Math.min(.35, p.x)), s: p.id === 'device' ? .5 : Math.min(p.s, .32),
  y: PHONE_Y[p.id] != null ? PHONE_Y[p.id] : p.y,
});

/* цвета свечения на питче: idle — градиент лотоса, состояния — как в симуляции */
const RING = { idle: '#e5bced', dim: '#c0b4fa', ask: '#ffb347', alarm: '#ff4d6d', help: '#5ee6a8', hidden: '#000000' };
const HALO = { idle: '#f9c0dc', dim: '#c0b4fa', ask: '#ffb347', alarm: '#ff4d6d', help: '#5ee6a8', hidden: '#000000' };

const REF_H = 82;          /* высота модели с брелоком в единицах модели (s = доля экрана для неё) */
const CENTER_Y = 16;       /* визуальный центр модели с брелоком */
const CAM_D = 400;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const easeIO = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const lerp = (a, b, t) => a + (b - a) * t;
const KEYS = ['x', 'y', 's', 'yaw', 'pitch', 'roll'];

function webglOK() {
  try { const c = document.createElement('canvas'); return !!(window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl'))); }
  catch (e) { return false; }
}

function mount(opts) {
  const layer = document.querySelector(opts.layer);
  const labelsEl = document.querySelector(opts.labels);
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ptr = window.HeroPointer || (window.HeroPointer = { u: .5, v: .5, tx: 0, ty: 0, inside: false });
  const root = document.documentElement;

  /* ---------- раскладка поз по прокрутке ---------- */
  let keys = [], H = innerHeight, W = innerWidth, phone = W <= 820;
  function measure() {
    W = innerWidth; H = innerHeight; phone = W <= 820;
    const maxScroll = Math.max(0, root.scrollHeight - H);
    keys = [];
    POSES.forEach(p0 => {
      const node = document.getElementById(p0.id); if (!node) return;
      const p = phone ? phonePose(p0) : p0;
      const top = node.getBoundingClientRect().top + scrollY;
      if (p.id === 'hero') keys.push({ pos: 0, p });
      else if (p.hold) {
        const len = Math.max(1, node.offsetHeight - H);
        keys.push({ pos: top, p }); keys.push({ pos: top + len, p });
      } else if (p.last) keys.push({ pos: Math.min(top, maxScroll), p });
      else keys.push({ pos: top + .1 * H, p });
    });
    dirty = true;
  }
  const stateOf = (p, prog) => typeof p.state === 'function' ? p.state(prog) : p.state;
  const exOf = (p, prog) => p.explode ? p.explode(prog) : 0;

  /* что должно быть при прокрутке y: поза, состояние, разбор */
  function sample(y) {
    if (!keys.length) return { pose: POSES[0], state: 'idle', ex: 0 };
    if (y <= keys[0].pos) return { pose: keys[0].p, state: stateOf(keys[0].p, 0), ex: exOf(keys[0].p, 0) };
    for (let i = 0; i < keys.length - 1; i++) {
      const a = keys[i], b = keys[i + 1];
      if (y >= b.pos) continue;
      const t = clamp((y - a.pos) / Math.max(1, b.pos - a.pos), 0, 1);
      if (a.p === b.p) return { pose: a.p, state: stateOf(a.p, t), ex: exOf(a.p, t), id: a.p.id, prog: t };
      const e = easeIO(t), pose = {};
      KEYS.forEach(k => pose[k] = lerp(a.p[k], b.p[k], e));
      const near = e < .5 ? a : b;
      return { pose, state: stateOf(near.p, near === a ? 1 : 0), ex: lerp(exOf(a.p, 1), exOf(b.p, 0), e) };
    }
    const L = keys[keys.length - 1];
    return { pose: L.p, state: stateOf(L.p, 1), ex: exOf(L.p, 1) };
  }

  /* ---------- скорость прокрутки → быстрее вращение ---------- */
  let lastY = scrollY, vel = 0, dirty = true;

  const api = { mode: 'none', state: 'idle', ex: 0, pose: null, measure };
  function publish(st, ex) {
    if (st !== api.state) { api.state = st; root.dataset.devState = st; }
    const e = ex > .98 ? 1 : ex < .02 ? 0 : +ex.toFixed(2);
    if (e !== api.ex) { api.ex = e; root.dataset.devEx = String(e); }
  }

  addEventListener('resize', () => { measure(); size && size(); });
  addEventListener('load', measure);
  addEventListener('scroll', () => { dirty = true; }, { passive: true });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure);
  new ResizeObserver(() => measure()).observe(document.body);
  let size = null;
  measure();

  const T = window.THREE;
  if (!T || !window.HeroModel || !webglOK()) return fallback(!T ? 'three.min.js не загрузился' : !window.HeroModel ? 'hero-model.js не загрузился' : 'WebGL недоступен');
  try { return webgl(); } catch (e) { console.warn('HeroScroll3D:', e); return fallback('ошибка WebGL'); }

  /* =================================================== WebGL */
  function webgl() {
    const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.outputEncoding = T.sRGBEncoding;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = .95;
    renderer.setClearColor(0x000000, 0);
    const cv = renderer.domElement;
    layer.appendChild(cv);
    let dead = false;
    cv.addEventListener('webglcontextlost', e => { e.preventDefault(); dead = true; cv.remove(); fallback('WebGL-контекст потерян'); });

    const scene = new T.Scene();
    const cam = new T.PerspectiveCamera(30, 1, 1, 5000);
    cam.position.set(0, 0, CAM_D);
    const HM = window.HeroModel.build(T, renderer, scene);
    HM.setMount('key');
    /* rig (место и поворот) → body (масштаб) → shift (центр) → world (тряска внутри модели) */
    const rig = new T.Group(), body = new T.Group(), shift = new T.Group();
    scene.remove(HM.world); shift.add(HM.world); body.add(shift); rig.add(body); scene.add(rig);
    rig.rotation.order = 'ZXY';   /* сначала вращение вокруг своей оси, потом наклон */

    const fh = 2 * Math.tan(15 * Math.PI / 180) * CAM_D;
    let fw = fh;
    size = () => { renderer.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); fw = fh * cam.aspect; dirty = true; };
    size();

    /* подписи деталей в разобранном виде (те же, что в симуляции) */
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg'); labelsEl.appendChild(svg);
    const labs = window.HeroModel.LABELS.map(([id, name, hint, row]) => {
      const line = document.createElementNS(NS, 'line'); svg.appendChild(line);
      const dot = document.createElement('div'); dot.className = 'lab-dot';
      const box = document.createElement('div'); box.className = 'lab-box'; box.textContent = name;
      const sm = document.createElement('small'); sm.textContent = hint; box.appendChild(sm);
      labelsEl.append(dot, box);
      return { o: HM.anchors[id], row, line, dot, box, x: 0, y: 0, bx: 0, w: 0, h: 0 };
    });

    const cur = { x: 0, y: 0, s: .5, yaw: 0, pitch: 0, roll: 0 };
    let first = true, spin = 0, t = 0, last = performance.now(), ex = 0, stName = 'idle', askStart = 0, helpT = -99;
    const G = { col: HM.C(RING.idle), hcol: HM.C(HALO.idle), I: .35, halo: .2 };
    const colT = new T.Color(), haloT = new T.Color(), v3 = new T.Vector3(), camDir = new T.Vector3(), nrm = new T.Vector3(), q = new T.Quaternion();
    api.mode = 'webgl'; root.dataset.devMode = 'webgl';

    function frame(now) {
      if (dead) return;
      requestAnimationFrame(frame);
      const dt = Math.min(.05, (now - last) / 1000); last = now;
      const y = scrollY;
      const inst = dt > 0 ? (y - lastY) / dt : 0; lastY = y;
      vel += (inst - vel) * .1;
      if (api.paused) { dirty = true; return; }      /* слой скрыт (секция «Как носить») — не рисуем */
      if (RM && !dirty) return;                       /* меньше движения: перерисовка только при прокрутке */
      if (!RM) t += dt;
      const speedUp = Math.min(Math.abs(vel) / 1800, 1.4);

      const sm = sample(y);
      const tgt = sm.pose, k = (RM || first) ? 1 : 1 - Math.exp(-3.2 * dt);
      KEYS.forEach(key => cur[key] += (tgt[key] - cur[key]) * k);
      ex += (sm.ex - ex) * ((RM || first) ? 1 : 1 - Math.exp(-6 * dt));
      first = false;
      const st = sm.state;
      if (st !== stName) { if (st === 'ask') askStart = now / 1000; if (st === 'help') helpT = now / 1000; stName = st; }
      publish(st, ex);
      api.pose = cur;

      /* вращение вокруг своей оси, быстрее при прокрутке; в разобранном виде — лицом к зрителю */
      if (!RM) spin += dt * .35 * (1 + speedUp) * (1 - ex);
      if (ex > .001) { const n = Math.round(spin / (2 * Math.PI)) * 2 * Math.PI; spin += (n - spin) * (RM ? 1 : (1 - Math.exp(-4 * dt))) * ex; }

      const bob = RM ? 0 : Math.sin(.9 * t) * .018;
      rig.position.set(cur.x * fw / 2, (cur.y + bob - .08 * ex) * fh / 2, 0);   /* разобранный вид чуть ниже — под заголовком */
      rig.rotation.set(cur.pitch + (RM ? 0 : Math.sin(.7 * t) * .04) * (1 - ex), cur.yaw + spin + (RM ? 0 : Math.sin(.5 * t) * .06) * (1 - ex),
        cur.roll + (RM ? 0 : Math.sin(.6 * t + 1) * .03) * (1 - ex));
      const base = cur.s * fh / REF_H;
      const fitEx = Math.min(base * 1.4, (phone ? .28 : .34) * fh / 62, (phone ? .9 : .7) * fw / 132);
      const sc = lerp(base, fitEx, ex);
      body.scale.setScalar(sc);
      shift.position.y = -lerp(CENTER_Y, -1.3, ex);
      HM.applyExplode(ex, 'key');

      /* тряска («Ты в порядке?», две вибрации «Иду на помощь») */
      const tn = now / 1000;
      const amp = RM ? 0 : window.HeroModel.vibration(st, tn - askStart, tn - helpT);
      HM.world.position.set(Math.sin(t * 97) * amp * .32, Math.sin(t * 83 + 1) * amp * .2, 0);
      HM.world.rotation.z = Math.sin(t * 71) * amp * .022;

      /* свечение */
      const lv = window.HeroModel.glowLevel(st === 'dim' ? 'idle' : st, t, tn - askStart, tn - helpT, RM);
      const dim = st === 'dim' ? .35 : 1;
      colT.copy(HM.C(RING[st] || RING.idle)); haloT.copy(HM.C(HALO[st] || HALO.idle));
      const ck = RM ? 1 : 1 - Math.pow(1e-4, dt);
      if (st !== 'hidden') { G.col.lerp(colT, ck); G.hcol.lerp(haloT, ck); }
      const gk = RM ? 1 : 1 - Math.pow(1e-6, dt);
      G.I += (lv.I * dim - G.I) * gk; G.halo += (lv.H * dim - G.halo) * gk;
      HM.ringMat.emissive.copy(G.col); HM.ringMat.emissiveIntensity = G.I;
      HM.haloMat.color.copy(G.hcol); HM.haloMat.opacity = G.halo * (1 - ex);
      HM.glowLight.color.copy(G.col); HM.glowLight.intensity = G.I * .9 * (1 - ex * .7);
      HM.glowLight.distance = 80 * sc;

      /* наклон камеры за курсором (до 1°) */
      const ck2 = RM ? 1 : 1 - Math.exp(-dt / .1);
      cam.rotation.y += (-ptr.tx * .01745 - cam.rotation.y) * ck2;
      cam.rotation.x += (ptr.ty * .01745 - cam.rotation.x) * ck2;

      renderer.render(scene, cam);
      labels();
      dirty = false;
    }

    function labels() {
      cam.getWorldDirection(camDir);
      HM.root.getWorldQuaternion(q); nrm.set(0, 0, 1).applyQuaternion(q);
      const show = ex > .6 && nrm.dot(camDir) < .1;
      labelsEl.classList.toggle('on', show);
      if (!show) return;
      labelsEl.classList.toggle('narrow', W < 520);
      labs.forEach(L => { L.o.getWorldPosition(v3); v3.project(cam); L.x = (v3.x + 1) / 2 * W; L.y = (1 - v3.y) / 2 * H; });
      layoutLabels(labs, W, H, opts.labelBounds ? opts.labelBounds() : null);
    }
    requestAnimationFrame(frame);
    return api;
  }

  /* =================================================== без WebGL: картинка */
  function fallback(reason) {
    if (reason) console.warn('HeroScroll3D: показываю картинку вместо 3D —', reason);
    api.mode = 'image'; root.dataset.devMode = 'image';
    const img = new Image(); img.className = 'fb'; img.alt = ''; img.decoding = 'async';
    const SRC = BASE + 'hero-device.png', SRC_EX = BASE + 'hero-device-exploded.png';
    img.src = SRC; layer.appendChild(img);
    const cur = Object.assign({}, POSES[0]);
    let first = true, last = performance.now(), t = 0;
    function frame(now) {
      requestAnimationFrame(frame);
      const dt = Math.min(.05, (now - last) / 1000); last = now; if (!RM) t += dt;
      const y = scrollY; vel += ((dt ? (y - lastY) / dt : 0) - vel) * .1; lastY = y;
      if (RM && !dirty) return;
      const sm = sample(y), k = (RM || first) ? 1 : 1 - Math.exp(-3.2 * dt); first = false;
      KEYS.forEach(key => cur[key] += (sm.pose[key] - cur[key]) * k);
      publish(sm.state, sm.ex);
      const exploded = sm.ex > .5;
      const src = exploded ? SRC_EX : SRC; if (img.getAttribute('src') !== src) img.src = src;
      const asp = img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 1.6;
      const hPx = exploded ? Math.min(.46 * H, (phone ? .94 : .72) * W / asp) : cur.s * H;
      const shake = (!RM && sm.state === 'ask') ? Math.sin(t * 90) * 2 : 0;
      img.style.height = hPx.toFixed(1) + 'px';
      img.style.transform = `translate(${(W / 2 + cur.x * W / 2 + shake).toFixed(1)}px,${(H / 2 - (cur.y + (RM ? 0 : Math.sin(.9 * t) * .018)) * H / 2).toFixed(1)}px) translate(-50%,-50%) rotate(${(-cur.roll).toFixed(3)}rad)`;
      const c = { idle: '#f9c0dc', dim: '#c0b4fa', ask: '#ffb347', alarm: '#ff4d6d', help: '#5ee6a8' }[sm.state];
      img.style.filter = c && !exploded ? `drop-shadow(0 0 ${sm.state === 'dim' ? 8 : 26}px ${c})` : 'none';
      dirty = false;
    }
    requestAnimationFrame(frame);
    return api;
  }
}

/* подписи: верхний и нижний ряд без наложений (как в симуляции) */
function layoutLabels(labs, W, H, bounds) {
  const minTop = bounds && bounds.top != null ? bounds.top : 60, maxBottom = bounds && bounds.bottom != null ? bounds.bottom : H - 60;
  ['top', 'bottom'].forEach(row => {
    const g = labs.filter(l => l.row === row).sort((a, b) => a.x - b.x);
    if (!g.length) return;
    g.forEach(l => { l.w = l.box.offsetWidth; l.h = l.box.offsetHeight; l.bx = l.x - l.w / 2; });
    const gap = 8;
    for (let i = 1; i < g.length; i++) g[i].bx = Math.max(g[i].bx, g[i - 1].bx + g[i - 1].w + gap);
    const over = g[g.length - 1].bx + g[g.length - 1].w - (W - 10);
    if (over > 0) g.forEach(l => l.bx -= over);
    for (let i = 0; i < g.length; i++) g[i].bx = Math.max(g[i].bx, i ? g[i - 1].bx + g[i - 1].w + gap : 10);
    const hMax = Math.max(...g.map(l => l.h));
    const by = row === 'top'
      ? Math.max(minTop, Math.min(...g.map(l => l.y)) - 44 - hMax)
      : Math.min(maxBottom - hMax, Math.max(...g.map(l => l.y)) + 44);
    g.forEach(l => {
      l.box.style.transform = `translate(${l.bx.toFixed(1)}px,${by.toFixed(1)}px)`;
      l.dot.style.transform = `translate(${l.x.toFixed(1)}px,${l.y.toFixed(1)}px)`;
      const ex = Math.min(l.bx + l.w - 14, Math.max(l.bx + 14, l.x));
      const ey = row === 'top' ? by + l.h : by;
      l.line.setAttribute('x1', l.x.toFixed(1)); l.line.setAttribute('y1', l.y.toFixed(1));
      l.line.setAttribute('x2', ex.toFixed(1)); l.line.setAttribute('y2', ey.toFixed(1));
    });
  });
}

window.HeroScroll3D = { mount, POSES };
})();

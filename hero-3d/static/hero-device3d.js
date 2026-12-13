/* HERo — 3D-устройство «капля» для демо-страницы.
 * Модель та же, что на концепт-странице (three.js r128): передняя панель-кнопка,
 * световое кольцо, корпус, плата, аккумулятор, катушка, задняя крышка с магнитами,
 * крепления «брелок» и «брошь».
 *
 * Подключение (по порядку):
 *   <script src="static/three.min.js"></script>
 *   <script src="static/hero-device3d.js"></script>
 *   const dev = HeroDevice3D.mount('#device3d');
 *
 * Реакции:  dev.idle()  dev.ask(10)  dev.tick(7)  dev.alarm()  dev.alarm({hidden:true})
 *           dev.help()  dev.longPress()  dev.breakMount()  dev.attachMount()
 *           dev.explode(true|false)  dev.reset()   или   dev.handle('ask', {seconds:10})
 * Если WebGL недоступен, вместо модели показывается картинка static/hero-device.png,
 * а все вызовы продолжают работать (свечение и тряска — через CSS).
 */
(function () {
'use strict';

const BASE = (document.currentScript && document.currentScript.src)
  ? document.currentScript.src.replace(/[^/?#]*([?#].*)?$/, '') : 'static/';

/* ---------- стили (общие для 3D и картинки) ---------- */
const CSS = `
.hd3d{position:relative;overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none;
 --hd3d-ink:#24151f;--hd3d-mute:#6f5a68;--hd3d-card:#fffffff2;--hd3d-line:#e3d4dc;--hd3d-acc:#b0246c;
 font-family:inherit;color:var(--hd3d-ink)}
.hd3d.hd3d-auto-h{min-height:360px}
.hd3d canvas{position:absolute;inset:0;width:100%;height:100%;display:block;cursor:grab}
.hd3d canvas:active{cursor:grabbing}
.hd3d-labs{position:absolute;inset:0;pointer-events:none}
.hd3d-labs svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.hd3d-labs line{stroke:var(--hd3d-acc);stroke-width:1.5;opacity:.75}
.hd3d-dot{position:absolute;left:0;top:0;width:9px;height:9px;margin:-4.5px 0 0 -4.5px;border-radius:50%;background:var(--hd3d-acc);border:2px solid #fff;box-shadow:0 1px 3px #0004}
.hd3d-box{position:absolute;left:0;top:0;white-space:nowrap;font-size:12.5px;line-height:1.25;font-weight:700;background:var(--hd3d-card);
 color:var(--hd3d-ink);padding:5px 9px;border-radius:9px;border:1px solid var(--hd3d-line);box-shadow:0 3px 10px #0000001f}
.hd3d-box small{display:block;font-weight:500;font-size:11.5px;color:var(--hd3d-mute)}
.hd3d.hd3d-narrow .hd3d-box small{display:none}
.hd3d-labs{opacity:0;transition:opacity .3s}.hd3d-labs.on{opacity:1}
.hd3d-chip{position:absolute;left:12px;top:12px;display:flex;align-items:center;gap:8px;background:var(--hd3d-card);border:1px solid var(--hd3d-line);
 padding:6px 12px;border-radius:99px;font-size:13px;font-weight:700;pointer-events:none;z-index:2}
.hd3d-chip i{width:10px;height:10px;border-radius:50%;background:#a49ba2;transition:background .3s}
.hd3d-cap{position:absolute;left:50%;top:54px;transform:translate(-50%,-8px);opacity:0;transition:.3s;background:var(--hd3d-ink);color:#fff;
 padding:8px 14px;border-radius:12px;font-size:13.5px;font-weight:600;max-width:calc(100% - 24px);text-align:center;pointer-events:none;z-index:2}
.hd3d-cap.on{opacity:1;transform:translate(-50%,0)}
.hd3d-btn{position:absolute;right:12px;bottom:12px;z-index:2;border:1px solid var(--hd3d-line);background:var(--hd3d-card);color:var(--hd3d-ink);
 font:700 14px/1 inherit;font-family:inherit;padding:0 16px;min-height:40px;border-radius:99px;cursor:pointer;box-shadow:0 2px 8px #0000001a}
.hd3d-btn[aria-pressed=true]{color:var(--hd3d-acc);border-color:var(--hd3d-acc)}
.hd3d-btn:focus-visible{outline:2px solid var(--hd3d-acc);outline-offset:2px}
/* --- запасной режим: картинка --- */
.hd3d-fb{position:absolute;inset:0}
.hd3d-fb img{position:absolute;left:16px;top:52px;width:calc(100% - 32px);height:calc(100% - 112px);object-fit:contain;transition:transform .15s,filter .4s;filter:drop-shadow(0 0 10px #c9c4cc88)}
.hd3d[data-state=idle] .hd3d-fb img{animation:hd3d-breath 4s ease-in-out infinite}
.hd3d[data-state=ask] .hd3d-fb img{animation:hd3d-ask 1s ease-out infinite,hd3d-shake .09s linear infinite}
.hd3d[data-state=alarm] .hd3d-fb img{animation:hd3d-red .62s ease-in-out infinite alternate}
.hd3d[data-state=hidden] .hd3d-fb img{filter:none}
.hd3d[data-state=help] .hd3d-fb img{filter:drop-shadow(0 0 22px #2fd27a) drop-shadow(0 0 6px #2fd27a);animation:hd3d-buzz2 .6s linear 1}
.hd3d.hd3d-press .hd3d-fb img{transform:scale(.965) translateY(3px)}
.hd3d.hd3d-jolt .hd3d-fb img{animation:hd3d-shake .07s linear 6}
.hd3d.hd3d-ex .hd3d-fb img{filter:none;animation:none}
@keyframes hd3d-breath{50%{filter:drop-shadow(0 0 18px #d6d1da)}}
@keyframes hd3d-ask{0%{filter:drop-shadow(0 0 30px #ff9a2e) drop-shadow(0 0 8px #ff9a2e)}100%{filter:drop-shadow(0 0 6px #ff9a2e66)}}
@keyframes hd3d-red{0%{filter:drop-shadow(0 0 6px #ff2a3d55)}100%{filter:drop-shadow(0 0 30px #ff2a3d) drop-shadow(0 0 8px #ff2a3d)}}
@keyframes hd3d-shake{0%{translate:0 0}25%{translate:1.5px -1px}50%{translate:-1.5px 1px}75%{translate:1px 1px}}
@keyframes hd3d-buzz2{0%,30%{translate:1.5px 0}5%,15%,25%{translate:-1.5px 0}10%,20%{translate:1.5px 0}
 30.1%,58%{translate:0 0}60%,70%,80%,90%{translate:-1.5px 0}65%,75%,85%{translate:1.5px 0}91%,100%{translate:0 0}}
@media (prefers-reduced-motion:reduce){.hd3d .hd3d-fb img{animation-duration:2s!important}}
`;
function injectCSS() {
  if (document.getElementById('hd3d-css')) return;
  const s = document.createElement('style'); s.id = 'hd3d-css'; s.textContent = CSS;
  document.head.appendChild(s);
}

const STATE_TXT = {
  idle: 'Дежурный режим', ask: 'Ты в порядке?', alarm: 'Тревога',
  hidden: 'Тревога · скрытый режим', help: 'Иду на помощь',
};
const STATE_DOT = { idle: '#a49ba2', ask: '#ff9a2e', alarm: '#ff2a3d', hidden: '#5b4a57', help: '#2fd27a' };
const RING = {   /* цвет и сила свечения кольца */
  idle: '#d9d4de', ask: '#ff8a1c', alarm: '#ff1f35', hidden: '#000000', help: '#22d873',
};
const HALO = { idle: '#a79fae', ask: '#ff8a1c', alarm: '#ff1f35', hidden: '#000000', help: '#22d873' };
const LABELS = [ /* подписи в разобранном виде */
  ['button', 'Кнопка', 'вся передняя панель', 'top'],
  ['hall', 'Датчик крепления', 'срыв с крепления', 'top'],
  ['accel', 'Акселерометр', 'рывок, падение', 'top'],
  ['mic', 'Микрофон', 'кодовое слово', 'bottom'],
  ['lte', 'LTE-M + eSIM', 'связь без телефона', 'bottom'],
  ['battery', 'Аккумулятор', 'Li-Po 300 мА·ч', 'bottom'],
];

function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl')));
  } catch (e) { return false; }
}

/* =====================================================================
 * mount(target, options)
 *   options.fallback          — путь к картинке (по умолчанию рядом со скриптом: hero-device.png)
 *   options.fallbackExploded  — картинка «в разобранном виде» (hero-device-exploded.png)
 *   options.mountType         — 'key' (брелок, по умолчанию) или 'pin' (брошь)
 *   options.status            — показывать плашку состояния в углу (true)
 *   options.explodeButton     — показывать кнопку «Разобрать» (true)
 *   options.autoRotate        — медленно вращаться, когда никто не трогает (true)
 *   options.wheelZoom         — приближение колесом мыши (true)
 *   options.forceFallback     — сразу показать картинку (для проверки)
 * ===================================================================== */
function mount(target, options) {
  injectCSS();
  const el = typeof target === 'string' ? document.querySelector(target) : target;
  if (!el) throw new Error('HeroDevice3D: контейнер не найден: ' + target);
  const opt = Object.assign({
    fallback: BASE + 'hero-device.png', fallbackExploded: BASE + 'hero-device-exploded.png',
    mountType: 'key', status: true, explodeButton: true, autoRotate: true, wheelZoom: true,
    forceFallback: false,
  }, options || {});

  el.classList.add('hd3d');
  if (el.clientHeight < 50) el.classList.add('hd3d-auto-h');
  el.dataset.state = 'idle';

  /* общий интерфейс поверх 3D или картинки */
  const ui = {};
  ui.labs = div('hd3d-labs');
  ui.chip = div('hd3d-chip'); ui.chip.innerHTML = '<i></i><span></span>';
  ui.cap = div('hd3d-cap');
  ui.btn = document.createElement('button'); ui.btn.type = 'button'; ui.btn.className = 'hd3d-btn';
  ui.btn.textContent = 'Разобрать'; ui.btn.setAttribute('aria-pressed', 'false');
  el.append(ui.labs, ui.chip, ui.cap, ui.btn);
  if (!opt.status) ui.chip.style.display = 'none';
  if (!opt.explodeButton) ui.btn.style.display = 'none';
  function div(c) { const d = document.createElement('div'); d.className = c; return d; }

  const S = {           /* логическое состояние, общее для обоих режимов */
    state: 'idle', stateT: 0, askLeft: 0, askStart: 0,
    exploded: false, pressed: false, broken: false, mountType: opt.mountType,
  };
  let engine = null;     /* 3D или картинка */
  let pressTimer = 0;

  function now() { return performance.now() / 1000; }
  function setChip() {
    let t = STATE_TXT[S.state];
    if (S.state === 'ask' && S.askLeft > 0) t += ' · ' + Math.ceil(S.askLeft) + ' с';
    if (S.broken) t += ' · крепление сорвано';
    ui.chip.querySelector('span').textContent = t;
    ui.chip.querySelector('i').style.background = STATE_DOT[S.state];
  }
  function caption(text) {
    ui.cap.textContent = text || ''; ui.cap.classList.toggle('on', !!text);
  }
  function setState(s) {
    S.state = s; S.stateT = now(); el.dataset.state = s;
    caption(s === 'hidden' ? 'Скрытый режим: устройство не светится, тревога уже отправлена' : '');
    setChip();
    engine && engine.onState && engine.onState(s);
  }

  const api = {
    get state() { return S.state; },
    get mode() { return engine ? engine.kind : 'none'; },
    idle() { S.askLeft = 0; setState('idle'); return api; },
    /** «Ты в порядке?» — вибрация + оранжевая пульсация в такт отсчёту. */
    ask(seconds) {
      if (typeof seconds === 'object' && seconds) seconds = seconds.seconds;
      S.askLeft = +seconds || 10; S.askStart = now(); setState('ask'); return api;
    },
    /** Синхронизировать пульс с внешним отсчётом (вызывать каждую секунду, не обязательно). */
    tick(left) {
      if (left != null) S.askLeft = +left;
      S.askStart = now(); S.tickAt = now(); setChip();
      engine && engine.onTick && engine.onTick(); return api;
    },
    /** Тревога: красная пульсация. alarm({hidden:true}) — без свечения. */
    alarm(o) { S.askLeft = 0; setState(o && (o.hidden || o.silent) ? 'hidden' : 'alarm'); return api; },
    /** «Иду на помощь»: две короткие вибрации и зелёное свечение. */
    help() { S.askLeft = 0; setState('help'); return api; },
    /** Долгое нажатие: панель вдавливается на ms миллисекунд (2000 по умолчанию). */
    longPress(ms) {
      api.press(true); clearTimeout(pressTimer);
      pressTimer = setTimeout(() => api.press(false), ms == null ? 2000 : ms); return api;
    },
    /** Ручное управление нажатием: press(true) — вдавить, press(false) — отпустить. */
    press(down) {
      S.pressed = !!down; el.classList.toggle('hd3d-press', S.pressed);
      engine && engine.onPress && engine.onPress(S.pressed); return api;
    },
    /** Срыв крепления: кольцо брелока (или магнит броши) отделяется от корпуса. */
    breakMount() {
      S.broken = true; setChip();
      el.classList.remove('hd3d-jolt'); void el.offsetWidth; el.classList.add('hd3d-jolt');
      engine && engine.onBreak && engine.onBreak(true); return api;
    },
    attachMount() { S.broken = false; setChip(); engine && engine.onBreak && engine.onBreak(false); return api; },
    /** 'key' — брелок, 'pin' — брошь */
    setMount(type) { S.mountType = type === 'pin' ? 'pin' : 'key'; engine && engine.onMount && engine.onMount(); return api; },
    explode(on) {
      S.exploded = on == null ? !S.exploded : !!on;
      ui.btn.textContent = S.exploded ? 'Собрать' : 'Разобрать';
      ui.btn.setAttribute('aria-pressed', String(S.exploded));
      el.classList.toggle('hd3d-ex', S.exploded);
      engine && engine.onExplode && engine.onExplode(S.exploded); return api;
    },
    toggleExplode() { return api.explode(!S.exploded); },
    reset() {
      clearTimeout(pressTimer); api.press(false); api.attachMount(); api.explode(false); api.idle(); return api;
    },
    /** Один вход для событий приложения: dev.handle('ask', {seconds:10}) */
    handle(name, data) {
      const n = String(name || '').toLowerCase().replace(/[\s-]+/g, '_');
      const map = {
        idle: 'idle', standby: 'idle', guard: 'idle', duty: 'idle', ok: 'idle', cancel: 'idle', reset: 'reset',
        ask: 'ask', check: 'ask', are_you_ok: 'ask', you_ok: 'ask', question: 'ask',
        tick: 'tick',
        alarm: 'alarm', alert: 'alarm', sos: 'alarm',
        hidden_alarm: 'hidden', silent_alarm: 'hidden', hidden: 'hidden',
        help: 'help', coming: 'help', ack: 'help', accepted: 'help', on_my_way: 'help',
        long_press: 'longPress', press: 'longPress', hold: 'longPress',
        mount_break: 'breakMount', detach: 'breakMount', torn: 'breakMount', break_mount: 'breakMount',
        attach: 'attachMount', explode: 'explode', assemble: 'assemble',
      };
      const a = map[n];
      if (a === 'hidden') return api.alarm({ hidden: true });
      if (a === 'alarm') return api.alarm(data);
      if (a === 'ask') return api.ask(data && data.seconds);
      if (a === 'tick') return api.tick(data && (data.left != null ? data.left : data.seconds));
      if (a === 'longPress') return api.longPress(data && data.ms);
      if (a === 'explode') return api.explode(true);
      if (a === 'assemble') return api.explode(false);
      if (a && api[a]) return api[a]();
      console.warn('HeroDevice3D: неизвестное событие', name); return api;
    },
    /** Повернуть камеру (радианы). Для скриншотов и сценария урока. */
    setView(th, ph, R) { engine && engine.setView && engine.setView(th, ph, R); return api; },
    setAutoRotate(on) { opt.autoRotate = !!on; return api; },
    destroy() { engine && engine.destroy && engine.destroy(); el.replaceChildren(); el.classList.remove('hd3d'); },
  };
  ui.btn.addEventListener('click', () => api.toggleExplode());

  function useFallback(reason) {
    if (engine && engine.kind === 'image') return;
    if (engine && engine.destroy) engine.destroy();
    if (reason) console.warn('HeroDevice3D: показываю картинку вместо 3D —', reason);
    engine = buildFallback(el, ui, opt, S);
    setChip(); engine.onExplode(S.exploded);
  }

  if (opt.forceFallback || !window.THREE || !webglAvailable()) {
    useFallback(opt.forceFallback ? null : (!window.THREE ? 'three.min.js не загрузился' : 'WebGL недоступен'));
  } else {
    try { engine = build3D(el, ui, opt, S, useFallback); }
    catch (e) { useFallback(e && e.message ? e.message : 'ошибка WebGL'); }
  }
  setState('idle');
  return api;
}

/* =====================================================================
 * Запасной режим — картинка
 * ===================================================================== */
function buildFallback(el, ui, opt, S) {
  ui.labs.replaceChildren();
  const box = document.createElement('div'); box.className = 'hd3d-fb';
  const img = new Image(); img.alt = 'Устройство HERo — капля с передней панелью-кнопкой и световым кольцом';
  img.decoding = 'async'; img.src = opt.fallback;
  box.appendChild(img); el.prepend(box);
  const eng = {
    kind: 'image',
    onExplode(on) {
      const src = on ? opt.fallbackExploded : opt.fallback;
      if (img.getAttribute('src') !== src) img.src = src;
      img.alt = on ? 'HERo в разобранном виде: кнопка, акселерометр, микрофон, датчик крепления, аккумулятор, LTE-M'
        : 'Устройство HERo — капля с передней панелью-кнопкой и световым кольцом';
    },
    onTick() { img.style.animation = 'none'; void img.offsetWidth; img.style.animation = ''; },
    onState() { eng.onTick(); },
    onBreak(b) {
      ui.cap.textContent = b ? 'Крепление сорвано — датчик крепления заметил отрыв' : '';
      ui.cap.classList.toggle('on', b);
    },
    destroy() { box.remove(); },
  };
  img.onerror = () => { box.innerHTML = '<div style="text-align:center;color:#6f5a68;font-weight:600">HERo · устройство<br><small>(картинка не найдена: ' + opt.fallback + ')</small></div>'; };
  return eng;
}

/* =====================================================================
 * 3D (three.js r128)
 * ===================================================================== */
function build3D(el, ui, opt, S, onFail) {
  const T = window.THREE;
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const C = h => new T.Color(h).convertSRGBToLinear();

  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputEncoding = T.sRGBEncoding;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.setClearColor(0x000000, 0);
  const cv = renderer.domElement;
  cv.setAttribute('role', 'img');
  cv.setAttribute('aria-label', '3D-модель устройства HERo. Перетащите, чтобы повернуть.');
  el.prepend(cv);
  let dead = false;
  cv.addEventListener('webglcontextlost', e => { e.preventDefault(); dead = true; onFail('WebGL-контекст потерян'); });

  const scene = new T.Scene();
  const cam = new T.PerspectiveCamera(32, 1, 1, 1000);

  /* студийное окружение для отражений (как на концепт-странице) */
  {
    const pm = new T.PMREMGenerator(renderer), es = new T.Scene(), sg = new T.SphereGeometry(100, 32, 16), cl = [], p = sg.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i) / 100, c = C('#f4e6ee').lerp(C('#ffffff'), Math.max(0, y));
      if (y < 0) c.lerp(C('#7a5470'), -y * .7); cl.push(c.r, c.g, c.b);
    }
    sg.setAttribute('color', new T.Float32BufferAttribute(cl, 3));
    es.add(new T.Mesh(sg, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide })));
    [[40, 60, 30], [-50, 30, 40]].forEach(([x, y, z], i) => {
      const q = new T.Mesh(new T.PlaneGeometry(40, 30), new T.MeshBasicMaterial({ color: new T.Color(i ? 2.2 : 4, i ? 2.1 : 3.8, i ? 2.3 : 3.8) }));
      q.position.set(x, y, z); q.lookAt(0, 0, 0); es.add(q);
    });
    scene.environment = pm.fromScene(es, 0.04).texture;
    pm.dispose();
  }
  scene.add(new T.HemisphereLight(0xfff4f8, 0x4a3045, 0.5));
  const key = new T.DirectionalLight(0xffffff, 1.2); key.position.set(30, 50, 80); scene.add(key);
  const rimL = new T.DirectionalLight(0xffc7e2, 0.8); rimL.position.set(-60, 20, -60); scene.add(rimL);

  /* --- форма капли: уже сверху --- */
  const outline = (rx, ry, n = 96) => {
    const pts = [];
    for (let i = 0; i < n; i++) {
      const t = i / n * Math.PI * 2, c = Math.cos(t);
      pts.push(new T.Vector2(rx * Math.sin(t) * (1 - 0.3 * Math.pow(Math.max(0, c), 1.3)), ry * c - ry * 0.06));
    }
    return pts;
  };
  const slab = (rx, ry, depth, bevel, mat) => {
    const g = new T.ExtrudeGeometry(new T.Shape(outline(rx, ry)), {
      depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * .85, bevelSegments: 10, curveSegments: 64,
    });
    g.translate(0, 0, -depth / 2); return new T.Mesh(g, mat);
  };
  const M = (c, r = .5, m = 0) => new T.MeshStandardMaterial({ color: C(c), roughness: r, metalness: m });
  const shellMat = new T.MeshPhysicalMaterial({ color: C('#efe6e9'), roughness: .38, clearcoat: .6, clearcoatRoughness: .3 });
  const shellFrontMat = shellMat.clone(); shellFrontMat.transparent = true;
  const padMat = new T.MeshPhysicalMaterial({ color: C('#f9f3f5'), roughness: .6, clearcoat: .2 });
  const ringMat = new T.MeshStandardMaterial({ color: C('#ffd6e8'), emissive: C('#ffffff'), emissiveIntensity: 0, roughness: .3 });
  const metal = M('#d4d0d6', .25, 1), pcb = M('#2c2036', .6, .1), chip = M('#141219', .35),
    gold = M('#d6b36a', .3, 1), copper = M('#c77a3c', .35, 1), silver = M('#c8cbd2', .28, 1);

  const world = new T.Group(); scene.add(world);    /* вращение/тряска */
  const root = new T.Group(); world.add(root);
  const layers = [];
  const L = (z0, build) => { const g = new T.Group(); build(g); g.position.z = z0; root.add(g); layers.push({ g, z0 }); return g; };
  const anchors = {};
  const anchor = (g, name, x, y, z) => { const a = new T.Object3D(); a.position.set(x, y, z); g.add(a); anchors[name] = a; };

  /* 1. передняя панель = кнопка, световое кольцо вокруг */
  let padG, ring;
  const front = L(7.4, g => {
    padG = new T.Group(); g.add(padG);
    padG.add(slab(13.5, 17.5, 1.2, 1.4, padMat));
    const pts = outline(15.6, 20.2).map(v => new T.Vector3(v.x, v.y, 0));
    ring = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts, true), 160, .55, 10, true), ringMat);
    ring.position.z = -.3; g.add(ring);
    anchor(g, 'button', 0, 6, 3.4);
  });
  /* 2. корпус с отверстиями микрофона снизу */
  L(2.2, g => {
    g.add(slab(16.5, 21.5, 3.6, 2.6, shellFrontMat));
    [-2.4, 0, 2.4].forEach(x => { const h = new T.Mesh(new T.CylinderGeometry(.35, .35, 1, 8), chip); h.position.set(x, -24.6, 0); g.add(h); });
  });
  /* 3. плата */
  L(1.6, g => {
    g.add(slab(14.5, 19, .8, 0, pcb));
    const b = (w, h, d, m, x, y) => { const o = new T.Mesh(new T.BoxGeometry(w, h, d), m); o.position.set(x, y, .4 + d / 2); g.add(o); return o; };
    const cyl = (r, h, m, x, y) => { const o = new T.Mesh(new T.CylinderGeometry(r, r, h, 24), m); o.rotation.x = Math.PI / 2; o.position.set(x, y, .4 + h / 2); g.add(o); return o; };
    /* как в hero-3d-model.html */
    b(5, 5, 1, chip, -3.5, 5);                   // процессор с Bluetooth LE
    b(2.4, 2.4, .7, chip, 4, 7);                 // акселерометр
    anchor(g, 'accel', 4, 7, 1.1);
    b(7, 6, 1.4, silver, 2, -4);                 // LTE-M модуль (экран)
    b(1.6, 1.6, .8, gold, -5, -8);               // eSIM
    anchor(g, 'lte', 4, -4, 1.8);
    cyl(2, 1.4, metal, -5.5, -2.5);              // вибромотор
    /* добавлено для подписей */
    cyl(1.15, .9, silver, 0, -15.5); cyl(.35, .95, chip, 0, -15.5);     // MEMS-микрофон у отверстий
    anchor(g, 'mic', 0, -15.5, 1.4);
    b(1.8, 1.8, .7, chip, -2.5, 14); b(.6, .6, .1, gold, -2.5, 14);    // датчик Холла (крепление)
    anchor(g, 'hall', -2.5, 14, 1.2);
  });
  /* 4. аккумулятор */
  L(-1.2, g => {
    g.add(slab(13.5, 17.5, 2.4, .4, M('#bfc2cb', .42, .7)));
    anchor(g, 'battery', -6, -9, 1.7);
  });
  /* 5. катушка беспроводной зарядки */
  L(-3, g => { for (let r = 3; r <= 10; r += 1) g.add(new T.Mesh(new T.TorusGeometry(r, .22, 6, 64), copper)); });
  /* 6. задняя крышка с магнитами и ушком */
  const back = L(-3.6, g => {
    g.add(slab(15.5, 20.2, 1.4, 1.4, shellMat));
    [[-6, 6], [6, 6], [0, -9]].forEach(([x, y]) => {
      const m = new T.Mesh(new T.CylinderGeometry(2, 2, .8, 24), M('#5c5866', .3, .9)); m.rotation.x = Math.PI / 2; m.position.set(x, y, -1.4); g.add(m);
    });
  });

  /* --- крепления --- */
  const lug = new T.Mesh(new T.TorusGeometry(2.4, .9, 12, 32), shellMat);
  lug.position.set(0, 22.5, 2.5); lug.rotation.y = Math.PI / 2; back.add(lug);
  const keyG = new T.Group(); back.add(keyG);       /* кольцо с ключом — отрывается */
  const keyInner = new T.Group(); keyG.add(keyInner);
  {
    const ringK = new T.Mesh(new T.TorusGeometry(9, .6, 10, 64), metal); ringK.position.set(0, 32, 2.5); ringK.rotation.y = Math.PI / 2.3; keyInner.add(ringK);
    const k = new T.Mesh(new T.BoxGeometry(4, 16, 1), metal); k.position.set(3, 44, 1); k.rotation.z = .4; keyInner.add(k);
    const kh = new T.Mesh(new T.CylinderGeometry(3.2, 3.2, 1.1, 28), metal); kh.rotation.x = Math.PI / 2; kh.position.set(0, 38.5, 1.4); keyInner.add(kh);
  }
  const pinG = new T.Group(); pinG.position.z = -3.6; world.add(pinG);  /* ткань + магнитная пластина остаются на одежде */
  const fabMat = new T.MeshStandardMaterial({ color: C('#3d3346'), roughness: .95, transparent: true, opacity: .55, side: T.DoubleSide });
  {
    const fab = new T.Mesh(new T.PlaneGeometry(60, 70), fabMat); fab.position.z = -3.2; pinG.add(fab);
    const plate = slab(12, 15.5, 1.2, .6, M('#d9d4da', .3, .8)); plate.position.z = -5.2; pinG.add(plate);
  }
  const onMount = () => { keyG.visible = S.mountType === 'key'; pinG.visible = S.mountType === 'pin'; lug.visible = S.mountType === 'key'; };
  onMount();

  /* --- свечение: ореол за корпусом + цветной свет на панель --- */
  const haloTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
    const gr = x.createRadialGradient(64, 64, 8, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.45, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 128, 128); return new T.CanvasTexture(c);
  })();
  const haloMat = new T.SpriteMaterial({ map: haloTex, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
  const halo = new T.Sprite(haloMat); halo.scale.set(78, 92, 1); halo.position.set(0, -1, -1); world.add(halo);
  const glowLight = new T.PointLight(0xffffff, 0, 80, 2); glowLight.position.set(0, 0, 30); world.add(glowLight);

  /* --- подписи для разобранного вида --- */
  const SVGNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(SVGNS, 'svg'); ui.labs.appendChild(svg);
  const labs = LABELS.map(([id, name, hint, row]) => {
    const line = document.createElementNS(SVGNS, 'line'); svg.appendChild(line);
    const dot = document.createElement('div'); dot.className = 'hd3d-dot';
    const box = document.createElement('div'); box.className = 'hd3d-box'; box.textContent = name;
    const sm = document.createElement('small'); sm.textContent = hint; box.appendChild(sm);
    ui.labs.append(dot, box);
    return { o: anchors[id], row, line, dot, box, x: 0, y: 0, bx: 0, w: 0, h: 0 };
  });
  /* подписи разобранного вида: верхний и нижний ряд, без наложений */
  function layoutLabels(W, H) {
    el.classList.toggle('hd3d-narrow', W < 520);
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
        ? Math.max(50, Math.min(...g.map(l => l.y)) - 40 - hMax)
        : Math.min(H - 58 - hMax, Math.max(...g.map(l => l.y)) + 40);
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

  /* --- состояние анимации --- */
  const A = {
    ex: 0, th: .55, ph: .14, R: 150, ty: 8, Rex: 180, thT: null, phT: null, RT: null,
    lastTouch: -99, t: 0, press: 0, brk: 0, brkT: 0, helpT: -99, jolt: 0,
    col: C(RING.idle), hcol: C(HALO.idle), I: .35, halo: .2,
  };
  const st0 = performance.now() / 1000;
  const nowS = () => performance.now() / 1000;

  /* --- вращение мышью / пальцем --- */
  let drag = null, pinch = null; const pts = new Map();
  const onDown = e => {
    cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); A.lastTouch = A.t; A.thT = null;
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), R: A.R }; drag = null; return; }
    drag = { x: e.clientX, y: e.clientY, th: A.th, ph: A.ph };
  };
  const onMove = e => {
    if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, [e.clientX, e.clientY]); A.lastTouch = A.t;
    if (pinch && pts.size === 2) { const [a, b] = [...pts.values()]; A.R = clampR(pinch.R * pinch.d / Math.max(20, Math.hypot(a[0] - b[0], a[1] - b[1]))); return; }
    if (!drag) return;
    A.th = drag.th - (e.clientX - drag.x) * .008;
    A.ph = Math.max(-1.2, Math.min(1.2, drag.ph + (e.clientY - drag.y) * .006));
  };
  const onUp = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; drag = null; A.lastTouch = A.t; };
  const onWheel = e => { if (!opt.wheelZoom) return; e.preventDefault(); A.R = clampR(A.R * (1 + e.deltaY * .001)); A.lastTouch = A.t; };
  const clampR = r => Math.min(260, Math.max(60, r));
  cv.addEventListener('pointerdown', onDown); cv.addEventListener('pointermove', onMove);
  cv.addEventListener('pointerup', onUp); cv.addEventListener('pointercancel', onUp);
  cv.addEventListener('wheel', onWheel, { passive: false });

  /* повернуть камеру к нужному ракурсу по кратчайшему пути */
  const near = (target, cur) => target + 2 * Math.PI * Math.round((cur - target) / (2 * Math.PI));
  const lookAt = (th, ph) => { A.thT = near(th, A.th); A.phT = ph; };

  function size() {
    const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return;
    renderer.setSize(w, h, false); cam.aspect = w / h;
    cam.fov = cam.aspect < .8 ? 48 : cam.aspect < 1.2 ? 38 : 32; cam.updateProjectionMatrix();
    /* разобранный вид: ~145 ед. по ширине и ~60 по высоте (плюс ряды подписей) должны поместиться */
    const tv = Math.tan(cam.fov * Math.PI / 360);
    A.Rex = Math.max(150, 80 / (tv * cam.aspect), 30 / (tv * Math.max(.3, (h - 190) / h)));
  }
  const ro = new ResizeObserver(size); ro.observe(el); size();

  const v3 = new T.Vector3(), camDir = new T.Vector3(), nrm = new T.Vector3(), tgt = new T.Vector3();
  const colT = new T.Color(), haloT = new T.Color();
  let last = performance.now(), raf = 0;

  function frame(nowMs) {
    if (dead) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(.05, (nowMs - last) / 1000); last = nowMs; A.t += dt;
    const k = 1 - Math.pow(.002, dt), t = A.t, tn = nowS();

    /* разборка */
    A.ex += ((S.exploded ? 1 : 0) - A.ex) * k * .9;
    layers.forEach((Ls, i) => { const s = i - 2.5; Ls.g.position.set(A.ex * s * 19, -A.ex * s * 3, Ls.z0 - A.ex * s * 9); });
    shellFrontMat.opacity = 1 - .72 * A.ex; shellFrontMat.depthWrite = A.ex < .3;
    const exAcc = Math.max(0, 1 - A.ex * 3);
    keyG.visible = S.mountType === 'key' && exAcc > 0.02; pinG.visible = S.mountType === 'pin' && exAcc > 0.02;
    fabMat.opacity = .55 * exAcc;

    /* камера: сама вращается, когда никто не трогает */
    const idleFor = A.t - A.lastTouch;
    if (A.thT != null) {
      A.th += (A.thT - A.th) * k * .7; A.ph += (A.phT - A.ph) * k * .7;
      if (Math.abs(A.thT - A.th) < .004 && Math.abs(A.phT - A.ph) < .004) A.thT = null;
    } else if (opt.autoRotate && idleFor > 3 && !drag) {
      if (S.exploded) { A.th += (near(.32 + Math.sin(t * .35) * .18, A.th) - A.th) * k * .25; A.ph += (.2 - A.ph) * k * .3; }
      else if (S.pressed) { /* держим ракурс, чтобы было видно нажатие */ }
      else { A.th += dt * (RM ? .12 : .28); A.ph += (.14 - A.ph) * k * .2; }
    }
    const Rgoal = A.RT != null ? A.RT : null;
    if (Rgoal != null) { A.R += (Rgoal - A.R) * k; if (Math.abs(Rgoal - A.R) < .2) A.RT = null; }

    /* нажатие панели */
    A.press += ((S.pressed ? 1 : 0) - A.press) * (1 - Math.pow(1e-6, dt));
    padG.position.z = -2 * A.press; padG.scale.set(1 - .02 * A.press, 1 - .02 * A.press, 1 - .25 * A.press);
    padMat.color.copy(C('#f9f3f5')).lerp(C('#dccdd5'), A.press);

    /* срыв крепления */
    A.brk += ((S.broken ? 1 : 0) - A.brk) * (1 - Math.pow(S.broken ? 1e-4 : 1e-3, dt));
    const b = A.brk, bo = b * (1 + .18 * Math.sin(Math.min(1, b) * Math.PI)); // небольшой «перелёт»
    keyInner.position.set(12 * bo, 5 * bo, -3 * bo); keyInner.rotation.set(.3 * bo, .2 * bo, -.7 * bo);
    const pb = S.mountType === 'pin' ? bo : 0;
    root.position.set(4 * pb, -5 * pb, 15 * pb); root.rotation.set(.3 * pb, -.3 * pb, .12 * pb);
    A.jolt = Math.max(0, A.jolt - dt * 1.8);

    /* вибрация */
    let amp = A.jolt;
    if (S.state === 'ask') {
      const ph = (tn - S.askStart) % 1;
      amp = Math.max(amp, .22 + .7 * Math.max(0, 1 - ph / .35));
    }
    const hs = tn - A.helpT;
    if ((hs >= 0 && hs < .2) || (hs >= .36 && hs < .56)) amp = Math.max(amp, 1);
    if (RM) amp *= .4;
    world.position.set(Math.sin(t * 97) * amp * .32, Math.sin(t * 83 + 1) * amp * .2, 0);
    world.rotation.z = Math.sin(t * 71) * amp * .022;

    /* свечение по состоянию */
    let I = 0, H = 0; const sName = S.state;
    if (sName === 'idle') { const br = .5 + .5 * Math.sin(t * 1.3); I = .35 + .3 * br; H = .24 + .14 * br; }
    else if (sName === 'ask') { const ph = (tn - S.askStart) % 1, p = Math.exp(-ph * 4.2); I = .55 + 2.1 * p; H = .22 + .6 * p; }
    else if (sName === 'alarm') { const p = RM ? .7 : .5 + .5 * Math.sin(t * Math.PI * 2 * 1.5); I = .7 + 1.9 * p; H = .25 + .55 * p; }
    else if (sName === 'help') { const p = .5 + .5 * Math.sin(t * 1.6); const bz = ((hs >= 0 && hs < .2) || (hs >= .36 && hs < .56)) ? .6 : 0; I = 1.5 + .3 * p + bz; H = .5 + .1 * p + bz * .3; }
    /* hidden: свечения нет */
    colT.copy(C(RING[sName] || RING.idle)); haloT.copy(C(HALO[sName] || HALO.idle));
    const ck = 1 - Math.pow(1e-4, dt);
    if (sName !== 'hidden') { A.col.lerp(colT, ck); A.hcol.lerp(haloT, ck); }
    A.I += (I - A.I) * (1 - Math.pow(1e-6, dt)); A.halo += (H - A.halo) * (1 - Math.pow(1e-6, dt));
    ringMat.emissive.copy(A.col); ringMat.emissiveIntensity = A.I;
    haloMat.color.copy(A.hcol); haloMat.opacity = A.halo * (1 - A.ex);
    glowLight.color.copy(A.col); glowLight.intensity = A.I * .9 * (1 - A.ex * .7);

    /* камера */
    A.ty += ((S.mountType === 'key' ? 8 : 0) - A.ty) * k * .5;
    const R = A.R * (1 - A.ex) + A.Rex * (A.R / 150) * A.ex;
    tgt.set(0, A.ty * (1 - A.ex), 0);
    cam.position.set(tgt.x + R * Math.sin(A.th) * Math.cos(A.ph), tgt.y + R * Math.sin(A.ph), tgt.z + R * Math.cos(A.th) * Math.cos(A.ph));
    cam.lookAt(tgt);
    halo.position.set(0, -1, -1);
    renderer.render(scene, cam);

    /* подписи */
    const W = el.clientWidth, Hh = el.clientHeight;
    cam.getWorldDirection(camDir);
    nrm.set(0, 0, 1).applyQuaternion(world.quaternion);
    const show = A.ex > .6 && nrm.dot(camDir) < .1;   /* только когда видна передняя сторона деталей */
    ui.labs.classList.toggle('on', show);
    if (show) {
      labs.forEach(Lb => { Lb.o.getWorldPosition(v3); v3.project(cam); Lb.x = (v3.x + 1) / 2 * W; Lb.y = (1 - v3.y) / 2 * Hh; });
      layoutLabels(W, Hh);
    }
  }
  raf = requestAnimationFrame(frame);

  return {
    kind: 'webgl',
    onState(s) {
      if (s === 'help') A.helpT = nowS();
      if (s === 'ask' || s === 'alarm' || s === 'help') { if (!S.exploded && Math.cos(A.th) < .2 && A.t - A.lastTouch > 1) lookAt(.45, .14); }
    },
    onTick() {},
    onPress(down) { if (down && !S.exploded && A.t - A.lastTouch > 1) lookAt(.85, .28); },
    onBreak(b) {
      if (b) { A.jolt = 1; if (!S.exploded && A.t - A.lastTouch > 1) lookAt(S.mountType === 'pin' ? 1.2 : .6, .2); }
    },
    onMount,
    onExplode(on) { if (on) { lookAt(.32, .2); } else { lookAt(.55, .14); } },
    setView(th, ph, R) { A.th = th; if (ph != null) A.ph = ph; if (R != null) A.R = R; A.thT = null; A.lastTouch = A.t; },
    destroy() {
      dead = true; cancelAnimationFrame(raf); ro.disconnect();
      cv.removeEventListener('wheel', onWheel); cv.remove(); ui.labs.replaceChildren();
      renderer.dispose();
    },
  };
}

window.HeroDevice3D = { mount, version: '1.0' };
})();

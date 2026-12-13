/* HERo — секция «Как носить»: брелок (карабин на D-кольцо ремня сумки) и брошь (магнит через ткань куртки).
 * Отдельная 3D-сцена в липком блоке секции; модель устройства та же (hero-model.js).
 *
 * Прокрутка задаёт «время сцены» s (0…S_TOTAL), за ним идёт критически задемпфированная пружина (~0.35 с),
 * поэтому рывки колёсика сглажены, а при прокрутке назад всё проигрывается в обратную сторону.
 * Механика (полёт, замок, маятник, провисание, притяжение, вмятина) — функции s; короткие эффекты
 * (блик, линии поля, рябь, пульс, наезд камеры 1.2 с) запускаются при прохождении момента и идут по времени.
 * Единицы — единицы модели: корпус ≈ 33 × 44 × 15 ≈ 40 × 50 × 15 мм (1 ед. ≈ 1.15 мм); всё вокруг в том же масштабе.
 *
 *   HeroWear.mount({ section:'#wear', stage:'#wearStage', ... })
 *   отладка: HeroWear.api.debug(true); api.sim(sTarget, seconds); api.probe(s); api.tear(); api.back()
 */
(function () {
'use strict';

const S_TOTAL = 8.4;
const TL = {
  flyA: .3, flyB: 1.5,            // 1. дуга к ремню, разворот застёжкой к кольцу
  openA: 1.35, openB: 1.65,       // 2. замок открывается внутрь на 35°
  slideA: 1.6, slideB: 2.3,       //    карабин надевается на D-кольцо
  closeA: 2.3, closeB: 2.65,      // 3. замок отщёлкивается с перелётом, блик
  swingA: 2.62, swingB: 3.8,      // 4–5. маятник 3.5 периода 18°→0, ремень провисает и пружинит
  pulse1: 3.82,                   // 6. пульс «пристёгнуто», подпись
  offA: 4.2,                      // переход: замок открывается, устройство снимается
  xA: 4.7, xB: 5.8,               //          дуга к куртке, карабин складывается в корпус, сцены меняются
  plateA: 5.7, plateB: 6.35,      // 1. пластина с изнанки (ткань полупрозрачная)
  appA: 6.35, contact: 7.05,      // 2. подлёт тыльной стороной, последние ~2 см — притяжение (easeInQuad)
  bounceB: 7.3,                   // 4. контакт: вмятина, рябь, пружинит 1–2 мм
  pulse2: 7.35,                   // 5. пульс, подпись
};
TL.grab = TL.appA + .65 * (TL.contact - TL.appA);     // магнит «схватил»: отсюда easeInQuad, линии поля
TL.click = TL.closeA + .4 * (TL.closeB - TL.closeA);  // замок ударил в нос — блик
const CLOSE_WIN = [[1.25, 2.85], [6.2, 7.5]];       // окна крупного плана
const ATT_BAG = [2.7, 4.15], ATT_PIN = 7.1;           // когда можно «Сорвать»
const STEPS = [
  [0, '00', 'Листайте — HERo пристегнётся сам'],
  [TL.flyA, '01', 'Карабин — на D-кольцо ремня сумки'],
  [TL.swingA, '02', 'Качнулся и замер — пристёгнуто'],
  [TL.offA, '03', 'Тот же HERo — переносим на куртку'],
  [TL.plateA, '04', 'Пластина изнутри, устройство снаружи'],
  [TL.contact, '05', 'Магнит держит через ткань — без проколов'],
];

const DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const seg = (s, a, b) => clamp((s - a) / (b - a), 0, 1);
const sstep = t => t * t * (3 - 2 * t);
const easeIO = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const easeOut = t => 1 - Math.pow(1 - t, 3);

/* ---- размеры (ед. модели) ---- */
const CARA = { h: 26, w: 13, r: 1.3, seatY: 23.1 };   // карабин ≈ 30 × 15 мм, проволока 3 мм
const RING_R = 6, RING_W = .55;                       // разрезное кольцо Ø ≈ 14 мм
const DEV_REL = { ring: -21.8, lug: -12.0 };          // цепочка: седло → низ карабина → низ кольца
const BAR_Y = 36, D_DEPTH = 18, D_W = 11, D_WIRE = 1.6; // D-кольцо: перекладина 25 мм, глубина 21 мм
const SEAT0 = { x: 0, y: BAR_Y - D_DEPTH, z: 0 };
const BAG = { top: -10, bottom: -170, front: -16, w: 400 };
const FLOOR_BAG = -170, FLOOR_PIN = -150;
const CONTACT = { x: 50, y: 0 };                      // точка крепления броши на куртке (в системе куртки)
const BACK_Z = 5.7;                                   // от центра корпуса до тыльной стороны
const SLIDE_X = 430;                                  // насколько уезжают сцены при переходе

function webglOK() {
  try { const c = document.createElement('canvas'); return !!(window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl'))); }
  catch (e) { return false; }
}

function mount(o) {
  const section = document.querySelector(o.section), stage = document.querySelector(o.stage);
  const $ = s => section.querySelector(s);
  const ui = { step: $('#wearStep'), tear: $('#wearTear'), ask: $('#wearAsk'), count: $('#wearCount'), askT: $('#wearAskT'),
    askS: $('#wearAskS'), back: $('#wearBack'), cap: $('#wearCap'), ringC: $('#wearRingC') };
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const root = document.documentElement;
  const api = { mode: 'none', s: 0, target: 0 };
  window.HeroWear.api = api;
  const T = window.THREE;
  if (!T || !window.HeroModel || !webglOK()) return fallback();
  try { return webgl(); } catch (e) { console.warn('HeroWear:', e); return fallback(); }

  function fallback() {
    section.classList.add('wear-nogl'); api.mode = 'image'; root.dataset.wearMode = 'image';
    return api;
  }

  function webgl() {
    /* ================================================= рендер, сцена, модель */
    const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
    renderer.outputEncoding = T.sRGBEncoding;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = .95;
    renderer.setClearColor(0x000000, 0);
    stage.appendChild(renderer.domElement);
    let dead = false;
    renderer.domElement.addEventListener('webglcontextlost', e => { e.preventDefault(); dead = true; renderer.domElement.remove(); fallback(); });

    const scene = new T.Scene();
    const cam = new T.PerspectiveCamera(30, 1, 1, 6000);
    const HM = window.HeroModel.build(T, renderer, scene);
    const C = HM.C;
    HM.setMount('key'); HM.applyExplode(0, 'key'); HM.keyG.visible = false; HM.pinG.visible = false;
    scene.remove(HM.world);
    const fill = new T.DirectionalLight(0xe9dcff, .35); fill.position.set(-40, 10, 60); scene.add(fill);
    const graze = new T.DirectionalLight(0xffd6ec, .55); graze.position.set(-90, 35, 14); scene.add(graze);   /* скользящий свет: видна фактура, вмятина и рябь */

    const metal = new T.MeshStandardMaterial({ color: C('#dcd8e0'), metalness: 1, roughness: .25 });
    const metalD = new T.MeshStandardMaterial({ color: C('#d6d2da'), metalness: 1, roughness: .25, emissive: C('#ffffff'), emissiveIntensity: 0, transparent: true });
    const metalR = new T.MeshStandardMaterial({ color: C('#c9c5cf'), metalness: 1, roughness: .3 });

    /* ================================================= текстуры (процедурные, canvas) */
    const cvs = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
    function normalFrom(hgt, w, h, k) {      // карта высот (Float32Array) → normalMap
      const c = cvs(w, h), x = c.getContext('2d'), im = x.createImageData(w, h), d = im.data;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const H = (a, b) => hgt[((b + h) % h) * w + ((a + w) % w)];
        const dx = (H(i + 1, j) - H(i - 1, j)) * k, dy = (H(i, j + 1) - H(i, j - 1)) * k;
        const l = Math.hypot(dx, dy, 1), p = (j * w + i) * 4;
        d[p] = (-dx / l * .5 + .5) * 255; d[p + 1] = (dy / l * .5 + .5) * 255; d[p + 2] = (1 / l * .5 + .5) * 255; d[p + 3] = 255;
      }
      x.putImageData(im, 0, 0); return c;
    }
    const tex = (c, rx, ry, srgb) => {
      const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rx, ry);
      t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); if (srgb) t.encoding = T.sRGBEncoding; return t;
    };
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

    /* кожа: зерно */
    const leatherN = (() => {
      const w = 256, h = 256, hg = new Float32Array(w * h);
      for (let n = 0; n < 900; n++) {
        const cx = rnd() * w, cy = rnd() * h, r = 3 + rnd() * 5;
        for (let j = -8; j <= 8; j++) for (let i = -8; i <= 8; i++) {
          const d = Math.hypot(i, j) / r; if (d > 1) continue;
          const p = (((cy + j) | 0) + h) % h * w + (((cx + i) | 0) + w) % w; hg[p] = Math.max(hg[p], Math.cos(d * Math.PI / 2));
        }
      }
      return tex(normalFrom(hg, w, h, 1.6), 1, 1);
    })();
    /* ремень: рубчик вдоль + строчка по краям (пунктир) */
    const strap = (() => {
      const w = 512, h = 224, c = cvs(w, h), x = c.getContext('2d'), hg = new Float32Array(w * h);
      x.fillStyle = '#5c2d4d'; x.fillRect(0, 0, w, h);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        let v = .5 + .5 * Math.sin(j / h * Math.PI * 2 * 26) * .5 + rnd() * .08;
        const e = Math.min(j, h - 1 - j); if (e < 6) v -= (6 - e) * .12;            // скруглённый край
        for (const sy of [30, h - 31]) {                                           // строчка
          const dy = Math.abs(j - sy), ph = (i % 22) / 22;
          if (dy < 3 && ph > .12 && ph < .78) v += .9 * (1 - dy / 3);
          if (dy < 2 && (ph <= .12 || ph >= .78)) v -= .35;                         // проколы
        }
        hg[j * w + i] = v;
      }
      for (const sy of [30, h - 31]) {
        x.fillStyle = '#f1d9c9';
        for (let i = 0; i < w; i += 22) { x.beginPath(); x.roundRect ? x.roundRect(i + 3, sy - 2.2, 14.5, 4.4, 2.2) : x.rect(i + 3, sy - 2.2, 14.5, 4.4); x.fill(); }
      }
      const id = x.getImageData(0, 0, w, h).data;                                  // лёгкая неровность цвета кожи
      for (let p = 0; p < w * h; p++) if (id[p * 4 + 1] < 120) { const n = .92 + rnd() * .14; id[p * 4] *= n; id[p * 4 + 1] *= n; id[p * 4 + 2] *= n; }
      x.putImageData(new ImageData(id, w, h), 0, 0);
      return { map: tex(c, 1, 1, true), n: tex(normalFrom(hg, w, h, 2.2), 1, 1) };
    })();
    /* ткань: саржевое плетение */
    const weave = (() => {
      const w = 256, h = 256, c = cvs(w, h), x = c.getContext('2d'), im = x.createImageData(w, h), d = im.data, hg = new Float32Array(w * h), P = 32;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const ti = Math.floor(i / P), tj = Math.floor(j / P), fi = (i % P) / P, fj = (j % P) / P;
        const warpUp = ((ti + tj) % 4) < 2;                                        // саржа 2/2
        const a = warpUp ? Math.sin(fi * Math.PI) * (.6 + .4 * Math.sin(fj * Math.PI)) : Math.sin(fj * Math.PI) * (.6 + .4 * Math.sin(fi * Math.PI));
        const fib = Math.sin((warpUp ? j : i) * 1.7 + rnd() * 2) * .06;
        hg[j * w + i] = a + fib;
        const v = 200 + a * 45 + rnd() * 10, p = (j * w + i) * 4;
        d[p] = v; d[p + 1] = v; d[p + 2] = v + (warpUp ? 8 : -4); d[p + 3] = 255;
      }
      x.putImageData(im, 0, 0);
      return { map: tex(c, 1, 1, true), n: tex(normalFrom(hg, w, h, .9), 1, 1) };
    })();
    /* мягкие пятна: тень, блик, ореол «хлопка» */
    const radial = (stops) => { const c = cvs(128, 128), x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64); stops.forEach(([o, col]) => g.addColorStop(o, col)); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new T.CanvasTexture(c); };
    const shadowTex = radial([[0, 'rgba(0,0,0,1)'], [.35, 'rgba(0,0,0,.75)'], [.7, 'rgba(0,0,0,.25)'], [1, 'rgba(0,0,0,0)']]);
    const glintTex = (() => {
      const c = cvs(128, 128), x = c.getContext('2d');
      const g = x.createRadialGradient(64, 64, 0, 64, 64, 22); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.fillRect(0, 0, 128, 128);
      x.globalCompositeOperation = 'lighter';
      [[64, 4, 1], [4, 64, 1], [30, 2, .5]].forEach(([a, b]) => {
        const l = x.createLinearGradient(0, 64, 128, 64); l.addColorStop(0, 'rgba(255,255,255,0)'); l.addColorStop(.5, 'rgba(255,255,255,1)'); l.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = l; x.save(); x.translate(64, 64); if (a < b) x.rotate(Math.PI / 2); x.fillRect(-64, -1.5, 128, 3); x.restore();
      });
      return new T.CanvasTexture(c);
    })();
    const popTex = radial([[0, 'rgba(255,255,255,0)'], [.72, 'rgba(255,255,255,0)'], [.86, 'rgba(255,255,255,.9)'], [1, 'rgba(255,255,255,0)']]);

    /* ================================================= помощники геометрии */
    /* лента-ремень: прямоугольное сечение width × thick вдоль кривой; ширина — вдоль wDir(t, tangent) */
    function band(curve, width, thick, segs, wDir, tile) {
      const P = [], N = [], UV = [], AT = [], idx = [];
      const fr = [];
      let len = 0, prev = null;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs, p = curve.getPointAt(t), tg = curve.getTangentAt(t).normalize();
        if (prev) len += p.distanceTo(prev); prev = p;
        const W = wDir(t, tg).normalize(), D = new T.Vector3().crossVectors(tg, W).normalize();
        fr.push({ p, W, D, t, len });
      }
      const faces = [[1, 1, -1, 1, 'D'], [-1, -1, 1, -1, 'D'], [1, -1, 1, 1, 'W'], [-1, 1, -1, -1, 'W']];  // перед, зад, края
      faces.forEach(([a0, b0, a1, b1, nk], fi) => {
        const base = P.length / 3;
        fr.forEach(f => {
          [[a0, b0], [a1, b1]].forEach(([a, b], k) => {
            const v = f.p.clone().addScaledVector(f.W, a * width / 2).addScaledVector(f.D, b * thick / 2);
            P.push(v.x, v.y, v.z);
            const n = nk === 'D' ? f.D.clone().multiplyScalar(b0) : f.W.clone().multiplyScalar(a0);
            N.push(n.x, n.y, n.z);
            UV.push(f.len / tile, fi < 2 ? (a > 0 ? 1 : 0) : (k ? .02 : 0)); AT.push(f.t);
          });
        });
        for (let i = 0; i < segs; i++) { const q = base + i * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
      });
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
      g.setAttribute('normal', new T.Float32BufferAttribute(N, 3));
      g.setAttribute('uv', new T.Float32BufferAttribute(UV, 2));
      g.setAttribute('aT', new T.Float32BufferAttribute(AT, 1));
      g.setIndex(idx);
      /* ориентация граней может оказаться вывернутой — проверяем по первой нормали и при необходимости переворачиваем */
      const pa = new T.Vector3().fromBufferAttribute(g.attributes.position, idx[0]), pb = new T.Vector3().fromBufferAttribute(g.attributes.position, idx[1]),
        pc = new T.Vector3().fromBufferAttribute(g.attributes.position, idx[2]), nn = new T.Vector3().fromBufferAttribute(g.attributes.normal, idx[0]);
      const fnrm = new T.Vector3().crossVectors(pb.clone().sub(pa), pc.clone().sub(pa));
      if (fnrm.dot(nn) < 0) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } g.setIndex(idx); }
      return g;
    }
    const tube = (pts, r, closed, segs, mat) => new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts, closed, 'centripetal'), segs, r, 12, closed), mat);
    /* вставка деформации в стандартный материал */
    function deform(mat, uniforms, vtxHead, vtxBody, nrmBody, fragHead, fragBody) {
      mat.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, uniforms);
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + vtxHead);
        if (nrmBody) sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', nrmBody);
        sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', vtxBody);
        if (fragHead) {
          sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + fragHead);
          sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n' + fragBody);
        }
      };
      const src = vtxHead + vtxBody + (nrmBody || '') + (fragHead || '') + (fragBody || '');
      let hsh = 0; for (let i = 0; i < src.length; i++) hsh = (hsh * 31 + src.charCodeAt(i)) | 0;
      mat.customProgramCacheKey = () => 'hw' + hsh;
      return mat;
    }

    /* ================================================= СУМКА */
    const bagG = new T.Group(); scene.add(bagG);
    const bagMats = [];
    const leather = (hex, rough) => { const m = new T.MeshStandardMaterial({ color: C(hex), roughness: rough, metalness: 0, normalMap: leatherN, normalScale: new T.Vector2(.26, .26), transparent: true, envMapIntensity: .45 }); bagMats.push(m); return m; };
    { /* корпус сумки: скруглённый короб, передняя грань z = BAG.front */
      const W = BAG.w, H = BAG.top - BAG.bottom, R = 30, sh = new T.Shape();
      sh.moveTo(-W / 2 + R, 0); sh.lineTo(W / 2 - R, 0); sh.quadraticCurveTo(W / 2, 0, W / 2, R); sh.lineTo(W / 2, H - R); sh.quadraticCurveTo(W / 2, H, W / 2 - R, H);
      sh.lineTo(-W / 2 + R, H); sh.quadraticCurveTo(-W / 2, H, -W / 2, H - R); sh.lineTo(-W / 2, R); sh.quadraticCurveTo(-W / 2, 0, -W / 2 + R, 0);
      const g = new T.ExtrudeGeometry(sh, { depth: 40, bevelEnabled: true, bevelThickness: 9, bevelSize: 9, bevelSegments: 8, curveSegments: 24 });
      const m = leather('#4b2541', .5); leatherN.repeat.set(1 / 46, 1 / 46);
      const bag = new T.Mesh(g, m); bag.position.set(0, BAG.bottom, BAG.front - 49); bagG.add(bag);
      /* строчка вдоль верхнего края передней стенки и шов-кант */
      const st = new T.InstancedMesh(new T.BoxGeometry(3.2, .55, .5), leather('#f1d9c9', .7), 150), d = new T.Object3D();
      for (let i = 0; i < 150; i++) { d.position.set(-W / 2 + 22 + i * ((W - 44) / 149), BAG.top - 9, BAG.front + .15); d.updateMatrix(); st.setMatrixAt(i, d.matrix); }
      bagG.add(st);
      const piping = tube([new T.Vector3(-W / 2 + 6, BAG.top - 2.5, BAG.front - 1.5), new T.Vector3(W / 2 - 6, BAG.top - 2.5, BAG.front - 1.5)], 1.6, false, 8, leather('#3d1d35', .45));
      bagG.add(piping);
    }
    /* ручка: дуга над сумкой, концы пришиты к передней стенке */
    const handleCurve = new T.CatmullRomCurve3([
      [-128, -54, BAG.front + 1.6], [-128, -18, BAG.front + 1.6], [-122, 8, BAG.front + 4], [-100, 36, -6], [-56, 54, -2], [0, 60, -1.5],
      [56, 54, -2], [100, 36, -6], [122, 8, BAG.front + 4], [128, -18, BAG.front + 1.6], [128, -54, BAG.front + 1.6],
    ].map(a => new T.Vector3(...a)), false, 'centripetal');
    const sagU = { uSag: { value: 0 } };
    const strapMat = (hex) => {
      const m = new T.MeshStandardMaterial({ color: 0xffffff, roughness: .48, map: strap.map, normalMap: strap.n, normalScale: new T.Vector2(.7, .7), transparent: true, envMapIntensity: .5 });
      bagMats.push(m); return m;
    };
    const handleMat = deform(strapMat('#7a4262'), sagU,
      'attribute float aT; uniform float uSag;',
      '#include <begin_vertex>\n transformed.y -= uSag * exp(-pow((aT - .5) / .16, 2.));');
    bagG.add(new T.Mesh(band(handleCurve, 26, 3.2, 220, (t, tg) => new T.Vector3(0, 0, 1).cross(tg), 60), handleMat));
    /* нашивки на концах ручки: прямоугольник строчки с крестом */
    [-128, 128].forEach(x => {
      const patch = new T.Mesh(new T.BoxGeometry(34, 30, 2.2), leather('#5a2c4c', .5)); patch.position.set(x, -46, BAG.front + 3.4); bagG.add(patch);
      const pts = [];
      const rect = [[-13, -11], [13, -11], [13, 11], [-13, 11]];
      for (let e = 0; e < 4; e++) { const [a, b] = rect[e], [c, d] = rect[(e + 1) % 4]; const n = Math.round(Math.hypot(c - a, d - b) / 4.2); for (let i = 0; i < n; i++) pts.push([lerp(a, c, (i + .5) / n), lerp(b, d, (i + .5) / n), Math.atan2(d - b, c - a)]); }
      [[-13, -11, 13, 11], [-13, 11, 13, -11]].forEach(([a, b, c, d]) => { const n = 8; for (let i = 0; i < n; i++) pts.push([lerp(a, c, (i + .5) / n), lerp(b, d, (i + .5) / n), Math.atan2(d - b, c - a)]); });
      const st = new T.InstancedMesh(new T.BoxGeometry(2.6, .5, .5), leather('#f1d9c9', .7), pts.length), o3 = new T.Object3D();
      pts.forEach(([px, py, a], i) => { o3.position.set(x + px, -46 + py, BAG.front + 4.6); o3.rotation.set(0, 0, a); o3.updateMatrix(); st.setMatrixAt(i, o3.matrix); });
      bagG.add(st);
    });
    /* петля (язычок), держащая D-кольцо, и само кольцо: всё опускается вместе с ремнём */
    const tabG = new T.Group(); bagG.add(tabG);
    {
      const zf = D_WIRE + .75, wrap = [];
      wrap.push([62, -.0 + 1.0], [52, .9], [47, 1.3], [42, zf]);
      for (let i = 0; i <= 12; i++) { const a = i / 12 * Math.PI; wrap.push([BAR_Y - Math.sin(a) * zf * 1.0 + 0, Math.cos(a) * zf]); }
      wrap.push([42, -zf], [47, -2.6], [52, -3.9], [62, -4.0]);
      const pts = []; wrap.forEach(([y, z]) => pts.push(new T.Vector3(0, y, z)));
      /* устраняем возможный излом — CatmullRom по точкам */
      const tabCurve = new T.CatmullRomCurve3(pts, false, 'centripetal');
      const tab = new T.Mesh(band(tabCurve, 15, 1.5, 90, () => new T.Vector3(1, 0, 0), 60), strapMat('#7a4262'));
      tabG.add(tab);
    }
    const dG = new T.Group(); dG.position.set(0, BAR_Y, 0); tabG.add(dG);
    {
      const pts = [];
      for (let i = 0; i <= 6; i++) pts.push(new T.Vector3(lerp(-D_W + 2, D_W - 2, i / 6), 0, 0));
      for (let i = 0; i <= 28; i++) { const a = i / 28 * Math.PI; pts.push(new T.Vector3(Math.cos(a) * D_W, -Math.sin(a) * D_DEPTH, 0)); }
      pts.reverse();
      const D = tube(pts, D_WIRE, true, 160, metalD); dG.add(D);
    }
    const glint = new T.Sprite(new T.SpriteMaterial({ map: glintTex, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false }));
    glint.scale.set(18, 18, 1); dG.add(glint);
    /* контактная тень на передней стенке сумки и на полу */
    const shMat = () => new T.MeshBasicMaterial({ map: shadowTex, color: 0x12051a, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
    const bagShadow = new T.Mesh(new T.PlaneGeometry(1, 1), shMat()); bagShadow.position.z = BAG.front + .25; bagG.add(bagShadow);
    const bagFloorSh = new T.Mesh(new T.PlaneGeometry(1, 1), shMat()); bagFloorSh.rotation.x = -Math.PI / 2; bagFloorSh.scale.set(640, 120, 1);
    bagFloorSh.position.set(0, BAG.bottom + .2, BAG.front - 30); bagFloorSh.material.opacity = .5; bagG.add(bagFloorSh);

    /* ================================================= КУРТКА */
    const pinG = new T.Group(); scene.add(pinG);
    const HALF = { x: 350, y: 250 };
    /* лацкан: край — ломаная (-170,250) → (-60,70) → (-40,-250); внутри — строчка в 5 ед. от края */
    const LAP = [[-170, 250], [-60, 70], [-40, -250]];
    const lapelTex = (() => {
      const w = 1200, h = 860, c = cvs(w, h), x = c.getContext('2d'), im = x.createImageData(w, h), d = im.data;
      const segL = [[LAP[0], LAP[1]], [LAP[1], LAP[2]]];
      for (let j = 0; j < h; j++) {
        const py = HALF.y - j / h * 2 * HALF.y;
        for (let i = 0; i < w; i++) {
          const px = -HALF.x + i / w * 2 * HALF.x;
          let best = 1e9, along = 0, acc = 0;
          segL.forEach(([a, b]) => {
            const ex = b[0] - a[0], ey = b[1] - a[1], L = Math.hypot(ex, ey), t = clamp(((px - a[0]) * ex + (py - a[1]) * ey) / (L * L), 0, 1);
            const dd = Math.hypot(px - a[0] - ex * t, py - a[1] - ey * t);
            if (dd < best) { best = dd; along = acc + t * L; } acc += L;
          });
          const xe = py > LAP[1][1] ? lerp(LAP[1][0], LAP[0][0], (py - LAP[1][1]) / (LAP[0][1] - LAP[1][1])) : lerp(LAP[2][0], LAP[1][0], (py - LAP[2][1]) / (LAP[1][1] - LAP[2][1]));
          const inside = px < xe, sd = inside ? best : -best;
          const p = (j * w + i) * 4;
          const st = (Math.abs(sd - 5.5) < .55 && (along % 4.2) < 2.8) ? 1 : 0;                 // строчка
          d[p] = st * 255;
          d[p + 1] = inside ? Math.pow(clamp(1 - sd / 9, 0, 1), 2) * 255 : 0;                  // скругление края лацкана
          d[p + 2] = !inside ? Math.exp(sd / 7) * 255 : 0;                                    // тень от лацкана на полочке
          d[p + 3] = inside ? clamp(sd * 2 + .5, 0, 1) * 255 : 0;
        }
      }
      x.putImageData(im, 0, 0);
      const t = new T.CanvasTexture(c); t.minFilter = T.LinearMipmapLinearFilter; return t;
    })();
    const fabU = {
      uTime: { value: 0 }, uDent: { value: 0 }, uTent: { value: 0 }, uC: { value: new T.Vector2(CONTACT.x, CONTACT.y) },
      uRipT: { value: 9 }, uRipA: { value: 0 }, uHalf: { value: new T.Vector2(HALF.x, HALF.y) }, uLap: { value: lapelTex },
      uThread: { value: C('#ecc4d8') }, uSh: { value: new T.Vector4(0, 0, 40, 0) },
    };
    const FAB_V = `
uniform float uTime, uDent, uTent, uRipT, uRipA; uniform vec2 uC, uHalf; varying vec2 vPan;
float fabD(vec2 p){
  vec2 q = p - uC; float d = length(q / vec2(19., 25.));
  float edge = smoothstep(.35, 1., max(abs(p.x) / uHalf.x, abs(p.y) / uHalf.y));
  float br = 1. + .2 * sin(uTime * .5);
  float f = (sin(p.x * .045 + p.y * .02 + uTime * .11) * 2.8 + sin(p.y * .075 - p.x * .02 + 1.7 + uTime * .08) * 1.5) * edge * br;
  f += sin(p.x * .013 + p.y * .009 + uTime * .23) * 1.3 + sin(p.y * .021 - uTime * .17 + 2.) * .7;   /* складки медленно «дышат» */
  f += 2.2 * exp(-pow((p.x + 55. - p.y * .12) / 18., 2.));                                         /* мягкий перегиб у лацкана */
  f *= smoothstep(.9, 2.6, d);                                                                     /* под устройством ткань ровная */
  float dent = -uDent * (1. - smoothstep(.72, 1.38, d)) + uDent * .24 * exp(-pow((d - 1.55) / .32, 2.));
  float tent = uTent * exp(-d * d * .8);
  float r = length(q), fr = uRipT * 150.;
  float rip = uRipA * sin((r - fr) * .17) * exp(-pow((r - fr) / 26., 2.)) * smoothstep(16., 34., r);
  return f + dent + tent + rip;
}`;
    const FAB_N = `
float h0 = fabD(position.xy), hx = fabD(position.xy + vec2(1.2, 0.)), hy = fabD(position.xy + vec2(0., 1.2));
vec3 objectNormal = normalize(vec3(-(hx - h0) / 1.2, -(hy - h0) / 1.2, 1.));
#ifdef USE_TANGENT
vec3 objectTangent = vec3(1., 0., 0.);
#endif`;
    const FAB_B = 'vec3 transformed = position; transformed.z += fabD(position.xy) + LIFT; vPan = position.xy / uHalf;';
    const fabFragHead = 'uniform sampler2D uLap; uniform vec3 uThread; uniform vec4 uSh; uniform vec2 uHalf; varying vec2 vPan;';
    const fabricMat = (hex, lapel) => {
      const m = new T.MeshStandardMaterial({ color: C(hex), roughness: .93, map: weave.map, normalMap: weave.n, normalScale: new T.Vector2(.55, .55), transparent: true, side: T.DoubleSide, envMapIntensity: .55 });
      return deform(m, fabU, FAB_V, FAB_B.replace('LIFT', lapel ? '1.7' : '0.'), FAB_N, fabFragHead,
        `vec4 lp = texture2D(uLap, vPan * .5 + .5);
         ${lapel ? 'if (lp.a < .5) discard; diffuseColor.rgb *= 1. - .38 * lp.g;' : 'diffuseColor.rgb *= 1. - .45 * lp.b;'}
         diffuseColor.rgb = mix(diffuseColor.rgb, uThread, ${lapel ? 'lp.r' : '0.'});
         vec2 sd = (vPan * uHalf - uSh.xy) / vec2(uSh.z, uSh.z * 1.3);                  /* контактная тень: радиальный градиент */
         diffuseColor.rgb *= 1. - uSh.w * exp(-dot(sd, sd) * 2.2);
         diffuseColor.a *= smoothstep(1., .8, max(abs(vPan.x), abs(vPan.y)));`);
    };
    weave.map.repeat.set(700 / 9, 500 / 9); weave.n.repeat.set(700 / 9, 500 / 9);
    const fabMat = fabricMat('#3d3768', false), lapMat = fabricMat('#353060', true);
    const fabric = new T.Mesh(new T.PlaneGeometry(HALF.x * 2, HALF.y * 2, 240, 170), fabMat); pinG.add(fabric);
    const lapel = new T.Mesh(new T.PlaneGeometry(HALF.x * 2, HALF.y * 2, 160, 110), lapMat); lapel.renderOrder = 1; pinG.add(lapel);
    /* магнитная пластина с изнанки */
    const plate = (() => {
      const sh = new T.Shape(), rx = 12, ry = 15.5;
      for (let i = 0; i <= 64; i++) { const t = i / 64 * Math.PI * 2, c = Math.cos(t); const px = rx * Math.sin(t) * (1 - .3 * Math.pow(Math.max(0, c), 1.3)), py = ry * c - ry * .06; i ? sh.lineTo(px, py) : sh.moveTo(px, py); }
      const g = new T.ExtrudeGeometry(sh, { depth: 1.2, bevelEnabled: true, bevelThickness: .6, bevelSize: .5, bevelSegments: 4, curveSegments: 48 });
      g.translate(0, 0, -.6);
      return new T.Mesh(g, new T.MeshStandardMaterial({ color: C('#d9d4da'), metalness: .8, roughness: .3 }));
    })();
    pinG.add(plate);
    const popRing = new T.Sprite(new T.SpriteMaterial({ map: popTex, color: C('#ffd1e6'), transparent: true, opacity: 0, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false }));
    pinG.add(popRing);

    /* линии магнитного поля: 3 магнита × 5 линий, ленты к камере, пересчёт на CPU только во время вспышки */
    const FL = { n: 15, pts: 24 };
    const flGeo = new T.BufferGeometry();
    const flPos = new Float32Array(FL.n * FL.pts * 2 * 3), flUv = new Float32Array(FL.n * FL.pts * 2 * 2), flIdx = [];
    for (let l = 0; l < FL.n; l++) for (let i = 0; i < FL.pts; i++) {
      const b = (l * FL.pts + i) * 2; flUv.set([i / (FL.pts - 1), 0, i / (FL.pts - 1), 1], b * 2);
      if (i < FL.pts - 1) flIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
    flGeo.setAttribute('position', new T.BufferAttribute(flPos, 3)); flGeo.setAttribute('uv', new T.BufferAttribute(flUv, 2)); flGeo.setIndex(flIdx);
    const flMat = new T.ShaderMaterial({
      uniforms: { uA: { value: 0 }, uP: { value: 0 }, uCol: { value: C('#f3c4ff') } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform float uA, uP; uniform vec3 uCol; varying vec2 vUv;
        void main(){ float across = 1. - abs(vUv.y * 2. - 1.); float run = .45 + .55 * exp(-pow((vUv.x - uP) / .18, 2.));
          float ends = smoothstep(0., .08, vUv.x) * smoothstep(1., .92, vUv.x);
          gl_FragColor = vec4(mix(uCol, vec3(1.), across * .6) * uA * across * across * run * ends * 1.6, 1.); }`,
      transparent: true, depthWrite: false, depthTest: true, blending: T.AdditiveBlending, toneMapped: false,
    });
    const fieldLines = new T.Mesh(flGeo, flMat); fieldLines.frustumCulled = false; fieldLines.renderOrder = 5; fieldLines.visible = false; scene.add(fieldLines);
    const floorSh = new T.Mesh(new T.PlaneGeometry(1, 1), shMat()); floorSh.rotation.x = -Math.PI / 2; scene.add(floorSh);

    /* ================================================= УСТРОЙСТВО + ЦЕПОЧКА */
    const rig = new T.Group();   // не в сцене: только для расчётов
    const caraObj = new T.Group(), ringObj = new T.Group(), devObj = new T.Group();
    [caraObj, ringObj, devObj].forEach(g => { g.matrixAutoUpdate = false; scene.add(g); });
    devObj.add(HM.world);
    /* карабин в плоскости YZ: спина спереди (z = +w/2), замок сзади (z = −w/2), седло (место D-кольца) — в нуле */
    const cy = y => y - CARA.seatY;
    const caraPts = [];
    {
      const { h, w } = CARA, r = w / 2;
      for (let i = 0; i <= 14; i++) { const a = i / 14 * Math.PI; caraPts.push(new T.Vector3(0, cy(r - r * Math.sin(a)), -r * Math.cos(a))); }  // низ: от петли замка
      for (let i = 1; i <= 6; i++) caraPts.push(new T.Vector3(0, cy(lerp(r, h - r, i / 6)), r));                                           // спина
      for (let i = 1; i <= 18; i++) { const a = i / 18 * Math.PI; caraPts.push(new T.Vector3(0, cy(h - r + r * Math.sin(a)), r * Math.cos(a))); }  // верх → нос
      const body = tube(caraPts, CARA.r, false, 140, metal); caraObj.add(body);
      const cap = (p) => { const s = new T.Mesh(new T.SphereGeometry(CARA.r * 1.05, 16, 12), metal); s.position.copy(p); caraObj.add(s); };
      cap(caraPts[0]); cap(caraPts[caraPts.length - 1]);
    }
    const gateP = new T.Group(); gateP.position.set(0, cy(CARA.w / 2), -CARA.w / 2); caraObj.add(gateP);
    {
      const L = CARA.h - CARA.w;
      const g = new T.Mesh(new T.CylinderGeometry(1.0, 1.0, L - 1.4, 16), metal); g.position.y = L / 2 - .2; gateP.add(g);
      const sleeve = new T.Mesh(new T.CylinderGeometry(1.25, 1.25, 3, 16), metal); sleeve.position.y = 1.6; gateP.add(sleeve);
      const tip = new T.Mesh(new T.SphereGeometry(1.0, 12, 10), metal); tip.position.y = L - .9; gateP.add(tip);
      const rivet = new T.Mesh(new T.CylinderGeometry(.7, .7, 3.2, 12), metal); rivet.rotation.z = Math.PI / 2; gateP.add(rivet);
    }
    /* разрезное кольцо: два витка в плоскости XY; верхняя точка контакта — в нуле */
    {
      const pts = [], turns = 1.85;
      for (let i = 0; i <= 160; i++) {
        const a = i / 160 * turns * Math.PI * 2 + .4;
        pts.push(new T.Vector3(RING_R * Math.sin(a), -RING_W - RING_R + RING_R * Math.cos(a), (a / (Math.PI * 2) - .5) * RING_W * 2.1 - .55));
      }
      ringObj.add(tube(pts, RING_W, false, 260, metalR));
    }

    /* ---- матрицы цепочки (относительно «седла») ---- */
    const M = () => new T.Matrix4();
    const mT = (x, y, z) => M().makeTranslation(x, y, z), mRz = a => M().makeRotationZ(a), mRx = a => M().makeRotationX(a);
    const mul = (...ms) => ms.reduce((a, b) => a.multiply(b), M());
    /* наклонённый карабин скользит по нижней дуге D-кольца: поворот вокруг её центра кривизны (ρ = a²/b),
       так касание с проволокой сохраняется и детали не входят друг в друга */
    const RHO = D_W * D_W / D_DEPTH;
    const caraRel = th => mul(mT(0, RHO, 0), mRz(th), mT(0, -RHO, 0));
    function chainRel(th1, th2, th3, phi, stretch) {
      const cara = caraRel(th1);
      const ringBase = mul(cara, mT(0, DEV_REL.ring, 0), mRz(th2));
      const ring = mul(ringBase, M().makeScale(1, stretch, 1));
      const dev = mul(ringBase, mT(0, DEV_REL.lug * stretch, 0), mRz(th3), mRx(phi), mT(0, -24.0, 1.1));
      return { cara, ring, dev };
    }
    const DEV0 = chainRel(0, 0, 0, 0, 1).dev;            // устройство относительно седла в покое: (0, −57.8, 1.1)
    const LUG = new T.Vector3(0, 22.5, -1.1);            // ушко в системе корпуса

    /* путь D-проволоки в системе карабина при надевании (проверено на зазоры, см. probe) */
    const W0 = new T.Vector2(16, -14), W1 = new T.Vector2(15.5, -5), W2 = new T.Vector2(16.5, -.8), W3 = new T.Vector2(CARA.seatY, 0);
    const wire = u => { const a = 1 - u; const y = a * a * a * W0.x + 3 * a * a * u * W1.x + 3 * a * u * u * W2.x + u * u * u * W3.x, z = a * a * a * W0.y + 3 * a * a * u * W1.y + 3 * a * u * u * W2.y + u * u * u * W3.y; return new T.Vector3(0, cy(y), z); };
    const bez3 = (a, b, c, d, t) => { const u = 1 - t; return new T.Vector3().addScaledVector(a, u * u * u).addScaledVector(b, 3 * u * u * t).addScaledVector(c, 3 * u * t * t).addScaledVector(d, t * t * t); };
    const qE = (x, y, z) => new T.Quaternion().setFromEuler(new T.Euler(x, y, z, 'YXZ'));
    const QI = new T.Quaternion();

    /* ---- маятник и замок ---- */
    /* отпущенный маятник: затухающее колебание с нулевой начальной скоростью, 3.5 периода, 18° → 0 */
    const damp = (u, z, w) => Math.exp(-z * u) * (Math.cos(w * u) + z / w * Math.sin(w * u));
    const swingAng = u => u <= 0 ? 18 * DEG : u >= 1 ? 0 : 18 * DEG * damp(u, 3, 2 * Math.PI * 3.5) * (1 - u * u * u);
    function gateClose(u) {    // 35° → 0 с ударом и маленьким отскоком
      if (u < .4) { const k = u / .4; return 35 * DEG * (1 - k * k); }
      const v = u - .4; return 6 * DEG * Math.exp(-6 * v) * Math.abs(Math.sin(Math.PI * v / .2)) * (1 - u);
    }
    function sagAt(s) {        // провисание ремня (ед.): под весом 1.6, на отпускании — 3.6 и пружинит
      if (s < TL.swingA) return 0;
      const u = (s - TL.swingA) / (TL.swingB - TL.swingA);
      let v = u >= 1 ? 1.6 : 1.6 * (1 - damp(u, 5, 2 * Math.PI * 2.2) * (1 - u * u * u)) + 1.2 * Math.pow(Math.sin(Math.PI * Math.min(1, u * 4)), 2) * Math.exp(-4 * u);
      return v * (1 - sstep(seg(s, TL.offA, TL.offA + .12)));
    }

    /* ---- позиции «седла» D-кольца ---- */
    const seatAt = (sag, alpha) => new T.Vector3(SEAT0.x + Math.sin(alpha) * D_DEPTH, BAR_Y - sag - Math.cos(alpha) * D_DEPTH, 0);
    /* позиция «крюка»: седло − R(θ)·w(u); вместе с поворотом вокруг центра кривизны это даёт скольжение по дуге D-кольца */
    const clipStart = (() => { const w = wire(0).applyMatrix4(mRz(18 * DEG)); return seatAt(0, 0).sub(w); })();
    const liftPos = (() => seatAt(0, 0).sub(wire(0)))();
    const P0 = new T.Vector3(88, 12, 80), Q0 = qE(.35, 2.5, -.35);
    const hoverRoot = new T.Vector3(CONTACT.x + 14, CONTACT.y + 1.3 + 10, BACK_Z + .2 + 60);
    const contactRoot = new T.Vector3(CONTACT.x, CONTACT.y + 1.3, BACK_Z + .2);

    /* ================================================= состояние для момента s */
    function stateAt(s) {
      const st = { s, mode: 'hook', pos: new T.Vector3(), q: new T.Quaternion(), th1: 0, th2: 0, th3: 0, phi: 0, stretch: 1, fold: 0, gate: 0,
        sag: 0, alpha: 0, k: 0, fabOp: 1, dent: 0, plateP: new T.Vector3(CONTACT.x + 70, CONTACT.y - 60, -80), plateQ: qE(.5, -.6, 0), plateOn: 0 };
      st.sag = sagAt(s);
      if (s < TL.xA) {
        /* ---------- сумка (крепление и снятие) ---------- */
        if (s < TL.slideA) {
          const u = easeIO(seg(s, TL.flyA, TL.flyB));
          st.pos.copy(bez3(P0, new T.Vector3(150, 40, 110), new T.Vector3(50, 10, 60), clipStart, u));
          st.q.copy(Q0).slerp(QI, easeIO(seg(s, TL.flyA, TL.flyB + .05)));
          const fu = seg(s, TL.flyA, TL.flyB);
          st.th1 = 18 * DEG * sstep(fu) + 6 * DEG * Math.sin(fu * Math.PI * 2) * Math.sin(fu * Math.PI);   // догоняющее покачивание в полёте
          st.th2 = 3 * DEG * Math.sin(fu * Math.PI * 3) * Math.sin(fu * Math.PI);
          st.gate = 35 * DEG * easeIO(seg(s, TL.openA, TL.openB));
        } else if (s < TL.swingA) {
          const u = easeIO(seg(s, TL.slideA, TL.slideB));
          st.th1 = 18 * DEG;
          st.pos.copy(seatAt(0, 0)).sub(wire(u).applyMatrix4(mRz(st.th1)));
          st.gate = s < TL.closeA ? 35 * DEG : gateClose(seg(s, TL.closeA, TL.closeB));
        } else {
          const u = seg(s, TL.swingA, TL.swingB);
          st.th1 = swingAng(u); st.th2 = .45 * (swingAng(u - .035) - st.th1); st.th3 = .35 * (swingAng(u - .06) - swingAng(u - .035));
          st.phi = 2.5 * DEG * Math.exp(-3 * u) * Math.sin(2 * Math.PI * 3.5 * u) * (1 - u * u * u) * (u > 0 && u < 1 ? 1 : 0);
          st.alpha = .12 * st.th1 * sstep(seg(u, 0, .12));      /* D-кольцо подключается к качанию плавно */
          st.gate = s < TL.closeB ? gateClose(seg(s, TL.closeA, TL.closeB)) : 0;
          /* снятие: замок открыт → проволока выходит → замок закрыт */
          const o1 = seg(s, TL.offA, TL.offA + .1), o2 = easeIO(seg(s, TL.offA + .1, TL.offA + .4)), o3 = seg(s, TL.offA + .4, TL.offA + .5);
          if (s >= TL.offA) { st.gate = 35 * DEG * easeIO(o1) * (1 - easeIO(o3)); st.th1 = st.th2 = st.th3 = st.phi = st.alpha = 0; }
          const seat = seatAt(st.sag, st.alpha);
          st.pos.copy(seat).sub(wire(1 - o2).applyMatrix4(mRz(st.th1)));
        }
      } else {
        st.mode = 'root';
        st.k = easeIO(seg(s, TL.xA, TL.xB));
        if (s < TL.xB) {
          /* ---------- переход: дуга, полный разворот, карабин складывается ---------- */
          const u = easeIO(seg(s, TL.xA, TL.xB));
          const start = liftPos.clone().add(new T.Vector3(0, -57.8, 1.1));
          st.pos.copy(bez3(start, start.clone().add(new T.Vector3(60, 55, 18)), hoverRoot.clone().add(new T.Vector3(40, 45, 10)), hoverRoot, u));   /* дуга в кадре, не на камеру */
          const yaw = 2 * Math.PI * easeIO(seg(s, TL.xA + .05, TL.xB - .05));
          st.q.copy(qE(.12 * Math.sin(u * Math.PI), yaw, -.08 * Math.sin(u * Math.PI)));
          st.fold = sstep(seg(s, TL.xA + .08, TL.xA + .7));
        } else {
          /* ---------- брошь ---------- */
          st.fold = 1;
          const a = easeIO(seg(s, TL.appA, TL.grab)), b = seg(s, TL.grab, TL.contact);
          const zA = lerp(hoverRoot.z, contactRoot.z + 17, a), z = b > 0 ? contactRoot.z + 17 * (1 - b * b) : zA;   // последние ~2 см: easeInQuad
          st.pos.set(lerp(hoverRoot.x, contactRoot.x, a), lerp(hoverRoot.y, contactRoot.y, a), z);
          const cu = seg(s, TL.contact, TL.bounceB);
          const over = s >= TL.contact ? 1.5 * Math.exp(-4 * cu) * Math.sin(2 * Math.PI * 1.25 * cu) * (1 - cu) : 0;   // пружинит ≈ 1.5 мм
          st.dent = s >= TL.contact ? 1.6 * sstep(seg(s, TL.contact, TL.contact + .04)) + over : 0;
          st.pos.z -= st.dent;
        }
        /* пластина за тканью и прозрачность ткани */
        const pu = easeOut(seg(s, TL.plateA, TL.plateB));
        st.plateOn = s >= TL.plateA - .05 ? 1 : 0;
        st.plateP.set(lerp(CONTACT.x + 70, CONTACT.x, pu), lerp(CONTACT.y - 60, CONTACT.y, pu), lerp(-80, -2.0, pu) - st.dent);
        st.plateQ.copy(qE(.5, -.6, 0)).slerp(QI, pu);
        st.fabOp = 1 - .64 * (sstep(seg(s, TL.plateA - .05, TL.plateA + .15)) - sstep(seg(s, TL.plateB, TL.plateB + .2)));
      }
      return st;
    }

    /* ---- из состояния — мировые матрицы деталей ---- */
    const tmpM = M(), tmpQ = new T.Quaternion(), ONE = new T.Vector3(1, 1, 1);
    function solve(st) {
      const rel = chainRel(st.th1, st.th2, st.th3, st.phi, st.stretch);
      let rigM;
      if (st.mode === 'hook') rigM = M().compose(st.pos, st.q, ONE);
      else rigM = M().compose(st.pos, st.q, ONE).multiply(M().copy(rel.dev).invert());
      const devM = M().multiplyMatrices(rigM, rel.dev);
      let caraM = M().multiplyMatrices(rigM, rel.cara), ringM = M().multiplyMatrices(rigM, rel.ring);
      if (st.fold > 0) {
        const f = st.fold;
        const F = mul(mT(LUG.x, LUG.y, LUG.z), mRx(-1.35 * f), M().makeScale(1 - .985 * f, 1 - .985 * f, 1 - .985 * f), mT(-LUG.x, -LUG.y, -LUG.z));
        const inv = M().copy(devM).invert();
        caraM = mul(devM, F, inv, caraM); ringM = mul(devM, F, inv, ringM);
      }
      return { devM, caraM, ringM };
    }
    function rootPose(st) { const { devM } = solve(st); const p = new T.Vector3(), q = new T.Quaternion(), sc = new T.Vector3(); devM.decompose(p, q, sc); return { p, q }; }

    /* ================================================= пружина, эффекты, срыв */
    let s = 0, sv = 0, target = 0, clock = 0, prevS = 0, debug = false;
    const W_SPRING = 13;
    const fx = { glint: -9, field: -9, rip: -9, pulse: -9, pop: -9 };
    let tear = null;       // { mount, t, phase, pos, vel, q, w, ... }
    let ret = null;        // { t, from:{p,q}, to: s0, replayTo }
    let replay = null;     // { s, to, rate }
    const cam1 = { v: 0, from: 0, to: 0, t0: 0, dur: 1.2 }, cam2 = { v: 0, from: 0, to: 0, t0: 0, dur: 1.2 };
    function tween(tw, goal) {
      if (goal !== tw.to) { tw.from = tw.v; tw.to = goal; tw.t0 = clock; tw.dur = Math.max(.45, 1.2 * Math.abs(goal - tw.v)); }
      tw.v = RM ? goal : lerp(tw.from, tw.to, easeIO(clamp((clock - tw.t0) / tw.dur, 0, 1)));
    }
    const crossed = (a, b, x) => (a < x && b >= x) || (a >= x && b < x);

    function startTear() {
      if (tear || ret || !canTear()) return;
      const mount = s < TL.xA ? 'bag' : 'pin';
      const st = stateAt(s), pose = rootPose(st);
      tear = { mount, t: 0, phase: 'yank', st0: st, p: pose.p.clone(), q: pose.q.clone(), vel: new T.Vector3(), w: new T.Vector3(), bounces: 0, rest: 0, restQ: null, askT: 0 };
      if (RM) settleTear();
      showAsk(true);
    }
    function settleTear() {    // меньше движения: сразу лежит на «полу»
      const fl = tear.mount === 'bag' ? FLOOR_BAG : FLOOR_PIN;
      tear.phase = 'fall'; tear.rest = 1; tear.restQ = qE(-Math.PI / 2 + .1, .4, 0);
      tear.q.copy(tear.restQ); tear.p.set(tear.mount === 'bag' ? 40 : 120, fl + 7.5, tear.mount === 'bag' ? 40 : 95); tear.vel.set(0, 0, 0); tear.w.set(0, 0, 0); tear.t = 2; tear.t0 = 0; tear.snap = { sag: 0, stretch: 1 };
    }
    function startBack() {
      if (!tear) return;
      const st = tear.cur || stateAt(s), pose = tear.pose || rootPose(st);
      const s0 = tear.mount === 'bag' ? TL.openA : TL.plateB + .22, s1 = tear.mount === 'bag' ? 3.95 : 7.9;
      ret = { t: 0, from: { p: pose.p.clone(), q: pose.q.clone() }, s0, s1, dur: 1.15 };
      tear = null; showAsk(false);
      if (RM) { ret = null; s = target; sv = 0; }
    }
    function canTear() { return !tear && !ret && !replay && ((s >= ATT_BAG[0] && s <= ATT_BAG[1]) || s >= ATT_PIN); }

    /* физика падения: гравитация, вращение, затухающий отскок от пола */
    const G = 2200, HALF_BOX = [17, 25, 7.5];
    function lowestY(p, q) {
      const m = M().makeRotationFromQuaternion(q).elements;      // столбцы: x(0,1,2) y(4,5,6) z(8,9,10)
      const c = new T.Vector3(0, -1.3, 0).applyQuaternion(q).add(p);
      const ext = Math.abs(m[1]) * HALF_BOX[0] + Math.abs(m[5]) * HALF_BOX[1] + Math.abs(m[9]) * HALF_BOX[2];
      const a = new T.Vector3(0, 22, -1).applyQuaternion(q).add(p), b = new T.Vector3(0, 60, -1).applyQuaternion(q).add(p);
      return Math.min(c.y - ext, Math.min(a.y, b.y) - 7);
    }
    function stepFall(dt) {
      const fl = tear.mount === 'bag' ? FLOOR_BAG : FLOOR_PIN;
      const n = Math.max(1, Math.ceil(dt / (1 / 240))), h = dt / n;
      for (let i = 0; i < n; i++) {
        tear.vel.y -= G * h; tear.p.addScaledVector(tear.vel, h);
        const wl = tear.w.length();
        if (wl > 1e-4) tear.q.premultiply(tmpQ.setFromAxisAngle(tear.w.clone().divideScalar(wl), wl * h));
        if (tear.restQ) { tear.rest = Math.min(1, tear.rest + h * 1.8); tear.q.slerp(tear.restQ, 1 - Math.exp(-5 * h * tear.rest)); tear.w.multiplyScalar(Math.exp(-5 * h)); }
        const low = lowestY(tear.p, tear.q);
        if (low < fl) {
          tear.p.y += fl - low;
          if (tear.vel.y < 0) {
            tear.vel.y = -tear.vel.y * (tear.bounces ? .25 : .36); tear.vel.x *= .62; tear.vel.z *= .62; tear.w.multiplyScalar(.55); tear.bounces++;
            if (!tear.restQ) { const e = new T.Euler().setFromQuaternion(tear.q, 'YXZ'); tear.restQ = qE(-Math.PI / 2 + .1, e.y, .06); }
            if (Math.abs(tear.vel.y) < 40) tear.vel.y = 0;
          }
          tear.vel.x *= Math.exp(-4 * h); tear.vel.z *= Math.exp(-4 * h);
        }
      }
    }
    /* состояние во время срыва */
    function tearState(dt) {
      tear.t += dt;
      const st = Object.assign({}, stateAt(s));
      st.pos = st.pos.clone(); st.q = st.q.clone();
      if (tear.mount === 'bag') {
        const YANK = .22;
        if (tear.phase === 'yank') {
          const e = easeOut(clamp(tear.t / YANK, 0, 1));
          const s0 = tear.st0;
          Object.assign(st, { mode: s0.mode, th1: s0.th1 * (1 - e), th2: s0.th2 * (1 - e), th3: s0.th3 * (1 - e), alpha: s0.alpha * (1 - e) });
          st.stretch = 1 + .42 * e; st.phi = -12 * DEG * e; st.sag = s0.sag + 7 * e;
          st.pos.copy(seatAt(st.sag, st.alpha)); st.q.copy(QI); st.gate = 0;
          if (tear.t >= YANK) {
            const pose = rootPose(st);
            tear.phase = 'fall'; tear.p.copy(pose.p); tear.q.copy(pose.q); tear.t0 = tear.t;
            tear.vel.set(40, 120, 85); tear.w.set(3.2, 1.4, -5.5);
            tear.snap = { sag: st.sag, stretch: st.stretch };
          }
          tear.cur = st; return st;
        }
        stepFall(dt);
        const tf = tear.t - tear.t0;
        st.mode = 'root'; st.pos.copy(tear.p); st.q.copy(tear.q);
        st.stretch = 1 + (tear.snap.stretch - 1) * Math.exp(-14 * tf);
        st.gate = 35 * DEG * clamp(tf / .05, 0, 1) * (1 - easeIO(clamp((tf - .25) / .35, 0, 1)));   // замок выбило — потом закрылся
        st.th1 = 25 * DEG * Math.sin(tf * 9) * Math.exp(-3 * tf); st.th2 = .5 * st.th1;            // цепочка болтается
        /* ремень отпружинивает вверх и успокаивается */
        st.sag = tear.snap.sag * Math.exp(-6 * tf) * Math.cos(tf * 26) - 1.5 * Math.sin(Math.min(Math.PI, tf * 12)) * Math.exp(-5 * tf);
        st.alpha = 0;
      } else {
        const PULL = .1;
        if (tear.phase === 'yank') {
          const e = easeOut(clamp(tear.t / PULL, 0, 1));
          st.pos.z += 5 * e; st.dent = tear.st0.dent * (1 - e); st.tent = 3.4 * e;
          if (tear.t >= PULL) {
            tear.phase = 'fall'; tear.p.copy(st.pos); tear.q.copy(st.q); tear.t0 = tear.t;
            tear.vel.set(125, 80, 70); tear.w.set(-4, 3, 7.5);
            fx.rip = clock; fx.pop = clock;
          }
          tear.cur = st; return st;
        }
        stepFall(dt);
        const tf = tear.t - tear.t0;
        st.pos.copy(tear.p); st.q.copy(tear.q); st.dent = 0;
        st.tent = 3.4 * Math.exp(-7 * tf) * Math.cos(tf * 17);                                  // ткань отпружинивает
      }
      tear.cur = st;
      return st;
    }
    /* состояние во время возврата: дуга от места падения к началу крепления */
    function retState(dt) {
      ret.t += dt;
      const b = easeIO(clamp(ret.t / ret.dur, 0, 1));
      const dest = stateAt(ret.s0), dp = rootPose(dest);
      const st = Object.assign({}, dest); st.pos = dest.pos.clone(); st.q = dest.q.clone();
      const p = bez3(ret.from.p, ret.from.p.clone().add(new T.Vector3(0, 110, 30)), dp.p.clone().add(new T.Vector3(50, 70, 60)), dp.p, b);
      const q = ret.from.q.clone().slerp(dp.q, b);
      /* поза корпуса задана напрямую, углы цепочки плавно приходят к целевым */
      st.th1 = dest.th1 * b; st.th2 = dest.th2 * b; st.th3 = dest.th3 * b; st.phi = 0; st.alpha = dest.alpha * b;
      st.mode = 'root'; st.pos = p; st.q = q;
      if (ret.t >= ret.dur) { replay = { s: ret.s0, to: ret.s1 }; s = prevS = ret.s0; sv = 0; ret = null; }
      return st;
    }

    /* ================================================= камера */
    const camState = { tx: 0, ty: 0, tz: 0, h: 1, w: 1, yaw: 0, pitch: 0, sx: 0, sy: 0 };
    const CAMS = {
      bag: { tx: 0, ty: -12, tz: 0, h: 250, w: 360, yaw: .36, pitch: -.07, sx: .2, sy: 0 },
      pin: { tx: 40, ty: 4, tz: 0, h: 230, w: 320, yaw: -.3, pitch: -.06, sx: .2, sy: 0 },
      bagClose: { tx: 0, ty: 6, tz: 2, h: 118, w: 140, yaw: .9, pitch: -.12, sx: .17, sy: 0 },
      pinClose: { tx: 50, ty: 0, tz: 10, h: 105, w: 125, yaw: -.72, pitch: -.1, sx: .17, sy: 0 },
      bagTear: { tx: 30, ty: -100, tz: 30, h: 250, w: 340, yaw: .3, pitch: -.2, sx: .14, sy: 0 },
      pinTear: { tx: 100, ty: -90, tz: 45, h: 270, w: 340, yaw: -.22, pitch: -.2, sx: .14, sy: 0 },
    };
    const PHONE = { bag: { w: 250, sy: .2 }, pin: { w: 240, sy: .2 }, bagClose: { w: 105, sy: .16 }, pinClose: { w: 110, sy: .16 }, bagTear: { w: 270, sy: .12 }, pinTear: { w: 280, sy: .12 } };   /* sy > 0 — сюжет ниже, под текстом */
    let W = 1, H = 1, phone = false;
    const camOf = name => { const c = Object.assign({}, CAMS[name]); if (phone) { Object.assign(c, PHONE[name]); c.sx = 0; } return c; };
    const mixCam = (a, b, t) => { const r = {}; for (const k in a) r[k] = lerp(a[k], b[k], t); return r; };
    function placeCamera(k, zoom, tz, tearMount) {
      let c = mixCam(camOf('bag'), camOf('pin'), k);
      c = mixCam(c, camOf(k < .5 ? 'bagClose' : 'pinClose'), zoom);
      if (tz > 0) c = mixCam(c, camOf(tearMount === 'pin' ? 'pinTear' : 'bagTear'), tz);
      const ptr = window.HeroPointer || { tx: 0, ty: 0, inside: false };
      const fovT = Math.tan(15 * DEG), dist = Math.max(c.h / 2 / fovT, c.w / 2 / (fovT * cam.aspect));
      const yaw = c.yaw - (ptr.inside && !RM ? ptr.tx * .02 : 0), pitch = c.pitch + (ptr.inside && !RM ? ptr.ty * .012 : 0);
      cam.position.set(c.tx + dist * Math.sin(yaw) * Math.cos(pitch), c.ty - dist * Math.sin(pitch), c.tz + dist * Math.cos(yaw) * Math.cos(pitch));
      cam.lookAt(c.tx, c.ty, c.tz);
      cam.setViewOffset(W, H, -c.sx * W, -c.sy * H, W, H);
    }
    function size() {
      W = stage.clientWidth || innerWidth; H = stage.clientHeight || innerHeight; phone = W <= 820;
      renderer.setSize(W, H, false); cam.aspect = W / H; cam.updateProjectionMatrix();
    }
    size(); addEventListener('resize', size);

    /* ================================================= прокрутка → цель */
    function targetFromScroll() {
      const top = section.getBoundingClientRect().top + scrollY, len = Math.max(1, section.offsetHeight - innerHeight);
      return clamp((scrollY - top) / len, 0, 1) * S_TOTAL;
    }
    const rmSnap = v => v < (TL.offA + TL.xB) / 2 ? 3.95 : 7.9;

    /* ================================================= кадр */
    const v3 = new T.Vector3();
    let lastStep = '', capKind = '', visible = true, lastNow = performance.now();
    function update(dt) {
      clock += dt;
      if (!debug) target = targetFromScroll();
      const goal = RM ? rmSnap(target) : target;
      prevS = s;
      if (replay) {
        replay.s = Math.min(replay.to, replay.s + dt * .95);
        s = replay.s; sv = 0;
        if (replay.s >= replay.to - 1e-6) { replay = null; sv = 0; }
      } else if (!tear && !ret) {
        if (RM) { s = goal; sv = 0; }
        else {    /* критически задемпфированная пружина */
          const e = s - goal, b = sv + W_SPRING * e, ex = Math.exp(-W_SPRING * dt);
          s = goal + (e + b * dt) * ex; sv = (b - W_SPRING * (e + b * dt)) * ex;
          if (Math.abs(s - goal) < 1e-4 && Math.abs(sv) < 1e-3) { s = goal; sv = 0; }
        }
      }
      /* если во время срыва ушли в другую часть секции — молча вернуть устройство */
      if (tear && tear.t > .6) {
        const m = goal < TL.xA ? 'bag' : goal >= TL.xB ? 'pin' : 'move';
        const inAtt = (goal >= ATT_BAG[0] - .5 && goal <= ATT_BAG[1] + .3) || goal >= ATT_PIN - .4;
        if (m !== tear.mount || !inAtt) { const pose = tear.pose; tear = null; showAsk(false); ret = { t: 0, from: { p: pose.p.clone(), q: pose.q.clone() }, s0: goal, s1: goal, dur: .9 }; }
      }
      /* эффекты по пересечению моментов */
      if (!RM) {
        if (crossed(prevS, s, TL.click)) fx.glint = clock;
        if (crossed(prevS, s, TL.grab) && s > prevS) fx.field = clock;
        if (crossed(prevS, s, TL.contact)) fx.rip = clock;
        if ((crossed(prevS, s, TL.pulse1) || crossed(prevS, s, TL.pulse2)) && s > prevS) fx.pulse = clock;
      }
      /* камера: наезд на застёжку в окнах крепления (1.2 с, easeInOutCubic), отдельный план при срыве */
      const inClose = !tear && !ret && CLOSE_WIN.some(([a, b]) => s >= a && s <= b);
      tween(cam1, inClose ? 1 : 0); tween(cam2, tear ? 1 : 0);
      if (tear) cam2.mount = tear.mount;
      api.s = s; api.target = target;
    }

    function render() {
      /* --- состояние устройства --- */
      let st;
      if (tear) st = tearState(api._dt || 0);
      else if (ret) st = retState(api._dt || 0);
      else st = stateAt(s);
      const sol = solve(st);
      if (tear) { const p = new T.Vector3(), q = new T.Quaternion(), sc = new T.Vector3(); sol.devM.decompose(p, q, sc); tear.pose = { p, q }; }
      devObj.matrix.copy(sol.devM); caraObj.matrix.copy(sol.caraM); ringObj.matrix.copy(sol.ringM);
      [devObj, caraObj, ringObj].forEach(o => o.matrixWorldNeedsUpdate = true);
      gateP.rotation.x = st.gate;
      HM.lug.scale.setScalar(Math.max(.001, 1 - sstep(seg(st.fold, .55, 1))));
      caraObj.visible = ringObj.visible = st.fold < .995;

      /* --- сумка --- */
      sagU.uSag.value = st.sag;
      tabG.position.y = -st.sag; dG.rotation.z = st.alpha;
      const k = st.k;
      bagG.position.x = -SLIDE_X * k; pinG.position.x = SLIDE_X * (1 - k);
      const bagOp = 1 - sstep(seg(k, .1, .8)), pinOp = sstep(seg(k, .15, .9));
      bagMats.forEach(m => { m.opacity = bagOp; m.depthWrite = bagOp > .5; });
      bagG.visible = bagOp > .002; pinG.visible = pinOp > .002;
      metalD.opacity = bagOp;
      bagFloorSh.material.opacity = .45 * bagOp;
      /* блик на кольце */
      const ga = clock - fx.glint, gOn = ga >= 0 && ga < .6;
      glint.position.set(0, -D_DEPTH - 1.2, D_WIRE + .8);
      glint.material.opacity = gOn ? Math.sin(Math.PI * ga / .6) * bagOp : 0;
      glint.scale.setScalar(10 + 16 * Math.sin(Math.PI * Math.min(1, ga / .6)));
      glint.material.rotation = ga * 1.2;
      metalD.emissiveIntensity = gOn ? .5 * Math.exp(-ga * 6) : 0;

      /* --- куртка --- */
      fabU.uTime.value = RM ? 0 : clock;
      fabU.uDent.value = st.dent || 0; fabU.uTent.value = st.tent || 0;
      const rt = clock - fx.rip; fabU.uRipT.value = rt; fabU.uRipA.value = rt >= 0 && rt < 3 ? 3.2 * Math.exp(-2.1 * rt) * sstep(clamp(rt / .06, 0, 1)) : 0;
      fabMat.opacity = st.fabOp * pinOp; lapMat.opacity = st.fabOp * pinOp;
      fabMat.depthWrite = lapMat.depthWrite = st.fabOp > .95;
      plate.visible = !!st.plateOn && pinOp > .01; plate.position.copy(st.plateP); plate.quaternion.copy(st.plateQ);
      const pa = clock - fx.pop;
      popRing.visible = pa >= 0 && pa < .45;
      if (popRing.visible) { popRing.position.set(CONTACT.x, CONTACT.y, 8); popRing.scale.setScalar(20 + 120 * easeOut(pa / .45)); popRing.material.opacity = .9 * (1 - pa / .45); }

      /* --- свечение --- */
      const state = tear ? (tear.askT >= 10 ? 'alarm' : 'ask') : 'idle';
      const tn = clock;
      if (tear && tear.phase === 'fall') tear.askT = Math.max(0, tear.t - tear.t0 - .9);
      const lv = window.HeroModel.glowLevel(state === 'idle' ? 'idle' : state, RM ? 0 : tn, tear ? tear.t : 0, -99, RM);
      const pu = clock - fx.pulse, pulse = !RM && pu >= 0 && pu < 1.4 ? Math.sin(Math.PI * pu / 1.4) : 0;
      const col = state === 'alarm' ? '#ff4d6d' : state === 'ask' ? '#ffb347' : '#e5bced';
      const hcol = state === 'alarm' ? '#ff4d6d' : state === 'ask' ? '#ffb347' : '#f9c0dc';
      const idleI = RM ? .6 : .38 + .12 * Math.sin(tn * 1.3);
      const I = state === 'idle' ? idleI + 1.9 * pulse : lv.I;
      HM.ringMat.emissive.copy(C(col)); HM.ringMat.emissiveIntensity = I;
      HM.haloMat.color.copy(C(hcol)); HM.haloMat.opacity = state === 'idle' ? .1 + .5 * pulse : lv.H * .8;
      HM.glowLight.color.copy(C(col)); HM.glowLight.intensity = I * .8; HM.glowLight.distance = 90;
      const amp = tear && !RM && tear.phase === 'fall' && tear.rest > .6 ? window.HeroModel.vibration(state, tear.t, -99) : 0;
      HM.world.position.set(Math.sin(clock * 97) * amp * .32, Math.sin(clock * 83 + 1) * amp * .2, 0);

      scene.updateMatrixWorld();
      /* --- тени --- */
      const c = new T.Vector3(0, -1.3, 0).applyMatrix4(devObj.matrix), bk = new T.Vector3(0, -1.3, -BACK_Z).applyMatrix4(devObj.matrix);
      { // на сумке
        const gap = Math.max(0, bk.z - BAG.front), lx = c.x - bagG.position.x - gap * .3, ly = c.y - gap * .55;
        const o = .62 * Math.pow(clamp(1 - gap / 55, 0, 1), 1.6) * bagOp * sstep(clamp((BAG.top - 6 - ly) / 14, 0, 1)) * (tear && tear.phase === 'fall' ? 0 : 1);
        bagShadow.material.opacity = o; bagShadow.position.x = lx; bagShadow.position.y = ly; bagShadow.scale.set(40 + gap * .9, 52 + gap * .9, 1);
      }
      { // на ткани
        const fz = -(st.dent || 0) + (st.tent || 0);
        const gap = Math.max(0, bk.z - fz), lx = c.x - pinG.position.x - gap * .25, ly = c.y - gap * .45;
        fabU.uSh.value.set(lx, ly, 17 + gap * .55, .78 * Math.pow(clamp(1 - gap / 70, 0, 1), 1.5));
      }
      { // на полу (после срыва)
        const fl = !tear ? -1e9 : tear.mount === 'bag' ? FLOOR_BAG : FLOOR_PIN;
        const low = tear ? lowestY(tear.p, tear.q) : 0, hgt = Math.max(0, low - fl);
        floorSh.visible = !!tear && tear.phase === 'fall';
        floorSh.position.set(c.x, fl + .3, c.z); floorSh.scale.set(46 + hgt * .6, 52 + hgt * .6, 1);
        floorSh.material.opacity = .6 * Math.pow(clamp(1 - hgt / 110, 0, 1), 1.5);
      }
      /* --- линии поля --- */
      const fa = clock - fx.field;
      fieldLines.visible = fa >= 0 && fa < .4 && pinOp > .5;
      if (fieldLines.visible) {
        flMat.uniforms.uA.value = Math.sin(Math.PI * fa / .4); flMat.uniforms.uP.value = fa / .4;
        const mags = [[-6, 6], [6, 6], [0, -9]], camP = cam.position;
        let li = 0;
        mags.forEach(([mx, my]) => {
          const S0 = new T.Vector3(mx, my, -5.2).applyMatrix4(devObj.matrix);
          const E0 = new T.Vector3(mx * .8, my * .8 - 1, 0).applyQuaternion(plate.quaternion).add(plate.position).add(pinG.position); E0.z += .8;
          const rad = new T.Vector3(mx, my + 1.3, 0).normalize();
          for (let j = 0; j < 5; j++, li++) {
            /* петли диполя: выходят из магнита, огибают край корпуса и уходят в пластину за тканью */
            const a = Math.atan2(rad.y, rad.x) + (j - 2) * .32, dir = new T.Vector3(Math.cos(a), Math.sin(a), 0);
            const reach = 13 + 6 * (j % 2) + 4 * (j === 2);
            const S1 = S0.clone().addScaledVector(dir, 1.2), E1 = E0.clone().addScaledVector(dir, 1.2);
            const C1 = S1.clone().addScaledVector(dir, reach), C2 = E1.clone().addScaledVector(dir, reach * .9);
            for (let i = 0; i < FL.pts; i++) {
              const t = i / (FL.pts - 1), u = 1 - t;
              const p = new T.Vector3().addScaledVector(S1, u * u * u).addScaledVector(C1, 3 * u * u * t).addScaledVector(C2, 3 * u * t * t).addScaledVector(E1, t * t * t);
              const tg = new T.Vector3().addScaledVector(C1.clone().sub(S1), 3 * u * u).addScaledVector(C2.clone().sub(C1), 6 * u * t).addScaledVector(E1.clone().sub(C2), 3 * t * t).normalize();
              const side = new T.Vector3().crossVectors(tg, camP.clone().sub(p)).normalize().multiplyScalar(.42);
              const b = ((li * FL.pts) + i) * 2 * 3;
              flPos[b] = p.x - side.x; flPos[b + 1] = p.y - side.y; flPos[b + 2] = p.z - side.z;
              flPos[b + 3] = p.x + side.x; flPos[b + 4] = p.y + side.y; flPos[b + 5] = p.z + side.z;
            }
          }
        });
        flGeo.attributes.position.needsUpdate = true;
      }

      /* --- камера --- */
      placeCamera(st.k, cam1.v, cam2.v, cam2.mount || 'bag');
      renderer.render(scene, cam);

      /* --- интерфейс --- */
      let si = 0; STEPS.forEach((x, i) => { if (s >= x[0] - 1e-6) si = i; });
      const stepKey = STEPS[si][1];
      if (stepKey !== lastStep) { lastStep = stepKey; ui.step.firstElementChild.textContent = STEPS[si][1]; ui.step.lastElementChild.textContent = STEPS[si][2]; ui.step.classList.remove('flip'); void ui.step.offsetWidth; ui.step.classList.add('flip'); }
      const cap = tear || ret || replay ? '' : RM ? (s < TL.xA ? 'bag' : 'pin') : (s >= TL.pulse1 && s < TL.offA - .02) ? 'bag' : s >= TL.pulse2 + .05 ? 'pin' : '';
      if (cap !== capKind) {
        capKind = cap; ui.cap.classList.toggle('on', !!cap);
        if (cap) ui.cap.innerHTML = cap === 'bag' ? '<b>Брелок</b> · карабин' : '<b>Брошь</b> · магнит, без проколов ткани';
      }
      if (cap) {
        v3.copy(c).project(cam);
        let x = (v3.x + 1) / 2 * W, y = (1 - v3.y) / 2 * H;
        const cw = ui.cap.offsetWidth, ch = ui.cap.offsetHeight;
        if (phone) { x = clamp(x - cw / 2, 12, W - cw - 12); y = clamp(y + H * .13, 0, H - ch - 90); }
        else { x = clamp(x + W * .08, 12, W - cw - 24); y = clamp(y - ch / 2, 90, H - ch - 24); }
        ui.cap.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
      }
      const can = canTear();
      ui.tear.disabled = !can; ui.tear.parentElement.classList.toggle('on', can);
      if (tear) {
        const left = Math.max(0, Math.ceil(10 - tear.askT));
        const alarm = tear.askT >= 10;
        ui.ask.classList.toggle('alarm', alarm);
        if (ui.count.textContent !== String(left)) ui.count.textContent = String(left);
        ui.ringC.style.strokeDashoffset = (100 * clamp(tear.askT / 10, 0, 1)).toFixed(1);
        ui.askT.textContent = alarm ? 'Нет ответа' : 'Ты в порядке?';
        ui.askS.textContent = alarm ? 'тревога уходит доверенным людям' : 'вибрация — 10 секунд, чтобы отменить';
      }
      root.dataset.wearS = s.toFixed(2);
      root.dataset.wearState = tear ? (tear.askT >= 10 ? 'alarm' : 'ask') : ret || replay ? 'return' : 'idle';
    }

    function showAsk(on) {
      ui.ask.hidden = !on; section.classList.toggle('torn', on);
      if (on) { ui.ask.classList.remove('alarm'); ui.count.textContent = '10'; ui.ringC.style.strokeDashoffset = '0'; }
    }
    ui.tear.addEventListener('click', startTear);
    ui.back.addEventListener('click', startBack);

    function frame(now) {
      if (dead) return;
      requestAnimationFrame(frame);
      const dt = Math.min(.05, (now - lastNow) / 1000); lastNow = now;
      if (debug) return;
      const r = section.getBoundingClientRect();
      visible = r.bottom > -50 && r.top < innerHeight + 50;
      if (!visible) return;
      api._dt = dt; update(dt); render();
    }
    requestAnimationFrame(frame);

    /* ================================================= отладка и проверки */
    Object.assign(api, {
      mode: 'webgl', TL, S_TOTAL,
      debug(on) { debug = !!on; },
      /* прогон без реального времени: цель → sTo, seconds секунд по 1/60 с */
      sim(sTo, seconds, from) {
        debug = true; if (from != null) { s = from; sv = 0; target = from; }
        const n = Math.max(1, Math.round((seconds || 0) * 60)), t0 = target;
        for (let i = 0; i < n; i++) { if (sTo != null) target = lerp(t0, sTo, (i + 1) / n); api._dt = 1 / 60; update(1 / 60); if (i < n - 1) stepOnly(); }
        render(); return { s: +s.toFixed(3), target: +target.toFixed(3), tear: !!tear, ret: !!ret, replay: !!replay };
      },
      tear: startTear, back: startBack,
      /* геометрия для проверки: мировые точки устройства, карабина, кольца, D-проволоки */
      probe(sv2) {
        const st = stateAt(sv2), sol = solve(st);
        const dev = new T.Vector3(0, -1.3, 0).applyMatrix4(sol.devM), back = new T.Vector3(0, -1.3, -BACK_Z).applyMatrix4(sol.devM);
        const caraW = new T.CatmullRomCurve3(caraPts, false, 'centripetal').getPoints(240).map(p => p.applyMatrix4(sol.caraM));
        const gL = CARA.h - CARA.w, gate = [];
        for (let i = 0; i <= 8; i++) { const y = i / 8 * gL, a = st.gate; gate.push(new T.Vector3(0, cy(CARA.w / 2) + y * Math.cos(a), -CARA.w / 2 + y * Math.sin(a)).applyMatrix4(sol.caraM)); }
        const seat = seatAt(st.sag, st.alpha);
        const dWire = []; for (let i = 0; i <= 160; i++) { const a = i / 160 * Math.PI; dWire.push(new T.Vector3(Math.cos(a) * D_W, -Math.sin(a) * D_DEPTH, 0).applyMatrix4(mRz(st.alpha)).add(new T.Vector3(0, BAR_Y - st.sag, 0))); }
        return { dev, back, caraW, gate, seat, dWire, st };
      },
      bbox() {   // габариты корпуса (без ушка) в единицах и мм; для сравнения — ширина ремня и D-кольца
        const b = new T.Box3(), bb = new T.Box3(); HM.world.updateMatrixWorld(true);
        const inv = M().copy(HM.world.matrixWorld).invert();
        HM.layers.forEach(L => L.g.traverse(o => { if (o.isMesh && o !== HM.lug && !HM.keyG.getObjectById(o.id)) { o.geometry.computeBoundingBox(); bb.copy(o.geometry.boundingBox).applyMatrix4(M().multiplyMatrices(inv, o.matrixWorld)); b.union(bb); } }));
        const sz = b.getSize(new T.Vector3()), mm = 40 / sz.x;   /* масштаб: ширина корпуса = 40 мм */
        return { units: sz.toArray().map(v => +v.toFixed(1)), mm: sz.toArray().map(v => Math.round(v * mm)), strapWidth_mm: Math.round(26 * mm), dRingInner_mm: Math.round((2 * D_W - 2 * D_WIRE) * mm), carabiner_mm: Math.round((CARA.h + 2 * CARA.r) * mm) };
      },
    });
    function stepOnly() { /* продвинуть срыв/возврат без отрисовки */
      if (tear) tearState(1 / 60); else if (ret) retState(1 / 60);
    }
    root.dataset.wearMode = 'webgl';
    return api;
  }
}

window.HeroWear = { mount, TL, S_TOTAL };
})();

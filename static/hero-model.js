/* HERo — общая 3D-модель устройства «капля» (three.js r128).
 * Одна и та же форма, материалы, световое кольцо #ffd6e8, крепления «брелок»/«брошь» и свечение
 * используются в симуляции (hero-device3d.js) и на питч-странице (hero-scroll3d.js).
 *
 *   const m = HeroModel.build(THREE, renderer, scene);   // добавляет в scene окружение, свет и m.world
 *   m.setMount('key' | 'pin');  m.applyExplode(0..1, mountType);
 *   HeroModel.glowLevel(state, t, sinceAsk, sinceHelp, reducedMotion) -> { I, H }  // сила свечения кольца и ореола
 * Единицы модели: корпус ≈ 33 × 44, центр корпуса в (0, -1.3); кольцо брелока сверху до y ≈ 52.
 */
(function () {
'use strict';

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

function build(T, renderer, scene) {
  const C = h => new T.Color(h).convertSRGBToLinear();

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

  function setMount(type) { keyG.visible = type === 'key'; pinG.visible = type === 'pin'; lug.visible = type === 'key'; }

  /* разборка: слои расходятся (ex = 0..1), передний корпус становится прозрачным, крепления прячутся */
  function applyExplode(ex, mountType) {
    layers.forEach((Ls, i) => { const s = i - 2.5; Ls.g.position.set(ex * s * 19, -ex * s * 3, Ls.z0 - ex * s * 9); });
    shellFrontMat.opacity = 1 - .72 * ex; shellFrontMat.depthWrite = ex < .3;
    const exAcc = Math.max(0, 1 - ex * 3);
    keyG.visible = mountType === 'key' && exAcc > 0.02; pinG.visible = mountType === 'pin' && exAcc > 0.02;
    fabMat.opacity = .55 * exAcc;
  }

  return {
    C, world, root, layers, anchors, padG, padMat, ring, ringMat, shellMat, shellFrontMat,
    keyG, keyInner, pinG, lug, fabMat, halo, haloMat, glowLight, setMount, applyExplode,
  };
}

/* сила свечения кольца (I) и ореола (H) по состоянию; sinceAsk — секунд с начала такта «Ты в порядке?»,
 * sinceHelp — секунд с момента «Иду на помощь» (две короткие вибрации) */
function buzz(hs) { return (hs >= 0 && hs < .2) || (hs >= .36 && hs < .56); }
function glowLevel(sName, t, sinceAsk, hs, RM) {
  let I = 0, H = 0;
  if (sName === 'idle') { const br = .5 + .5 * Math.sin(t * 1.3); I = .35 + .3 * br; H = .24 + .14 * br; }
  else if (sName === 'ask') { const ph = sinceAsk % 1, p = Math.exp(-ph * 4.2); I = .55 + 2.1 * p; H = .22 + .6 * p; }
  else if (sName === 'alarm') { const p = RM ? .7 : .5 + .5 * Math.sin(t * Math.PI * 2 * 1.5); I = .7 + 1.9 * p; H = .25 + .55 * p; }
  else if (sName === 'help') { const p = .5 + .5 * Math.sin(t * 1.6); const bz = buzz(hs) ? .6 : 0; I = 1.5 + .3 * p + bz; H = .5 + .1 * p + bz * .3; }
  /* hidden: свечения нет */
  return { I, H };
}
/* амплитуда тряски: «Ты в порядке?» — толчок в такт секунде, «Иду на помощь» — две вибрации */
function vibration(sName, sinceAsk, hs) {
  let amp = 0;
  if (sName === 'ask') { const ph = sinceAsk % 1; amp = .22 + .7 * Math.max(0, 1 - ph / .35); }
  if (buzz(hs)) amp = Math.max(amp, 1);
  return amp;
}

window.HeroModel = { build, glowLevel, vibration, RING, HALO, LABELS, version: '1.0' };
})();

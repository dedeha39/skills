// The swarm as a hive. The coordinator is the cell in the middle, every subagent is a cell around
// it (first one started sits closest). Cell height = output tokens, what fills it = status, and
// each message is a bee flying from sender to receiver.
import * as THREE from '/ui/vendor/three.module.min.js';

const FILL = { running: '#ff5a00', done: '#fff1c9', waiting: '#c98a00', failed: '#e3122d', coordinator: '#141008', empty: '#eba400' };
const MAX = 400;
const BEES = 14;
const DIR = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

function spiral(n) {
  const out = [[0, 0]];
  for (let k = 1; out.length < n; k++) {
    let q = -k;
    let r = k;
    for (const [dq, dr] of DIR) for (let i = 0; i < k; i++) {
      out.push([q, r]);
      q += dq;
      r += dr;
    }
  }
  return out;
}
const ringCount = (n) => {
  let k = 0;
  while (1 + 3 * k * (k + 1) < n) k++;
  return k;
};
const hex = (r) => Array.from({ length: 6 }, (_, i) => new THREE.Vector2(Math.cos(Math.PI / 6 + (i * Math.PI) / 3) * r, Math.sin(Math.PI / 6 + (i * Math.PI) / 3) * r));

function studio(renderer) {
  const room = new THREE.Scene();
  room.background = new THREE.Color('#d9b45a');
  const panel = (w, h, x, y, z, k) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k, k * 0.95), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    room.add(m);
  };
  panel(7, 7, -2, 8, -3, 3.4);
  panel(4, 8, -8, 4, 2, 2);
  panel(3, 6, 8, 3, -4, 1.6);
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(room, 0.03).texture;
  pm.dispose();
  return tex;
}

function makeBee() {
  const g = new THREE.Group();
  const mat = (c, r = 0.45) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
  const ball = new THREE.SphereGeometry(1, 20, 14);
  const add = (geo, m, p, s) => {
    const x = new THREE.Mesh(geo, m);
    x.position.set(...p);
    x.scale.set(...s);
    x.castShadow = true;
    g.add(x);
    return x;
  };
  add(ball, mat('#ffc400'), [0, 0, 0], [0.2, 0.2, 0.3]);
  for (const [z, r] of [[-0.12, 0.19], [0.03, 0.205]]) add(new THREE.CylinderGeometry(r, r, 0.07, 20).rotateX(Math.PI / 2), mat('#15100a'), [0, 0, z], [1, 1, 1]);
  add(ball, mat('#15100a'), [0, 0.02, 0.31], [0.13, 0.13, 0.12]);
  const wing = new THREE.MeshStandardMaterial({ color: '#fff', transparent: true, opacity: 0.78, roughness: 0.2, side: THREE.DoubleSide });
  g.userData.wings = [-1, 1].map((k) => {
    const pivot = new THREE.Group();
    pivot.position.set(k * 0.06, 0.17, 0.02);
    const w = new THREE.Mesh(new THREE.CircleGeometry(0.2, 18).rotateX(-Math.PI / 2), wing);
    w.scale.set(1.25, 1, 0.7);
    w.position.x = k * 0.24;
    pivot.add(w);
    g.add(pivot);
    return pivot;
  });
  g.scale.setScalar(1.25);
  g.visible = false;
  return g;
}

export function createSea(canvas, { onPick, onHover, onFrame, still }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.environment = studio(renderer);
  scene.environmentIntensity = 0.42;
  const cam = new THREE.PerspectiveCamera(26, 1, 1, 300);
  const sun = new THREE.DirectionalLight('#fff6df', 1.85);
  sun.position.set(-16, 26, -8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 4;
  sun.shadow.normalBias = 0.04;
  Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, far: 90 });
  scene.add(sun);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), new THREE.ShadowMaterial({ color: '#7a4300', opacity: 0.34 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const ring = new THREE.Shape(hex(0.95));
  ring.holes.push(new THREE.Path(hex(0.8).reverse()));
  const wallG = new THREE.ExtrudeGeometry(ring, { depth: 1, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.03, bevelSegments: 2 });
  wallG.rotateX(-Math.PI / 2);
  const fillG = new THREE.CylinderGeometry(0.84, 0.84, 1, 6);
  fillG.translate(0, 0.5, 0);
  const walls = new THREE.InstancedMesh(wallG, new THREE.MeshPhysicalMaterial({ roughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.4 }), MAX);
  const fills = new THREE.InstancedMesh(fillG, new THREE.MeshPhysicalMaterial({ roughness: 0.42, clearcoat: 0.3, clearcoatRoughness: 0.2, flatShading: true }), MAX);
  for (const m of [walls, fills]) {
    m.castShadow = m.receiveShadow = true;
    m.frustumCulled = false;
    m.count = 0;
    scene.add(m);
  }
  const bees = Array.from({ length: BEES }, makeBee);
  scene.add(...bees);

  let nodes = [];
  let cells = [];
  const byId = new Map();
  const flights = [];
  let rings = 3;
  let hot = null;
  let sel = null;
  let panel = false;
  let zoom = 1;
  let wantZoom = 1;
  let spin = 0;
  let wantSpin = 0;
  const look = new THREE.Vector3();
  const wantLook = new THREE.Vector3();
  let time = 0;

  /** list: coordinator first, then agents newest first: { id, status, weight 0..1 } */
  function setNodes(list) {
    const [main, ...agents] = list;
    const all = [main, ...agents.reverse()].slice(0, 330);
    rings = Math.max(2, ringCount(all.length));
    const spots = spiral(Math.min(MAX, 1 + 3 * rings * (rings + 1)));
    const old = new Map(byId);
    byId.clear();
    cells = spots.map(([q, r], i) => {
      const n = all[i];
      const key = n ? n.id : 'empty' + i;
      const c = old.get(key) || cells.find((x) => x.id === key) || { id: key, h: 0.02, col: new THREE.Color(FILL.empty) };
      c.x = Math.sqrt(3) * (q + r / 2);
      c.z = 1.5 * r;
      c.status = n ? (i ? n.status : 'coordinator') : 'empty';
      c.th = !n ? 0.3 : i ? 0.55 + 2.1 * Math.sqrt(n.weight) : 2.5;
      c.level = { running: 0.9, done: 0.985, waiting: 0.5, failed: 0.9, coordinator: 0.985, empty: 0.35 }[c.status];
      c.to = new THREE.Color(FILL[c.status]);
      if (n) byId.set(n.id, c);
      return c;
    });
    nodes = cells.filter((c) => c.status !== 'empty');
    walls.count = fills.count = cells.length;
  }
  function send(from, to) {
    const a = byId.get(from);
    const b = byId.get(to);
    if (!a || !b || a === b || still || flights.length >= 5) return;
    flights.push({ a, b, t: 0, bee: bees.find((x) => !x.visible), side: Math.random() - 0.5 });
    flights.at(-1).bee.visible = true;
  }
  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    cam.aspect = w / h;
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  const m4 = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const wallCol = new THREE.Color();
  let last = 0;
  function frame(ms) {
    requestAnimationFrame(frame);
    if (document.hidden) return;
    const dt = Math.min(0.1, (ms - last) / 1000 || 0.016);
    last = ms;
    time += dt;
    const ease = still ? 1 : 1 - Math.exp(-dt * 5);
    cells.forEach((c, i) => {
      c.h += (c.th - c.h) * ease;
      c.col.lerp(c.to, ease);
      const lit = c === hot || c === sel;
      const beat = c.status === 'running' && !still ? Math.sin(time * 3 + i) * 0.05 : 0;
      m4.makeScale(1, c.h, 1).setPosition(c.x, 0, c.z);
      walls.setMatrixAt(i, m4);
      walls.setColorAt(i, wallCol.set(lit ? '#ffffff' : c.status === 'coordinator' ? '#2b2212' : c.status === 'empty' ? '#ffc933' : '#ffd658'));
      m4.makeScale(1, c.h * (c.level + beat), 1).setPosition(c.x, 0, c.z);
      fills.setMatrixAt(i, m4);
      fills.setColorAt(i, c.col);
    });
    for (const m of [walls, fills]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    for (let k = flights.length - 1; k >= 0; k--) {
      const f = flights[k];
      f.t += dt / 1.9;
      if (f.t >= 1) {
        f.bee.visible = false;
        flights.splice(k, 1);
        continue;
      }
      const at = (t, out) => {
        const e = t * t * (3 - 2 * t);
        const s = Math.sin(Math.PI * e);
        return out.set(f.a.x + (f.b.x - f.a.x) * e + s * f.side * 2.4, f.a.h + 0.3 + (f.b.h - f.a.h) * e + s * 2.6, f.a.z + (f.b.z - f.a.z) * e + s * f.side * 1.5);
      };
      at(f.t, f.bee.position);
      f.bee.scale.setScalar(Math.min(1.5, Math.max(0.62, cam.userData.d / 30)));
      f.bee.lookAt(at(Math.min(1, f.t + 0.03), v2));
      f.bee.userData.wings.forEach((w, j) => (w.rotation.z = Math.sin(time * 70) * 0.6 * (j ? 1 : -1)));
    }
    // the hive stays clear of the text: right of it on wide screens, under it on narrow ones
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const wide = w > 860;
    zoom += (wantZoom - zoom) * ease;
    spin += (wantSpin - spin) * ease;
    look.lerp(wantLook, ease);
    const size = rings * 1.75 + 1.6;
    const tan = Math.tan((cam.fov * Math.PI) / 360);
    const dist = Math.max((size * 0.86) / tan, size / (tan * cam.aspect * (wide ? 0.66 : 1.06))) * zoom;
    cam.userData.d = dist;
    cam.position.set(look.x + Math.sin(spin) * dist * 0.62, look.y + dist * 0.8, look.z + Math.cos(spin) * dist * 0.62);
    cam.lookAt(look.x, look.y + 0.6, look.z);
    const ox = !wide ? 0 : panel ? w * 0.02 : -w * 0.17;
    cam.setViewOffset(w, h, ox, wide ? h * 0.015 : -h * 0.17, w, h);
    cam.updateMatrixWorld();
    renderer.render(scene, cam);
    const k = h / (2 * tan * dist);
    onFrame(nodes.map((c) => {
      v.set(c.x, c.h, c.z).project(cam);
      c.sx = ((v.x + 1) / 2) * w;
      c.sy = ((1 - v.y) / 2) * h;
      c.sr = k * 0.86;
      return c;
    }), { w, h, hot, sel });
  }
  requestAnimationFrame(frame);

  const ray = new THREE.Raycaster();
  const at = (e) => {
    const b = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2), cam);
    fills.boundingSphere = null;
    const c = cells[ray.intersectObject(fills)[0]?.instanceId];
    return c && c.status !== 'empty' ? c : null;
  };
  const setZoom = (z) => (wantZoom = Math.max(0.3, Math.min(1.35, z)));
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const c = at(e);
    if (e.deltaY < 0 && c) wantLook.lerp(v2.set(c.x, 0, c.z), 0.3);
    if (e.deltaY > 0) wantLook.multiplyScalar(0.8);
    setZoom(wantZoom * Math.exp(e.deltaY * 0.0012));
  }, { passive: false });
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, from: wantSpin, moved: false };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (drag) {
      if (Math.abs(e.clientX - drag.x) > 5) drag.moved = true;
      if (drag.moved) wantSpin = drag.from - (e.clientX - drag.x) * 0.006;
      return;
    }
    hot = at(e);
    canvas.classList.toggle('hot', !!hot);
    onHover(hot?.id || null);
  });
  canvas.addEventListener('pointerup', (e) => {
    if (drag && !drag.moved) onPick(at(e)?.id || null);
    drag = null;
  });
  canvas.addEventListener('pointerleave', () => (hot = null));
  return {
    setNodes,
    send,
    dive: (d) => setZoom(wantZoom * (d < 0 ? 0.85 : 1.18)),
    focus(id, open) {
      sel = byId.get(id) || null;
      panel = !!open;
      if (sel) {
        wantLook.set(sel.x, 0, sel.z);
        setZoom(Math.min(wantZoom, 0.72));
      } else {
        wantLook.set(0, 0, 0);
        setZoom(1);
      }
    },
  };
}

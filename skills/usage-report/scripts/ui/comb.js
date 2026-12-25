// Spending as a honeycomb. Every cell with a value is a column: height = the chosen measure on a
// linear scale, colour = the project it belongs to. Empty cells are the comb it stands in.
import * as THREE from '/ui/vendor/three.module.min.js';

const MAX = 1100;
const TALL = 3.1;
const LIT = new THREE.Color('#ffffff');
const hex = (r) => Array.from({ length: 6 }, (_, i) => new THREE.Vector2(Math.cos(Math.PI / 6 + (i * Math.PI) / 3) * r, Math.sin(Math.PI / 6 + (i * Math.PI) / 3) * r));
const place = (q, r) => ({ q, r, x: Math.sqrt(3) * (q + (r & 1) / 2), z: 1.5 * r });

function studio(renderer) {
  const room = new THREE.Scene();
  room.background = new THREE.Color('#2a251d');
  const panel = (w, h, x, y, z, k) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k, k), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    room.add(m);
  };
  panel(9, 4, 0, 8, -5, 3);
  panel(3, 9, -9, 3, 1, 3);
  panel(3, 7, 9, 3, -2, 2.2);
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(room, 0.03).texture;
  pm.dispose();
  return tex;
}

export function createComb(canvas, { onPick, onHover, onFrame, still }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.environment = studio(renderer);
  const cam = new THREE.PerspectiveCamera(27, 1, 1, 200);
  const sun = new THREE.DirectionalLight('#fff3dc', 3.1);
  sun.position.set(-12, 20, 9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 5;
  sun.shadow.normalBias = 0.04;
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, far: 80 });
  scene.add(sun);

  const ring = new THREE.Shape(hex(0.93));
  ring.holes.push(new THREE.Path(hex(0.79).reverse()));
  const wallG = new THREE.ExtrudeGeometry(ring, { depth: 1, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.035, bevelSegments: 2 });
  wallG.rotateX(-Math.PI / 2);
  const fillG = new THREE.CylinderGeometry(0.84, 0.84, 1, 6);
  fillG.translate(0, 0.5, 0);
  const mat = { roughness: 0.38, clearcoat: 0.5, clearcoatRoughness: 0.25 };
  const walls = new THREE.InstancedMesh(wallG, new THREE.MeshPhysicalMaterial(mat), MAX);
  const fills = new THREE.InstancedMesh(fillG, new THREE.MeshPhysicalMaterial({ ...mat, flatShading: true }), MAX);
  for (const m of [walls, fills]) {
    m.castShadow = m.receiveShadow = true;
    m.frustumCulled = false;
    m.count = 0;
    scene.add(m);
  }

  let cells = [];
  let nodes = [];
  let look = { wall: '#25221c', fill: '#12110e' };
  let box = { w: 8, d: 5 };
  const mid = new THREE.Vector3();
  const wantMid = new THREE.Vector3();
  let hot = null;
  let spin = 0;
  let wantSpin = 0;
  let first = true;
  let dist = 0;

  /** list: { id, value 0..1, color, dim, sel, spot? }; without spots the list fills a wide patch, first ones at the back */
  function set(list, theme) {
    look = theme.dark ? { wall: '#100d08', fill: '#070504' } : { wall: '#fff0c4', fill: '#ffdf8f' };
    const bg = new THREE.Color(theme.bg);
    renderer.setClearColor(bg);
    scene.fog = new THREE.Fog(bg, 10, 60);
    scene.environmentIntensity = theme.dark ? 0.42 : 0.8;
    const all = [];
    for (let r = -18; r <= 9; r++) for (let q = -18; q <= 17; q++) all.push(place(q, r));
    const key = (s) => s.q + ',' + s.r;
    const taken = new Map();
    if (list[0]?.spot) list.forEach((n) => taken.set(n.spot.join(','), n));
    else {
      // a wide panel gets a wide patch, so the cells stay as large as they can be
      const k = Math.max(0.3, Math.min(1, 1.1 / cam.aspect));
      const near = all.slice().sort((a, b) => Math.hypot(a.x * k, a.z) - Math.hypot(b.x * k, b.z)).slice(0, list.length);
      near.sort((a, b) => a.z - b.z || Math.abs(a.x) - Math.abs(b.x)).forEach((s, i) => taken.set(key(s), list[i]));
    }
    const old = new Map(cells.map((c) => [c.id, c]));
    cells = all.map((s) => {
      const n = taken.get(key(s));
      const id = n ? n.id : 'e' + key(s);
      const c = old.get(id) || { id, h: 0.12, col: new THREE.Color(look.fill), rim: new THREE.Color(look.wall) };
      c.tx = s.x;
      c.tz = s.z;
      c.x ??= s.x;
      c.z ??= s.z;
      c.node = n || null;
      c.th = n ? 0.22 + TALL * n.value : 0.14 + 0.06 * (((s.q * 7 + s.r * 13) % 5 + 5) % 5) / 5;
      const base = new THREE.Color(n && n.value > 0 ? n.color : look.fill);
      if (n?.dim && n.value > 0) base.lerp(new THREE.Color(look.fill), 0.72);
      c.to = base;
      c.toRim = n && n.value > 0 ? base.clone().multiplyScalar(0.82) : new THREE.Color(look.wall);
      return c;
    });
    cells.sort((a, b) => !!b.node - !!a.node);
    nodes = cells.filter((c) => c.node);
    walls.count = fills.count = cells.length;
    const xs = nodes.map((c) => c.tx);
    const zs = nodes.map((c) => c.tz);
    if (nodes.length) {
      box = { w: Math.max(...xs) - Math.min(...xs) + 2.2, d: Math.max(...zs) - Math.min(...zs) + 2 };
      wantMid.set((Math.max(...xs) + Math.min(...xs)) / 2, 0, (Math.max(...zs) + Math.min(...zs)) / 2);
    }
    if (first) mid.copy(wantMid);
  }

  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  const m4 = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const tint = new THREE.Color();
  let last = 0;
  function frame(ms) {
    requestAnimationFrame(frame);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (document.hidden || !w || !cells.length || canvas.getBoundingClientRect().bottom < 0) return;
    const dt = Math.min(0.1, (ms - last) / 1000 || 0.016);
    last = ms;
    const ease = still ? 1 : 1 - Math.exp(-dt * 4.5);
    cells.forEach((c, i) => {
      c.h += (c.th - c.h) * ease;
      c.x += (c.tx - c.x) * ease;
      c.z += (c.tz - c.z) * ease;
      c.col.lerp(c.to, ease);
      c.rim.lerp(c.toRim, ease);
      m4.makeScale(1, c.h, 1).setPosition(c.x, 0, c.z);
      walls.setMatrixAt(i, m4);
      walls.setColorAt(i, c === hot || c.node?.sel ? tint.copy(c.rim).lerp(LIT, 0.14) : c.rim);
      m4.makeScale(1, Math.max(0.05, c.h - 0.07), 1).setPosition(c.x, 0, c.z);
      fills.setMatrixAt(i, m4);
      fills.setColorAt(i, c.col);
    });
    for (const m of [walls, fills]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    spin += (wantSpin - spin) * ease;
    mid.lerp(wantMid, ease);
    const tan = Math.tan((cam.fov * Math.PI) / 360);
    const want = Math.max((box.d * 0.66 + TALL * 0.98) / (2 * tan) , box.w / (2 * tan * cam.aspect * 0.94)) + box.d * 0.4;
    dist = first ? want : dist + (want - dist) * ease;
    first = false;
    scene.fog.near = dist * 1.02;
    scene.fog.far = dist * 1.75;
    cam.position.set(mid.x + Math.sin(spin) * dist * 0.76, dist * 0.65, mid.z + Math.cos(spin) * dist * 0.76);
    cam.lookAt(mid.x, 1.25, mid.z);
    cam.updateMatrixWorld();
    renderer.render(scene, cam);
    const spots = nodes.map((c) => {
      v.set(c.x, 0, c.z).project(cam);
      const foot = ((1 - v.y) / 2) * h;
      v.set(c.x, c.h, c.z).project(cam);
      const s = { id: c.id, x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, foot };
      s.far = cam.position.distanceTo(v.set(c.x, c.h, c.z));
      s.r = ((h / (2 * tan)) * 0.8) / s.far;
      return s;
    });
    // a label is only worth drawing when no nearer column stands in front of it
    onFrame(spots.filter((a) => !spots.some((b) => b !== a && b.far < a.far && Math.abs(a.x - b.x) < b.r * 0.8 && a.y > b.y - b.r * 0.75 && a.y < b.foot + b.r * 0.4)));
  }
  requestAnimationFrame(frame);

  const ray = new THREE.Raycaster();
  const at = (e) => {
    const b = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2), cam);
    walls.boundingSphere = fills.boundingSphere = null;
    walls.count = fills.count = nodes.length;
    const c = nodes[ray.intersectObjects([fills, walls])[0]?.instanceId];
    walls.count = fills.count = cells.length;
    return c || null;
  };
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, from: wantSpin, moved: false };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (drag) {
      if (Math.abs(e.clientX - drag.x) > 5) drag.moved = true;
      if (drag.moved) wantSpin = Math.max(-1.2, Math.min(1.2, drag.from - (e.clientX - drag.x) * 0.005));
      return;
    }
    hot = at(e);
    canvas.style.cursor = hot ? 'pointer' : 'grab';
    onHover(hot?.id || null, e);
  });
  canvas.addEventListener('pointerup', (e) => {
    if (drag && !drag.moved) onPick(at(e)?.id || null);
    drag = null;
  });
  canvas.addEventListener('pointercancel', () => (drag = null));
  canvas.addEventListener('pointerleave', () => {
    hot = null;
    onHover(null);
  });
  return { set };
}

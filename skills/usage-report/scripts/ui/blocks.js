// Every cube is a fixed amount of money (or tokens, or calls). One tower per day, stacked by model.
import * as THREE from '/ui/vendor/three.module.min.js';

export function studio(renderer) {
  // a small softbox room, only for reflections
  const room = new THREE.Scene();
  room.background = new THREE.Color('#b9bcc2');
  const panel = (w, h, x, y, z, k) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k, k), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    room.add(m);
  };
  panel(9, 9, 0, 8, 0, 3.2);
  panel(5, 8, -8, 3, 4, 2.4);
  panel(4, 6, 8, 2, 3, 1.2);
  panel(20, 20, 0, -6, 0, 0.55);
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(room, 0.03).texture;
  pm.dispose();
  return tex;
}
export function cubeGeometry() {
  const s = new THREE.Shape();
  const r = 0.09;
  const a = 0.46 - 0.04;
  s.moveTo(-a + r, -a);
  s.lineTo(a - r, -a).quadraticCurveTo(a, -a, a, -a + r);
  s.lineTo(a, a - r).quadraticCurveTo(a, a, a - r, a);
  s.lineTo(-a + r, a).quadraticCurveTo(-a, a, -a, a - r);
  s.lineTo(-a, -a + r).quadraticCurveTo(-a, -a, -a + r, -a);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.84, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 2, curveSegments: 2 });
  g.center();
  return g;
}
const MAX = 5200;

export function createBlocks(canvas, { still, onHover, onLayout }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.environment = studio(renderer);
  scene.environmentIntensity = 0.95;
  const cam = new THREE.PerspectiveCamera(22, 1, 1, 900);
  const sun = new THREE.DirectionalLight('#fff', 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 5;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(900, 500), new THREE.ShadowMaterial({ opacity: 0.2 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const mesh = new THREE.InstancedMesh(cubeGeometry(), new THREE.MeshPhysicalMaterial({ roughness: 0.4, clearcoat: 0.35, clearcoatRoughness: 0.22 }), MAX);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.count = 0;
  scene.add(mesh);

  let cubes = [];
  let cols = [];
  let W = 10;
  let H = 10;
  let depth = 2;
  let t0 = 0;
  let falling = false;
  let dirty = true;
  let hot = -1;
  let only = null;
  let mx = 0;
  let cx = 0;
  const m4 = new THREE.Matrix4();
  const col = new THREE.Color();
  const pale = new THREE.Color('#e4e4e2');

  /** columns: [{ parts: [{ key, color, n }] }] oldest first */
  function setData(list, animate) {
    const few = list.length <= 8;
    const fx = few ? 4 : 2;
    depth = few ? 3 : 2;
    const pitch = fx + (few ? 1.6 : 0.75);
    W = list.length * pitch;
    cubes = [];
    cols = list.map((c, i) => {
      const x0 = (i + 0.5) * pitch - W / 2;
      let k = 0;
      for (const p of c.parts)
        for (let j = 0; j < p.n && cubes.length < MAX; j++, k++) {
          const layer = Math.floor(k / (fx * depth));
          const at = k % (fx * depth);
          cubes.push({ x: x0 + (at % fx) - (fx - 1) / 2, y: layer + 0.46, z: (depth - 1) / 2 - Math.floor(at / fx), color: p.color, key: p.key, i, wait: i * 0.018 + layer * 0.022 });
        }
      return { x: x0, w: pitch, h: Math.ceil(k / (fx * depth)) };
    });
    H = Math.max(6, ...cols.map((c) => c.h));
    mesh.count = cubes.length;
    const s = Math.max(W / 2, H) + 12;
    Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 400 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.position.set(-W * 0.28, H + 60, 46);
    sun.target.position.set(0, 0, 0);
    paint();
    falling = animate && !still;
    t0 = performance.now();
    place(falling ? 0 : 1e9);
    frame();
    dirty = true;
  }
  function paint() {
    cubes.forEach((c, i) => {
      col.set(c.color);
      if (only && c.key !== only) col.copy(pale);
      else if (hot >= 0 && c.i !== hot) col.lerp(pale, 0.55);
      mesh.setColorAt(i, col);
    });
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    dirty = true;
  }
  function place(sec) {
    let busy = false;
    cubes.forEach((c, i) => {
      const t = Math.min(1, Math.max(0, (sec - c.wait) / 0.62));
      if (t < 1) busy = true;
      const fall = (1 - t * t) * 34;
      m4.makeTranslation(c.x, t === 0 ? -50 : c.y + fall, c.z);
      mesh.setMatrixAt(i, m4);
    });
    mesh.instanceMatrix.needsUpdate = true;
    return busy;
  }
  function frame() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    cam.aspect = w / h;
    const tan = Math.tan((cam.fov * Math.PI) / 360);
    // fit the row of towers to the width, and never let the tallest one leave the picture
    const dist = Math.max((W / 2 + 1.5) / (tan * cam.aspect) + depth, (H * 0.6 + 3.4) / tan);
    cam.userData = { dist, y: dist * tan - Math.max(3.2, dist * tan * 0.2) };
    dirty = true;
  }
  const v = new THREE.Vector3();
  const px = (x, y, z) => {
    v.set(x, y, z).project(cam);
    return [((v.x + 1) / 2) * canvas.clientWidth, ((1 - v.y) / 2) * canvas.clientHeight];
  };
  function look() {
    const { dist, y } = cam.userData;
    const a = -0.05 + cx * 0.12;
    cam.position.set(Math.sin(a) * dist, y + dist * 0.13, Math.cos(a) * dist);
    cam.lookAt(0, y, 0);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    for (const c of cols) {
      c.p = px(c.x, 0, depth / 2 + 0.6);
      c.top = px(c.x, c.h + 0.4, 0);
      c.l = px(c.x - c.w / 2, 0, depth / 2)[0];
      c.r = px(c.x + c.w / 2, 0, depth / 2)[0];
    }
    onLayout(cols);
  }
  new ResizeObserver(frame).observe(canvas);
  function loop() {
    requestAnimationFrame(loop);
    if (document.hidden || !cam.userData.dist) return;
    if (falling) {
      falling = place((performance.now() - t0) / 1000);
      dirty = true;
    }
    if (!still && Math.abs(mx - cx) > 0.001) {
      cx += (mx - cx) * 0.06;
      dirty = true;
    }
    if (!dirty) return;
    dirty = false;
    look();
    renderer.render(scene, cam);
  }
  requestAnimationFrame(loop);
  const hover = (i) => {
    if (i === hot) return;
    hot = i;
    paint();
    onHover(i, cols[i]);
  };
  canvas.addEventListener('pointermove', (e) => {
    const b = canvas.getBoundingClientRect();
    const x = e.clientX - b.left;
    if (e.pointerType === 'mouse') mx = (x / b.width) * 2 - 1;
    const i = cols.findIndex((c) => x >= c.l && x < c.r);
    hover(i >= 0 && e.clientY - b.top > cols[i].top[1] - 50 ? i : -1);
  });
  canvas.addEventListener('pointerleave', () => hover(-1));
  return {
    setData,
    highlight(k) {
      only = k;
      paint();
    },
  };
}

// Consoles, accessories and toys: real 3D models (Switch 2, DualSense, Xbox Series X, Funko Pop) floating and turning
// in the dark art panel. Loaded only when the panel comes near the screen (see GearArt in App.jsx); until then, or
// without WebGL, the drawn SVG scene shows instead. Models are CC BY 4.0, credited in the footer.
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// A home-screen style picture for the handheld's screen: a row of game tiles on a dark blue backdrop.
function screenTexture() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 576;
  const x = c.getContext('2d');
  const bg = x.createLinearGradient(0, 0, 1024, 576);
  bg.addColorStop(0, '#0d2a52'); bg.addColorStop(1, '#050b16');
  x.fillStyle = bg; x.fillRect(0, 0, 1024, 576);
  ['#018dff', '#ff9a00', '#2fc46b', '#e0457b', '#7a5cff'].forEach((col, i) => {
    const g = x.createLinearGradient(0, 150, 0, 400);
    g.addColorStop(0, col); g.addColorStop(1, '#0a1220');
    x.fillStyle = g;
    x.beginPath(); x.roundRect(64 + i * 184, 150 + (i === 1 ? -12 : 0), 160, 240 + (i === 1 ? 24 : 0), 18); x.fill();
  });
  x.strokeStyle = '#ffffff'; x.lineWidth = 7;
  x.beginPath(); x.roundRect(244, 134, 168, 272, 22); x.stroke();
  x.fillStyle = 'rgba(255,255,255,0.85)'; x.font = '600 30px sans-serif'; x.fillText('12:00', 64, 92);
  x.fillStyle = 'rgba(255,255,255,0.35)';
  for (let i = 0; i < 6; i++) { x.beginPath(); x.arc(330 + i * 74, 480, 22, 0, Math.PI * 2); x.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// The Switch 2 model ships with light grey and copper panels and a blank screen; give it the real black finish and
// a lit screen. Its screen has no texture coordinates, so they are made from the screen's flat outline.
function switchFinish(object) {
  object.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    if (m.name === 'cOBRE') m.color.set(0x17181b);
    if (m.name === 'Base_switch.001') { m.color.set(0x0e0f12); m.roughness = 0.3; }
    if (m.name.startsWith('Base_switch') && m.name !== 'Base_switch.001') m.color.multiplyScalar(0.5);
    if (m.name === 'pantalla') {
      const g = o.geometry;
      g.computeBoundingBox();
      const { min, max } = g.boundingBox;
      const size = new THREE.Vector3().subVectors(max, min);
      const [a, b] = size.x >= size.y ? ['x', 'y'] : ['y', 'x']; // long side runs along u
      const pos = g.attributes.position;
      const uv = new Float32Array(pos.count * 2);
      for (let i = 0; i < pos.count; i++) {
        const p = { x: pos.getX(i), y: pos.getY(i) };
        uv[i * 2] = (max[a] - p[a]) / size[a]; // the screen faces -u in the model, so u runs right to left
        uv[i * 2 + 1] = (p[b] - min[b]) / size[b];
      }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      const tex = screenTexture();
      m.dispose();
      o.material = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.75, roughness: 0.15, metalness: 0 });
    }
  });
}

// The DualSense white shell reads far too bright under the scene lights and exposure, and its light bar glows at
// strength 10; take the shell down to a soft grey-white and keep a gentle glow so it sits with the darker consoles.
function padFinish(object) {
  object.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    if (m.name === 'gamepadMain') { m.emissiveIntensity = 1.5; m.color.multiplyScalar(0.5); }
    if (m.name === 'GamepadStuff') m.color.multiplyScalar(0.7);
  });
}

// Model URLs carry a content hash (?v=) because the CDN lets browsers cache them for hours; the .gltf files stamp
// their .bin and texture links the same way. Re-stamp both after replacing a model file.
// size: the model's largest side in scene units, kept to real-world proportions (1 unit is about 16 cm: Xbox Series X
// 30 cm tall, Switch 2 about 27 cm wide, DualSense 16 cm, Funko Pop box 16.5 cm);
// swing: how far it turns either way as it floats (radians, default 0.45; the Funko box turns less so the figure keeps
// facing out of its window); orient: turns a model that was exported lying down so it faces the camera; pos: where it floats; tilt: its resting turn (radians)
const GEAR_MODELS = [
  { key: 'xbox', url: '/models/xbox/xbox.gltf?v=d07f15d8', size: 1.9, pos: [-0.8, 0.2, -0.9], tilt: [0.3, 0.6, 0], spin: 0.12, phase: 0 },
  { key: 'switch', url: '/models/switch2.glb?v=70ac7c72', finish: switchFinish, orient: [Math.PI / 2, Math.PI / 2, 0], size: 1.7, pos: [0.42, 1.45, -0.7], tilt: [0.22, -0.2, 0.03], spin: 0.06, phase: 1.4 },
  { key: 'pad', url: '/models/dualsense/dualsense.gltf?v=165c6c7b', finish: padFinish, size: 1.0, pos: [-0.2, -1.1, 0.45], tilt: [-0.25, 0.3, 0], spin: 0.22, phase: 2.2 },
  { key: 'funko', url: '/models/funko/funko.gltf?v=4515571e', size: 1.05, pos: [0.85, -0.55, 0.1], tilt: [0.08, -1.8, 0], swing: 0.22, spin: 0.18, phase: 0.8 },
];

// Textures ship as separate files beside each .gltf (not embedded), because the site's security policy blocks the
// blob: URLs three.js uses for embedded images. Geometry is quantized rather than meshopt-compressed for the same
// reason: the meshopt decoder needs WebAssembly, which the policy does not allow.
// Simplified meshes ship without normals; rebuild them here, keeping
// edges sharper than 40 degrees crisp.
function prepare(object) {
  object.traverse((o) => {
    if (o.isMesh && !o.geometry.attributes.normal) o.geometry = toCreasedNormals(o.geometry, Math.PI * (40 / 180));
  });
  return object;
}

function fit(object, size, orient) {
  if (orient) { object.rotation.set(...orient); object.updateMatrixWorld(true); }
  const box = new THREE.Box3().setFromObject(object);
  const dims = box.getSize(new THREE.Vector3());
  const centre = box.getCenter(new THREE.Vector3());
  object.position.sub(centre); // centre the model on its own origin
  const holder = new THREE.Group();
  holder.add(object);
  holder.scale.setScalar(size / Math.max(dims.x, dims.y, dims.z));
  return holder;
}

export default function GearScene({ onReady }) {
  const host = useRef(null);
  const ready = useRef(onReady);
  useEffect(() => { ready.current = onReady; }, [onReady]);
  useEffect(() => {
    const el = host.current;
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    } catch {
      return undefined; // no WebGL: the SVG scene stays
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.3;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 1.1;
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
    camera.position.set(0, 0.1, 7.6);
    // a cool key light and a blue rim, so the dark plastics read against the dark panel
    const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(2.5, 3, 4); scene.add(key);
    const rim = new THREE.DirectionalLight(0x3aa0ff, 2.2); rim.position.set(-3, 1.5, -3); scene.add(rim);
    scene.add(new THREE.HemisphereLight(0xcfe6ff, 0x0a1020, 0.6));

    const rig = new THREE.Group();
    scene.add(rig);
    const items = [];
    const loader = new GLTFLoader();
    let alive = true;
    Promise.allSettled(GEAR_MODELS.map((m) => loader.loadAsync(m.url).then((g) => {
      if (!alive) return;
      m.finish?.(g.scene);
      const holder = fit(prepare(g.scene), m.size, m.orient);
      holder.rotation.set(...m.tilt);
      holder.position.set(...m.pos);
      rig.add(holder);
      items.push({ m, holder, base: holder.rotation.y });
    }))).then((res) => {
      res.forEach((r, i) => { if (r.status === 'rejected') console.warn(`3D model ${GEAR_MODELS[i].url} failed to load`, r.reason); });
      if (alive && res.some((r) => r.status === 'fulfilled')) { draw(performance.now()); ready.current?.(); }
    });

    const size = () => {
      const { width, height } = el.getBoundingClientRect();
      if (!width || !height) return;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      // the group is laid out for a tall panel (about 0.78 wide per 1 high); in narrower ones step the camera back
      camera.position.z = 7.6 * Math.max(1, 0.78 / camera.aspect) ** 0.9;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(size);
    ro.observe(el);
    size();

    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const pointer = { x: 0, y: 0 };
    const move = (e) => {
      const r = el.getBoundingClientRect();
      pointer.x = ((e.clientX - r.left) / r.width - 0.5) * 2;
      pointer.y = ((e.clientY - r.top) / r.height - 0.5) * 2;
    };
    el.addEventListener('pointermove', move);

    function draw(now) {
      const t = still ? 0 : now / 1000;
      for (const { m, holder, base } of items) {
        holder.rotation.y = base + Math.sin(t * m.spin * 2 + m.phase) * (m.swing ?? 0.45);
        holder.position.y = m.pos[1] + Math.sin(t * 0.9 + m.phase) * 0.06;
      }
      rig.rotation.y += ((pointer.x * 0.18) - rig.rotation.y) * 0.06;
      rig.rotation.x += ((pointer.y * 0.08) - rig.rotation.x) * 0.06;
      renderer.render(scene, camera);
    }
    // only animate while the panel is on screen
    let raf = 0, visible = false;
    const loop = (now) => { draw(now); raf = visible && !still ? requestAnimationFrame(loop) : 0; };
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible && !raf) raf = requestAnimationFrame(loop);
    });
    io.observe(el);

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      el.removeEventListener('pointermove', move);
      scene.traverse((o) => {
        o.geometry?.dispose();
        for (const mat of [].concat(o.material || [])) {
          for (const v of Object.values(mat)) if (v?.isTexture) v.dispose();
          mat.dispose();
        }
      });
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);
  return <div className="gear3d" ref={host} />;
}

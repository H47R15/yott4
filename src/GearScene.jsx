// Consoles, accessories and toys: real 3D models (Switch 2, DualSense, Xbox Series X, Funko Pop) floating and turning
// in the dark art panel. Loaded only when the panel comes near the screen (see GearArt in App.jsx); until then, or
// without WebGL, the drawn SVG scene shows instead. Models are CC BY 4.0, credited in the footer.
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

// size: the model's largest side in scene units, kept to real-world proportions (1 unit is about 16 cm: Xbox Series X
// 30 cm tall, Switch 2 with Joy-Cons spread about 34 cm wide, DualSense 16 cm, Funko Pop box 16.5 cm);
// pos: where it floats; tilt: its resting turn (radians)
const GEAR_MODELS = [
  { key: 'xbox', url: '/models/xbox.glb', size: 1.9, pos: [-0.8, 0.2, -0.9], tilt: [0.3, 0.6, 0], spin: 0.12, phase: 0 },
  { key: 'switch', url: '/models/switch2.glb', size: 2.15, pos: [0.3, 1.5, -0.7], tilt: [0.28, -0.2, 0.03], spin: 0.06, phase: 1.4 },
  { key: 'pad', url: '/models/dualsense.glb', size: 1.0, pos: [-0.2, -1.1, 0.45], tilt: [-0.25, 0.3, 0], spin: 0.22, phase: 2.2 },
  { key: 'funko', url: '/models/funko.glb', size: 1.05, pos: [0.85, -0.55, 0.1], tilt: [0.08, -0.35, 0], spin: 0.18, phase: 0.8 },
];

function fit(object, size) {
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
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    let alive = true;
    Promise.allSettled(GEAR_MODELS.map((m) => loader.loadAsync(m.url).then((g) => {
      if (!alive) return;
      const holder = fit(g.scene, m.size);
      holder.rotation.set(...m.tilt);
      holder.position.set(...m.pos);
      rig.add(holder);
      items.push({ m, holder, base: holder.rotation.y });
    }))).then((res) => {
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
        holder.rotation.y = base + Math.sin(t * m.spin * 2 + m.phase) * 0.45;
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

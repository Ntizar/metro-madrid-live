// Estación completa: nave horneada en Blender + tren que entra y para.
// Cero luces dinámicas: toda la iluminación va en luz.webp.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const lienzo = document.getElementById('lienzo');
const renderer = new THREE.WebGLRenderer({ canvas: lienzo, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const Q = new URLSearchParams(location.search);
renderer.toneMappingExposure = parseFloat(Q.get('ex') || '1.3');
renderer.outputColorSpace = THREE.SRGBColorSpace;

const escena = new THREE.Scene();
escena.background = new THREE.Color(0x04060a);
const pmrem = new THREE.PMREMGenerator(renderer);
escena.environment = pmrem.fromScene(new RoomEnvironment(), 0.05).texture;

const camara = new THREE.PerspectiveCamera(64, innerWidth / innerHeight, 0.05, 500);
// en three: x = largo, z = -y de Blender · andén A ocupa z de 0 a -4.6
camara.position.set(-14, 1.62, -2.3);

const cargador = new THREE.TextureLoader();
function cargar(ruta, srgb) {
  const t = cargador.load(ruta);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 4;
  // sin mipmaps: el atlas comparte islas y los mips las mezclan (líneas azules)
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const mapas = {
  albedo: cargar('albedo.webp', true),
  normal: cargar('normal.webp', false),
  rugosidad: cargar('rugosidad.webp', false),
  luz: cargar('luz.webp', false)
};
mapas.luz.wrapS = mapas.luz.wrapT = THREE.ClampToEdgeWrapping;

function material() {
  return new THREE.MeshStandardMaterial({
    map: mapas.albedo,
    normalMap: mapas.normal,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: mapas.rugosidad,
    roughness: 1,
    metalness: 0.0,
    lightMap: mapas.luz,
    lightMapIntensity: parseFloat(Q.get('lm') || '3.6'),
    envMapIntensity: 0.5,
    dithering: true
  });
}

const N = 4;              // módulos de 12 m = 48 m de estación
const LARGO = 12 * N;
const CARRO = 12;         // largo de un coche
const NCOCHES = 4;
const tren = new THREE.Group();
let trenListo = false;

const gl = new GLTFLoader();
gl.load('estacion.glb', (g) => {
  let geo = null;
  g.scene.traverse((o) => { if (o.isMesh) geo = o.geometry; });
  if (geo.attributes.uv && !geo.attributes.uv1) geo.setAttribute('uv1', geo.attributes.uv);
  const mat = material();
  for (let i = 0; i < N; i++) {
    const m = new THREE.Mesh(geo, mat);
    m.position.x = -LARGO / 2 + 6 + i * 12;
    escena.add(m);
  }
  escena.userData.triEst = (geo.index ? geo.index.count : geo.attributes.position.count) / 3;

  gl.load('tren.glb', (t2) => {
    let gt = null;
    t2.scene.traverse((o) => { if (o.isMesh) gt = o.geometry; });
    if (gt.attributes.uv && !gt.attributes.uv1) gt.setAttribute('uv1', gt.attributes.uv);
    const mt = material();
    for (let c = 0; c < NCOCHES; c++) {
      const m = new THREE.Mesh(gt, mt);
      m.position.x = c * (CARRO + 0.25);
      tren.add(m);
    }
    tren.position.x = -LARGO / 2 - 2 * CARRO;
    escena.add(tren);
    trenListo = true;
    escena.userData.triTren = (gt.index ? gt.index.count : gt.attributes.position.count) / 3;
    document.getElementById('carga').classList.add('oculto');
    pintarDatos();
  });
});

function pintarDatos() {
  const a = escena.userData;
  document.getElementById('datos').innerHTML =
    `${(a.triEst || 0).toFixed(0)} triángulos × ${N} módulos · ${(a.triTren || 0).toFixed(0)} × ${NCOCHES} coches<br>
     0 luces · 0 sombras en tiempo real · luz horneada`;
}
window.__est = { listo: () => trenListo, tren, escena, camara,
  vista: (y, p, x, z) => { yaw = y; pitch = p; camara.position.x = x; camara.position.z = z; },
  fps: () => { let n = 0; const t0 = performance.now();
    return new Promise(r => { const f = () => { n++; if (performance.now() - t0 < 1000) requestAnimationFrame(f); else r(n); }; requestAnimationFrame(f); }); } };

// ---------------------------------------------------------------- tren
let estado = 'entrando';      // parado | entrando | saliendo
let v = 0, espera = 6;
function moverTren(dt) {
  if (!trenListo) return;
  const destino = 6;                        // se detiene centrado en el andén
  if (estado === 'entrando') {
    const falta = destino - tren.position.x;
    v = Math.min(9, Math.sqrt(Math.max(0, falta)) * 1.5);
    tren.position.x += v * dt;
    if (falta < 0.35) { tren.position.x = destino; estado = 'parado'; espera = 9; v = 0; }
  } else if (estado === 'parado') {
    espera -= dt;
    if (espera <= 0) estado = 'saliendo';
  } else {
    v = Math.min(12, v + 1.6 * dt);
    tren.position.x += v * dt;
    if (tren.position.x > LARGO / 2 + 3 * CARRO) {
      tren.position.x = -LARGO / 2 - 3 * CARRO; estado = 'parado'; espera = 3; v = 0;
    }
  }
}

// ---------------------------------------------------------------- andar
const teclas = {};
addEventListener('keydown', (e) => {
  teclas[e.code] = true;
  if (e.code === 'KeyT' && estado === 'parado' && espera > 0) estado = 'entrando';
});
addEventListener('keyup', (e) => { teclas[e.code] = false; });

let yaw = -Math.PI / 2, pitch = -0.02, arrastrando = false, px = 0, py = 0;
lienzo.addEventListener('pointerdown', (e) => { arrastrando = true; px = e.clientX; py = e.clientY; });
addEventListener('pointerup', () => { arrastrando = false; });
addEventListener('pointermove', (e) => {
  if (!arrastrando) return;
  yaw -= (e.clientX - px) * 0.0032;
  pitch = Math.max(-1.2, Math.min(1.2, pitch - (e.clientY - py) * 0.0032));
  px = e.clientX; py = e.clientY;
});
addEventListener('wheel', (e) => {
  const d = new THREE.Vector3(0, 0, -1).applyEuler(camara.rotation).multiplyScalar(-e.deltaY * 0.004);
  camara.position.add(d);
}, { passive: true });

const reloj = new THREE.Clock();
let frames = 0, t0 = performance.now(), ajustado = false;
function calidad(dt) {
  if (ajustado) return;
  frames++;
  const t = performance.now() - t0;
  if (t < 2500) return;
  const fps = frames * 1000 / t;
  ajustado = true;
  const forzar = new URLSearchParams(location.search).get('env');
  if (fps < 24 && forzar !== '1') {
    renderer.setPixelRatio(1);
  }
  if (fps < 12 && forzar !== '1') {
    escena.environment = null;
    escena.traverse((o) => { if (o.material) o.material.envMapIntensity = 0; });
    document.getElementById('pie').textContent += '  ·  modo ligero (' + fps.toFixed(0) + ' fps)';
  }
}

function bucle() {
  const dt = Math.min(reloj.getDelta(), 0.05);
  calidad(dt);
  moverTren(dt);
  const paso = (teclas.ShiftLeft ? 4.4 : 1.9) * dt;
  const f = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(0, yaw, 0));
  const r = new THREE.Vector3(1, 0, 0).applyEuler(new THREE.Euler(0, yaw, 0));
  if (teclas.KeyW || teclas.ArrowUp) camara.position.addScaledVector(f, paso);
  if (teclas.KeyS || teclas.ArrowDown) camara.position.addScaledVector(f, -paso);
  if (teclas.KeyA || teclas.ArrowLeft) camara.position.addScaledVector(r, -paso);
  if (teclas.KeyD || teclas.ArrowRight) camara.position.addScaledVector(r, paso);
  // andén A: ni al foso ni contra la pared
  camara.position.y = 1.62;
  camara.position.x = Math.max(-LARGO / 2 + 0.6, Math.min(LARGO / 2 - 0.6, camara.position.x));
  camara.position.z = Math.max(-4.15, Math.min(-0.55, camara.position.z));
  camara.rotation.set(pitch, yaw, 0);
  renderer.render(escena, camara);
  requestAnimationFrame(bucle);
}
bucle();

addEventListener('resize', () => {
  camara.aspect = innerWidth / innerHeight;
  camara.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

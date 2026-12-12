// Visor del módulo horneado: cero luces dinámicas, cero sombras.
// Toda la iluminación viene en luz.png (bake de Cycles).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const lienzo = document.getElementById('lienzo');
const renderer = new THREE.WebGLRenderer({ canvas: lienzo, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const escena = new THREE.Scene();
// entorno precalculado: da reflejos especulares sin encender ni una luz
const pmrem = new THREE.PMREMGenerator(renderer);
escena.environment = pmrem.fromScene(new RoomEnvironment(), 0.05).texture;
escena.background = new THREE.Color(0x070a0d);

const camara = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.05, 400);
camara.position.set(1.5, 1.65, -2.2);
camara.rotation.order = 'YXZ';

const cargador = new THREE.TextureLoader();
function cargar(ruta, srgb) {
  const t = cargador.load(ruta);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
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

// tres módulos en fila: se instancia el mismo GLB, no se duplica geometría
const N = 3;
new GLTFLoader().load('modulo.glb', (gltf) => {
  const base = gltf.scene;
  let malla = null;
  base.traverse((o) => { if (o.isMesh) malla = o; });
  const geo = malla.geometry;
  // el lightMap necesita el segundo juego de UV; el atlas es el mismo
  if (geo.attributes.uv && !geo.attributes.uv1) geo.setAttribute('uv1', geo.attributes.uv);

  const mat = new THREE.MeshStandardMaterial({
    map: mapas.albedo,
    normalMap: mapas.normal,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughnessMap: mapas.rugosidad,
    roughness: 1,
    metalness: 0,
    lightMap: mapas.luz,
    lightMapIntensity: 4.2,
    envMapIntensity: 0.55,
    dithering: true
  });

  for (let i = 0; i < N; i++) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(i * 12, 0, 0);
    escena.add(m);
  }

  document.getElementById('carga').classList.add('oculto');
  const tri = (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
  document.getElementById('datos').innerHTML =
    `${tri.toFixed(0)} triángulos × ${N} módulos<br>0 luces · 0 sombras en tiempo real`;
  window.__modulo = { listo: true, triangulos: tri, modulos: N, mat, escena, THREE, camara };
}, undefined, (e) => {
  document.getElementById('carga').textContent = 'no se pudo cargar el módulo: ' + e;
});

// ---------------------------------------------------------------- andar
const teclas = {};
addEventListener('keydown', (e) => { teclas[e.code] = true; });
addEventListener('keyup', (e) => { teclas[e.code] = false; });

let yaw = -Math.PI / 2, pitch = -0.03, arrastrando = false, px = 0, py = 0;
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
function bucle() {
  const dt = Math.min(reloj.getDelta(), 0.05);
  const v = (teclas.ShiftLeft ? 4.2 : 1.9) * dt;
  const f = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(0, yaw, 0));
  const r = new THREE.Vector3(1, 0, 0).applyEuler(new THREE.Euler(0, yaw, 0));
  if (teclas.KeyW || teclas.ArrowUp) camara.position.addScaledVector(f, v);
  if (teclas.KeyS || teclas.ArrowDown) camara.position.addScaledVector(f, -v);
  if (teclas.KeyA || teclas.ArrowLeft) camara.position.addScaledVector(r, -v);
  if (teclas.KeyD || teclas.ArrowRight) camara.position.addScaledVector(r, v);
  // el andén manda: no se puede atravesar el suelo ni salir por la pared
  camara.position.y = Math.max(1.55, Math.min(2.2, camara.position.y));
  camara.position.x = Math.max(-5.5, Math.min(34.5, camara.position.x));
  camara.position.z = Math.max(-4.25, Math.min(-0.65, camara.position.z));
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

import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';

// Окружение здания: времена года, поле, деревья, дорога, машины и птицы.
// Машины и птицы движутся интегрированием сил (скорость/ускорение/импульс),
// а не перестановкой по заранее заданным точкам.

const UP = new THREE.Vector3(0, 1, 0);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mix = (a, b, t) => a + (b - a) * t;

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ---------------------------------------------------------------- времена года
const SEASON_DATA = {
  spring: {
    label: 'Весна',
    sky: 0xa9d2ee, fogNear: 140, fogFar: 410,
    hemiSky: 0xe9f4ff, hemiGround: 0x50633f,
    sunColor: 0xfff2d8, sunPower: 2.05, sunPos: [45, 62, 35],
    grass: 0x3c603b, roadSnow: 0,
    leaf: 0x83bd5c, needle: 0x47704a, leafScale: 0.72,
   
    snow: 0, precipitation: 'petals', birdShare: 0.9, sway: 1.1,
  },
  summer: {
    label: 'Лето',
    sky: 0x82c3ee, fogNear: 160, fogFar: 430,
    hemiSky: 0xe7f4ff, hemiGround: 0x415a37,
    sunColor: 0xfff3df, sunPower: 2.3, sunPos: [50, 78, 28],
    grass: 0x3f6f3c, roadSnow: 0,
    leaf: 0x3f8f45, needle: 0x356b43, leafScale: 1,
   
    snow: 0, precipitation: 'none', birdShare: 1, sway: 0.8,
  },
  autumn: {
    label: 'Осень',
    sky: 0xb9c2c9, fogNear: 115, fogFar: 380,
    hemiSky: 0xe6e9ee, hemiGround: 0x615340,
    sunColor: 0xffd7a0, sunPower: 1.75, sunPos: [38, 46, 24],
    grass: 0x61583a, roadSnow: 0,
    leaf: 0xc87335, needle: 0x3b6140, leafScale: 0.88,
   
    snow: 0, precipitation: 'leaves', birdShare: 0.75, sway: 1.5,
  },
  winter: {
    label: 'Зима',
    sky: 0xb9d2e8, fogNear: 95, fogFar: 350,
    hemiSky: 0xdceaf8, hemiGround: 0x76889a,
    sunColor: 0xe8f1ff, sunPower: 1.45, sunPos: [34, 38, 20],
    grass: 0xdfe8f1, roadSnow: 0.62,
    leaf: 0x7a7163, needle: 0x2f5b42, leafScale: 0.06,
   
    snow: 1, precipitation: 'snow', birdShare: 0.4, sway: 0.35,
  },
};

const COLOR_KEYS = ['sky', 'hemiSky', 'hemiGround', 'sunColor', 'grass', 'leaf', 'needle'];
const NUMBER_KEYS = ['fogNear', 'fogFar', 'sunPower', 'roadSnow', 'leafScale', 'snow', 'birdShare', 'sway'];

function makePalette(name) {
  const src = SEASON_DATA[name];
  const p = { label: src.label, precipitation: src.precipitation, sunPos: new THREE.Vector3(...src.sunPos) };
  for (const k of COLOR_KEYS) p[k] = new THREE.Color(src[k]);
  for (const k of NUMBER_KEYS) p[k] = src[k];
  return p;
}

function approachPalette(cur, target, dt) {
  const t = 1 - Math.exp(-dt * 1.4);
  for (const k of COLOR_KEYS) cur[k].lerp(target[k], t);
  for (const k of NUMBER_KEYS) cur[k] = mix(cur[k], target[k], t);
  cur.sunPos.lerp(target.sunPos, t);
}

// ---------------------------------------------------------------- материал/геометрия
const mat = (hex, opts = {}) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.85, ...opts });

function roadTexture() {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 512;
  const c = cv.getContext('2d');
  c.fillStyle = '#3a4149';
  c.fillRect(0, 0, 256, 512);
  const r = seeded(7);
  for (let i = 0; i < 1400; i++) {
    const v = Math.floor(52 + r() * 26);
    c.fillStyle = `rgb(${v},${v + 3},${v + 6})`;
    c.fillRect(r() * 256, r() * 512, 2, 2);
  }
  // заплатки асфальта
  for (let i = 0; i < 8; i++) {
    const v = Math.floor(58 + r() * 18);
    c.fillStyle = `rgba(${v},${v + 2},${v + 4},0.35)`;
    c.fillRect(24 + r() * 180, r() * 512, 30 + r() * 40, 18 + r() * 28);
  }
  // края и разметка
  c.fillStyle = '#d7dde3';
  c.fillRect(13, 0, 6, 512);
  c.fillRect(237, 0, 6, 512);
  c.fillStyle = '#e6c45b';
  for (let y = 0; y < 512; y += 100) c.fillRect(124, y, 8, 54);
 
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

function fieldTexture() {
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 128;
  const c = cv.getContext('2d');
  c.fillStyle = '#ffffff';
  c.fillRect(0, 0, 128, 128);
  c.fillStyle = 'rgba(70,45,20,0.18)';
  for (let x = 0; x < 128; x += 16) c.fillRect(x, 0, 4, 128);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  return tex;
}

// ---------------------------------------------------------------- основная функция
export function createWorld(scene, { sun, hemi, ground }) {
  const root = new THREE.Group();
  scene.add(root);

  const groups = {
    trees: new THREE.Group(),
    road: new THREE.Group(),
    houses: new THREE.Group(),
    birds: new THREE.Group(),
    weather: new THREE.Group(),
    sun: new THREE.Group(),
    grass: new THREE.Group(),
    playground: new THREE.Group(),
  };
  Object.values(groups).forEach(g => root.add(g));

  // --- дорога: замкнутый контур вокруг здания ---
  const curve = new THREE.CatmullRomCurve3([
    [-72, -58], [-35, -60], [10, -60], [55, -60], [95, -56], [115, -40],
    [118, -10], [118, 20], [112, 48], [90, 62], [50, 64], [10, 64],
    [-30, 64], [-70, 58], [-88, 40], [-92, 12], [-92, -18], [-86, -42],
  ].map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal');
  const ROAD_LENGTH = curve.getLength();
  const ROAD_HALF = 5.0;
  const LANE_OFFSET = 2.5;
  const ROAD_Y = 0.035;

  function ribbonGeometry(offsetY, halfWidth) {
    const N = 400;
    const pos = new Float32Array((N + 1) * 2 * 3);
    const uv = new Float32Array((N + 1) * 2 * 2);
    const idx = [];
    for (let i = 0; i <= N; i++) {
      const u = i / N === 1 ? 0.999999 : i / N;
      const p = curve.getPointAt(u);
      const t = curve.getTangentAt(u).normalize();
      const right = new THREE.Vector3(-t.z, 0, t.x);
      const a = p.clone().addScaledVector(right, -halfWidth);
      const b = p.clone().addScaledVector(right, halfWidth);
      pos.set([a.x, offsetY, a.z], i * 6);
      pos.set([b.x, offsetY, b.z], i * 6 + 3);
      uv.set([0, u], i * 4);
      uv.set([1, u], i * 4 + 2);
      if (i < N) {
        const k = i * 2;
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  const roadTex = roadTexture();
  roadTex.repeat.set(1, ROAD_LENGTH / 18);
  const roadMat = new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.96, metalness: 0 });
  groups.road.add(new THREE.Mesh(ribbonGeometry(0.035, ROAD_HALF), roadMat));
  const snowRoadMat = new THREE.MeshStandardMaterial({
    color: 0xf2f7fc, roughness: 1, transparent: true, opacity: 0, depthWrite: false,
  });
  groups.road.add(new THREE.Mesh(ribbonGeometry(0.055, ROAD_HALF - 0.15), snowRoadMat));

  function laneFrame(u, lane) {
    const w = ((u % 1) + 1) % 1;
    const cu = lane === 1 ? w : 1 - w;
    const p = curve.getPointAt(cu === 1 ? 0 : cu);
    const dir = curve.getTangentAt(cu === 1 ? 0 : cu).normalize().multiplyScalar(lane);
    const right = new THREE.Vector3(-dir.z, 0, dir.x);
    return { pos: p.clone().addScaledVector(right, LANE_OFFSET), dir };
  }

  // --- поле ---
  const dummy = new THREE.Object3D();

  // --- деревья ---
  const foliageMat = mat(0x3f8f45, { roughness: 1 });
  const foliageDarkMat = mat(0x2f7a3a, { roughness: 1 });
  const needleMat = mat(0x356b43, { roughness: 1 });
  const needleDarkMat = mat(0x2b5938, { roughness: 1 });
  const snowMat = mat(0xf4f8fc, { roughness: 1, transparent: true, opacity: 0.96 });
  const leafMeshes = [];
  const snowCaps = [];
  const treeList = [];
  const roadSamples = [];
  for (let i = 0; i < 120; i++) roadSamples.push(curve.getPointAt(i / 120));

  function freeSpot(x, z) {
    if (x < -140 || x > 140 || z < -135 || z > 135) return false;
    if (x > -36 && x < 76 && z > -24 && z < 23) return false;
    return roadSamples.every(p => Math.hypot(p.x - x, p.z - z) > ROAD_HALF + 4.0);
  }

  // --- машины ---
  const tireMat = mat(0x171b1f, { roughness: 1 });
  const hubMat = mat(0xb8c2cc, { metalness: 0.6, roughness: 0.35 });
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xfff5cf, emissive: 0xffe6a0, emissiveIntensity: 2.4, roughness: 0.25,
  });
  const headlightChromeMat = mat(0xc9d2db, { roughness: 0.2, metalness: 0.85 });
  const headlightBeamMat = new THREE.MeshBasicMaterial({
    color: 0xffedbd, transparent: true, opacity: 0.018, depthWrite: false,
    side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  });
  const headlightBeamGeo = new THREE.ConeGeometry(1.45, 10, 14, 1, true);
  const headlightSpots = [];
  function addHeadlights(parent, frontZ, xPositions, beamLength = 10) {
    for (const x of xPositions) {
      const ring = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.2, 0.03), headlightChromeMat);
      ring.position.set(x, 0.82, frontZ - 0.02);
      parent.add(ring);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.08), lampMat);
      lamp.position.set(x, 0.82, frontZ);
      parent.add(lamp);

      const beam = new THREE.Mesh(headlightBeamGeo, headlightBeamMat);
      beam.position.set(x, 0.72, frontZ + beamLength / 2);
      beam.rotation.x = -Math.PI / 2; // вершина у фары, широкий край — впереди
      parent.add(beam);
    }

    // Направленный свет от пары фар; цель находится впереди автомобиля.
    const spot = new THREE.SpotLight(0xffedc4, 0, beamLength + 24, Math.PI / 7, 0.6, 1.35);
    spot.position.set(0, 0.86, frontZ);
    spot.target.position.set(0, 0.22, frontZ + beamLength + 12);
    spot.castShadow = false;
    parent.add(spot, spot.target);
    headlightSpots.push(spot);
  }
  const CAR_LENGTH = 4.1;
  const WHEELBASE = 2.7;
  const WHEEL_R = 0.42;
  const ENGINE_ACC = 3.4;       // м/с² — разгон
  const BRAKE_ACC = 6.5;        // м/с² — торможение
  const DRAG_K = 0.0011;        // аэродинамическое сопротивление
  const ROLL_RES = 0.18;        // сопротивление качению
  const CORNER_G = 4.2;         // предел бокового ускорения, м/с²
  const MAX_STEER = 0.55;       // радиан
  const STEER_RATE = 2.6;       // радиан/с — скорость руля
  const carColors = [0xe05a4a, 0x2f7fd1, 0xe3bc52, 0x45a579, 0xf0f3f6, 0x8e6bb8, 0xe7803a, 0x3c9fa5];
  const cars = [];

  function makeCar(index, lane, u) {
    const group = new THREE.Group();
    group.userData.animated = true; // машины ездят — не сливаем в статику
    const chassis = new THREE.Group();
    group.add(chassis);
    const paint = mat(carColors[index % carColors.length], { roughness: 0.35, metalness: 0.35 });
    const darkTrim = mat(0x1b2026, { roughness: 0.7, metalness: 0.2 });
    const glass = mat(0x27333d, { roughness: 0.12, metalness: 0.45, transparent: true, opacity: 0.85 });
    // нижняя платформа/кузов
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.52, 4.35), paint);
    base.position.y = 0.72;
    chassis.add(base);
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.34, 1.45), paint);
    hood.position.set(0, 0.93, 1.25);
    chassis.add(hood);
    const trunk = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.32, 1.0), paint);
    trunk.position.set(0, 0.94, -1.45);
    chassis.add(trunk);
    const bumperF = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.22, 0.28), darkTrim);
    bumperF.position.set(0, 0.58, 2.16);
    chassis.add(bumperF);
    const bumperR = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.22, 0.28), darkTrim);
    bumperR.position.set(0, 0.58, -2.16);
    chassis.add(bumperR);
    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.22, 0.05), darkTrim);
    grille.position.set(0, 0.72, 2.19);
    chassis.add(grille);

    // кабина
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.62, 1.85), glass);
    cabin.position.set(0, 1.28, -0.15);
    chassis.add(cabin);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.1, 1.55), paint);
    roof.position.set(0, 1.63, -0.2);
    chassis.add(roof);
    const pillarMat = darkTrim;
    for (const [x, z, sx, sz] of [[-0.78, 0.55, 0.08, 0.12], [0.78, 0.55, 0.08, 0.12], [-0.78, -0.95, 0.08, 0.12], [0.78, -0.95, 0.08, 0.12]]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(sx, 0.62, sz), pillarMat);
      p.position.set(x, 1.28, z);
      chassis.add(p);
    }

    // зеркала
    for (const side of [-1, 1]) {
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 0.2), paint);
      mirror.position.set(side * 0.98, 1.08, 0.55);
      chassis.add(mirror);
    }

    // фары и лучи ближнего света
    addHeadlights(chassis, 2.2, [-0.62, 0.62], 10);
    const brakeMat = new THREE.MeshStandardMaterial({
      color: 0x8e2c25, emissive: 0xff2b1b, emissiveIntensity: 0.2, roughness: 0.4,
    });
    for (const x of [-0.62, 0.62]) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.08), brakeMat);
      lamp.position.set(x, 0.84, -2.18);
      chassis.add(lamp);
    }
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.2, 0.04), mat(0xe7ebf0, { roughness: 0.6 }));
    plate.position.set(0, 0.62, -2.19);
    chassis.add(plate);

    // колёса
    const wheels = [];
    for (const x of [-1.02, 1.02]) {
      for (const z of [1.38, -1.38]) {
        const pivot = new THREE.Group();
        pivot.position.set(x, WHEEL_R, z);
        const spin = new THREE.Group();
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.28, 16), tireMat);
        wheel.rotation.z = Math.PI / 2;
        spin.add(wheel);
        const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.3, 12), hubMat);
        rim.rotation.z = Math.PI / 2;
        spin.add(rim);
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2;
          const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.2, 0.06), hubMat);
          spoke.position.set(x > 0 ? 0.16 : -0.16, Math.cos(a) * 0.09, Math.sin(a) * 0.09);
          spin.add(spoke);
        }
        pivot.add(spin);
        group.add(pivot);
        wheels.push({ pivot, spin, front: z > 0 });
      }
    }
    groups.road.add(group);

    const frame = laneFrame(u, lane);
    const car = {
      group, chassis, wheels, brakeMat,
      lane, u, speed: 7 + (index % 3) * 1.6,
      cruise: 12 + (index % 5) * 1.3,
      accel: ENGINE_ACC * (0.85 + (index % 3) * 0.08),
      pos: frame.pos.clone(),
      heading: Math.atan2(frame.dir.x, frame.dir.z),
      steer: 0, aLong: 0, aLat: 0,
      suspY: 0, suspV: 0, id: index * 1.7,
      length: CAR_LENGTH, wheelbase: WHEELBASE, maxSteer: MAX_STEER, steerRate: STEER_RATE,
    };
    car.pos.y = ROAD_Y;
    group.position.copy(car.pos);
    group.rotation.y = car.heading;
    cars.push(car);
  }

  const BUS_LENGTH = 8.8;
  const BUS_WHEELBASE = 5.8;
  function makeBus(index, lane, u) {
    const group = new THREE.Group();
    group.userData.animated = true; // машины ездят — не сливаем в статику
    const chassis = new THREE.Group();
    group.add(chassis);
    const paint = mat(index % 2 ? 0x2f7fd1 : 0xf2c14e, { roughness: 0.38, metalness: 0.2 });
    const darkTrim = mat(0x1b2026, { roughness: 0.7, metalness: 0.2 });
    const glass = mat(0x7ec7e6, { roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.65 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.35, 1.65, BUS_LENGTH), paint);
    body.position.y = 1.35;
    chassis.add(body);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.12, BUS_LENGTH - 0.2), darkTrim);
    roof.position.y = 2.23;
    chassis.add(roof);
    for (let i = 0; i < 6; i++) {
      const wx = i < 3 ? -0.82 : 0.82;
      const wz = -2.8 + (i % 3) * 2.2;
      const win = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.55), glass);
      win.position.set(wx, 1.55, wz);
      win.rotation.y = wx < 0 ? Math.PI / 2 : -Math.PI / 2;
      chassis.add(win);
    }
    const windshield = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.9), glass);
    windshield.position.set(0, 1.55, BUS_LENGTH / 2 + 0.01);
    chassis.add(windshield);
    const rearWin = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.7), glass);
    rearWin.position.set(0, 1.55, -BUS_LENGTH / 2 - 0.01);
    rearWin.rotation.y = Math.PI;
    chassis.add(rearWin);
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.3, 0.9), darkTrim);
    door.position.set(1.19, 1.05, 2.6);
    chassis.add(door);
    addHeadlights(chassis, BUS_LENGTH / 2 + 0.02, [-0.75, 0.75], 12);
    const brakeMat = new THREE.MeshStandardMaterial({
      color: 0x8e2c25, emissive: 0xff2b1b, emissiveIntensity: 0.2, roughness: 0.4,
    });
    for (const x of [-0.8, 0.8]) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.16, 0.08), brakeMat);
      lamp.position.set(x, 0.95, -BUS_LENGTH / 2 - 0.01);
      chassis.add(lamp);
    }

    const wheels = [];
    for (const x of [-1.12, 1.12]) {
      for (const z of [2.9, -2.9]) {
        const pivot = new THREE.Group();
        pivot.position.set(x, WHEEL_R, z);
        const spin = new THREE.Group();
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.32, 16), tireMat);
        wheel.rotation.z = Math.PI / 2;
        spin.add(wheel);
        const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.34, 12), hubMat);
        rim.rotation.z = Math.PI / 2;
        spin.add(rim);
        pivot.add(spin);
        group.add(pivot);
        wheels.push({ pivot, spin, front: z > 0 });
      }
    }
    groups.road.add(group);

    const frame = laneFrame(u, lane);
    const car = {
      group, chassis, wheels, brakeMat,
      lane, u, speed: 6 + (index % 2) * 0.8,
      cruise: 9.5 + (index % 2) * 0.8,
      accel: ENGINE_ACC * 0.7,
      pos: frame.pos.clone(),
      heading: Math.atan2(frame.dir.x, frame.dir.z),
      steer: 0, aLong: 0, aLat: 0,
      suspY: 0, suspV: 0, id: 100 + index * 1.7,
      length: BUS_LENGTH, wheelbase: BUS_WHEELBASE, maxSteer: 0.45, steerRate: 2.0,
      isBus: true,
    };
    car.pos.y = ROAD_Y;
    group.position.copy(car.pos);
    group.rotation.y = car.heading;
    cars.push(car);
  }

  for (let i = 0; i < 5; i++) {
    makeCar(i, 1, i / 5 + 0.02);
    makeCar(i + 5, -1, i / 5 + 0.12);
  }
  // --- парковка автобусов на территории школы: 5 мест, 2 запасных автобуса стоят ---
  function makeParkedBus(x, z, ry, color = 0x2f7fd1) {
    const g = new THREE.Group();
    g.position.set(x, ROAD_Y, z);
    g.rotation.y = ry;
    const paint = mat(color, { roughness: 0.38, metalness: 0.2 });
    const darkTrim = mat(0x1b2026, { roughness: 0.7, metalness: 0.2 });
    const glass = mat(0x7ec7e6, { roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.65 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.35, 1.65, BUS_LENGTH), paint);
    body.position.y = 1.35;
    g.add(body);
    addHeadlights(g, BUS_LENGTH / 2 + 0.02, [-0.75, 0.75], 8);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.12, BUS_LENGTH - 0.2), darkTrim);
    roof.position.y = 2.23;
    g.add(roof);
    for (let i = 0; i < 6; i++) {
      const wx = i < 3 ? -0.82 : 0.82;
      const wz = -2.8 + (i % 3) * 2.2;
      const win = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.55), glass);
      win.position.set(wx, 1.55, wz);
      win.rotation.y = wx < 0 ? Math.PI / 2 : -Math.PI / 2;
      g.add(win);
    }
    const windshield = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.9), glass);
    windshield.position.set(0, 1.55, BUS_LENGTH / 2 + 0.01);
    g.add(windshield);
    for (const xw of [-1.12, 1.12]) {
      for (const zw of [2.9, -2.9]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.32, 16), tireMat);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(xw, WHEEL_R, zw);
        g.add(wheel);
      }
    }
    groups.road.add(g);
  }

  function addBusParkingSpot(x, z, ry, index, occupied = false) {
    const g = new THREE.Group();
    g.position.set(x, 0.02, z);
    g.rotation.y = ry;
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 10.5), mat(0x59646f, { roughness: 1 }));
    pad.rotation.x = -Math.PI / 2;
    pad.position.y = 0.01;
    g.add(pad);
    const stripeMat = mat(0xe8edf2, { roughness: 0.8 });
    for (const sx of [-1.65, 1.65]) {
      const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 9.8), stripeMat);
      stripe.rotation.x = -Math.PI / 2;
      stripe.position.set(sx, 0.02, 0);
      g.add(stripe);
    }
    const labelCv = document.createElement('canvas');
    labelCv.width = 128; labelCv.height = 128;
    const lc = labelCv.getContext('2d');
    lc.fillStyle = '#2f7fd1';
    lc.fillRect(0, 0, 128, 128);
    lc.fillStyle = '#fff';
    lc.font = 'bold 72px Arial';
    lc.textAlign = 'center'; lc.textBaseline = 'middle';
    lc.fillText('P' + index, 64, 68);
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(1.2, 1.2),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(labelCv), transparent: true })
    );
    label.rotation.x = -Math.PI / 2;
    label.position.set(0, 0.025, -4.2);
    g.add(label);
    groups.road.add(g);
    if (occupied) makeParkedBus(x, z, ry, index % 2 ? 0xf2c14e : 0x2f7fd1);
  }

  // 5 парковок на территории школы, 2 запасных автобуса стоят
  const busParkBaseX = -28;
  const busParkZ = 30;
  for (let i = 0; i < 5; i++) {
    addBusParkingSpot(busParkBaseX + i * 4.2, busParkZ, 0, i + 1, i < 2);
  }

  function updateCars(dt, t) {
    for (const car of cars) {
      const wb = car.wheelbase || WHEELBASE;
      const maxSteer = car.maxSteer || MAX_STEER;
      const steerRate = car.steerRate || STEER_RATE;
      const look = clamp(5 + car.speed * 1.1, 7, 22);
      const target = laneFrame(car.u + look / ROAD_LENGTH, car.lane).pos;
      const dx = target.x - car.pos.x, dz = target.z - car.pos.z;
      const err = Math.atan2(Math.sin(Math.atan2(dx, dz) - car.heading),
        Math.cos(Math.atan2(dx, dz) - car.heading));
      const wantedSteer = clamp(Math.atan2(2 * wb * Math.sin(err), look), -maxSteer, maxSteer);
      car.steer += clamp(wantedSteer - car.steer, -steerRate * dt, steerRate * dt);

      const fwd = new THREE.Vector3(Math.sin(car.heading), 0, Math.cos(car.heading));
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      const curvature = Math.tan(car.steer) / wb;
      const vCorner = Math.sqrt(CORNER_G / Math.max(0.0002, Math.abs(curvature)));
      let vTarget = Math.min(car.cruise, vCorner);

      // дистанция до машины впереди в той же полосе: безопасный интервал + время реакции
      let leaderBrake = 0;
      for (const other of cars) {
        if (other === car || other.lane !== car.lane) continue;
        const rel = other.pos.clone().sub(car.pos);
        const ahead = rel.dot(fwd);
        const lateral = Math.abs(rel.dot(right));
        if (ahead <= 0 || ahead > 38 || lateral > 2.8) continue;
        const gap = ahead - (car.length / 2 + (other.length || CAR_LENGTH) / 2);
        const safe = 4.8 + car.speed * 1.05;
        if (gap < safe) leaderBrake = Math.max(leaderBrake, clamp((safe - gap) / safe, 0, 1));
        vTarget = Math.min(vTarget, other.speed + (gap - safe) * 0.3);
      }
      vTarget = Math.max(0, vTarget);

      let throttle = 0, brake = 0;
      if (car.speed < vTarget - 0.25) throttle = clamp((vTarget - car.speed) * 0.5, 0, 1);
      else if (car.speed > vTarget + 0.25) brake = clamp((car.speed - vTarget) * 0.35, 0, 1);
      brake = Math.max(brake, leaderBrake);
      const a = throttle * car.accel - brake * BRAKE_ACC
        - DRAG_K * car.speed * car.speed - ROLL_RES;
      car.speed = Math.max(0, car.speed + a * dt);
      car.aLong = a;
      car.aLat = car.speed * car.speed * curvature;

      // кинематическая велосипедная модель: поворот задаётся рулём и колесной базой
      car.heading += (car.speed / wb) * Math.tan(car.steer) * dt;
      car.pos.addScaledVector(fwd, car.speed * dt);
      car.pos.y = ROAD_Y;
      car.u += (car.speed * dt) / ROAD_LENGTH;
      car.u %= 1;

      // жёсткое удержание на дороге/полосе
      const lane = laneFrame(car.u, car.lane);
      const laneRight = new THREE.Vector3(-lane.dir.z, 0, lane.dir.x);
      const lateral = car.pos.clone().sub(lane.pos).dot(laneRight);
      const maxLat = Math.min(0.35, ROAD_HALF - 1.3); // не выезжать за край дороги
      const clampedLat = clamp(lateral, -maxLat, maxLat);
      car.pos.copy(lane.pos).addScaledVector(laneRight, clampedLat);
      car.pos.y = ROAD_Y;
      const laneHeading = Math.atan2(lane.dir.x, lane.dir.z);
      const headingErr = Math.atan2(Math.sin(car.heading - laneHeading), Math.cos(car.heading - laneHeading));
      car.heading -= clamp(headingErr, -2.5 * dt, 2.5 * dt);

      // подвеска: пружина с демпфером и неровности дороги
      const s = car.u * ROAD_LENGTH;
      const bump = Math.sin(s * 0.85 + car.id) * 0.07 + Math.sin(s * 2.4) * 0.02;
      car.suspV += (-48 * car.suspY - 9 * car.suspV + bump * 34) * dt;
      car.suspY = clamp(car.suspY + car.suspV * dt, -0.12, 0.12);
      car.chassis.position.y = car.suspY;
      car.chassis.rotation.x = mix(car.chassis.rotation.x, clamp(-a * 0.012, -0.06, 0.06), Math.min(1, dt * 5));
      car.chassis.rotation.z = mix(car.chassis.rotation.z, clamp(-car.aLat * 0.012, -0.09, 0.09), Math.min(1, dt * 5));
      car.brakeMat.emissiveIntensity = 0.2 + brake * 2.2;

      for (const w of car.wheels) {
        w.spin.rotation.x += (car.speed / WHEEL_R) * dt;
        if (w.front) w.pivot.rotation.y = car.steer;
      }
      car.group.position.copy(car.pos);
      car.group.rotation.y = car.heading;
    }
  }

  // --- птицы ---
  const birdColors = [0x4a5568, 0x7b8492, 0x9a7a5f, 0xd8dde3, 0x5c6b73];
  const birds = [];
  const br = seeded(555);
  const beakMat = mat(0xe0a23c);
  const eyeMat = mat(0x11151a);

  function makeBird(index) {
    const g = new THREE.Group();
    const baseColor = birdColors[index % birdColors.length];
    const bodyMat = new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.9 });
    const headMat = new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.9 });
    const wingMat = new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.9 });
    const tailMat = new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.9 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), bodyMat);
    body.scale.set(1, 0.8, 2.1);
    g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 6), headMat);
    head.position.set(0, 0.09, 0.42);
    g.add(head);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.2, 6), beakMat);
    beak.rotation.x = Math.PI / 2;
    beak.position.set(0, 0.07, 0.6);
    g.add(beak);
    for (const x of [-0.1, 0.1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.025, 6, 5), eyeMat);
      eye.position.set(x, 0.13, 0.52);
      g.add(eye);
    }
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.03, 0.4), tailMat);
    tail.position.set(0, 0, -0.55);
    g.add(tail);
    const wings = [];
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.18, 0.05, 0);
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.035, 0.48), wingMat);
      wing.position.set(side * 0.5, 0, 0);
      pivot.add(wing);
      g.add(pivot);
      wings.push({ pivot, side });
    }
    groups.birds.add(g);

    const a = br() * 6.28;
    const r = 6 + br() * 14;
    const pos = new THREE.Vector3(20 + Math.cos(a) * r, 24 + br() * 12, 8 + Math.sin(a) * r);
    const vel = new THREE.Vector3(-Math.sin(a) * 12, (br() - 0.5) * 1.5, Math.cos(a) * 12);
    g.position.copy(pos);
    return {
      group: g, wings, pos, vel, bank: 0,
      phase: br() * 6.28, targetY: 26 + br() * 12,
      plumage: { bodyMat, headMat, wingMat, tailMat, baseColor },
    };
  }
  const BIRD_COUNT = 16;
  for (let i = 0; i < BIRD_COUNT; i++) birds.push(makeBird(i));

  const avgVel = new THREE.Vector3();
  const wind = new THREE.Vector3();
  function updateBirds(dt, t) {
    avgVel.set(0, 0, 0);
    for (const b of birds) avgVel.add(b.vel);
    avgVel.divideScalar(birds.length);
    wind.set(Math.sin(t * 0.42) * 1.4, 0, Math.cos(t * 0.33) * 1.1);
    const center = new THREE.Vector3(
      20 + Math.cos(t * 0.085) * 46,
      30 + Math.sin(t * 0.13) * 6,
      8 + Math.sin(t * 0.07) * 42
    );

    for (const b of birds) {
      const speed = b.vel.length();
      const fwd = speed > 0.2 ? b.vel.clone().divideScalar(speed) : new THREE.Vector3(0, 0, 1);
      const right = new THREE.Vector3().crossVectors(fwd, UP).normalize();
      const up = new THREE.Vector3().crossVectors(right, fwd).normalize();

      // поведение стаи: cohesion / separation / alignment / высота / границы
      const desired = center.clone().sub(b.pos).multiplyScalar(0.013);
      desired.addScaledVector(avgVel.clone().sub(b.vel), 0.06);
      for (const o of birds) {
        if (o === b) continue;
        const d = b.pos.distanceTo(o.pos);
        if (d > 0.001 && d < 6.5) {
          desired.addScaledVector(b.pos.clone().sub(o.pos), ((6.5 - d) / d) * 0.7);
        }
      }
      desired.y += (b.targetY - b.pos.y) * 0.2;
      const horizontal = Math.hypot(b.pos.x - 12, b.pos.z - 8);
      if (horizontal > 105) {
        desired.x -= (b.pos.x - 12) * 0.02;
        desired.z -= (b.pos.z - 8) * 0.02;
      }
      if (b.pos.y < 9) desired.y += (9 - b.pos.y) * 0.8;

      // переворот в вираж: горизонтальная составляющая подъёмной силы поворачивает птицу
      const lateral = desired.dot(right);
      const wantedBank = clamp(lateral * 0.32, -1.05, 1.05);
      b.bank += (wantedBank - b.bank) * Math.min(1, dt * 2.6);

      // частота взмахов возрастает при потере скорости (запас подъёмной силы)
      b.phase += dt * (6.2 + clamp((8 - speed) * 0.8, 0, 4));
      const flap = Math.sin(b.phase);
      const stall = clamp(speed / 7, 0.28, 1);
      const altCorr = clamp((b.targetY - b.pos.y) * 0.025 - b.vel.y * 0.05, -0.35, 0.45);
      const liftMag = 0.086 * speed * speed * (0.72 + 0.35 * Math.max(0, flap)) * stall * (1 + altCorr);
      const liftDir = up.clone().multiplyScalar(Math.cos(b.bank)).addScaledVector(right, Math.sin(b.bank));

      const air = b.vel.clone().sub(wind);
      const airSpeed = air.length();
      const drag = air.multiplyScalar(-0.00036 * airSpeed);
      const thrustDir = fwd.clone().lerp(desired.clone().normalize(), 0.28).normalize();
      const thrust = thrustDir.multiplyScalar(0.035 + 0.1 * Math.max(0, flap));

      const force = new THREE.Vector3(0, -9.81, 0)
        .addScaledVector(liftDir, liftMag)
        .add(drag)
        .add(thrust);
      b.vel.addScaledVector(force, dt);
      b.pos.addScaledVector(b.vel, dt);
      if (b.pos.y < 2) {
        b.pos.y = 2;
        b.vel.y = Math.max(0, b.vel.y);
      }

      const pitch = clamp(Math.asin(clamp(b.vel.y / Math.max(speed, 1), -1, 1)), -0.5, 0.5);
      b.group.position.copy(b.pos);
      b.group.rotation.set(0, Math.atan2(b.vel.x, b.vel.z), 0);
      b.group.rotateZ(b.bank);
      b.group.rotateX(-pitch);
      const swing = 0.15 + 0.85 * flap;
      for (const w of b.wings) w.pivot.rotation.z = w.side * swing;
    }
  }

  // --- солнце (видимое светило) ---
  function sunTexture() {
    const cv = document.createElement('canvas');
    cv.width = 256; cv.height = 256;
    const c = cv.getContext('2d');
    const g = c.createRadialGradient(128, 128, 8, 128, 128, 128);
    g.addColorStop(0, 'rgba(255,255,245,1)');
    g.addColorStop(0.18, 'rgba(255,244,190,0.98)');
    g.addColorStop(0.45, 'rgba(255,210,90,0.45)');
    g.addColorStop(1, 'rgba(255,180,60,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
  const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: sunTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  sunSprite.scale.set(42, 42, 1);
  groups.sun.add(sunSprite);
  const sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: sunTexture(), transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  sunGlow.scale.set(90, 90, 1);
  groups.sun.add(sunGlow);

  // --- дома вокруг дороги ---
  const houseWallPalette = [
    0xe7dbc6, 0xc9d7e6, 0xd8c0a0, 0xcfe0c8, 0xe1c7c7, 0xd6ccb8,
    0xf2c94c, 0x7ec8e3, 0xa8d8b9, 0xf4a6a6, 0xc3b1e1, 0xf0b27a,
  ].map(c => mat(c));
  const houseRoofPalette = [
    0x8b4a3c, 0x5f6f82, 0x6f5a4a, 0x4f6a52, 0x7a6042,
    0xb35c44, 0x3f6f8f, 0x4f7a57, 0x7b5ea7, 0x8a6b3f,
  ].map(c => mat(c, { roughness: 0.95 }));
  const houseWindowMat = new THREE.MeshStandardMaterial({
    color: 0xfff0bf, emissive: 0xffd978, emissiveIntensity: 0.8, roughness: 0.2, metalness: 0.1,
  });
  const garlandWireMat = mat(0x24452f, { roughness: 0.9 });
  const garlandBulbMats = [
    new THREE.MeshStandardMaterial({ color: 0xffd978, emissive: 0xffa51e, emissiveIntensity: 1.2, roughness: 0.28 }),
    new THREE.MeshStandardMaterial({ color: 0xff7180, emissive: 0xe52e4c, emissiveIntensity: 1.1, roughness: 0.28 }),
    new THREE.MeshStandardMaterial({ color: 0x7de6bd, emissive: 0x20c982, emissiveIntensity: 1.1, roughness: 0.28 }),
    new THREE.MeshStandardMaterial({ color: 0x80d8ff, emissive: 0x269fe8, emissiveIntensity: 1.1, roughness: 0.28 }),
  ];
  const garlandBulbGeo = new THREE.SphereGeometry(0.085, 8, 6);
  const holidayGarlands = [];
  const houseDoorMat = mat(0x5e4738);
  function smokeTexture() {
    const cv = document.createElement('canvas');
    cv.width = 64; cv.height = 64;
    const c = cv.getContext('2d');
    const g = c.createRadialGradient(32, 32, 4, 32, 32, 30);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.5, 'rgba(220,220,220,0.35)');
    g.addColorStop(1, 'rgba(200,200,200,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
  const smokeTex = smokeTexture();
  const houseSizes = [
    { w: 6.2, d: 5.4, h: 4.2, roof: 2.2 },
    { w: 7.6, d: 6.4, h: 5.0, roof: 2.7 },
    { w: 9.2, d: 7.6, h: 5.8, roof: 3.2 },
  ];
  const houses = [];
  const placedHouses = [];

  function houseFree(x, z, w, d) {
    const r = Math.max(w, d) * 0.72;
    if (x < -135 + r || x > 135 - r || z < -125 + r || z > 125 - r) return false;
    if (x > -38 - r && x < 78 + r && z > -26 - r && z < 25 + r) return false; // здание
   
    for (const p of roadSamples) {
      if (Math.hypot(p.x - x, p.z - z) < ROAD_HALF + r + 2.2) return false;
    }
    for (const t of treeList) {
      const tr = 2.2 * t.group.scale.x;
      if (Math.hypot(t.group.position.x - x, t.group.position.z - z) < r + tr + 1.4) return false;
    }
    for (const h of placedHouses) {
      if (Math.hypot(h.x - x, h.z - z) < r + h.r + 2.0) return false;
    }
    return true;
  }

  function addHouse(hs, i) {
    const g = new THREE.Group();
    g.position.set(hs.x, 0, hs.z);
    g.rotation.y = hs.ry;
    const isLight = i % 2 === 0;
    const wallColor = new THREE.Color().setHSL((i * 0.137) % 1, isLight ? 0.18 : 0.22, isLight ? 0.78 : 0.28);
    const roofColor = new THREE.Color().setHSL((i * 0.137 + 0.53) % 1, 0.15, isLight ? 0.36 : 0.18);
    const wallM = new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.85 });
    const roofM = new THREE.MeshStandardMaterial({ color: roofColor, roughness: 0.95 });
    const trimM = mat(0xf0ede6, { roughness: 0.7 });
    const frameM = mat(0x4a3b30, { roughness: 0.85 });
    const stoneM = mat(0x8f8a83, { roughness: 1 });

    // фундамент
    const foundation = new THREE.Mesh(new THREE.BoxGeometry(hs.w + 0.25, 0.35, hs.d + 0.25), stoneM);
    foundation.position.y = 0.175;
    g.add(foundation);

    // стены
    const body = new THREE.Mesh(new THREE.BoxGeometry(hs.w, hs.h, hs.d), wallM);
    body.position.y = 0.35 + hs.h / 2;
    g.add(body);

    // карниз
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(hs.w + 0.35, 0.18, hs.d + 0.35), trimM);
    cornice.position.y = 0.35 + hs.h + 0.09;
    g.add(cornice);

    // двускатная крыша со свесом (скаты, карниз, конёк, фронтоны)
    const eaveY = 0.35 + hs.h;        // верх стен
    const rise = hs.roof;             // высота конька над стенами
    const over = 0.55;                // свес крыши за стену
    const halfSpan = hs.d / 2 + over; // расстояние от конька до карниза
    const slopeLen = Math.hypot(halfSpan, rise);
    const slopeA = Math.atan2(rise, halfSpan);
    const roofW = hs.w + over * 2;
    const ridgeY = eaveY + rise;
    for (const side of [1, -1]) {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(roofW, 0.16, slopeLen), roofM);
      slab.position.set(0, eaveY + rise / 2, side * halfSpan / 2);
      slab.rotation.x = side * slopeA;
      g.add(slab);
      // карнизная доска по нижнему краю ската
      const fascia = new THREE.Mesh(new THREE.BoxGeometry(roofW, 0.2, 0.1), trimM);
      fascia.position.set(0, eaveY - 0.05, side * halfSpan);
      g.add(fascia);
    }
    // конёк
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(roofW, 0.14, 0.34), roofM);
    ridge.position.set(0, ridgeY + 0.05, 0);
    g.add(ridge);
    // фронтоны — треугольные стены под коньком
    const gableShape = new THREE.Shape();
    gableShape.moveTo(-hs.d / 2, 0);
    gableShape.lineTo(hs.d / 2, 0);
    gableShape.lineTo(0, rise);
    gableShape.closePath();
    const gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 0.16, bevelEnabled: false });
    for (const side of [1, -1]) {
      const gable = new THREE.Mesh(gableGeo, wallM);
      gable.rotation.y = Math.PI / 2;
      gable.position.set(side > 0 ? hs.w / 2 - 0.16 : -hs.w / 2, eaveY, 0);
      g.add(gable);
    }

    // дверь + крыльцо
    const porch = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.12, 1.0), stoneM);
    porch.position.set(0, 0.41, hs.d / 2 + 0.45);
    g.add(porch);
    const step = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.08, 0.5), stoneM);
    step.position.set(0, 0.3, hs.d / 2 + 0.85);
    g.add(step);
    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.45, 2.35, 0.12), frameM);
    doorFrame.position.set(0, 0.35 + 1.175, hs.d / 2 + 0.02);
    g.add(doorFrame);
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2.15, 0.14), houseDoorMat);
    door.position.set(0, 0.35 + 1.075, hs.d / 2 + 0.04);
    g.add(door);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), mat(0xd2b15a, { metalness: 0.7, roughness: 0.3 }));
    knob.position.set(0.42, 0.35 + 1.05, hs.d / 2 + 0.13);
    g.add(knob);

    // окна с рамами и ставнями
    const winXs = hs.w >= 8.5 ? [-hs.w * 0.28, 0, hs.w * 0.28] : [-hs.w * 0.24, hs.w * 0.24];
    const winYs = hs.h >= 5.5 ? [1.6, 3.2, 4.6] : [1.6, 3.2];
    for (const sx of winXs) {
      for (const sy of winYs) {
        if (sy > hs.h - 0.8) continue;
        const wy = 0.35 + sy;
        const frame = new THREE.Mesh(new THREE.BoxGeometry(1.28, 1.18, 0.1), trimM);
        frame.position.set(sx, wy, hs.d / 2 + 0.03);
        g.add(frame);
        const win = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 0.92), houseWindowMat.clone());
        win.position.set(sx, wy, hs.d / 2 + 0.09);
        g.add(win);
        for (const side of [-1, 1]) {
          const shutter = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.12, 0.06), frameM);
          shutter.position.set(sx + side * 0.72, wy, hs.d / 2 + 0.06);
          g.add(shutter);
        }
        const sill = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.07, 0.18), stoneM);
        sill.position.set(sx, wy - 0.58, hs.d / 2 + 0.11);
        g.add(sill);
      }
    }

    // Новогодние гирлянды на уличном фасаде: под карнизом и над входом.
    const garland = new THREE.Group();
    const bulbs = [];
    function addGarlandStrand(x0, x1, y, z, sag, bulbCount) {
      const points = [];
      const segments = Math.max(24, bulbCount * 3);
      for (let j = 0; j <= segments; j++) {
        const t = j / segments;
        points.push(new THREE.Vector3(
          x0 + (x1 - x0) * t,
          y - Math.sin(Math.PI * t) * sag,
          z,
        ));
      }
      const wire = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), segments, 0.018, 5, false),
        garlandWireMat,
      );
      garland.add(wire);

      for (let j = 0; j < bulbCount; j++) {
        const t = (j + 0.5) / bulbCount;
        const bulb = new THREE.Mesh(garlandBulbGeo, garlandBulbMats[(j + i) % garlandBulbMats.length]);
        bulb.position.set(
          x0 + (x1 - x0) * t,
          y - Math.sin(Math.PI * t) * sag,
          z + 0.035,
        );
        garland.add(bulb);
        bulbs.push(bulb);
      }
    }
    const facadeZ = hs.d / 2 + 0.2;
    addGarlandStrand(
      -hs.w / 2 + 0.28, hs.w / 2 - 0.28,
      eaveY - 0.12, facadeZ, 0.22, Math.max(10, Math.ceil(hs.w / 0.58)),
    );
    addGarlandStrand(-1.0, 1.0, 2.82, facadeZ + 0.025, 0.14, 6);
    g.add(garland);
    holidayGarlands.push({ group: garland, bulbs, phase: i * 0.73 });

    // труба — выходит из ската крыши
    const chX = hs.w * 0.28;
    const chZ = -hs.d * 0.12;
    const surfY = eaveY + rise * (1 - Math.abs(chZ) / halfSpan); // высота ската под трубой
    const chTop = Math.max(surfY + 1.25, ridgeY + 0.55);
    const chH = 1.9;
    const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.7, chH, 0.7), mat(0x8b756b));
    chimney.position.set(chX, chTop - chH / 2, chZ);
    g.add(chimney);
    const chimneyCap = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.12, 0.86), stoneM);
    chimneyCap.position.set(chX, chTop + 0.06, chZ);
    g.add(chimneyCap);

    // дым из трубы
    const smokePuffs = [];
    const smokeBase = new THREE.Vector3(chX, chTop + 0.25, chZ);
    for (let s = 0; s < 7; s++) {
      const sm = new THREE.SpriteMaterial({
        map: smokeTex, transparent: true, opacity: 0.45, depthWrite: false,
      });
      const sp = new THREE.Sprite(sm);
      sp.position.copy(smokeBase);
      sp.scale.setScalar(0.35);
      g.add(sp);
      smokePuffs.push({ sprite: sp, phase: s / 7, speed: 0.22 + (s % 3) * 0.03, drift: (s % 2 === 0 ? 1 : -1) * (0.08 + s * 0.01) });
    }

    // снег ложится на оба ската крыши
    const roofSnow = new THREE.Group();
    const snowRoofM = mat(0xf3f8fd, { roughness: 1 });
    const nY = Math.cos(slopeA), nZ = Math.sin(slopeA);
    for (const side of [1, -1]) {
      const sSlab = new THREE.Mesh(new THREE.BoxGeometry(roofW - 0.12, 0.1, slopeLen - 0.06), snowRoofM);
      sSlab.position.set(0, eaveY + rise / 2 + 0.13 * nY, side * (halfSpan / 2 + 0.13 * nZ));
      sSlab.rotation.x = side * slopeA;
      roofSnow.add(sSlab);
    }
    roofSnow.visible = false;
    g.add(roofSnow);
    groups.houses.add(g);
    houses.push({ group: g, windows: g.children.filter(c => c.isMesh && c.material.emissive), roofSnow, smokePuffs, smokeBase });
  }

  const hr = seeded(9102);
  let houseCount = 0;
  const houseTarget = 30;
  const samples = 72;
  for (let i = 0; i < samples && houseCount < houseTarget; i++) {
    const u = i / samples;
    const p = curve.getPointAt(u);
    const t = curve.getTangentAt(u).normalize();
    const right = new THREE.Vector3(-t.z, 0, t.x);
    const outward = new THREE.Vector3(p.x - 18, 0, p.z - 2);
    const side = outward.dot(right) >= 0 ? 1 : -1; // наружная сторона от центра
    const size = houseSizes[Math.floor(hr() * houseSizes.length)];
    const setback = ROAD_HALF + 7.5 + hr() * 6.5;
    const along = (hr() - 0.5) * 3.0;
    const x = p.x + right.x * side * setback + t.x * along;
    const z = p.z + right.z * side * setback + t.z * along;
    if (!houseFree(x, z, size.w, size.d)) continue;
    // фасад (локальная +Z, где дверь) смотрит к дороге
    const toRoadX = p.x - x;
    const toRoadZ = p.z - z;
    const ry = Math.atan2(toRoadX, toRoadZ) + (hr() - 0.5) * 0.18;
    const spec = { x, z, ...size, ry };
    addHouse(spec, houseCount);
    placedHouses.push({ x, z, r: Math.max(size.w, size.d) * 0.72 });
    houseCount++;
  }
  // второй ряд — реже, чуть дальше от дороги
  for (let i = 0; i < samples && houseCount < houseTarget; i++) {
    if (i % 3 !== 0) continue;
    const u = (i + 0.5) / samples;
    const p = curve.getPointAt(u);
    const t = curve.getTangentAt(u).normalize();
    const right = new THREE.Vector3(-t.z, 0, t.x);
    const outward = new THREE.Vector3(p.x - 18, 0, p.z - 2);
    const side = outward.dot(right) >= 0 ? 1 : -1;
    const size = houseSizes[Math.floor(hr() * houseSizes.length)];
    const setback = ROAD_HALF + 20 + hr() * 8;
    const x = p.x + right.x * side * setback + (hr() - 0.5) * 4;
    const z = p.z + right.z * side * setback + (hr() - 0.5) * 4;
    if (!houseFree(x, z, size.w, size.d)) continue;
    const toRoadX = p.x - x;
    const toRoadZ = p.z - z;
    const ry = Math.atan2(toRoadX, toRoadZ) + (hr() - 0.5) * 0.2;
    const spec = { x, z, ...size, ry };
    addHouse(spec, houseCount);
    placedHouses.push({ x, z, r: Math.max(size.w, size.d) * 0.72 });
    houseCount++;
  }

  // --- деревья за домами ---
  const trunkMat = mat(0x6b4b32, { roughness: 0.95 });
  function makeTree(x, z, conifer, scale) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.scale.setScalar(scale);
    const trunkH = conifer ? 4.4 : 4.0;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.48, trunkH, 8), trunkMat);
    trunk.position.y = trunkH / 2;
    g.add(trunk);
    if (conifer) {
      for (let i = 0; i < 4; i++) {
        const r = 2.5 - i * 0.5;
        const h = 2.2 - i * 0.15;
        const y = 3.0 + i * 1.1;
        const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h, 8), i % 2 ? needleDarkMat : needleMat);
        cone.position.y = y;
        g.add(cone);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.95, h * 0.45, 8), snowMat);
        cap.position.y = y + h * 0.28;
        cap.visible = false;
        g.add(cap);
        snowCaps.push({ mesh: cap, base: 1 });
      }
    } else {
      const canopy = [
        { x: 0, y: 5.0, z: 0, r: 2.0 },
        { x: 1.1, y: 4.6, z: 0.5, r: 1.5 },
        { x: -1.0, y: 4.6, z: -0.6, r: 1.45 },
        { x: 0.1, y: 5.8, z: -0.1, r: 1.35 },
      ];
      for (let i = 0; i < canopy.length; i++) {
        const c = canopy[i];
        const blob = new THREE.Mesh(new THREE.IcosahedronGeometry(c.r, 1), i % 2 ? foliageDarkMat : foliageMat);
        blob.position.set(c.x, c.y, c.z);
        g.add(blob);
        leafMeshes.push({ mesh: blob, base: blob.scale.y });
        const cap = new THREE.Mesh(new THREE.SphereGeometry(c.r * 0.92, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), snowMat);
        cap.position.set(c.x, c.y + c.r * 0.18, c.z);
        cap.scale.y = 0.45;
        cap.visible = false;
        g.add(cap);
        snowCaps.push({ mesh: cap, base: 1 });
      }
    }
    groups.trees.add(g);
    treeList.push({ group: g, phase: Math.random() * 6.28 });
  }

  const tr = seeded(2026);
  // 2-3 дерева на территории школы (не задевая здания/площадки/парковку/забор)
  const schoolTrees = [
    { x: -37, z: -10, conifer: false, scale: 0.9 },
    { x: -37, z: 12, conifer: true, scale: 0.85 },
    { x: -37, z: 20, conifer: false, scale: 0.75 },
    { x: 76.5, z: -10, conifer: false, scale: 0.8 },
    { x: 76.5, z: 12, conifer: true, scale: 0.85 },
    { x: 76.5, z: 20, conifer: false, scale: 0.75 },
  ];
  for (const t of schoolTrees) {
    if (!freeSpot(t.x, t.z)) continue;
    makeTree(t.x, t.z, t.conifer, t.scale);
  }

  // --- новогодняя ель во внутреннем дворе между школьными площадками ---
  const holidayTree = new THREE.Group();
  holidayTree.position.set(29.5, 0, 33.5);
  groups.playground.add(holidayTree);

  const treeTrunkMat = mat(0x68452d, { roughness: 1 });
  const treeGreenMats = [
    mat(0x0b5938, { roughness: 0.92 }),
    mat(0x0d6840, { roughness: 0.92 }),
    mat(0x084b32, { roughness: 0.92 }),
  ];
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.52, 3.2, 10), treeTrunkMat);
  trunk.position.y = 1.6;
  holidayTree.add(trunk);

  // Ярусные ветви дают силуэт высокой ели; вместе со звездой высота около 10.8 м.
  const treeTiers = [
    { r: 2.65, h: 4.0, y: 3.0 },
    { r: 2.25, h: 3.6, y: 4.7 },
    { r: 1.82, h: 3.2, y: 6.25 },
    { r: 1.38, h: 2.8, y: 7.7 },
    { r: 0.93, h: 2.4, y: 8.7 },
  ];
  treeTiers.forEach((tier, i) => {
    const bough = new THREE.Mesh(
      new THREE.ConeGeometry(tier.r, tier.h, 12, 1),
      treeGreenMats[i % treeGreenMats.length],
    );
    bough.position.y = tier.y;
    holidayTree.add(bough);
  });

  const baubleMats = [
    mat(0xc9283e, { roughness: 0.28, metalness: 0.35, emissive: 0x3b0508 }),
    mat(0xf2bd45, { roughness: 0.24, metalness: 0.55, emissive: 0x382305 }),
    mat(0x3b91cf, { roughness: 0.25, metalness: 0.35, emissive: 0x061d38 }),
  ];
  const baubleGeo = new THREE.SphereGeometry(0.19, 10, 8);
  const ornamentRings = [
    { y: 2.15, r: 2.28, count: 8 },
    { y: 3.65, r: 1.98, count: 8 },
    { y: 5.15, r: 1.62, count: 7 },
    { y: 6.65, r: 1.25, count: 6 },
    { y: 8.05, r: 0.85, count: 5 },
  ];
  ornamentRings.forEach((ring, ri) => {
    for (let i = 0; i < ring.count; i++) {
      const a = (i / ring.count) * Math.PI * 2 + ri * 0.42;
      const ornament = new THREE.Mesh(baubleGeo, baubleMats[(i + ri) % baubleMats.length]);
      ornament.position.set(Math.cos(a) * ring.r, ring.y, Math.sin(a) * ring.r);
      holidayTree.add(ornament);
    }
  });

  // Тёплая спираль гирлянды с небольшими светящимися лампочками.
  const bulbMats = [
    new THREE.MeshStandardMaterial({ color: 0xffe6a0, emissive: 0xffb52e, emissiveIntensity: 2.2, roughness: 0.3 }),
    new THREE.MeshStandardMaterial({ color: 0xff8a91, emissive: 0xe52e4c, emissiveIntensity: 1.8, roughness: 0.3 }),
    new THREE.MeshStandardMaterial({ color: 0x8fe6ff, emissive: 0x24a9e0, emissiveIntensity: 1.8, roughness: 0.3 }),
  ];
  const bulbGeo = new THREE.SphereGeometry(0.085, 8, 6);
  const bulbCount = 96;
  for (let i = 0; i < bulbCount; i++) {
    const t = i / (bulbCount - 1);
    const y = 1.45 + t * 7.65;
    const a = t * Math.PI * 2 * 7.5;
    const radius = 2.48 * (1 - t) + 0.12;
    const bulb = new THREE.Mesh(bulbGeo, bulbMats[i % bulbMats.length]);
    bulb.position.set(Math.cos(a) * radius, y, Math.sin(a) * radius);
    holidayTree.add(bulb);
  }

  // Объёмная золотая звезда на верхушке.
  const starShape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + i * Math.PI / 5;
    const r = i % 2 === 0 ? 0.62 : 0.28;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) starShape.moveTo(x, y);
    else starShape.lineTo(x, y);
  }
  starShape.closePath();
  const starMat = new THREE.MeshStandardMaterial({
    color: 0xffdf70, emissive: 0xffa900, emissiveIntensity: 1.5,
    metalness: 0.55, roughness: 0.28, side: THREE.DoubleSide,
  });
  const star = new THREE.Mesh(
    new THREE.ExtrudeGeometry(starShape, { depth: 0.12, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 1 }),
    starMat,
  );
  star.position.set(0, 10.15, 0);
  holidayTree.add(star);
  const treeGlow = new THREE.PointLight(0xffd477, 18, 18, 2);
  treeGlow.position.set(0, 5.2, 0);
  holidayTree.add(treeGlow);

  // --- остановки для людей (3 штуки вдоль дороги) ---
  function busStopSignTexture() {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const c = cv.getContext('2d');
    c.clearRect(0, 0, 128, 128);
    c.beginPath(); c.arc(64, 64, 60, 0, Math.PI * 2);
    c.fillStyle = '#1f6fb2'; c.fill();
    c.lineWidth = 7; c.strokeStyle = '#ffffff'; c.stroke();
    c.fillStyle = '#ffffff';
    c.font = 'bold 62px Arial'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('О', 64, 68);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
  const stopSignTex = busStopSignTexture();

  function addBusStop(u, side) {
    const p = curve.getPointAt(u);
    const t = curve.getTangentAt(u).normalize();
    const right = new THREE.Vector3(-t.z, 0, t.x);
    const pos = p.clone().addScaledVector(right, side * (ROAD_HALF + 2.4));
    const g = new THREE.Group();
    g.position.set(pos.x, 0, pos.z);
    const toRoad = right.clone().multiplyScalar(-side); // лицом к дороге
    g.rotation.y = Math.atan2(toRoad.x, toRoad.z);

    const slabM = mat(0xb9b3a8, { roughness: 1 });
    const panelM = mat(0x2f5f86, { roughness: 0.8 });
    const glassM = mat(0x9fd3e8, { roughness: 0.2, transparent: true, opacity: 0.4 });
    const woodM = mat(0x8a5a3b, { roughness: 0.9 });

    // площадка перед остановкой
    const pad = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.1, 2.8), slabM);
    pad.position.y = 0.05;
    g.add(pad);
    // задняя стена
    const back = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.3, 0.12), panelM);
    back.position.set(0, 1.3, -1.3);
    g.add(back);
    // боковые стёкла
    for (const sx of [-2.24, 2.24]) {
      const sideW = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.3, 2.5), glassM);
      sideW.position.set(sx, 1.3, -0.05);
      g.add(sideW);
    }
    // крыша со свесом + снег сверху зимой
    const roof = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.14, 3.1), panelM);
    roof.position.set(0, 2.5, -0.05);
    g.add(roof);
    const roofSnow = new THREE.Mesh(new THREE.BoxGeometry(5.1, 0.1, 3.0), snowMat);
    roofSnow.position.set(0, 2.62, -0.05);
    roofSnow.visible = false;
    g.add(roofSnow);
    snowCaps.push({ mesh: roofSnow, base: 1 });
    // скамейка
    const seat = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.1, 0.5), woodM);
    seat.position.set(0, 0.55, -0.95);
    g.add(seat);
    for (const lx of [-1.5, 1.5]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.5, 0.4), panelM);
      leg.position.set(lx, 0.3, -0.95);
      g.add(leg);
    }
    // столб с круглым знаком «О»
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 2.9, 8), mat(0xc9d2db, { metalness: 0.6, roughness: 0.35 }));
    pole.position.set(3.0, 1.45, 0.6);
    g.add(pole);
    const sign = new THREE.Mesh(new THREE.CircleGeometry(0.42, 24), new THREE.MeshStandardMaterial({
      map: stopSignTex, transparent: true, roughness: 0.6, side: THREE.DoubleSide,
    }));
    sign.position.set(3.0, 2.7, 0.6);
    g.add(sign);
    // табличка расписания на задней стене
    const sched = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.8), mat(0xf0ede6, { roughness: 0.7 }));
    sched.position.set(-1.5, 1.6, -1.23);
    g.add(sched);

    groups.road.add(g);
    return pos;
  }

  // подбор мест: мимо домов, школы, забора и друг друга
  const stopSpots = [];
  const stopCandidates = [];
  // три разных стороны дороги: север, юг, запад (+ запасные варианты)
  for (const u of [0.10, 0.50, 0.85, 0.25, 0.65, 0.0, 0.35, 0.70, 0.95, 0.15, 0.45, 0.75]) {
    stopCandidates.push([u, 1], [u, -1]);
  }
  for (const [u, side] of stopCandidates) {
    if (stopSpots.length >= 3) break;
    const p = curve.getPointAt(u);
    const t = curve.getTangentAt(u).normalize();
    const right = new THREE.Vector3(-t.z, 0, t.x);
    const pos = p.clone().addScaledVector(right, side * (ROAD_HALF + 2.4));
    if (pos.x < -135 || pos.x > 135 || pos.z < -130 || pos.z > 130) continue;
    if (pos.x > -46 && pos.x < 86 && pos.z > -32 && pos.z < 51) continue; // школьная территория
    if (placedHouses.some(h => Math.hypot(h.x - pos.x, h.z - pos.z) < h.r + 3.2)) continue;
    if (treeList.some(tr2 => Math.hypot(tr2.group.position.x - pos.x, tr2.group.position.z - pos.z) < 4.5)) continue;
    if (stopSpots.some(s => Math.hypot(s.x - pos.x, s.z - pos.z) < 25)) continue;
    addBusStop(u, side);
    stopSpots.push({ x: pos.x, z: pos.z });
  }

  // --- фонарные столбы по обеим сторонам дороги ---
  const streetLampMetal = mat(0x26323b, { roughness: 0.55, metalness: 0.55 });
  const streetLampBulbMat = new THREE.MeshStandardMaterial({
    color: 0xffe6ad, emissive: 0xffb94d, emissiveIntensity: 1.0, roughness: 0.25,
  });
  const streetLampLights = [];
  const STREET_LAMP_COUNT = 32;
  for (let i = 0; i < STREET_LAMP_COUNT; i++) {
    const u = (i + 0.5) / STREET_LAMP_COUNT;
    const p = curve.getPointAt(u);
    const tangent = curve.getTangentAt(u).normalize();
    const right = new THREE.Vector3(-tangent.z, 0, tangent.x);
    const side = i % 2 === 0 ? 1 : -1;
    const pos = p.clone().addScaledVector(right, side * (ROAD_HALF + 1.5));

    // У остановок оставляем свободное место, а остальные лампы равномерно идут вдоль трассы.
    if (stopSpots.some(s => Math.hypot(s.x - pos.x, s.z - pos.z) < 8.5)) continue;

    const lamp = new THREE.Group();
    lamp.position.set(pos.x, 0, pos.z);
    const inward = right.clone().multiplyScalar(-side);
    lamp.rotation.y = Math.atan2(inward.x, inward.z);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.34, 0.5, 10), streetLampMetal);
    base.position.y = 0.25;
    lamp.add(base);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.15, 7.0, 10), streetLampMetal);
    pole.position.y = 3.75;
    lamp.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 1.35), streetLampMetal);
    arm.position.set(0, 6.85, 0.58);
    lamp.add(arm);
    const fixture = new THREE.Mesh(
      new THREE.BoxGeometry(0.62, 0.16, 0.48),
      mat(0x35424b, { roughness: 0.5, metalness: 0.35 }),
    );
    fixture.position.set(0, 6.72, 1.12);
    lamp.add(fixture);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), streetLampBulbMat);
    bulb.position.set(0, 6.59, 1.12);
    lamp.add(bulb);

    const light = new THREE.PointLight(0xffdca0, 0, 38, 2);
    light.position.set(0, 6.45, 1.1);
    lamp.add(light);
    streetLampLights.push(light);
    groups.road.add(lamp);
  }

  // --- персонажи вне здания (FBX-модели с анимацией ходьбы) ---
  const fbxLoader = new FBXLoader();
  const characters = []; // обновляются в update()
  const charMixers = [];

  // маршруты только вне здания: свободные зоны школьного двора
  // (мимо площадок x 0..20 и 35..55, парковки x -30..-9.5, здания z<23 и забора z=43)
  const charRoutes = [
    [[-35, 37], [-3, 37], [-3, 41.5], [-35, 41.5]],  // северный левый двор (над парковкой)
    [[22, 27], [33, 27], [33, 40], [22, 40]],        // коридор между площадками
    [[58, 27], [74, 27], [74, 40], [58, 40]],        // правый двор
    [[-30, 24.3], [68, 24.3]],                       // вдоль фасада
    [[26.3, 41.5], [26.3, 24.3]],                    // от калитки к входу
    [[-8, 26], [-8, 41]],                            // между парковкой и площадкой
  ];
  const charFiles = ['principal', 'mteacher', 'fteacher', 'mstudent', 'wings03', 'wings04'];

  function makeSimpleFigure(idx) {
    // запасная фигурка, когда 3D-модель недоступна (например, один HTML-файл)
    const colors = [0x4f7cc0, 0xc0604f, 0x58a05c, 0xb08a3c, 0x7a5fa8, 0x4fa8a0];
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.22, 0.72, 6, 12),
      new THREE.MeshStandardMaterial({ color: colors[idx % colors.length], roughness: 1 }),
    );
    body.position.y = 1.02;
    g.add(body);
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 14, 12),
      new THREE.MeshStandardMaterial({ color: 0xe8c39e, roughness: 1 }),
    );
    head.position.y = 1.62;
    g.add(head);
    const legs = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.16, 0.5, 6, 10),
      new THREE.MeshStandardMaterial({ color: 0x2e3a4a, roughness: 1 }),
    );
    legs.position.y = 0.42;
    g.add(legs);
    return g;
  }

  function attachWalker(holder, mixer, route, idx) {
    // движение по замкнутому маршруту
    const pts = route.map(p => ({ x: p[0], z: p[1] }));
    let seg = 0;
    const speed = 1.05 + (idx % 3) * 0.15;
    holder.position.set(pts[0].x, 0, pts[0].z);
    holder.userData.animated = true; // персонажи ходят — их нельзя сливать в статику
    groups.playground.add(holder);
    characters.push({
      holder, mixer,
      update(dt) {
        const a = pts[seg];
        const b = pts[(seg + 1) % pts.length];
        const dx = b.x - a.x, dz = b.z - a.z;
        const len = Math.hypot(dx, dz) || 1;
        holder.position.x += (dx / len) * speed * dt;
        holder.position.z += (dz / len) * speed * dt;
        holder.rotation.y = Math.atan2(dx, dz);
        if (Math.hypot(b.x - holder.position.x, b.z - holder.position.z) < speed * dt + 0.05) {
          holder.position.set(b.x, 0, b.z);
          seg = (seg + 1) % pts.length;
        }
        if (mixer) mixer.update(dt);
      },
    });
  }

  function spawnCharacter(name, route, idx) {
    fbxLoader.load(`./assets/models/chars/${name}/${name}.fbx`, fbx => {
      const root = fbx;
      // нормируем высоту персонажа до ~1.75 м (в FBX единицы — сантиметры)
      const box = new THREE.Box3().setFromObject(root);
      const h = (box.max.y - box.min.y) || 180;
      const s = 1.75 / h;
      root.scale.setScalar(s);
      root.position.y = -box.min.y * s;
      root.traverse(o => {
        if (o.isMesh) {
          o.frustumCulled = false;
          o.castShadow = true;
        }
      });
      const holder = new THREE.Group();
      holder.add(root);

      // анимация ходьбы
      const mixer = new THREE.AnimationMixer(root);
      const clips = fbx.animations || [];
      const clip = clips.find(c => /walk/i.test(c.name)) || clips[0];
      if (clip) mixer.clipAction(clip).play();
      charMixers.push(mixer);
      attachWalker(holder, mixer, route, idx);
    }, undefined, () => {
      // модель недоступна (например, один HTML-файл) — простая фигурка
      attachWalker(makeSimpleFigure(idx), null, route, idx);
    });
  }

  charFiles.forEach((name, i) => spawnCharacter(name, charRoutes[i % charRoutes.length], i));
  // --- весенняя трава (растёт) ---
  const GRASS_COUNT = 2600;
  const grassGeo = new THREE.PlaneGeometry(0.12, 1);
  grassGeo.translate(0, 0.5, 0);
  const grassMat = new THREE.MeshStandardMaterial({
    color: 0x5f9b4f, roughness: 1, side: THREE.DoubleSide,
  });
  const grassMesh = new THREE.InstancedMesh(grassGeo, grassMat, GRASS_COUNT);
  grassMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  grassMesh.frustumCulled = false;
  const grassBase = [];
  const gr = seeded(4242);
  for (let i = 0; i < GRASS_COUNT; i++) {
    let x = 0, z = 0, ok = false;
    for (let tries = 0; tries < 20 && !ok; tries++) {
      x = -120 + gr() * 240;
      z = -120 + gr() * 240;
      const inHouse = placedHouses.some(h => Math.hypot(h.x - x, h.z - z) < h.r + 0.8);
      ok = !inHouse && freeSpot(x, z);
    }
    const s = 0.45 + gr() * 0.8;
    grassBase.push({ x, z, s, rot: gr() * Math.PI, phase: gr() * 6.28 });
    dummy.position.set(x, 0, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 0.001, 1);
    dummy.updateMatrix();
    grassMesh.setMatrixAt(i, dummy.matrix);
  }
  grassMesh.instanceMatrix.needsUpdate = true;
  groups.grass.add(grassMesh);
  let grassGrowth = 0.65; // 0..1, весной растёт

  // --- школьные площадки ---
  const playMat = mat(0xc8a97a, { roughness: 1 });
  const metalMat = mat(0x8ea0ad, { roughness: 0.45, metalness: 0.6 });
  const brightMats = [0xe05a5f, 0x4aa3df, 0x58b56b, 0xf2c14e, 0xf07f3c].map(c => mat(c, { roughness: 0.75 }));

  function addBench(parent, x, z, ry = 0) {
    const b = new THREE.Group();
    b.position.set(x, 0, z);
    b.rotation.y = ry;
    const seat = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.12, 0.55), mat(0x8a5a3b, { roughness: 0.9 }));
    seat.position.y = 0.52;
    b.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.55, 0.08), mat(0x8a5a3b, { roughness: 0.9 }));
    back.position.set(0, 0.82, -0.22);
    b.add(back);
    for (const sx of [-0.85, 0.85]) {
      for (const sz of [-0.18, 0.18]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.52, 0.08), metalMat);
        leg.position.set(sx, 0.26, sz);
        b.add(leg);
      }
    }
    parent.add(b);
  }

  function addSandbox(parent, x, z) {
    const s = new THREE.Group();
    s.position.set(x, 0, z);
    const border = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.25, 3.4), mat(0xa9784f, { roughness: 1 }));
    border.position.y = 0.125;
    s.add(border);
    const sand = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.16, 2.9), mat(0xe3c27a, { roughness: 1 }));
    sand.position.y = 0.16;
    s.add(sand);
    parent.add(s);
  }

  function addSwing(parent, x, z, ry = 0) {
    const sw = new THREE.Group();
    sw.position.set(x, 0, z);
    sw.rotation.y = ry;
    for (const sx of [-1.2, 1.2]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.6, 8), metalMat);
      pole.position.set(sx, 1.3, 0);
      sw.add(pole);
    }
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.5, 8), metalMat);
    top.rotation.z = Math.PI / 2;
    top.position.y = 2.55;
    sw.add(top);
    for (const sx of [-0.45, 0.45]) {
      for (const sz of [-0.16, 0.16]) {
        const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.6, 6), mat(0xdedede, { roughness: 0.8 }));
        rope.position.set(sx, 1.75, sz);
        sw.add(rope);
      }
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.05, 0.22), brightMats[sx > 0 ? 1 : 0]);
      seat.position.set(sx, 0.95, 0);
      sw.add(seat);
    }
    parent.add(sw);
  }

  function addSlide(parent, x, z, ry = 0) {
    const sl = new THREE.Group();
    sl.position.set(x, 0, z);
    sl.rotation.y = ry;
    const platform = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.1, 1.2), brightMats[3]);
    platform.position.y = 1.3;
    sl.add(platform);
    for (const [sx, sz] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.3, 6), metalMat);
      leg.position.set(sx, 0.65, sz);
      sl.add(leg);
    }
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.08, 2.4), brightMats[0]);
    ramp.position.set(0, 0.72, 1.55);
    ramp.rotation.x = -Math.PI / 5.5;
    sl.add(ramp);
    for (const sx of [-0.42, 0.42]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.18, 2.3), metalMat);
      rail.position.set(sx, 0.9, 1.55);
      rail.rotation.x = -Math.PI / 5.5;
      sl.add(rail);
    }
    const ladder = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.3, 0.08), metalMat);
    ladder.position.set(0, 0.65, -0.72);
    ladder.rotation.x = Math.PI / 10;
    sl.add(ladder);
    parent.add(sl);
  }

  function addPlayground(x, z, ry = 0) {
    const pg = new THREE.Group();
    pg.position.set(x, 0.02, z);
    pg.rotation.y = ry;
    const base = new THREE.Mesh(new THREE.PlaneGeometry(20, 14), playMat);
    base.rotation.x = -Math.PI / 2;
    base.position.y = 0.01;
    pg.add(base);
    const border = new THREE.Mesh(new THREE.BoxGeometry(20.4, 0.2, 0.25), mat(0x8a6a4a, { roughness: 1 }));
    border.position.set(0, 0.1, 7.1);
    pg.add(border);
    const border2 = border.clone(); border2.position.z = -7.1; pg.add(border2);
    const border3 = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.2, 14.4), mat(0x8a6a4a, { roughness: 1 }));
    border3.position.set(10.1, 0.1, 0); pg.add(border3);
    const border4 = border3.clone(); border4.position.x = -10.1; pg.add(border4);

    addSwing(pg, -6.0, -3.0, 0);
    addSwing(pg, -2.5, -3.0, 0);
    addSlide(pg, 4.8, -2.2, Math.PI / 10);
    addSlide(pg, 7.8, -2.0, -Math.PI / 12);
    addSandbox(pg, 0.5, 3.8);
    addSandbox(pg, 4.8, 4.2);
    addBench(pg, -7.8, 4.8, Math.PI / 2);
    addBench(pg, 8.6, 4.8, -Math.PI / 2);
    addBench(pg, -3.5, 5.8, 0);
    groups.playground.add(pg);
  }

  addPlayground(10, 32, 0);
  addPlayground(45, 34, -0.15);

  // --- калитка и ограждение вокруг школы ---
  const fenceGroup = new THREE.Group();
  const darkGreen = mat(0x1f4d2e, { roughness: 0.85 });
  const darkGreenMetal = mat(0x245a36, { roughness: 0.7, metalness: 0.15 });
  const fenceY = 0;
  const fx0 = -40, fx1 = 78, fz0 = -24, fz1 = 43; // периметр школьной территории, площадки внутри
  const gateW = 3.2;
  const fenceH = 2.0;
  const gateH = 2.8;

  function fencePost(x, z) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, fenceH, 0.12), darkGreenMetal);
    p.position.set(x, fenceH / 2, z);
    fenceGroup.add(p);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, 0.16), darkGreenMetal);
    cap.position.set(x, fenceH + 0.03, z);
    fenceGroup.add(cap);
  }
  function fenceRail(x1, z1, x2, z2) {
    const dx = x2 - x1, dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) return;
    for (const y of [0.5, 1.0, 1.5, 1.85]) {
      const r = new THREE.Mesh(new THREE.BoxGeometry(len, 0.07, 0.07), darkGreen);
      r.position.set((x1 + x2) / 2, y, (z1 + z2) / 2);
      r.rotation.y = -Math.atan2(dz, dx);
      fenceGroup.add(r);
    }
  }
  function fenceSegment(x1, z1, x2, z2, gapCenter = null, gapW = 0) {
    const dx = x2 - x1, dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    const n = Math.max(1, Math.round(len / 2.5));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = x1 + dx * t, z = z1 + dz * t;
      if (gapCenter !== null && Math.abs((t * len) - gapCenter) < gapW / 2) continue;
      fencePost(x, z);
    }
    if (gapCenter === null) {
      fenceRail(x1, z1, x2, z2);
    } else {
      const g0 = gapCenter - gapW / 2;
      const g1 = gapCenter + gapW / 2;
      if (g0 > 0.1) fenceRail(x1, z1, x1 + dx * (g0 / len), z1 + dz * (g0 / len));
      if (g1 < len - 0.1) fenceRail(x1 + dx * (g1 / len), z1 + dz * (g1 / len), x2, z2);
    }
  }

  // периметр (калитка спереди, выезд для автобусов сзади слева)
  const busGateW = 4.2;
  const busGateX = fx0 + 18; // слева на задней стороне
  fenceSegment(fx0, fz0, fx1, fz0, busGateX - fx0, busGateW); // зад с выездом для автобусов
  fenceSegment(fx1, fz0, fx1, fz1); // право
  fenceSegment(fx0, fz1, fx1, fz1, (fx1 - fx0) * 0.55, gateW); // перед с калиткой
  fenceSegment(fx0, fz0, fx0, fz1); // лево

  // калитка (повыше)
  const gateX = fx0 + (fx1 - fx0) * 0.55;
  const gate = new THREE.Group();
  gate.position.set(gateX - gateW / 2, 0, fz1);
  const gateFrameMat = darkGreenMetal;
  const gateFillMat = darkGreen;
  const gatePostL = new THREE.Mesh(new THREE.BoxGeometry(0.1, gateH, 0.1), gateFrameMat);
  gatePostL.position.set(0.05, gateH / 2, 0);
  gate.add(gatePostL);
  const gatePostR = gatePostL.clone(); gatePostR.position.x = gateW - 0.05; gate.add(gatePostR);
  for (const y of [0.45, 0.95, 1.45, 1.85]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(gateW - 0.1, 0.08, 0.06), gateFillMat);
    bar.position.set(gateW / 2, y, 0);
    gate.add(bar);
  }
  for (let i = 1; i < 4; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.06, gateH - 0.2, 0.05), gateFillMat);
    slat.position.set((gateW * i) / 4, gateH / 2 - 0.05, 0);
    gate.add(slat);
  }
  const handle = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), mat(0xc9d2db, { metalness: 0.7, roughness: 0.3 }));
  handle.position.set(gateW - 0.2, 1.0, 0.07);
  gate.add(handle);
  fenceGroup.add(gate);

  // выезд для автобусов (сзади слева)
  const busGate = new THREE.Group();
  busGate.position.set(busGateX - busGateW / 2, 0, fz0);
  busGate.rotation.y = 0;
  const bPostL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.4, 0.12), gateFrameMat);
  bPostL.position.set(0.06, 1.2, 0);
  busGate.add(bPostL);
  const bPostR = bPostL.clone(); bPostR.position.x = busGateW - 0.06; busGate.add(bPostR);
  for (const y of [0.6, 1.2, 1.8, 2.2]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(busGateW - 0.12, 0.09, 0.07), gateFillMat);
    bar.position.set(busGateW / 2, y, 0);
    busGate.add(bar);
  }
  for (let i = 1; i < 5; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.07, 2.2, 0.06), gateFillMat);
    slat.position.set((busGateW * i) / 5, 1.15, 0);
    busGate.add(slat);
  }
  const busSign = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.45, 0.06), mat(0xf2c14e, { roughness: 0.5 }));
  busSign.position.set(busGateW / 2, 2.65, 0);
  busGate.add(busSign);
  fenceGroup.add(busGate);

  groups.playground.add(fenceGroup);


  // --- осадки: частицы с гравитацией и сопротивлением воздуха ---
  const PARTICLES = 1300;
  const particlePos = new Float32Array(PARTICLES * 3);
  const particleV = new Float32Array(PARTICLES);
  const particlePhase = new Float32Array(PARTICLES);
  const wr = seeded(808);
  for (let i = 0; i < PARTICLES; i++) {
    particlePos[i * 3] = (wr() - 0.5) * 260;
    particlePos[i * 3 + 1] = wr() * 95;
    particlePos[i * 3 + 2] = (wr() - 0.5) * 260;
    particleV[i] = -1;
    particlePhase[i] = wr() * 6.28;
  }
  const particleGeo = new THREE.BufferGeometry();
  particleGeo.setAttribute('position', new THREE.BufferAttribute(particlePos, 3));
  function particleTexture(kind) {
    const cv = document.createElement('canvas');
    cv.width = 64; cv.height = 64;
    const c = cv.getContext('2d');
    c.translate(32, 32);
    if (kind === 'snow') {
      c.strokeStyle = 'rgba(255,255,255,0.95)';
      c.lineWidth = 2.4;
      c.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        c.rotate(Math.PI / 3);
        c.beginPath(); c.moveTo(0, 0); c.lineTo(0, 26); c.stroke();
        c.beginPath(); c.moveTo(0, 12); c.lineTo(7, 18); c.stroke();
        c.beginPath(); c.moveTo(0, 12); c.lineTo(-7, 18); c.stroke();
      }
      c.fillStyle = 'rgba(255,255,255,0.9)';
      c.beginPath(); c.arc(0, 0, 3.2, 0, Math.PI * 2); c.fill();
    } else if (kind === 'leaves') {
      c.rotate(-0.5);
      c.fillStyle = 'rgba(255,255,255,0.95)';
      c.beginPath();
      c.moveTo(0, -24);
      c.quadraticCurveTo(18, -12, 14, 8);
      c.quadraticCurveTo(8, 24, 0, 28);
      c.quadraticCurveTo(-8, 24, -14, 8);
      c.quadraticCurveTo(-18, -12, 0, -24);
      c.fill();
      c.strokeStyle = 'rgba(120,60,20,0.45)';
      c.lineWidth = 2;
      c.beginPath(); c.moveTo(0, -20); c.lineTo(0, 24); c.stroke();
    } else {
      c.fillStyle = 'rgba(255,255,255,0.95)';
      for (let i = 0; i < 5; i++) {
        c.rotate((Math.PI * 2) / 5);
        c.beginPath();
        c.ellipse(0, -11, 6, 11, 0, 0, Math.PI * 2);
        c.fill();
      }
      c.fillStyle = 'rgba(255,235,150,0.95)';
      c.beginPath(); c.arc(0, 0, 4.2, 0, Math.PI * 2); c.fill();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
  const weatherTextures = {
    snow: particleTexture('snow'),
    leaves: particleTexture('leaves'),
    petals: particleTexture('petals'),
  };

  const particleMat = new THREE.PointsMaterial({
    color: 0xffffff, size: 1.0, map: weatherTextures.snow,
    transparent: true, opacity: 0.9, depthWrite: false, sizeAttenuation: true, alphaTest: 0.2,
  });
  const particles = new THREE.Points(particleGeo, particleMat);
  particles.frustumCulled = false;
  groups.weather.add(particles);

  const WEATHER = {
    none: { color: 0xffffff, size: 0.4, terminal: 1, opacity: 0, map: weatherTextures.snow },
    snow: { color: 0xffffff, size: 1.25, terminal: 2.4, opacity: 0.95, map: weatherTextures.snow },
    leaves: { color: 0xd78a3c, size: 1.45, terminal: 1.7, opacity: 0.95, map: weatherTextures.leaves },
    petals: { color: 0xf7bfd6, size: 1.1, terminal: 1.5, opacity: 0.9, map: weatherTextures.petals },
  };
  let weatherMode = 'none';

  function updateWeather(dt, t, mode, sway) {
    if (mode !== weatherMode) {
      weatherMode = mode;
      const w = WEATHER[mode];
      particleMat.color.setHex(w.color);
      particleMat.size = w.size;
      particleMat.opacity = w.opacity;
      particleMat.map = w.map;
      particleMat.needsUpdate = true;
      groups.weather.visible = mode !== 'none';
    }
    if (mode === 'none') return;
    const cfg = WEATHER[mode];
    const array = particleGeo.attributes.position.array;
    for (let i = 0; i < PARTICLES; i++) {
      const k = i * 3;
      // скорость стремится к терминальной из-за лобового сопротивления
      particleV[i] += (-cfg.terminal - particleV[i]) * Math.min(1, dt * 2.2);
      const driftX = Math.sin(t * 0.9 + particlePhase[i]) * 0.9 * sway + wind.x * 0.35;
      const driftZ = Math.cos(t * 0.7 + particlePhase[i]) * 0.7 * sway + wind.z * 0.35;
      if (mode === 'leaves') {
        array[k] += driftX * dt + Math.sin(t * 1.8 + particlePhase[i]) * 0.6 * dt;
        array[k + 2] += driftZ * dt;
      } else {
        array[k] += driftX * dt;
        array[k + 2] += driftZ * dt;
      }
      array[k + 1] += particleV[i] * dt;
      if (array[k + 1] < 0.1) {
        array[k] = (wr() - 0.5) * 260;
        array[k + 1] = 85 + wr() * 15;
        array[k + 2] = (wr() - 0.5) * 260;
        particleV[i] = -0.5 - wr() * 0.8;
      }
    }
    particleGeo.attributes.position.needsUpdate = true;
  }

  // --- применение палитры ---
  const current = makePalette('summer');
  let season = 'summer';

  function applyPalette(dt, t) {
    scene.background.copy(current.sky);
    scene.fog.color.copy(current.sky);
    scene.fog.near = current.fogNear;
    scene.fog.far = current.fogFar;
    hemi.color.copy(current.hemiSky);
    hemi.groundColor.copy(current.hemiGround);
    sun.color.copy(current.sunColor);
    ground.material.color.copy(current.grass);
    foliageMat.color.copy(current.leaf);
    foliageDarkMat.color.copy(current.leaf).multiplyScalar(0.82);
    needleMat.color.copy(current.needle);
    needleDarkMat.color.copy(current.needle).multiplyScalar(0.82);
    snowRoadMat.opacity = current.roadSnow;
    snowRoadMat.visible = current.roadSnow > 0.02;

    // солнце: физическая модель положения (NOAA) + атмосферное ослабление
    const now = new Date();
    const lat = 52.2869 * Math.PI / 180;   // Иркутск
    const lon = 104.3050;
    const start = new Date(now.getFullYear(), 0, 0);
    const dayOfYear = Math.floor((now - start) / 86400000);
    const hourUTC = now.getUTCHours() + now.getUTCMinutes() / 60 + now.getUTCSeconds() / 3600;
    const gamma = 2 * Math.PI / 365 * (dayOfYear - 1 + (hourUTC - 12) / 24);
    // уравнение времени (минуты) и склонение (рад)
    const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(gamma) - 0.032077 * Math.sin(gamma)
      - 0.014615 * Math.cos(2 * gamma) - 0.040849 * Math.sin(2 * gamma));
    const decl = 0.006918 - 0.399912 * Math.cos(gamma) + 0.070257 * Math.sin(gamma)
      - 0.006758 * Math.cos(2 * gamma) + 0.000907 * Math.sin(2 * gamma)
      - 0.002697 * Math.cos(3 * gamma) + 0.00148 * Math.sin(3 * gamma);
    const timeOffset = eqTime + 4 * lon;
    const tst = ((hourUTC * 60 + timeOffset) % 1440 + 1440) % 1440;
    const ha = (tst / 4 - 180) * Math.PI / 180; // часовой угол
    const sinElev = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(ha);
    const elevRad = Math.asin(clamp(sinElev, -1, 1));
    const cosAz = (Math.sin(decl) * Math.cos(lat) - Math.cos(decl) * Math.sin(lat) * Math.cos(ha)) / Math.max(0.0001, Math.cos(elevRad));
    let azRad = Math.acos(clamp(cosAz, -1, 1));
    if (ha > 0) azRad = 2 * Math.PI - azRad; // от севера, по часовой
    // в координаты сцены: X восток, Z юг, Y вверх
    const sunDir = new THREE.Vector3(
      Math.sin(azRad) * Math.cos(elevRad),
      Math.sin(elevRad),
      -Math.cos(azRad) * Math.cos(elevRad)
    ).normalize();

    // воздушная масса (Kasten-Young) и атмосферное ослабление Бугера-Ламберта
    const elevDeg = elevRad * 180 / Math.PI;
    const airMass = elevDeg > 0
      ? 1 / (Math.sin(elevRad) + 0.50572 * Math.pow(elevDeg + 6.07995, -1.6364))
      : 40;
    const tau = 0.28; // оптическая толщина атмосферы (ясное небо)
    const trans = Math.exp(-tau * airMass); // пропускание прямого света
    const daylight = clamp(elevDeg / 6, 0, 1); // сумеречный фактор

    // рэлеевское покраснение на низком солнце
    const warmth = clamp(1 - elevDeg / 25, 0, 1);
    const sunR = 1.0;
    const sunG = mix(1.0, 0.55, warmth * 0.75);
    const sunB = mix(1.0, 0.28, warmth);
    sun.color.setRGB(sunR * trans + 0.02, sunG * trans + 0.02, sunB * trans + 0.02);

    const sunIntensity = current.sunPower * clamp(trans * 1.3, 0.05, 1.2);
    sun.intensity = sunIntensity;
    sun.position.copy(sunDir.clone().multiplyScalar(120));
    sunSprite.position.copy(sunDir.y > -0.05 ? sunDir.clone().multiplyScalar(260) : new THREE.Vector3(0, -500, 0));
    sunGlow.position.copy(sunSprite.position);
    const sunVis = clamp(daylight * trans * 1.4, 0, 1);
    const nightFactor = 1 - sunVis;
    lampMat.emissiveIntensity = 2.4 + nightFactor * 4.8;
    headlightBeamMat.opacity = 0.035 + nightFactor * 0.11;
    headlightSpots.forEach(light => { light.intensity = 6 + nightFactor * 100; });
    streetLampBulbMat.emissiveIntensity = 1.0 + nightFactor * 4.5;
    streetLampLights.forEach(light => { light.intensity = 3 + nightFactor * 72; });
    const holidayDecorOn = season === 'autumn' || season === 'winter';
    garlandBulbMats.forEach(material => { material.emissiveIntensity = 0.7 + nightFactor * 3.2; });
    holidayGarlands.forEach(({ group, bulbs, phase }) => {
      group.visible = holidayDecorOn;
      if (!holidayDecorOn) return;
      bulbs.forEach((bulb, i) => {
        const twinkle = 0.82 + 0.18 * (0.5 + 0.5 * Math.sin(t * 4.5 + phase + i * 1.7));
        bulb.scale.setScalar(twinkle);
      });
    });
    sunSprite.material.opacity = 0.6 * sunVis;
    sunGlow.material.opacity = 0.35 * sunVis;
    sunSprite.scale.setScalar(32 + sunVis * 18);
    sunGlow.scale.setScalar(70 + sunVis * 45);
    hemi.intensity = 0.35 + clamp(trans * 1.1 + daylight * 0.3, 0, 1) * 1.65;

    // окна домов светятся теплее зимой/вечером
    const windowGlow = clamp(1.2 - sunVis, 0.15, 1);
    houses.forEach(h => h.windows.forEach(w => {
      w.material.emissiveIntensity = 0.25 + windowGlow * 1.4;
      w.material.color.setHex(windowGlow > 0.5 ? 0xffefbf : 0xd7ecff);
    }));

    // весной трава растёт; зимой пригибается под снег
    const grassTarget = season === 'spring' ? 1 : season === 'summer' ? 0.95 : season === 'autumn' ? 0.55 : 0;
    grassGrowth += (grassTarget - grassGrowth) * (1 - Math.exp(-dt * 0.45));
    grassMesh.visible = grassGrowth > 0.02;
    if (grassMesh.visible) {
      grassMat.color.copy(current.grass).lerp(new THREE.Color(0x8dbf63), 0.25);
      for (let i = 0; i < GRASS_COUNT; i++) {
        const b = grassBase[i];
        const h = b.s * (0.25 + grassGrowth * 1.15);
        const swayX = Math.sin(t * 1.4 + b.phase) * 0.08 * current.sway;
        dummy.position.set(b.x, 0, b.z);
        dummy.rotation.set(swayX, b.rot, Math.cos(t * 1.1 + b.phase) * 0.05 * current.sway);
        dummy.scale.set(1, h, 1);
        dummy.updateMatrix();
        grassMesh.setMatrixAt(i, dummy.matrix);
      }
      grassMesh.instanceMatrix.needsUpdate = true;
    }

   
    for (const l of leafMeshes) l.mesh.scale.y = current.leafScale;
    for (const c of snowCaps) {
      c.mesh.visible = current.snow > 0.05;
      c.mesh.scale.y = c.base * current.snow;
    }
    houses.forEach(h => { if (h.roofSnow) h.roofSnow.visible = current.snow > 0.05; });
    const limit = BIRD_COUNT * current.birdShare;
    const winterBirds = season === 'winter';
    birds.forEach((b, i) => {
      b.group.visible = i < limit;
      if (!b.plumage) return;
      if (winterBirds) {
        b.plumage.bodyMat.color.setHex(0xd94b57); // снегирь: красная грудка
        b.plumage.headMat.color.setHex(0x1f2329); // чёрная шапочка
        b.plumage.wingMat.color.setHex(0x6f7882); // серые крылья
        b.plumage.tailMat.color.setHex(0x2a2f36); // тёмный хвост
      } else {
        b.plumage.bodyMat.color.setHex(b.plumage.baseColor);
        b.plumage.headMat.color.setHex(b.plumage.baseColor);
        b.plumage.wingMat.color.setHex(b.plumage.baseColor);
        b.plumage.tailMat.color.setHex(b.plumage.baseColor);
      }
    });
  }

  function setSeason(name) {
    if (!SEASON_DATA[name]) return;
    season = name;
    approachPalette(current, makePalette(name), 1); // мгновенный старт перехода
    const target = makePalette(name);
    for (const k of COLOR_KEYS) current[k].copy(target[k]);
    for (const k of NUMBER_KEYS) current[k] = target[k];
    applyPalette(0, 0);
  }

  function update(dt) {
    const t = performance.now() / 1000;
    const target = makePalette(season);
    approachPalette(current, target, dt);
    applyPalette(dt, t);
    updateCars(dt, t);
    updateBirds(dt, t);
    updateWeather(dt, t, target.precipitation, current.sway);
    for (const c of characters) c.update(dt); // персонажи вне здания
    // дым из труб (осенью и зимой дома топятся)
    const smokeOn = season === 'autumn' || season === 'winter';
    for (const h of houses) {
      if (!h.smokePuffs) continue;
      for (const p of h.smokePuffs) {
        p.sprite.visible = smokeOn;
        if (!smokeOn) continue;
        p.phase += dt * p.speed;
        if (p.phase > 1) p.phase -= 1;
        const ph = p.phase;
        p.sprite.position.set(
          h.smokeBase.x + Math.sin(t * 0.7 + p.drift * 10) * 0.08 * ph + ph * p.drift,
          h.smokeBase.y + ph * 2.6,
          h.smokeBase.z + Math.cos(t * 0.5 + p.drift * 10) * 0.06 * ph
        );
        const s = 0.25 + ph * 0.9;
        p.sprite.scale.setScalar(s);
        p.sprite.material.opacity = (1 - ph) * 0.42;
      }
    }
    for (const tree of treeList) {
      tree.group.rotation.z = Math.sin(t * 0.8 + tree.phase) * 0.008 * current.sway;
    }
  }

  function seasonFromDate(d = new Date()) {
    const m = d.getMonth(); // 0=Jan
    if (m >= 2 && m <= 4) return 'spring';
    if (m >= 5 && m <= 7) return 'summer';
    if (m >= 8 && m <= 10) return 'autumn';
    return 'winter';
  }

  const initialSeason = seasonFromDate();
  setSeason(initialSeason);
  if (initialSeason === 'winter') { grassGrowth = 0; grassMesh.visible = false; }
  return { root, groups, cars, birds, houses, setSeason, seasonFromDate, update, get season() { return season; } };
}

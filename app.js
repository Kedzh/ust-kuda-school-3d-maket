import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FLOORS, ASSUMPTIONS } from './floors.js';
import { FURN_TYPES, planFurniture, buildFurnitureItem } from './furniture.js';
import { createNPCs, rebuildNPCRoutes } from './npc.js';
import { buildMuseum, rebuildMuseum, PHOTO_SPOTS, AUDIO_SPOTS } from './museum.js';
import { initConstructor, loadLayoutIfAny } from './constructor.js';
import { initEditor2D } from './editor2d.js';
import { createWorld } from './world.js';
import { initGame } from './game.js';

document.getElementById('assumptions').innerHTML = ASSUMPTIONS
  .map(t => `<li>${t.replace('приблизительные', '<b>приблизительные</b>')}</li>`).join('');

// ---------------------------------------------------------------- сцена
const canvas = document.getElementById('canvas');
// На сенсорных устройствах экономим ресурсы GPU: без MSAA и с ограниченным
// разрешением кадра — это снижает нагрузку в разы при почти незаметной разнице.
const isCoarseScreen = matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints || 0) > 0;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !isCoarseScreen });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, isCoarseScreen ? 1.25 : 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x111820);
scene.fog = new THREE.Fog(0x111820, 180, 450);

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 500);
camera.position.set(93, 72, 108);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(21, 4, 6);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.49;
controls.minDistance = 10;
controls.maxDistance = 300;

const hemi = new THREE.HemisphereLight(0xdfefff, 0x28313a, 2.0);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff3e0, 2.2);
sun.position.set(40, 70, 30);
scene.add(sun);
const fill = new THREE.DirectionalLight(0x8fb8ff, 0.7);
fill.position.set(-30, 30, -40);
scene.add(fill);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(300, 300),
  new THREE.MeshStandardMaterial({ color: 0x18222c, roughness: 1 })
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.35;
scene.add(ground);
const grid = new THREE.GridHelper(210, 140, 0x2c3d4d, 0x22303c); // ячейка 1.5 м = 1 м плана
grid.position.y = -0.33;
scene.add(grid);
// пересоздать сетку под шаг привязки (worldStep = шаг плана * MODEL_SCALE)
function updateGrid(worldStep) {
  scene.remove(grid);
  const div = Math.max(10, Math.round(210 / worldStep));
  grid.geometry.dispose();
  grid.material.dispose();
  const g = new THREE.GridHelper(210, div, 0x2c3d4d, 0x22303c);
  g.position.y = -0.33;
  scene.add(g);
  grid.geometry = g.geometry; grid.material = g.material;
}

// ----------------------------------------------------------------材料
const wallMat = new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.85 });
const hallMat = new THREE.MeshStandardMaterial({ color: 0xc9b68d, roughness: 0.9 });
const slabMat = new THREE.MeshStandardMaterial({ color: 0x9fadb9, roughness: 0.95, metalness: 0.02 });
const doorMat = new THREE.MeshStandardMaterial({ color: 0xa5794f, roughness: 0.7 });
const glassMat = new THREE.MeshStandardMaterial({
  color: 0x8fc7e8, transparent: true, opacity: 0.38, roughness: 0.15,
  metalness: 0.1, side: THREE.DoubleSide, depthWrite: false,
});
const stairMat = new THREE.MeshStandardMaterial({ color: 0x86929c, roughness: 0.9 });

const state = {
  floor: 'all', explode: true, labels: true, furniture: true, compass: true,
  npc: true, museumPhoto: true, museumAudio: true, doors: true, glass: true, slabs: true, opacity: 1,
  season: 'summer', autoSeason: true,
};
const registry = {
  walls: [], slabs: [], labels: [], furniture: [], compass: [], npcs: [], stairs: [],
  doors: [], glass: [], rooms: [], groups: [],
};

// ----------------------------------------------------------------工具函数
function wallPiece(group, u, y, len, height, x1, z1, dx, dz, L, mat, tag) {
  if (len <= 0.01 || height <= 0.01) return;
  const t = u / L;
  const m = new THREE.Mesh(new THREE.BoxGeometry(len, height, 0.28), mat);
  m.position.set(x1 + dx * t, y, z1 + dz * t);
  m.rotation.y = -Math.atan2(dz, dx);
  m.userData = Object.assign({ kind: 'wall', center: u, edit: { kind: 'wall', spec: tag.spec, floorIdx: tag.floorIdx, center: u } }, tag);
  group.add(m);
  registry.walls.push(m);
  return m;
}

function addDoor(group, x1, z1, dx, dz, L, center, width, angle, tag) {
  const hx = x1 + dx * (center - width / 2) / L;
  const hz = z1 + dz * (center - width / 2) / L;
  const cx = x1 + dx * center / L;
  const cz = z1 + dz * center / L;
  const pivot = new THREE.Group();
  pivot.position.set(hx, 0, hz);
  pivot.rotation.y = angle;
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(width * 0.92, 2.05, 0.045), doorMat);
  leaf.position.set(width / 2, 1.025, 0);
  pivot.add(leaf);
  group.add(pivot);
  pivot.userData.door = { closedAngle: angle, openAngle: angle + 1.15, cx, cz, open: 0 };
  pivot.userData.edit = Object.assign({ kind: 'door', center }, tag);
  pivot.userData.floorIdx = tag.floorIdx;
  registry.doors.push(pivot);
}

function buildWall(group, spec, floorIdx) {
  const [x1, z1] = spec.a;
  const [x2, z2] = spec.b;
  const dx = x2 - x1, dz = z2 - z1;
  const L = Math.hypot(dx, dz);
  const angle = -Math.atan2(dz, dx);
  const h = spec.h ?? 3.0;
  const mat = spec.h ? hallMat : wallMat;
  const tag = { spec, floorIdx };

  // окна: либо явный список окон windows[], либо равномерно заданное число win
  const winList = Array.isArray(spec.windows) ? spec.windows.slice() : [];
  if (spec.win && !Array.isArray(spec.windows)) {
    for (let i = 0; i < spec.win; i++) winList.push(L * (i + 0.5) / spec.win);
  }
  const openings = [];
  winList.forEach(at => {
    if (at > 0.4 && at < L - 0.4) openings.push({ at, w: Math.min(1.7, (L / Math.max(1, winList.length)) * 0.6), type: 'window' });
  });
  (spec.doors || []).forEach(at => {
    if (at > 0.6 && at < L - 0.6) openings.push({ at, w: 1.05, type: 'door' });
  });
  openings.sort((a, b) => a.at - b.at);

  let cursor = 0;
  for (const op of openings) {
    const s = Math.max(cursor, op.at - op.w / 2);
    const e = Math.min(L, op.at + op.w / 2);
    if (s > cursor + 0.01) wallPiece(group, (cursor + s) / 2, h / 2, s - cursor, h, x1, z1, dx, dz, L, mat, tag);
    if (e - s < 0.1) continue;

    if (op.type === 'door') {
      if (h > 2.2) wallPiece(group, (s + e) / 2, (2.15 + h) / 2, e - s, h - 2.15, x1, z1, dx, dz, L, mat, tag);
      addDoor(group, x1, z1, dx, dz, L, (s + e) / 2, e - s, angle, tag);
    } else {
      const sill = 0.9;
      const top = spec.h ? 4.0 : 2.45;
      wallPiece(group, (s + e) / 2, sill / 2, e - s, sill, x1, z1, dx, dz, L, mat, tag);
      if (h > top + 0.05) wallPiece(group, (s + e) / 2, (top + h) / 2, e - s, h - top, x1, z1, dx, dz, L, mat, tag);
      const t = ((s + e) / 2) / L;
      const glass = new THREE.Mesh(new THREE.BoxGeometry(e - s, top - sill, 0.035), glassMat);
      glass.position.set(x1 + dx * t, (top + sill) / 2, z1 + dz * t);
      glass.rotation.y = angle;
      glass.userData.edit = Object.assign({ kind: 'window', center: (s + e) / 2 }, tag);
      glass.userData.floorIdx = tag.floorIdx;
      group.add(glass);
      registry.glass.push(glass);
    }
    cursor = Math.max(cursor, e);
  }
  if (cursor < L - 0.01) wallPiece(group, (cursor + L) / 2, h / 2, L - cursor, h, x1, z1, dx, dz, L, mat, tag);
}

// перестроить оболочку этажа (плиты, стены, двери, окна) из данных FLOORS[idx]
function rebuildShell(idx) {
  const shell = shellGroups[idx];
  if (!shell) return;
  [registry.walls, registry.doors, registry.glass, registry.slabs, registry.stairs].forEach(arr => {
    for (let i = arr.length - 1; i >= 0; i--) {
      const ud = arr[i].userData;
      if (ud && ud.floorIdx === idx) arr.splice(i, 1);
    }
  });
  while (shell.children.length) shell.remove(shell.children[0]);
  const floor = FLOORS[idx];
  floor.slabs.forEach(sl => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sl.x1 - sl.x0, 0.18, sl.z1 - sl.z0), slabMat);
    m.position.set((sl.x0 + sl.x1) / 2, -0.09, (sl.z0 + sl.z1) / 2);
    m.userData = { isSlab: true, floorIdx: idx, spec: sl };
    shell.add(m);
    registry.slabs.push(m);
  });
  floor.walls.forEach(spec => buildWall(shell, spec, idx));
  (floor.stairs || []).forEach((st, si) => buildStairs(shell, st, idx, si));
  staticMergeDirty = true;
}

// ---------------------------------------------------------------- мебель как данные
// floor.furniture — массив дескрипторов {type,x,z,ry,w?,d?}; генерируется один раз,
// дальше правится в конструкторе (2D/3D) и сохраняется вместе с раскладкой.
function ensureFurnitureData(idx) {
  const floor = FLOORS[idx];
  if (!Array.isArray(floor.furniture)) floor.furniture = planFurniture(floor);
  return floor.furniture;
}

function buildFurniture(idx) {
  const floor = FLOORS[idx];
  const group = floorGroups[idx];
  if (!group) return;
  ensureFurnitureData(idx);
  floor.furniture.forEach((item, ii) => {
    const g = buildFurnitureItem(item);
    g.userData = {
      kind: 'furniture', floorIdx: idx, index: ii,
      edit: { kind: 'furniture', spec: item, floorIdx: idx, index: ii },
    };
    g.visible = state.furniture !== false;
    group.add(g);
    registry.furniture.push(g);
  });
}

function rebuildFurniture(idx) {
  for (let i = registry.furniture.length - 1; i >= 0; i--) {
    const g = registry.furniture[i];
    if (g.userData && g.userData.floorIdx === idx) {
      if (g.parent) g.parent.remove(g);
      registry.furniture.splice(i, 1);
    }
  }
  buildFurniture(idx);
  staticMergeDirty = true;
}

function makeLabelTexture(text, name) {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 256;
  const c = cv.getContext('2d');
  c.clearRect(0, 0, cv.width, cv.height);
  const long = text.length > 4;

  // светлая подложка, чтобы номер читался на любом фоне
  const x = 16, y = 22, w = 480, h = name ? 164 : 212, r = 26;
  c.beginPath();
  c.moveTo(x + r, y);
  c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r);
  c.lineTo(x + w, y + h - r); c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  c.lineTo(x + r, y + h); c.quadraticCurveTo(x, y + h, x, y + h - r);
  c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y);
  c.closePath();
  c.fillStyle = 'rgba(248,251,255,0.88)';
  c.fill();
  c.lineWidth = 4;
  c.strokeStyle = 'rgba(55,85,110,0.35)';
  c.stroke();

  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = '#173047';
  c.font = `700 ${long ? 54 : 112}px Arial`;
  c.fillText(text, 256, name ? 88 : 128);
  if (name) {
    c.font = '34px Arial';
    c.fillStyle = '#456179';
    c.fillText(name.length > 26 ? name.slice(0, 25) + '…' : name, 256, 156);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function buildStairs(group, st, floorIdx, stairIndex) {
  const steps = Math.max(2, Math.round(st.steps ?? 12));
  const totalH = st.height ?? (steps * 0.17);
  const stepH = totalH / steps;
  const tag = { spec: st, floorIdx, stairIndex };
  for (let i = 0; i < steps; i++) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(st.w, stepH, st.d / steps), stairMat);
    box.position.set(st.x, stepH / 2 + i * stepH, st.z - st.d / 2 + (i + 0.5) * st.d / steps);
    box.userData = Object.assign({ kind: 'stair', edit: { kind: 'stair', spec: st, floorIdx, stairIndex } }, tag);
    group.add(box);
    registry.stairs.push(box);
  }
  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.9, st.d + 0.2), stairMat);
  rail.position.set(st.x - st.w / 2, totalH + 0.45, st.z);
  rail.userData = Object.assign({ kind: 'stair', edit: { kind: 'stair', spec: st, floorIdx, stairIndex } }, tag);
  group.add(rail);
  registry.stairs.push(rail);
}

// ----------------------------------------------------------------生成楼层
const floorGroups = [];
const shellGroups = [];
const FLOOR_STEP = 5.4;
const MODEL_SCALE = 1.5; // план увеличиваем, персонажей оставляем в человеческом масштабе

// 3-й этаж выровнен вровень с 2-м: правая (восточная) стена обоих этажей стоит на одной линии.
// Смещение считаем из данных плана, а не пишем руками.
const FLOOR3_SHIFT_X = (() => {
  const rightEdge = f => Math.max(...f.slabs.map(s => s.x1));
  return rightEdge(FLOORS[1]) - rightEdge(FLOORS[2]);   // ≈21.79 м
})();

FLOORS.forEach((floor, idx) => {
  const group = new THREE.Group();
  group.userData.floorId = floor.id;
  scene.add(group);
  floorGroups.push(group);

  const shell = new THREE.Group();
  shell.name = 'shell';
  group.add(shell);
  shellGroups.push(shell);

  floor.slabs.forEach(sl => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(sl.x1 - sl.x0, 0.18, sl.z1 - sl.z0), slabMat
    );
    m.position.set((sl.x0 + sl.x1) / 2, -0.09, (sl.z0 + sl.z1) / 2);
    m.userData = { isSlab: true, floorIdx: idx, spec: sl };
    shell.add(m);
    registry.slabs.push(m);
  });

  floor.walls.forEach(spec => buildWall(shell, spec, idx));

  floor.rooms.forEach((room, i) => {
    const w = room.x1 - room.x0, d = room.z1 - room.z0;
    const cx = (room.x0 + room.x1) / 2, cz = (room.z0 + room.z1) / 2;
    const hue = (i * 0.11 + floor.id * 0.07) % 1;
    const col = new THREE.Color().setHSL(hue, 0.28, 0.62);
    const plate = new THREE.Mesh(
      new THREE.PlaneGeometry(w - 0.25, d - 0.25),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.16, depthWrite: false })
    );
    plate.rotation.x = -Math.PI / 2;
    plate.position.set(cx, 0.015, cz);
    plate.userData = { room, floorId: floor.id };
    group.add(plate);
    registry.rooms.push(plate);

    const numeric = /^\d+$/.test(room.n);
    const lw = Math.max(0.9, Math.min(w - 0.6, numeric ? 2.8 : 4.0));
    const lh = Math.max(0.5, Math.min(d - 0.6, numeric ? 1.4 : 1.5));
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(lw, lh),
      new THREE.MeshBasicMaterial({
        map: makeLabelTexture(room.n, room.name), transparent: true,
        depthWrite: false, side: THREE.DoubleSide,
      })
    );
    label.rotation.x = -Math.PI / 2;
    label.position.set(cx, 0.045, cz);
    group.add(label);
    registry.labels.push(label);
  });

  (floor.stairs || []).forEach((st, si) => buildStairs(shell, st, idx, si));
  buildFurniture(idx);
});

const npcs = createNPCs(floorGroups);
registry.npcs = npcs.map(n => n.group);

// увеличиваем только план здания; NPC компенсирующе уменьшаем, чтобы рост остался прежним
floorGroups.forEach(g => g.scale.set(MODEL_SCALE, 1, MODEL_SCALE));
npcs.forEach((npc, i) => {
  if (npc.keepSize) registry.npcs[i].scale.setScalar(1 / MODEL_SCALE);
});

// ---------- музей: нумерованные фото-стенды и аудио-стойки ----------
const museum = buildMuseum(floorGroups);
registry.museumPhoto = museum.photo;
registry.museumAudio = museum.audio;

// ---------- окружение территории школы ----------
const world = createWorld(scene, { sun, hemi, ground });
state.season = world.season;
const seasonButtons = document.getElementById('seasonButtons');
const autoSeasonEl = document.getElementById('autoSeason');

function applyAutoSeason() {
  const auto = !autoSeasonEl || autoSeasonEl.checked;
  state.autoSeason = auto;
  seasonButtons?.querySelectorAll('button[data-season]').forEach(button => {
    button.disabled = auto;
  });
  if (!auto) return;
  state.season = world.seasonFromDate(new Date());
  world.setSeason(state.season);
  seasonButtons?.querySelectorAll('button[data-season]').forEach(button => {
    button.classList.toggle('active', button.dataset.season === state.season);
  });
}

autoSeasonEl?.addEventListener('change', applyAutoSeason);
applyAutoSeason();
setInterval(() => {
  if (state.autoSeason) applyAutoSeason();
}, 10 * 60 * 1000);

seasonButtons?.addEventListener('click', event => {
  const button = event.target.closest('button[data-season]');
  if (!button || state.autoSeason) return;
  state.season = button.dataset.season;
  world.setSeason(state.season);
  seasonButtons.querySelectorAll('button[data-season]').forEach(item => {
    item.classList.toggle('active', item === button);
  });
});

// ---------------------------------------------------------------- компас направлений (временно)
const compass = new THREE.Group();
compass.position.set(21, 0.6, 36);
scene.add(compass);

function compassLabel(text, color) {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 128;
  const c = cv.getContext('2d');
  c.fillStyle = 'rgba(12,20,28,0.88)';
  c.fillRect(0, 0, 512, 128);
  c.strokeStyle = color; c.lineWidth = 6;
  c.strokeRect(3, 3, 506, 122);
  c.fillStyle = color;
  c.font = 'bold 54px Arial';
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(text, 256, 66);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, transparent: true, depthTest: false, depthWrite: false,
  }));
  sprite.scale.set(7.5, 1.9, 1);
  return sprite;
}

function compassArrow(dir, color, text) {
  const d = new THREE.Vector3(...dir);
  const arrow = new THREE.ArrowHelper(d, new THREE.Vector3(0, 0, 0), 5, color, 1.3, 0.75);
  arrow.line.material.depthTest = false;
  arrow.cone.material.depthTest = false;
  compass.add(arrow);
  const label = compassLabel(text, color);
  label.position.copy(d).multiplyScalar(7.4);
  label.position.y = 1.5;
  compass.add(label);
  registry.compass.push(arrow, label);
}

compassArrow([1, 0, 0], '#4da3ff', 'ПРАВО +X');
compassArrow([-1, 0, 0], '#ff6b6b', 'ЛЕВО −X');
compassArrow([0, 0, 1], '#6bd97b', 'ПЕРЕД +Z');
compassArrow([0, 0, -1], '#ffd166', 'ЗАД −Z');

// ---------------------------------------------------------------- клики по комнатам
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let pointerDown = null;
let gameController = null;

canvas.addEventListener('pointerdown', e => {
  if (gameController?.isActive) return;
  pointerDown = { x: e.clientX, y: e.clientY };
});
canvas.addEventListener('pointerup', e => {
  if (gameController?.isActive) return;
  if (!pointerDown || Math.hypot(e.clientX - pointerDown.x, e.clientY - pointerDown.y) > 5) return;
  pointerDown = null;
  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const targets = registry.rooms.filter(r => r.parent && r.parent.visible);
  const hit = raycaster.intersectObjects(targets)[0];
  if (hit) {
    const { room, floorId } = hit.object.userData;
    document.getElementById('infoBadge').textContent = `Этаж ${floorId}`;
    document.getElementById('infoNum').textContent = room.n;
    document.getElementById('infoName').textContent = room.name || 'Помещение без подписи';
  }
});

document.getElementById('floorButtons').addEventListener('click', e => {
  const btn = e.target.closest('button[data-floor]');
  if (!btn) return;
  state.floor = btn.dataset.floor;
  document.querySelectorAll('#floorButtons button').forEach(b => b.classList.toggle('active', b === btn));
  floorGroups.forEach((g, i) => {
    g.visible = state.floor === 'all' || Number(state.floor) === FLOORS[i].id;
  });
});

const bindCheck = (id, key, apply) => {
  const el = document.getElementById(id);
  el.addEventListener('change', () => { state[key] = el.checked; apply(); });
};
bindCheck('explode', 'explode', () => {});
bindCheck('labels', 'labels', () => registry.labels.forEach(m => m.visible = state.labels));
bindCheck('furniture', 'furniture', () => setCategoryVisibility('furniture'));
bindCheck('compass', 'compass', () => registry.compass.forEach(m => m.visible = state.compass));
bindCheck('npc', 'npc', () => registry.npcs.forEach(m => m.visible = state.npc));
bindCheck('museumPhoto', 'museumPhoto', () => setCategoryVisibility('museumPhoto'));
bindCheck('museumAudio', 'museumAudio', () => setCategoryVisibility('museumAudio'));
bindCheck('doors', 'doors', () => registry.doors.forEach(m => m.visible = state.doors));
bindCheck('glass', 'glass', () => setCategoryVisibility('glass'));
bindCheck('slabs', 'slabs', () => setCategoryVisibility('slabs'));

const opacity = document.getElementById('opacity');
opacity.addEventListener('input', () => {
  state.opacity = opacity.value / 100;
  document.getElementById('opacityValue').textContent = opacity.value + '%';
  [wallMat, hallMat].forEach(m => {
    m.opacity = state.opacity;
    m.transparent = state.opacity < 0.999;
    m.depthWrite = state.opacity >= 0.999;
  });
});

function moveCamera(pos, target) {
  // на время сброса выключаем инерцию, иначе накопленный поворот «догоняет» камеру
  const damping = controls.enableDamping;
  controls.enableDamping = false;
  camera.position.set(...pos);
  controls.target.set(...target);
  controls.update();
  controls.enableDamping = damping;
}
document.getElementById('reset').addEventListener('click', () => moveCamera([93, 72, 108], [21, 4, 6]));
document.getElementById('top').addEventListener('click', () => moveCamera([21, 180, 6.01], [21, 4, 6]));

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------------------------------------------------------------- рендер
const clock = new THREE.Clock();

// двери закрыты и открываются, когда рядом проходит персонаж
const _doorPos = new THREE.Vector3();
function updateDoors(dt) {
  const npos = state.npc ? npcs.map(n => n.group.getWorldPosition(new THREE.Vector3())) : [];
  if (gameController?.isActive) npos.push(gameController.position);
  for (const pivot of registry.doors) {
    const d = pivot.userData.door;
    if (!d) continue;
    pivot.getWorldPosition(_doorPos);
    let near = false;
    for (const p of npos) {
      if (Math.abs(p.y - _doorPos.y) > 3) continue; // другой этаж
      if (Math.hypot(p.x - _doorPos.x, p.z - _doorPos.z) < 1.7) { near = true; break; }
    }
    d.open += ((near ? 1 : 0) - d.open) * Math.min(1, dt * 7);
    pivot.rotation.y = d.closedAngle + (d.openAngle - d.closedAngle) * d.open;
  }
}

// ---------- оптимизация: объединение статичной геометрии ----------
// Тысячи мелких мешей (мебель, стены, музей, деревья и дома) собираются в
// несколько крупных — кратно снижается число вызовов отрисовки. Исходные
// объекты скрываются, но остаются в сцене: raycast в Three.js работает и по
// невидимым объектам, поэтому коллизии и выбор в конструкторе не ломаются.
// Материалы используются те же самые — палитра сезонов и прозрачность стен
// продолжают работать. Во время редактирования (конструктор, 2D-редактор)
// объединение выключается, а после правок пересобирается.
const staticMerged = [];      // { key, hidden, merged }
let staticMergeDirty = true;  // нужно пересобрать объединённые меши
let staticEditLock = 0;       // > 0 — идёт редактирование, не объединяем

// анимированные поддеревья (персонажи, дым) не объединяем и не скрываем
function hasAnimatedAncestor(obj, root) {
  let n = obj;
  while (n) {
    if (n.userData && n.userData.animated) return true;
    if (n === root) return false;
    n = n.parent;
  }
  return false;
}

function setCategoryVisibility(key) {
  const on = state[key] !== false;
  const rec = staticMerged.find(r => r.key === key);
  if (rec) {
    rec.merged.forEach(m => { m.visible = on; });
    rec.hidden.forEach(([m]) => { m.visible = false; });
    return;
  }
  (registry[key] || []).forEach(o => { o.visible = on; });
}

function clearStaticMerge() {
  staticMerged.forEach(({ hidden, merged }) => {
    hidden.forEach(([m, was]) => { m.visible = was; });
    merged.forEach(m => {
      m.parent && m.parent.remove(m);
      m.geometry.dispose();
    });
  });
  staticMerged.length = 0;
}

function mergeGeometryFor(hostInv, mesh) {
  const src = mesh.geometry;
  if (!src || !src.attributes || !src.attributes.position) return null;
  const g = src.index ? src.toNonIndexed() : src.clone();
  Object.keys(g.attributes).forEach(name => {
    if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
  });
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  }
  g.clearGroups();
  g.morphAttributes = {};
  g.applyMatrix4(mesh.matrixWorld);
  g.applyMatrix4(hostInv);
  return g;
}

function buildStaticMerge() {
  clearStaticMerge();
  staticMergeDirty = false;
  if (staticEditLock > 0) return;
  scene.updateMatrixWorld(true);

  const mergeSets = [
    { key: 'walls', items: registry.walls },
    { key: 'glass', items: registry.glass },
    { key: 'slabs', items: registry.slabs },
    { key: 'stairs', items: registry.stairs },
    { key: 'furniture', items: registry.furniture },
    { key: 'museumPhoto', items: registry.museumPhoto },
    { key: 'museumAudio', items: registry.museumAudio },
    {
      key: 'worldStatic',
      items: [world.groups?.trees, world.groups?.houses, world.groups?.grass, world.groups?.playground, world.groups?.road].filter(Boolean),
    },
  ];

  for (const { key, items } of mergeSets) {
    const originals = (items || []).filter(o => o && o.parent);
    if (!originals.length) continue;
    const buckets = new Map(); // host|material -> { host, material, geoms }
    const hidden = [];         // [меш, исходная видимость] — их и скрываем
    originals.forEach(o => {
      const floorIdx = o.userData?.floorIdx ?? o.userData?.edit?.floorIdx ?? o.userData?.floor ?? null;
      const host = (floorIdx !== null && floorGroups[floorIdx]) ? floorGroups[floorIdx] : (o.parent || scene);
      const hostInv = host.matrixWorld.clone().invert();
      o.traverse(c => {
        if (!c.isMesh || c.isSkinnedMesh || Array.isArray(c.material)) return;
        if (hasAnimatedAncestor(c, o)) return;
        const g = mergeGeometryFor(hostInv, c);
        if (!g) return;
        const id = host.uuid + '|' + c.material.uuid;
        if (!buckets.has(id)) buckets.set(id, { host, material: c.material, geoms: [] });
        buckets.get(id).geoms.push(g);
        hidden.push([c, c.visible]);
      });
    });
    const merged = [];
    buckets.forEach(({ host, material, geoms }) => {
      const geom = geoms.length === 1 ? geoms[0] : mergeGeometries(geoms, false);
      if (!geom) { geoms.forEach(g => g.dispose()); return; }
      geoms.forEach(g => { if (g !== geom) g.dispose(); });
      const mesh = new THREE.Mesh(geom, material);
      mesh.matrixAutoUpdate = false;
      mesh.matrixWorldNeedsUpdate = true;
      host.add(mesh);
      merged.push(mesh);
    });
    if (!merged.length) continue;
    staticMerged.push({ key, hidden, merged });
    setCategoryVisibility(key);
  }
}

function setStaticMerge(enabled) {
  if (enabled) {
    staticEditLock = Math.max(0, staticEditLock - 1);
    staticMergeDirty = true;
  } else {
    staticEditLock++;
    clearStaticMerge(); // при редактировании показываем исходные объекты
  }
}

function animate() {
  requestAnimationFrame(animate);
  if (staticMergeDirty && staticEditLock === 0) buildStaticMerge();
  const dt = Math.min(clock.getDelta(), 0.05);
  if (state.npc) npcs.forEach(n => {
    n.update(dt, gameController?.isActive ? gameController.position : null);
    const mixer = n.group.userData.mixer;
    if (mixer) mixer.update(dt);
  });
  gameController?.update(dt);
  world.update(dt);
  updateDoors(dt);
  floorGroups.forEach((g, i) => {
    const targetY = state.explode ? i * FLOOR_STEP : i * 3.2;
    // сдвиг 3-го этажа тоже масштабируется вместе с планом
    const targetX = i === 2 ? FLOOR3_SHIFT_X * MODEL_SCALE : 0;
    g.position.y += (targetY - g.position.y) * 0.12;
    g.position.x += (targetX - g.position.x) * 0.12;
  });
  if (!gameController?.isActive) controls.update();
  renderer.render(scene, camera);
}
animate();
document.getElementById('loading').remove();

// небольшой отладочный доступ для проверки сцены из консоли
window.__maket = { THREE, scene, camera, controls, renderer, registry, npcs, state, world, FLOORS, PHOTO_SPOTS, AUDIO_SPOTS };

// ---------- режим конструктора ----------
initConstructor({
  THREE, scene, camera, controls, renderer,
  canvas: document.getElementById('canvas'),
  floorGroups, shellGroups, registry, FLOORS, npcs, state,
  PHOTO_SPOTS, AUDIO_SPOTS,
  MODEL_SCALE, updateGrid,
  rebuildNPCRoutes: () => rebuildNPCRoutes(npcs, false),
  setStaticMerge,
  rebuildShell,
  rebuildFurniture,
  FURN_TYPES,
  rebuildMuseum: () => {
    const m = rebuildMuseum(floorGroups);
    registry.museumPhoto = m.photo;
    registry.museumAudio = m.audio;
    staticMergeDirty = true;
    return m;
  },
});

// ---------- глобальный 2D-редактор (те же данные, что и 3D) ----------
initEditor2D({
  THREE, scene, camera, controls,
  floorGroups, shellGroups, registry, FLOORS, npcs, state,
  PHOTO_SPOTS, AUDIO_SPOTS,
  MODEL_SCALE, updateGrid,
  rebuildNPCRoutes: () => rebuildNPCRoutes(npcs, false),
  setStaticMerge,
  rebuildShell, rebuildFurniture,
  FURN_TYPES,
  rebuildMuseum: () => {
    const m = rebuildMuseum(floorGroups);
    registry.museumPhoto = m.photo;
    registry.museumAudio = m.audio;
    staticMergeDirty = true;
    return m;
  },
});
// подгружаем сохранённую раскладку (если есть) и перестраиваем сцену
if (loadLayoutIfAny()) {
  shellGroups.forEach((_, i) => rebuildShell(i));
  floorGroups.forEach((_, i) => {
    if (Array.isArray(FLOORS[i].furniture)) rebuildFurniture(i);
  });
  const m = rebuildMuseum(floorGroups);
  registry.museumPhoto = m.photo;
  registry.museumAudio = m.audio;
  rebuildNPCRoutes(npcs, false);
}

// ---------- игровой режим: свободная прогулка, экскурсия и задания ----------
gameController = initGame({
  THREE, scene, camera, controls, canvas,
  floorGroups, registry, FLOORS, state, npcs,
  PHOTO_SPOTS, AUDIO_SPOTS,
  MODEL_SCALE, FLOOR3_SHIFT_X,
});
window.__maket.game = gameController;

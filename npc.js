import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { FLOORS } from './floors.js';
import { FURN_TYPES } from './furniture.js';

// Простые низкополигональные персонажи, патрулирующие коридоры и комнаты.
// Ученики — яркие цвета, учителя — тёмные. Движение по заданным точкам (туда-обратно).

const STUDENT_COLORS = [0x3fa7d6, 0xe07a5f, 0x66b87b, 0xd6b04a, 0x9278c4, 0x4fb0a5];
const TEACHER_COLORS = [0x36495e, 0x5a3f45, 0x3f5548];
const SKIN = 0xf0c9a4;

const matCache = new Map();
function mat(hex) {
  if (!matCache.has(hex)) matCache.set(hex, new THREE.MeshStandardMaterial({ color: hex, roughness: 0.8 }));
  return matCache.get(hex);
}

// скины лиц скачаны с DiceBear (https://www.dicebear.com) и лежат в assets/avatars
const texLoader = new THREE.TextureLoader();
const texCache = new Map();
function avatarTexture(file) {
  if (!texCache.has(file)) {
    const t = texLoader.load('./assets/avatars/' + file);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    texCache.set(file, t);
  }
  return texCache.get(file);
}

const pngCache = new Map();
function pngTexture(file) {
  if (!pngCache.has(file)) {
    const t = texLoader.load('./assets/pngtree/' + file);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    pngCache.set(file, t);
  }
  return pngCache.get(file);
}


// Объёмная анимированная модель персонажа: Meshy AI Female Teacher (FBX, анимация Mixamo Walking).
const gltfLoader = new GLTFLoader();
const fbxLoader = new FBXLoader();
const models = {};
const modelPaths = {
  female_teacher: './assets/characters/female_teacher/character.fbx',
  male_student: './assets/characters/male_student/character.fbx',
  male_teacher: './assets/characters/male_teacher/character.fbx',
  principal: './assets/characters/principal/character.fbx',
  classroom_1: './assets/characters/classroom_1/character.fbx',
  classroom_2: './assets/characters/classroom_2/character.fbx',
};
const pendingModels = [];

function installModel(npc) {
  const def = models[npc.modelKey];
  if (!def || npc.modelRoot) return;
  // для скелетных моделей обязательно SkeletonUtils.clone, иначе скелет отвязывается
  const root = skeletonClone(def.scene ? def.scene : def.root);
  // авто-подгонка: ставим персонажа на пол и подгоняем рост под ~1,7 м
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const scale = size.y > 0 ? 2.5 / size.y : 1;
  root.scale.setScalar(scale);
  root.updateMatrixWorld(true);
  const box2 = new THREE.Box3().setFromObject(root);
  root.position.y = -box2.min.y;
  root.traverse(o => {
    if (!o.isMesh) return;
    o.frustumCulled = false;
    o.castShadow = true;
    if (o.material) {
      o.material = o.material.clone();
      o.material.side = THREE.DoubleSide;
      // матовая поверхность без бликов
      if ('metalness' in o.material) o.material.metalness = 0;
      if ('roughness' in o.material) o.material.roughness = 1;
      if ('metalnessMap' in o.material) o.material.metalnessMap = null;
      if ('roughnessMap' in o.material) o.material.roughnessMap = null;
      if ('envMapIntensity' in o.material) o.material.envMapIntensity = 0;
      if ('specularIntensity' in o.material) o.material.specularIntensity = 0;
      if ('clearcoat' in o.material) o.material.clearcoat = 0;
      if ('sheen' in o.material) o.material.sheen = 0;
      if ('reflectivity' in o.material) o.material.reflectivity = 0;
      // у Phong/Lambert блеск задаётся shininess и specular — гасим их
      if ('shininess' in o.material) o.material.shininess = 0;
      if ('specular' in o.material && o.material.specular) o.material.specular.setHex(0x000000);
      if ('emissive' in o.material && o.material.emissive) o.material.emissive.setHex(0x000000);
      o.material.needsUpdate = true;
      if (npc.tint && o.material.color) o.material.color.multiply(new THREE.Color(npc.tint));
    }
  });
  npc.group.remove(npc.sprite);
  npc.group.add(root);
  const mixer = new THREE.AnimationMixer(root);
  const clips = def.animations || [];
  npc.animations = clips;
  const wanted = npc.clip;
  const clip = clips.find(c => wanted && c.name === wanted)
    || clips.find(c => /walk/i.test(c.name))
    || clips.find(c => /run/i.test(c.name))
    || clips[0];
  if (clip) mixer.clipAction(clip).play();
  npc.mixer = mixer;
  npc.modelRoot = root;
  npc.group.userData.mixer = mixer;
  npc.group.userData.modelRoot = root;
  npc.group.userData.animations = clips;
}

Object.entries(modelPaths).forEach(([key, url]) => {
  const isFbx = /\.fbx$/i.test(url);
  (isFbx ? fbxLoader : gltfLoader).load(url, res => {
    models[key] = isFbx
      ? { root: res, animations: res.animations || [] }
      : { scene: res.scene, animations: res.animations || [] };
    pendingModels.filter(n => n.modelKey === key).forEach(installModel);
  }, undefined, err => console.warn('Не удалось загрузить модель', key, err));
});

function makePerson(kind, color, avatarFile, variant = 0, modelType) {
  // готовые 3D-изображения персонажей скачаны с https://ru.pngtree.com/so/3d-student
  const files = [
    'student_0.png', 'student_2.png', 'student_5.png',
    'student_3.png', 'student_4.png', 'student_1.png',
  ];
  const teacherFiles = ['student_3.png', 'student_4.png', 'student_1.png'];
  const file = kind === 'teacher'
    ? teacherFiles[variant % teacherFiles.length]
    : files[variant % files.length];

  const group = new THREE.Group();
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: pngTexture(file), transparent: true, depthWrite: false, alphaTest: 0.02,
  }));
  sprite.scale.set(1.05, 1.6, 1);
  sprite.position.y = 0.8;
  group.add(sprite);
  const isAthlete = modelType === 'athlete';
  const npc = {
    group, sprite,
    modelKey: isAthlete ? 'student' : (modelType || (kind === 'teacher' ? 'teacher' : 'student')),
    clip: isAthlete ? 'run' : null,
    tint: null,
  };
  pendingModels.push(npc);
  if (models[npc.modelKey]) installModel(npc);
  return npc;
}

const NAV_CELL = 0.4;
const ACTOR_RADIUS = 0.25;

function distanceToSegmentSq(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 1e-8 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  const x = ax + t * dx, z = az + t * dz;
  return (px - x) ** 2 + (pz - z) ** 2;
}

function makeFurnitureRects(floor) {
  const rects = [];
  (floor.furniture || []).forEach(item => {
    if (['sport', 'board', 'screen'].includes(item.type)) return;
    const type = FURN_TYPES[item.type];
    if (!type?.parts) return;
    const angle = item.ry || 0;
    const c = Math.cos(angle), s = Math.sin(angle);
    type.parts(item).forEach(part => {
      if (!(part.w > 0) || !(part.d > 0)) return;
      const cx = item.x + (part.x || 0) * c + (part.z || 0) * s;
      const cz = item.z - (part.x || 0) * s + (part.z || 0) * c;
      const hx = Math.abs(c) * part.w / 2 + Math.abs(s) * part.d / 2 + ACTOR_RADIUS;
      const hz = Math.abs(s) * part.w / 2 + Math.abs(c) * part.d / 2 + ACTOR_RADIUS;
      rects.push({ x0: cx - hx, x1: cx + hx, z0: cz - hz, z1: cz + hz });
    });
  });
  return rects;
}

function makeNavData(floorIndex) {
  const floor = FLOORS[floorIndex];
  const slabs = floor.slabs || [];
  const minX = Math.min(...slabs.map(s => s.x0));
  const maxX = Math.max(...slabs.map(s => s.x1));
  const minZ = Math.min(...slabs.map(s => s.z0));
  const maxZ = Math.max(...slabs.map(s => s.z1));
  const nx = Math.ceil((maxX - minX) / NAV_CELL);
  const nz = Math.ceil((maxZ - minZ) / NAV_CELL);
  const walls = (floor.walls || []).map(w => [w.a[0], w.a[1], w.b[0], w.b[1]]);
  const furniture = makeFurnitureRects(floor);
  const blocked = new Uint8Array(nx * nz);

  function isWalkable(x, z) {
    const inSlab = slabs.some(s =>
      x >= s.x0 + ACTOR_RADIUS && x <= s.x1 - ACTOR_RADIUS &&
      z >= s.z0 + ACTOR_RADIUS && z <= s.z1 - ACTOR_RADIUS
    );
    if (!inSlab) return false;
    const wallRadiusSq = 0.34 * 0.34;
    for (const w of walls) {
      if (distanceToSegmentSq(x, z, w[0], w[1], w[2], w[3]) < wallRadiusSq) return false;
    }
    return !furniture.some(r => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1);
  }

  const data = { floorIndex, floor, minX, minZ, nx, nz, cell: NAV_CELL, blocked, isWalkable };
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const x = minX + (ix + 0.5) * NAV_CELL;
      const z = minZ + (iz + 0.5) * NAV_CELL;
      if (!isWalkable(x, z)) blocked[iz * nx + ix] = 1;
    }
  }
  return data;
}

function cellId(data, ix, iz) {
  return iz * data.nx + ix;
}

function cellPoint(data, id) {
  const ix = id % data.nx, iz = Math.floor(id / data.nx);
  return [data.minX + (ix + 0.5) * data.cell, data.minZ + (iz + 0.5) * data.cell];
}

function nearestOpenCell(data, point) {
  const ix0 = Math.max(0, Math.min(data.nx - 1, Math.floor((point[0] - data.minX) / data.cell)));
  const iz0 = Math.max(0, Math.min(data.nz - 1, Math.floor((point[1] - data.minZ) / data.cell)));
  const maxRing = Math.max(data.nx, data.nz);
  for (let ring = 0; ring < maxRing; ring++) {
    let best = -1, bestDistance = Infinity;
    for (let dz = -ring; dz <= ring; dz++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
        const ix = ix0 + dx, iz = iz0 + dz;
        if (ix < 0 || iz < 0 || ix >= data.nx || iz >= data.nz) continue;
        const id = cellId(data, ix, iz);
        if (data.blocked[id]) continue;
        const p = cellPoint(data, id);
        const distance = (p[0] - point[0]) ** 2 + (p[1] - point[1]) ** 2;
        if (distance < bestDistance) { best = id; bestDistance = distance; }
      }
    }
    if (best >= 0) return best;
  }
  return -1;
}

function heapPush(heap, value) {
  let index = heap.length;
  heap.push(value);
  while (index > 0) {
    const parent = (index - 1) >> 1;
    if (heap[parent].f <= value.f) break;
    heap[index] = heap[parent];
    index = parent;
  }
  heap[index] = value;
}

function heapPop(heap) {
  const first = heap[0];
  const last = heap.pop();
  if (heap.length && last) {
    let index = 0;
    while (true) {
      const left = index * 2 + 1, right = left + 1;
      if (left >= heap.length) break;
      const child = right < heap.length && heap[right].f < heap[left].f ? right : left;
      if (heap[child].f >= last.f) break;
      heap[index] = heap[child];
      index = child;
    }
    heap[index] = last;
  }
  return first;
}

function findCellPath(data, from, to) {
  const start = nearestOpenCell(data, from);
  const goal = nearestOpenCell(data, to);
  if (start < 0 || goal < 0) return [];
  if (start === goal) return [cellPoint(data, start)];
  const gScore = new Float64Array(data.blocked.length); gScore.fill(Infinity);
  const parent = new Int32Array(data.blocked.length); parent.fill(-1);
  const closed = new Uint8Array(data.blocked.length);
  const goalX = goal % data.nx, goalZ = Math.floor(goal / data.nx);
  const startX = start % data.nx, startZ = Math.floor(start / data.nx);
  const heuristic = (ix, iz) => {
    const dx = Math.abs(ix - goalX), dz = Math.abs(iz - goalZ);
    return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
  };
  const heap = [];
  gScore[start] = 0;
  heapPush(heap, { id: start, g: 0, f: heuristic(startX, startZ) });
  const directions = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

  while (heap.length) {
    const current = heapPop(heap);
    if (closed[current.id] || current.g !== gScore[current.id]) continue;
    if (current.id === goal) {
      const path = [];
      let id = goal;
      while (id >= 0) {
        path.push(cellPoint(data, id));
        if (id === start) break;
        id = parent[id];
      }
      return path.reverse();
    }
    closed[current.id] = 1;
    const ix = current.id % data.nx, iz = Math.floor(current.id / data.nx);
    for (const [dx, dz] of directions) {
      const x = ix + dx, z = iz + dz;
      if (x < 0 || z < 0 || x >= data.nx || z >= data.nz) continue;
      const next = cellId(data, x, z);
      if (data.blocked[next] || closed[next]) continue;
      if (dx && dz && (data.blocked[cellId(data, ix + dx, iz)] || data.blocked[cellId(data, ix, iz + dz)])) continue;
      const g = current.g + (dx && dz ? Math.SQRT2 : 1);
      if (g >= gScore[next]) continue;
      gScore[next] = g;
      parent[next] = current.id;
      heapPush(heap, { id: next, g, f: g + heuristic(x, z) });
    }
  }
  return [];
}

function smoothPath(path, data) {
  if (path.length <= 2) return path;
  const clearLine = (a, b) => {
    const distance = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.ceil(distance / (data.cell * 0.1));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = a[0] + (b[0] - a[0]) * t;
      const z = a[1] + (b[1] - a[1]) * t;
      if (!data.isWalkable(x, z)) return false;
    }
    return true;
  };
  const result = [path[0]];
  let anchor = 0;
  while (anchor < path.length - 1) {
    let furthest = path.length - 1;
    while (furthest > anchor + 1 && !clearLine(path[anchor], path[furthest])) furthest--;
    result.push(path[furthest]);
    anchor = furthest;
  }
  return result;
}

function buildRouteLoop(points, data) {
  if (points.length < 2) return points.map(p => [...p]);
  const result = [];
  let failed = false;
  const appendSegment = (from, to) => {
    const segment = smoothPath(findCellPath(data, from, to), data);
    if (!segment.length) { failed = true; return; }
    result.push(...(result.length ? segment.slice(1) : segment));
  };
  for (let i = 0; i < points.length - 1; i++) appendSegment(points[i], points[i + 1]);
  for (let i = points.length - 1; i > 0; i--) appendSegment(points[i], points[i - 1]);
  return !failed && result.length > 1 ? result : [];
}

export function rebuildNPCRoutes(npcs, reset = false) {
  const navData = FLOORS.map((_, i) => makeNavData(i));
  npcs.forEach((npc, index) => {
    const old = [npc.group.position.x, npc.group.position.z];
    const data = navData[npc.floorIndex ?? 0];
    if (!data) return;
    npc.navPath = buildRouteLoop(npc.points, data);
    if (!npc.navPath.length) {
      const safeStart = nearestOpenCell(data, npc.points[0]);
      npc.navPath = safeStart >= 0 ? [cellPoint(data, safeStart)] : [];
    }
    npc.navData = data;
    npc.navId = index;
    if (!npc.navPath.length) return;
    let nearest = 0, nearestDistance = Infinity;
    npc.navPath.forEach((point, i) => {
      const distance = (point[0] - old[0]) ** 2 + (point[1] - old[1]) ** 2;
      if (distance < nearestDistance) { nearest = i; nearestDistance = distance; }
    });
    if (reset || !npc.navPath.length) nearest = 0;
    npc.group.position.set(npc.navPath[nearest][0], 0, npc.navPath[nearest][1]);
    npc.navIndex = (nearest + 1) % npc.navPath.length;
  });
}

function walkUpdate(dt, playerWorldPosition, allNpcs) {
  const path = this.navPath || this.points;
  if (path.length < 2) return;
  if (this.navIndex >= path.length) this.navIndex = 0;
  const target = path[this.navIndex];
  let dx = target[0] - this.group.position.x;
  let dz = target[1] - this.group.position.z;
  let distance = Math.hypot(dx, dz);
  if (distance < this.speed * dt + 0.08) {
    this.navIndex = (this.navIndex + 1) % path.length;
    const next = path[this.navIndex];
    dx = next[0] - this.group.position.x;
    dz = next[1] - this.group.position.z;
    distance = Math.hypot(dx, dz);
  }
  if (distance < 1e-5) return;
  let dirX = dx / distance, dirZ = dz / distance;
  let avoidX = 0, avoidZ = 0;

  for (const other of allNpcs) {
    if (other === this || other.group.parent !== this.group.parent) continue;
    const ox = this.group.position.x - other.group.position.x;
    const oz = this.group.position.z - other.group.position.z;
    const d = Math.hypot(ox, oz);
    if (d < 1.45 && d > 1e-4) {
      const weight = (1.45 - d) / 1.45;
      avoidX += (ox / d) * weight * 0.85;
      avoidZ += (oz / d) * weight * 0.85;
      const otherTarget = other.navPath?.[other.navIndex % (other.navPath?.length || 1)];
      const otherDx = otherTarget ? otherTarget[0] - other.group.position.x : 0;
      const otherDz = otherTarget ? otherTarget[1] - other.group.position.z : 0;
      const alignment = dirX * otherDx + dirZ * otherDz;
      const side = alignment < 0 ? 1 : (this.navId < other.navId ? 1 : -1);
      avoidX += -dirZ * weight * 0.55 * side;
      avoidZ += dirX * weight * 0.55 * side;
    }
  }

  let playerLocal = null;
  if (playerWorldPosition && this.group.parent) {
    playerLocal = this.group.parent.worldToLocal(playerWorldPosition.clone());
    const px = this.group.position.x - playerLocal.x;
    const pz = this.group.position.z - playerLocal.z;
    const d = Math.hypot(px, pz);
    if (d < 1.5 && d > 1e-4) {
      const weight = (1.5 - d) / 1.5;
      avoidX += (px / d) * weight * 1.1;
      avoidZ += (pz / d) * weight * 1.1;
    }
  }

  const steeredX = dirX + avoidX, steeredZ = dirZ + avoidZ;
  const steeredLen = Math.hypot(steeredX, steeredZ) || 1;
  const step = this.speed * dt;
  const moveX = steeredX / steeredLen * step;
  const moveZ = steeredZ / steeredLen * step;
  const isDynamicClear = (x, z) => {
    for (const other of allNpcs) {
      if (other === this || other.group.parent !== this.group.parent) continue;
      if (Math.hypot(x - other.group.position.x, z - other.group.position.z) < 0.7) return false;
    }
    return !playerLocal || Math.hypot(x - playerLocal.x, z - playerLocal.z) >= 0.75;
  };
  const walkable = this.navData?.isWalkable || (() => true);
  const nextX = this.group.position.x + moveX;
  if (walkable(nextX, this.group.position.z) && isDynamicClear(nextX, this.group.position.z)) {
    this.group.position.x = nextX;
  }
  const nextZ = this.group.position.z + moveZ;
  if (walkable(this.group.position.x, nextZ) && isDynamicClear(this.group.position.x, nextZ)) {
    this.group.position.z = nextZ;
  }
  const movedX = this.group.position.x - (nextX - moveX);
  const movedZ = this.group.position.z - (nextZ - moveZ);
  if (Math.hypot(movedX, movedZ) > 0.001) {
    this.group.rotation.y = Math.atan2(movedX, movedZ);
  }
}

export function createNPCs(floorGroups) {
  // Каждый персонаж ходит внутри СВОЕГО помещения — такие маршруты не пересекаются.
  // Позиции взяты по центрам комнат из floors.js. Скорость — в м/с (в масштабе плана).
  const routes = [
    // 1 этаж
    { key: 'male_student',   floor: 0, points: [[18, 4.2], [46, 4.2]], speed: 1.1 },  // коридор 30
    { key: 'female_teacher', floor: 0, points: [[4, 7.5], [4, 11]], speed: 0.8 },      // столовая
    { key: 'principal',      floor: 0, points: [[-8, 9], [-1, 9]], speed: 0.75 },     // зал ожидания
    { key: 'male_teacher',   floor: 0, points: [[26.75, 6.5], [26.75, 11]], speed: 0.85 }, // каб. 24
    { key: 'female_teacher', floor: 0, points: [[-10.8, 4.5], [-10.8, 11]], speed: 0.8 },  // проход в каб. 33
    // 2 этаж
    { key: 'male_student',   floor: 1, points: [[46, 4.2], [18, 4.2]], speed: 1.1 },  // коридор
    { key: 'male_teacher',   floor: 1, points: [[1.5, 8.7], [9, 8.7]], speed: 0.85 },  // каб. 29
    { key: 'female_teacher', floor: 1, points: [[30.6, 6.5], [30.6, 11]], speed: 0.8 },// каб. 34
    // 3 этаж
    { key: 'male_student',   floor: 2, points: [[4, 5.6], [25, 5.6]], speed: 1.05 },   // коридор
    { key: 'principal',      floor: 2, points: [[3, 9.4], [7.5, 9.4]], speed: 0.75 },  // каб. 20
    { key: 'female_teacher', floor: 2, points: [[21.5, 7.8], [21.5, 11.2]], speed: 0.8 }, // каб. 14
    // новые персонажи (Classroom Wings)
    { key: 'classroom_1',    floor: 0, points: [[35, 6.5], [35, 11]], speed: 1.0 },    // каб. 26
    { key: 'classroom_2',    floor: 0, points: [[-19.2, 4.5], [-19.2, 11]], speed: 1.0 }, // проход в каб. 31
    { key: 'classroom_1',    floor: 1, points: [[42, 6.5], [42, 11]], speed: 1.0 },    // каб. 36
    { key: 'classroom_2',    floor: 2, points: [[12, 2.5], [19, 2.5]], speed: 1.0 },   // каб. 19
  ];

  const npcs = [];
  routes.forEach((r, i) => {
    const group = floorGroups[r.floor];
    if (!group) return;
    const person = makePerson('teacher', 0x36495e, 'teacher_0.png', 0, r.key);
    const start = r.points[0];
    person.group.position.set(start[0], 0, start[1]);
    group.add(person.group);
    // Важно: кладём в массив сам объект person (без {...person}).
    // Модель FBX устанавливается позже в installModel на объект из pendingModels,
    // и копия не получила бы modelRoot — аватар игрока не находил бы персонажа.
    Object.assign(person, {
      floorIndex: r.floor,
      keepSize: true,
      points: r.points,
      seg: 0,
      dir: 1,
      speed: r.speed,
      phase: i * 1.7,
      navId: i,
      update(dt, playerWorldPosition) { walkUpdate.call(this, dt, playerWorldPosition, npcs); },
    });
    npcs.push(person);
  });
  rebuildNPCRoutes(npcs, true);
  return npcs;
}

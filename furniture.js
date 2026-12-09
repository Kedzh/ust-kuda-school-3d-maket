import * as THREE from 'three';

// Мебель как ДАННЫЕ: каждый предмет — дескриптор { type, x, z, ry, w?, d? }
// в координатах плана этажа. Из дескриптора собирается 3D-группа (buildFurnitureItem),
// а 2D-редактор рисует тот же предмет по габаритам FURN_TYPES[type].parts.
// Поэтому правки в 2D и 3D идут от одних и тех же данных.

const mats = {
  top: new THREE.MeshStandardMaterial({ color: 0xb08a5e, roughness: 0.75 }),
  metal: new THREE.MeshStandardMaterial({ color: 0x6b7783, roughness: 0.6, metalness: 0.3 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x42525f, roughness: 0.7 }),
  light: new THREE.MeshStandardMaterial({ color: 0xd9dde0, roughness: 0.8 }),
  green: new THREE.MeshStandardMaterial({ color: 0x6f8c72, roughness: 0.9 }),
  line: new THREE.MeshBasicMaterial({ color: 0xf2f4f6 }),
};

function box(parent, x, y, z, w, h, d, mat) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

// стул: локальные координаты, поворот задаётся самим стулом
function chair(parent, x, z, ry) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  parent.add(g);
  box(g, 0, 0.44, 0, 0.48, 0.06, 0.48, mats.dark);
  box(g, 0, 0.7, 0.22, 0.48, 0.5, 0.06, mats.dark);
  box(g, 0, 0.22, 0, 0.06, 0.44, 0.06, mats.metal);
}

// ---------- типы мебели ----------
// parts(it) — габаритные прямоугольники предмета в ЛОКАЛЬНЫХ координатах
// (x, z — центр прямоугольника, w/d — размеры). Используются и в 2D, и для hit-test.
export const FURN_TYPES = {
  desk: {
    label: 'Стол со стулом',
    parts: () => [
      { w: 1.25, d: 0.7, x: 0, z: 0, c: '#b08a5e' },
      { w: 0.48, d: 0.7, x: 0, z: -0.9, c: '#42525f' },
    ],
    build(g) {
      box(g, 0, 0.72, 0, 1.25, 0.06, 0.7, mats.top);
      for (const sx of [-0.54, 0.54]) for (const sz of [-0.27, 0.27]) box(g, sx, 0.35, sz, 0.06, 0.7, 0.06, mats.metal);
      chair(g, 0, -0.9, 0);
    },
  },
  chair: {
    label: 'Стул',
    parts: () => [{ w: 0.48, d: 0.7, x: 0, z: 0.1, c: '#42525f' }],
    build(g) { chair(g, 0, 0, 0); },
  },
  table: {
    label: 'Стол',
    w: 1.6, d: 0.9,
    parts: it => {
      const d = it.d ?? 0.9;
      return [
        { w: it.w ?? 1.6, d, x: 0, z: 0, c: '#b08a5e' },
        { w: 0.48, d: 0.7, x: 0, z: -(d / 2 + 0.45), c: '#42525f' },
        { w: 0.48, d: 0.7, x: 0, z: d / 2 + 0.45, c: '#42525f' },
      ];
    },
    build(g, it) {
      const w = it.w ?? 1.6, d = it.d ?? 0.9;
      box(g, 0, 0.74, 0, w, 0.06, d, mats.top);
      for (const sx of [-w / 2 + 0.12, w / 2 - 0.12]) for (const sz of [-d / 2 + 0.1, d / 2 - 0.1]) {
        box(g, sx, 0.36, sz, 0.06, 0.72, 0.06, mats.metal);
      }
      chair(g, 0, -(d / 2 + 0.45), 0);
      chair(g, 0, d / 2 + 0.45, Math.PI);
    },
  },
  cabinet: {
    label: 'Шкаф',
    parts: () => [{ w: 0.9, d: 0.45, x: 0, z: 0, c: '#d9dde0' }],
    build(g) { box(g, 0, 0.8, 0, 0.9, 1.6, 0.45, mats.light); },
  },
  bench: {
    label: 'Лавка',
    w: 2.0,
    parts: it => [{ w: it.w ?? 2, d: 0.42, x: 0, z: 0, c: '#b08a5e' }],
    build(g, it) {
      const w = it.w ?? 2;
      box(g, 0, 0.45, 0, w, 0.1, 0.42, mats.top);
      for (const sx of [-w / 2 + 0.2, w / 2 - 0.2]) box(g, sx, 0.22, 0, 0.08, 0.44, 0.36, mats.metal);
    },
  },
  rack: {
    label: 'Стеллаж',
    w: 2.0,
    parts: it => [{ w: it.w ?? 2, d: 0.5, x: 0, z: 0, c: '#d9dde0' }],
    build(g, it) {
      const w = it.w ?? 2;
      box(g, 0, 0.95, 0, w, 1.9, 0.5, mats.light);
      const count = Math.max(2, Math.floor(w / 0.6));
      for (let i = 1; i < count; i++) {
        box(g, -w / 2 + (w / count) * i, 0.95, 0.26, 0.04, 1.8, 0.04, mats.metal);
      }
    },
  },
  wc: {
    label: 'Кабинка WC',
    parts: () => [{ w: 0.95, d: 1.1, x: 0, z: 0, c: '#d9dde0' }],
    build(g) {
      box(g, 0, 0.95, 0, 0.95, 1.9, 1.1, mats.light);
      box(g, 0, 0.4, 0.2, 0.38, 0.42, 0.55, mats.top);
    },
  },
  schoolDesk: {
    label: 'Парта',
    parts: () => [
      { w: 0.62, d: 0.42, x: 0, z: 0, c: '#b08a5e' },
      { w: 0.54, d: 0.3, x: 0, z: -0.42, c: '#42525f' },
    ],
    build(g) {
      box(g, 0, 0.72, 0, 0.62, 0.04, 0.42, mats.top);
      for (const sx of [-0.25, 0.25]) for (const sz of [-0.16, 0.16]) box(g, sx, 0.35, sz, 0.04, 0.7, 0.04, mats.metal);
      box(g, 0, 0.45, -0.42, 0.54, 0.04, 0.26, mats.top);
      box(g, 0, 0.24, -0.42, 0.04, 0.44, 0.04, mats.metal);
    },
  },
  tdesk: {
    label: 'Учительский стол',
    parts: () => [{ w: 1.4, d: 0.7, x: 0, z: 0, c: '#b08a5e' }],
    build(g) {
      box(g, 0, 0.74, 0, 1.4, 0.06, 0.7, mats.top);
      box(g, 0, 0.36, 0, 0.08, 0.72, 0.08, mats.metal);
    },
  },
  board: {
    label: 'Доска',
    w: 4.2,
    parts: it => [{ w: it.w ?? 4.2, d: 0.12, x: 0, z: 0, c: '#42525f' }],
    build(g, it) { box(g, 0, 1.55, 0, it.w ?? 4.2, 1.0, 0.05, mats.dark); },
  },
  screen: {
    label: 'Экран на стене',
    parts: () => [{ w: 0.7, d: 0.1, x: 0, z: 0, c: '#42525f' }],
    build(g) { box(g, 0, 1.15, 0, 0.7, 0.42, 0.05, mats.dark); },
  },
  sport: {
    label: 'Разметка площадки',
    w: 14, d: 10, circle: true,
    parts: it => [{ w: it.w ?? 14, d: it.d ?? 10, x: 0, z: 0, c: 'rgba(242,244,246,0.10)' }],
    build(g, it) {
      const lw = it.w ?? 14, ld = it.d ?? 10, t = 0.06;
      box(g, 0, 0.035, -ld / 2, lw, 0.012, t, mats.line);
      box(g, 0, 0.035, ld / 2, lw, 0.012, t, mats.line);
      box(g, -lw / 2, 0.035, 0, t, 0.012, ld, mats.line);
      box(g, lw / 2, 0.035, 0, t, 0.012, ld, mats.line);
      box(g, 0, 0.035, 0, t, 0.012, ld, mats.line);
      const circle = new THREE.Mesh(new THREE.RingGeometry(1.4, 1.47, 48), mats.line);
      circle.rotation.x = -Math.PI / 2;
      circle.position.set(0, 0.037, 0);
      g.add(circle);
    },
  },
};

// ---------- генерация данных из раскладки комнат ----------
// Повторяет прежнюю процедурную расстановку (furnishRoom), но возвращает дескрипторы.
export function furnitureFromRoom(room) {
  const items = [];
  const w = room.x1 - room.x0, d = room.z1 - room.z0;
  const cx = (room.x0 + room.x1) / 2, cz = (room.z0 + room.z1) / 2;
  const nm = ((room.name || '') + ' ' + room.n).toLowerCase();
  const num = room.n;
  const put = (type, x, z, ry = 0, extra = {}) => items.push(Object.assign({ type, x, z, ry }, extra));

  if (nm.includes('коридор') || nm.includes('холл') || nm.includes('ожидания')) {
    const n = Math.max(1, Math.floor(w / 5));
    for (let i = 0; i < n; i++) put('bench', room.x0 + (i + 0.5) * (w / n), cz + d * 0.28, 0, { w: 1.8 });
  } else if (nm.includes('столовая')) {
    const cols = Math.max(1, Math.floor(w / 2.8));
    const rows = d > 4 ? 2 : 1;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      put('table', room.x0 + (i + 0.5) * (w / cols), room.z0 + (j + 0.5) * (d / rows));
    }
  } else if (nm.includes('спорт')) {
    const lw = Math.min(w - 1.2, 14), ld = Math.min(d - 1.2, 10);
    put('sport', cx, cz, 0, { w: lw, d: ld });
    put('bench', room.x0 + 0.9, cz + d * 0.3, 0, { w: 1.8 });
    put('bench', room.x1 - 0.9, cz + d * 0.3, 0, { w: 1.8 });
  } else if (nm.includes('игровой')) {
    const cols = Math.max(1, Math.floor(w / 3));
    for (let i = 0; i < cols; i++) put('table', room.x0 + (i + 0.5) * (w / cols), cz, 0, { w: 1.2, d: 0.8 });
  } else if (nm.includes('гардероб')) {
    put('rack', cx, room.z0 + 0.6, 0, { w: Math.min(w - 0.8, 4) });
  } else if (nm.includes('диспетчерская')) {
    put('desk', cx, cz + d * 0.15, 0);
    put('screen', cx, cz + d * 0.15 - 0.15, 0);
    put('cabinet', cx - w * 0.28, cz + d * 0.34, 0);
  } else if (nm.includes('wc') || nm === 'туалет') {
    const n = Math.max(1, Math.floor(w / 1.2));
    for (let i = 0; i < n; i++) put('wc', room.x0 + (i + 0.5) * (w / n), cz, 0);
  } else if (nm.includes('подсобка')) {
    put('rack', cx, room.z0 + 0.6, 0, { w: Math.min(w - 0.8, 3) });
    put('cabinet', cx + w * 0.3, cz + d * 0.3, 0);
  } else if (/^\d+$/.test(num) && w < 4.2 && d > 6) {
    // В узком длинном кабинете мебель ставим одной стороной, оставляя проход.
    const sideX = room.x0 + 0.7;
    put('desk', sideX, cz, 0);
    put('cabinet', sideX, room.z0 + 0.55, 0);
  } else if (/^\d+$/.test(num)) {
    if (w * d > 30 && w > 5) {
      // большой учебный кабинет: 10 парт в два ряда по пять
      const cols = 5, rows = 2;
      const gapX = Math.min((w - 1.0) / cols, 1.4);
      const gapZ = Math.min((d - 1.4) / rows, 1.6);
      const startX = cx - (cols - 1) * gapX / 2;
      const clearSide = w < 6.2 ? 0.45 : 0;
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        put('schoolDesk', startX + c * gapX + clearSide, room.z0 + 2.3 + r * gapZ, 0);
      }
      put('tdesk', cx, room.z0 + 0.8, 0);
      put('board', cx, room.z0 + 0.12, 0, { w: Math.min(w - 1.0, 4.2) });
    } else {
      const big = w > 6 || d > 6;
      const xs = big ? [cx - w * 0.22, cx + w * 0.22] : [cx];
      xs.forEach(x => put('desk', x, cz + d * 0.12, 0));
      if (w > 2.6) put('cabinet', cx - w * 0.3, room.z0 + 0.5, 0);
      if (big) put('cabinet', cx + w * 0.3, room.z0 + 0.5, 0);
    }
  }
  return items;
}

// сгенерировать мебель для всего этажа (один раз, дальше данные правятся в конструкторе)
export function planFurniture(floor) {
  return (floor.rooms || []).flatMap(r => furnitureFromRoom(r));
}

// ---------- сборка 3D-объекта из дескриптора ----------
export function buildFurnitureItem(item) {
  const t = FURN_TYPES[item.type];
  const g = new THREE.Group();
  if (t && t.build) t.build(g, item);
  g.position.set(item.x, 0, item.z);
  g.rotation.y = item.ry || 0;
  return g;
}

// попадание точки плана в предмет (с учётом поворота) — для 2D-редактора
export function furnitureHit(item, px, pz) {
  const t = FURN_TYPES[item.type];
  if (!t) return Math.hypot(px - item.x, pz - item.z) < 0.6;
  const ry = item.ry || 0;
  const c = Math.cos(ry), s = Math.sin(ry);
  const dx = px - item.x, dz = pz - item.z;
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  return (t.parts ? t.parts(item) : []).some(p =>
    Math.abs(lx - (p.x || 0)) <= p.w / 2 + 0.06 &&
    Math.abs(lz - (p.z || 0)) <= p.d / 2 + 0.06
  );
}

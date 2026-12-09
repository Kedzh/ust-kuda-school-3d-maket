import { FURN_TYPES, furnitureHit } from './furniture.js';
import { saveLayout, exportJSON, refreshWaypoints } from './constructor.js';

// Глобальный 2D-редактор: полноэкранная плоская карта выбранного этажа.
// Работает с ТЕМИ ЖЕ данными, что и 3D (FLOORS / PHOTO_SPOTS / AUDIO_SPOTS /
// маршруты NPC / floor.furniture), поэтому правки видны в 3D сразу после
// вызова соответствующего rebuild*.

let ctx = null;
let open = false;
let fi = 0;                    // текущий этаж (0..2)
let tool = 'select';
let SNAP = 1;
const snap = v => Math.round(v / SNAP) * SNAP;

const view = { cx: 20, cz: 6, s: 14 };   // центр вида (м) и масштаб (px/м)
let selected = null;          // {kind, ...}
let wallStart = null;         // первая точка стены
let dragging = null;          // перетаскивание объекта
let down = null;              // {x, y, world, hit}
let panning = false;
let furnType = 'desk';
let raf = 0;

let canvas, c2d, propsEl, statusEl, paletteEl;
const el = {};                // ссылки на элементы UI

const TOOLS = [
  ['select', 'Выбор'],
  ['wall', 'Стена'],
  ['door', 'Дверь'],
  ['window', 'Окно'],
  ['stair', 'Лестница'],
  ['furniture', 'Мебель'],
  ['photo', 'Фото-стенд'],
  ['audio', 'Аудио-стенд'],
  ['route', 'Маршруты'],
  ['delete', 'Удалить'],
];

const HINTS = {
  select: 'Клик — выбрать, перетащить — двигать. R — повернуть на 15° (Shift+R — в другую сторону). Del — удалить. Колесо — масштаб, перетаскивание пустоты — панорама.',
  wall: 'Клик — начало стены, второй клик — конец. Концы притягиваются к сетке.',
  door: 'Клик рядом со стеной — дверь в проёме.',
  window: 'Клик рядом со стеной — окно.',
  stair: 'Клик по этажу — новая лестница.',
  furniture: 'Выберите тип предмета и кликните по этажу.',
  photo: 'Клик рядом со стеной — фото-стенд (номер и подпись правятся в панели).',
  audio: 'Клик по этажу — аудио-стойка.',
  route: 'Клик по жёлтой точке — выбрать, перетащить — двигать. Клик по пустому месту — новая точка маршрута.',
  delete: 'Клик по объекту — удалить.',
};

// ------------------------------------------------------------------ UI
export function initEditor2D(context) {
  ctx = context;

  const wrap = document.createElement('div');
  wrap.id = 'ed2d';
  wrap.innerHTML = `
    <div class="ed-top">
      <b class="ed-title">2D-редактор</b>
      <span class="ed-floors" id="edFloors"></span>
      <span class="ed-tools" id="edTools"></span>
      <label class="ed-snap">Сетка
        <select id="edSnap">
          <option value="0.25">0.25 м</option>
          <option value="0.5">0.5 м</option>
          <option value="1" selected>1 м</option>
          <option value="2">2 м</option>
        </select>
      </label>
      <span class="ed-actions">
        <button id="edSave">Сохранить</button>
        <button id="edExport">Экспорт JSON</button>
        <button id="edReset">Сброс</button>
        <button id="edClose" class="ed-primary">Вернуться в 3D</button>
      </span>
    </div>
    <canvas id="edCanvas"></canvas>
    <div class="ed-palette" id="edPalette" style="display:none"></div>
    <div class="ed-props" id="edProps"></div>
    <div class="ed-status" id="edStatus">Выберите инструмент. R — повернуть выбранный объект на 15°.</div>`;
  document.body.appendChild(wrap);

  canvas = el.canvas = wrap.querySelector('#edCanvas');
  c2d = canvas.getContext('2d');
  propsEl = el.props = wrap.querySelector('#edProps');
  statusEl = el.status = wrap.querySelector('#edStatus');
  paletteEl = el.palette = wrap.querySelector('#edPalette');

  const floorsEl = wrap.querySelector('#edFloors');
  [0, 1, 2].forEach(i => {
    const b = document.createElement('button');
    b.textContent = 'Этаж ' + (i + 1);
    b.dataset.fi = i;
    b.onclick = () => { fi = i; clearSel(); fitView(); syncFloors(); status('Этаж ' + (i + 1)); };
    floorsEl.appendChild(b);
  });
  syncFloors();

  const toolsEl = wrap.querySelector('#edTools');
  TOOLS.forEach(([id, label]) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.dataset.tool = id;
    b.onclick = () => setTool(id);
    toolsEl.appendChild(b);
  });

  // палитра типов мебели
  Object.entries(FURN_TYPES).forEach(([key, t]) => {
    const b = document.createElement('button');
    b.textContent = t.label;
    b.dataset.furn = key;
    b.onclick = () => {
      furnType = key;
      paletteEl.querySelectorAll('button').forEach(x => x.classList.toggle('active', x.dataset.furn === key));
      status('Тип: ' + t.label + ' — кликните по этажу.');
    };
    paletteEl.appendChild(b);
  });
  paletteEl.querySelector('button')?.classList.add('active');

  wrap.querySelector('#edSnap').onchange = e => {
    SNAP = parseFloat(e.target.value) || 1;
    status('Шаг сетки: ' + SNAP + ' м.');
  };
  wrap.querySelector('#edSave').onclick = () => { saveLayout(); status('Раскладка сохранена в браузере.'); };
  wrap.querySelector('#edExport').onclick = () => { exportJSON(); status('JSON выгружен.'); };
  wrap.querySelector('#edReset').onclick = () => {
    if (confirm('Удалить все изменения конструктора и вернуть исходную раскладку?')) {
      localStorage.removeItem('maket_layout');
      location.reload();
    }
  };
  wrap.querySelector('#edClose').onclick = close;
  document.getElementById('btn2d').onclick = () => (open ? close() : open2d());

  bindCanvas();
  window.addEventListener('resize', resizeCanvas);
}

function syncFloors() {
  document.querySelectorAll('#edFloors button').forEach(b => b.classList.toggle('active', +b.dataset.fi === fi));
}

function setTool(id) {
  tool = id;
  wallStart = null;
  document.querySelectorAll('#edTools button').forEach(b => b.classList.toggle('active', b.dataset.tool === id));
  paletteEl.style.display = id === 'furniture' ? 'flex' : 'none';
  if (id !== 'select') clearSel();
  status(HINTS[id] || '');
}

function status(msg) { if (statusEl) statusEl.textContent = msg; }

// ------------------------------------------------------------------ открытие/закрытие
function open2d() {
  open = true;
  document.getElementById('ed2d').classList.add('on');
  document.getElementById('btn2d').classList.add('active');
  ctx.setStaticMerge?.(false); // при редактировании объединение статики выключаем
  resizeCanvas();
  fitView();
  setTool(tool);
  cancelAnimationFrame(raf);
  loop();
}

function close() {
  open = false;
  cancelAnimationFrame(raf);
  document.getElementById('ed2d').classList.remove('on');
  document.getElementById('btn2d').classList.remove('active');
  ctx.setStaticMerge?.(true); // вернуть объединение статики
}

function resizeCanvas() {
  if (!canvas) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  canvas.style.width = window.innerWidth + 'px';
  canvas.style.height = window.innerHeight + 'px';
  c2d.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function floorBBox() {
  const floor = ctx.FLOORS[fi];
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  const acc = (a, b, c, d) => { x0 = Math.min(x0, a); z0 = Math.min(z0, b); x1 = Math.max(x1, c); z1 = Math.max(z1, d); };
  (floor.slabs || []).forEach(s => acc(s.x0, s.z0, s.x1, s.z1));
  (floor.walls || []).forEach(w => acc(w.a[0], w.a[1], w.b[0], w.b[1]));
  if (!isFinite(x0)) { x0 = 0; z0 = 0; x1 = 40; z1 = 12; }
  return { x0, z0, x1, z1 };
}

function fitView() {
  const b = floorBBox();
  const w = window.innerWidth, h = window.innerHeight;
  view.cx = (b.x0 + b.x1) / 2;
  view.cz = (b.z0 + b.z1) / 2;
  view.s = Math.max(3, Math.min((w - 120) / (b.x1 - b.x0 + 2), (h - 160) / (b.z1 - b.z0 + 2), 40));
}

// ------------------------------------------------------------------ координаты
const W = () => window.innerWidth;
const H = () => window.innerHeight;
const sx = x => (x - view.cx) * view.s + W() / 2;
const sz = z => (z - view.cz) * view.s + H() / 2;
const wx = px => (px - W() / 2) / view.s + view.cx;
const wz = pz => (pz - H() / 2) / view.s + view.cz;

// ------------------------------------------------------------------ геометрия стен
function wallGeom(spec) {
  const [x1, z1] = spec.a, [x2, z2] = spec.b;
  const dx = x2 - x1, dz = z2 - z1;
  const L = Math.hypot(dx, dz) || 0.0001;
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

  const segs = [];
  let cursor = 0;
  for (const op of openings) {
    const s = Math.max(cursor, op.at - op.w / 2);
    const e = Math.min(L, op.at + op.w / 2);
    if (s > cursor + 0.01) segs.push([cursor, s]);
    cursor = Math.max(cursor, e);
  }
  if (cursor < L - 0.01) segs.push([cursor, L]);
  return { x1, z1, dx, dz, L, segs, openings };
}

// проекция точки на стену: {t — расстояние от a, d — боковое расклонение}
function projectOnWall(g, px, pz) {
  const t = ((px - g.x1) * g.dx + (pz - g.z1) * g.dz) / (g.L * g.L) * g.L;
  const tc = Math.max(0, Math.min(g.L, t));
  const cx = g.x1 + g.dx * tc / g.L, cz = g.z1 + g.dz * tc / g.L;
  return { t: tc, d: Math.hypot(px - cx, pz - cz), cx, cz };
}

// ------------------------------------------------------------------ выбор объектов
function pick(wx0, wz0) {
  const floor = ctx.FLOORS[fi];

  // точки маршрутов — инструментами «Маршруты», «Выбор», «Удалить»
  if (tool === 'route' || tool === 'select' || tool === 'delete') {
    for (let ni = 0; ni < ctx.npcs.length; ni++) {
      const npc = ctx.npcs[ni];
      if (npc.group.parent !== ctx.floorGroups[fi]) continue;
      for (let pi = 0; pi < npc.points.length; pi++) {
        const p = npc.points[pi];
        if (Math.hypot(wx0 - p[0], wz0 - p[1]) < 0.6) return { kind: 'wp', ni, pi };
      }
    }
  }

  const furn = floor.furniture || [];
  for (let i = 0; i < furn.length; i++) {
    if (furnitureHit(furn[i], wx0, wz0)) return { kind: 'furn', idx: i };
  }

  for (let i = 0; i < ctx.PHOTO_SPOTS.length; i++) {
    const s = ctx.PHOTO_SPOTS[i];
    if (s.floor === fi && Math.hypot(wx0 - s.x, wz0 - s.z) < 0.8) return { kind: 'photo', idx: i };
  }
  for (let i = 0; i < ctx.AUDIO_SPOTS.length; i++) {
    const s = ctx.AUDIO_SPOTS[i];
    if (s.floor === fi && Math.hypot(wx0 - s.x, wz0 - s.z) < 0.7) return { kind: 'audio', idx: i };
  }

  const stairs = floor.stairs || [];
  for (let i = 0; i < stairs.length; i++) {
    const st = stairs[i];
    const w = st.w ?? 2.4, d = st.d ?? 2.2;
    if (Math.abs(wx0 - st.x) <= w / 2 + 0.1 && Math.abs(wz0 - st.z) <= d / 2 + 0.1) return { kind: 'stair', idx: i };
  }

  // стены, двери, окна — по ближайшей стене
  let best = null;
  (floor.walls || []).forEach((spec, wi) => {
    const g = wallGeom(spec);
    const pr = projectOnWall(g, wx0, wz0);
    if (pr.d > 0.45) return;
    // дверь рядом?
    for (const at of (spec.doors || [])) {
      if (Math.abs(pr.t - at) < 0.75 && pr.d < 0.45) {
        if (!best || pr.d < best.d) best = { kind: 'door', wi, at, d: pr.d, t: pr.t };
      }
    }
    for (const at of (Array.isArray(spec.windows) ? spec.windows : [])) {
      if (Math.abs(pr.t - at) < 0.75 && pr.d < 0.45) {
        if (!best || pr.d < best.d) best = { kind: 'window', wi, at, d: pr.d, t: pr.t };
      }
    }
    if (!best || pr.d < best.d) {
      const isEdge = pr.t < 0.4 || pr.t > g.L - 0.4;
      best = { kind: 'wall', wi, d: pr.d + (isEdge ? 0.3 : 0), t: pr.t, end: pr.t < g.L / 2 ? 'a' : 'b', g };
    }
  });
  return best;
}

// ------------------------------------------------------------------ свойства
function clearSel() {
  selected = null;
  if (propsEl) propsEl.innerHTML = '';
}

function numField(label, val, key) {
  return `<label>${label}<input data-key="${key}" value="${val}"></label>`;
}

function renderProps() {
  if (!selected) { propsEl.innerHTML = ''; return; }
  const floor = ctx.FLOORS[fi];
  let html = '';
  const s = selected;

  if (s.kind === 'wall') {
    const sp = floor.walls[s.wi];
    if (!sp) return clearSel();
    html = `<b>Стена</b>` + numField('A.X', sp.a[0], 'ax') + numField('A.Z', sp.a[1], 'az') +
      numField('B.X', sp.b[0], 'bx') + numField('B.Z', sp.b[1], 'bz') +
      `<div class="ed-row"><button data-act="apply">Применить</button><button data-act="del">Удалить</button></div>` +
      `<div class="ed-row"><button data-act="adddoor">+ Дверь</button><button data-act="addwindow">+ Окно</button></div>`;
  } else if (s.kind === 'door') {
    const sp = floor.walls[s.wi];
    html = `<b>Дверь</b>` + numField('Позиция на стене (м)', s.at, 'center') +
      `<div class="ed-row"><button data-act="apply">Применить</button><button data-act="del">Удалить</button></div>`;
    if (!sp) html = '';
  } else if (s.kind === 'window') {
    html = `<b>Окно</b>` + numField('Позиция на стене (м)', s.at, 'center') +
      `<div class="ed-row"><button data-act="apply">Применить</button><button data-act="del">Удалить</button></div>`;
  } else if (s.kind === 'stair') {
    const sp = floor.stairs[s.idx];
    if (!sp) return clearSel();
    html = `<b>Лестница</b>` + numField('X', sp.x, 'x') + numField('Z', sp.z, 'z') +
      numField('Ширина (м)', sp.w, 'w') + numField('Длина (м)', sp.d, 'd') +
      numField('Высота (м)', +(sp.height ?? (sp.steps ?? 12) * 0.17).toFixed(2), 'height') +
      numField('Ступени', sp.steps ?? 12, 'steps') +
      `<div class="ed-row"><button data-act="apply">Применить</button><button data-act="del">Удалить</button></div>`;
  } else if (s.kind === 'furn') {
    const sp = floor.furniture[s.idx];
    if (!sp) return clearSel();
    const t = FURN_TYPES[sp.type];
    html = `<b>Мебель: ${t ? t.label : sp.type}</b>` + numField('X', +sp.x.toFixed(2), 'x') +
      numField('Z', +sp.z.toFixed(2), 'z') + numField('Поворот (°)', Math.round((sp.ry || 0) * 180 / Math.PI), 'ry');
    if (t && t.w !== undefined) html += numField('Ширина (м)', sp.w ?? t.w, 'w');
    if (t && t.d !== undefined) html += numField('Глубина (м)', sp.d ?? t.d, 'd');
    html += `<div class="ed-row"><button data-act="apply">Применить</button><button data-act="rotate">⟳ 15°</button><button data-act="del">Удалить</button></div>`;
  } else if (s.kind === 'photo') {
    const sp = ctx.PHOTO_SPOTS[s.idx];
    if (!sp) return clearSel();
    const esc = (val) => String(val ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    const isFile = (sp.image || '').startsWith('data:');
    html = `<b>Фото-стенд ${s.idx + 1}</b>` + numField('Этаж (1-3)', sp.floor + 1, 'floor') +
      numField('X', +sp.x.toFixed(2), 'x') + numField('Z', +sp.z.toFixed(2), 'z') +
      numField('Поворот (°)', Math.round((sp.rotY || 0) * 180 / Math.PI), 'rotY') +
      `<label>Заголовок<input data-key="title" value="${esc(sp.title)}"></label>` +
      `<label>Краткое описание (3–6 предложений)<textarea data-key="caption" rows="3">${esc(sp.caption)}</textarea></label>` +
      `<label>Полный текст (кнопка «Полный текст»)<textarea data-key="full" rows="5">${esc(sp.full)}</textarea></label>` +
      `<label>Фото — ссылка (URL)<input data-key="image" value="${isFile ? '' : esc(sp.image)}" placeholder="${isFile ? 'загружено из файла' : 'assets/exhibits/... или https://...'}"></label>` +
      `<div class="ed-row"><button data-act="upload">Выбрать файл…</button><button data-act="clearphoto">Убрать фото</button></div>` +
      `<div class="ed-row"><span class="ed-note">${isFile ? 'Фото загружено из файла' : (sp.image ? 'Фото по ссылке' : 'Фото подставится автоматически')}</span></div>` +
      `<div class="ed-row"><button data-act="apply">Применить</button><button data-act="rotate">⟳ 15°</button><button data-act="del">Удалить</button></div>`;
  } else if (s.kind === 'audio') {
    const sp = ctx.AUDIO_SPOTS[s.idx];
    if (!sp) return clearSel();
    const esc = (val) => String(val ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    html = `<b>Аудио-стойка A${s.idx + 1}</b>` + numField('Этаж (1-3)', sp.floor + 1, 'floor') +
      numField('X', +sp.x.toFixed(2), 'x') + numField('Z', +sp.z.toFixed(2), 'z') +
      numField('Поворот (°)', Math.round(((sp.rotY ?? Math.PI)) * 180 / Math.PI), 'rotY') +
      `<label>Заголовок<input data-key="title" value="${esc(sp.title)}"></label>` +
      `<label>Краткое описание<textarea data-key="caption" rows="3">${esc(sp.caption)}</textarea></label>` +
      `<label>Полный текст (кнопка «Полный текст»)<textarea data-key="full" rows="5">${esc(sp.full)}</textarea></label>` +
      `<div class="ed-row"><button data-act="apply">Применить</button><button data-act="rotate">⟳ 15°</button><button data-act="del">Удалить</button></div>`;
  } else if (s.kind === 'wp') {
    const npc = ctx.npcs[s.ni];
    const p = npc.points[s.pi];
    html = `<b>Точка маршрута (${s.ni + 1}, №${s.pi + 1})</b>` + numField('X', +p[0].toFixed(2), 'x') +
      numField('Z', +p[1].toFixed(2), 'z') +
      `<div class="ed-row"><button data-act="apply">Применить</button>` +
      `<button data-act="addwp">+ Точка</button><button data-act="delwp">Удалить точку</button></div>`;
  }

  propsEl.innerHTML = html;
  propsEl.querySelectorAll('button').forEach(b => b.onclick = () => propAction(b.dataset.act));
}

function readProps() {
  const out = {};
  propsEl.querySelectorAll('input[data-key], textarea[data-key]').forEach(i => out[i.dataset.key] = i.value);
  return out;
}

// Ручное фото стенда: файл с компьютера (data-URL в раскладке) или ссылка.
function uploadSpotPhoto(s) {
  const sp = ctx.PHOTO_SPOTS[s.idx];
  if (!sp) return;
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = 'image/*';
  inp.onchange = () => {
    const f = inp.files && inp.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      sp.image = String(reader.result || '');
      if (sp.image.length > 1.5e6) {
        status('Фото очень большое и может не сохраниться в браузере — возьмите картинку поменьше (до ~700 КБ).');
      } else {
        status('Фото загружено в стенд.');
      }
      ctx.rebuildMuseum();
      renderProps();
    };
    reader.readAsDataURL(f);
  };
  inp.click();
}

// число из поля ввода; при пустом/мусорном значении — fallback
function num(v, fb) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : fb;
}

function propAction(act) {
  const s = selected;
  if (!s) return;
  const floor = ctx.FLOORS[fi];
  if (act === 'del') return deleteSel();
  if (act === 'delwp') return deleteWaypoint();
  if (act === 'addwp') return addWaypoint();
  if (act === 'rotate') return rotateSelected(15);
  if (act === 'upload') return uploadSpotPhoto(s);
  if (act === 'clearphoto') {
    const sp = ctx.PHOTO_SPOTS[s.idx];
    if (sp) {
      sp.image = '';
      ctx.rebuildMuseum();
      renderProps();
      status('Фото убрано — на стенде подставится автоматически.');
    }
    return;
  }
  const v = readProps();

  if (act === 'adddoor') {
    const spec = floor.walls[s.wi];
    const g = wallGeom(spec);
    let at = snap(g.L / 2);
    at = Math.max(0.7, Math.min(g.L - 0.7, at));
    (spec.doors = spec.doors || []).push(at);
    spec.doors.sort((a, b) => a - b);
    ctx.rebuildShell(fi);
    status('Дверь добавлена.');
    return;
  }
  if (act === 'addwindow') {
    const spec = floor.walls[s.wi];
    const g = wallGeom(spec);
    if (!Array.isArray(spec.windows)) {
      spec.windows = [];
      if (spec.win) for (let i = 0; i < spec.win; i++) spec.windows.push(g.L * (i + 0.5) / spec.win);
      delete spec.win;
    }
    let at = snap(g.L / 2);
    at = Math.max(0.5, Math.min(g.L - 0.5, at));
    spec.windows.push(at);
    spec.windows.sort((a, b) => a - b);
    ctx.rebuildShell(fi);
    status('Окно добавлено.');
    return;
  }
  if (act !== 'apply') return;

  if (s.kind === 'wall') {
    const sp = floor.walls[s.wi];
    sp.a = [snap(num(v.ax, sp.a[0])), snap(num(v.az, sp.a[1]))];
    sp.b = [snap(num(v.bx, sp.b[0])), snap(num(v.bz, sp.b[1]))];
    ctx.rebuildShell(fi);
    status('Стена обновлена.');
  } else if (s.kind === 'door') {
    const sp = floor.walls[s.wi];
    let at = snap(num(v.center, s.at));
    at = Math.max(0.7, Math.min(wallGeom(sp).L - 0.7, at));
    const i = sp.doors.indexOf(s.at);
    if (i >= 0) sp.doors[i] = at;
    sp.doors.sort((a, b) => a - b);
    s.at = at;
    ctx.rebuildShell(fi);
    status('Дверь обновлена.');
  } else if (s.kind === 'window') {
    const sp = floor.walls[s.wi];
    if (!Array.isArray(sp.windows)) sp.windows = [];
    let at = snap(num(v.center, s.at));
    at = Math.max(0.5, Math.min(wallGeom(sp).L - 0.5, at));
    const i = sp.windows.indexOf(s.at);
    if (i >= 0) sp.windows[i] = at;
    sp.windows.sort((a, b) => a - b);
    s.at = at;
    ctx.rebuildShell(fi);
    status('Окно обновлено.');
  } else if (s.kind === 'stair') {
    const sp = floor.stairs[s.idx];
    sp.x = snap(num(v.x, sp.x)); sp.z = snap(num(v.z, sp.z));
    sp.w = Math.max(0.6, num(v.w, sp.w ?? 2.4));
    sp.d = Math.max(0.6, num(v.d, sp.d ?? 2.2));
    sp.height = Math.max(0.5, num(v.height, sp.height ?? (sp.steps ?? 12) * 0.17));
    sp.steps = Math.max(2, Math.min(60, Math.round(num(v.steps, sp.steps ?? 12))));
    ctx.rebuildShell(fi);
    status('Лестница обновлена.');
  } else if (s.kind === 'furn') {
    const sp = floor.furniture[s.idx];
    sp.x = snap(num(v.x, sp.x)); sp.z = snap(num(v.z, sp.z));
    sp.ry = num(v.ry, Math.round((sp.ry || 0) * 180 / Math.PI)) * Math.PI / 180;
    if (v.w !== undefined) sp.w = Math.max(0.1, num(v.w, sp.w ?? 1));
    if (v.d !== undefined) sp.d = Math.max(0.1, num(v.d, sp.d ?? 1));
    ctx.rebuildFurniture(fi);
    ctx.rebuildNPCRoutes?.();
    status('Предмет обновлён.');
  } else if (s.kind === 'photo') {
    const sp = ctx.PHOTO_SPOTS[s.idx];
    sp.x = snap(num(v.x, sp.x)); sp.z = snap(num(v.z, sp.z));
    const nf = Math.max(0, Math.min(2, Math.round(num(v.floor, sp.floor + 1)) - 1));
    sp.floor = nf;
    sp.rotY = num(v.rotY, Math.round((sp.rotY || 0) * 180 / Math.PI)) * Math.PI / 180;
    sp.title = v.title || '';
    sp.caption = v.caption || '';
    sp.full = v.full || '';
    const img = (v.image || '').trim();
    if (img) sp.image = img;
    else if (sp.image && !sp.image.startsWith('data:')) sp.image = '';
    ctx.rebuildMuseum();
    if (nf !== fi) { fi = nf; clearSel(); fitView(); syncFloors(); }
    status('Стенд обновлён.');
  } else if (s.kind === 'audio') {
    const sp = ctx.AUDIO_SPOTS[s.idx];
    sp.x = snap(num(v.x, sp.x)); sp.z = snap(num(v.z, sp.z));
    const nf = Math.max(0, Math.min(2, Math.round(num(v.floor, sp.floor + 1)) - 1));
    sp.floor = nf;
    sp.rotY = num(v.rotY, Math.round((sp.rotY ?? Math.PI) * 180 / Math.PI)) * Math.PI / 180;
    sp.title = v.title || '';
    sp.caption = v.caption || '';
    sp.full = v.full || '';
    ctx.rebuildMuseum();
    if (nf !== fi) { fi = nf; clearSel(); fitView(); syncFloors(); }
    status('Стойка обновлена.');
  } else if (s.kind === 'wp') {
    const npc = ctx.npcs[s.ni];
    const p = npc.points[s.pi];
    npc.points[s.pi] = [snap(num(v.x, p[0])), snap(num(v.z, p[1]))];
    ctx.rebuildNPCRoutes?.();
    refreshWaypoints();
    status('Точка обновлена.');
  }
  renderProps();
}

// ------------------------------------------------------------------ удаление
function deleteSel() {
  const s = selected;
  if (!s) return;
  const floor = ctx.FLOORS[fi];
  if (s.kind === 'wall') { floor.walls.splice(s.wi, 1); ctx.rebuildShell(fi); }
  else if (s.kind === 'door') {
    const sp = floor.walls[s.wi];
    const i = sp.doors.indexOf(s.at);
    if (i >= 0) sp.doors.splice(i, 1);
    ctx.rebuildShell(fi);
  } else if (s.kind === 'window') {
    const sp = floor.walls[s.wi];
    if (Array.isArray(sp.windows)) {
      const i = sp.windows.indexOf(s.at);
      if (i >= 0) sp.windows.splice(i, 1);
    }
    ctx.rebuildShell(fi);
  } else if (s.kind === 'stair') { floor.stairs.splice(s.idx, 1); ctx.rebuildShell(fi); }
  else if (s.kind === 'furn') {
    floor.furniture.splice(s.idx, 1);
    ctx.rebuildFurniture(fi);
    ctx.rebuildNPCRoutes?.();
  }
  else if (s.kind === 'photo') { ctx.PHOTO_SPOTS.splice(s.idx, 1); ctx.rebuildMuseum(); }
  else if (s.kind === 'audio') { ctx.AUDIO_SPOTS.splice(s.idx, 1); ctx.rebuildMuseum(); }
  else if (s.kind === 'wp') return deleteWaypoint();
  clearSel();
  status('Объект удалён.');
}

function deleteWaypoint() {
  const npc = ctx.npcs[selected.ni];
  if (!npc || npc.points.length <= 2) { status('Нужно минимум 2 точки маршрута.'); return; }
  npc.points.splice(selected.pi, 1);
  ctx.rebuildNPCRoutes?.();
  clearSel();
  refreshWaypoints();
  status('Точка удалена.');
}

function addWaypoint() {
  const npc = ctx.npcs[selected.ni];
  const last = npc.points[npc.points.length - 1] || [0, 0];
  npc.points.push([snap(last[0] + 2), last[1]]);
  ctx.rebuildNPCRoutes?.();
  selected.pi = npc.points.length - 1;
  renderProps();
  refreshWaypoints();
  status('Точка добавлена в конец маршрута.');
}

// ------------------------------------------------------------------ размещение
function placeAt(world) {
  const floor = ctx.FLOORS[fi];
  const px = snap(world.x), pz = snap(world.z);

  if (tool === 'wall') {
    if (!wallStart) { wallStart = { x: px, z: pz }; status('Кликните вторую точку стены.'); return; }
    if (Math.hypot(px - wallStart.x, pz - wallStart.z) < 0.5) { status('Слишком короткая стена.'); return; }
    floor.walls.push({ a: [wallStart.x, wallStart.z], b: [px, pz] });
    wallStart = null;
    ctx.rebuildShell(fi);
    status('Стена добавлена. Продолжайте.');
    return;
  }

  if (tool === 'furniture') {
    floor.furniture = floor.furniture || [];
    floor.furniture.push({ type: furnType, x: px, z: pz, ry: 0 });
    ctx.rebuildFurniture(fi);
    ctx.rebuildNPCRoutes?.();
    status('Предмет «' + FURN_TYPES[furnType].label + '» добавлен.');
    return;
  }

  if (tool === 'stair') {
    floor.stairs = floor.stairs || [];
    floor.stairs.push({ x: px, z: pz, w: 2.4, d: 2.2, steps: 12 });
    ctx.rebuildShell(fi);
    status('Лестница добавлена.');
    return;
  }

  if (tool === 'audio') {
    ctx.AUDIO_SPOTS.push({ floor: fi, x: px, z: pz });
    ctx.rebuildMuseum();
    status('Аудио-стойка добавлена.');
    return;
  }

  if (tool === 'route') {
    // клик по пустому месту — добавить точку в маршрут выбранного персонажа
    const ni = selected && selected.kind === 'wp' ? selected.ni
      : ctx.npcs.findIndex(n => n.group.parent === ctx.floorGroups[fi]);
    const npc = ctx.npcs[ni];
    if (!npc) { status('На этом этаже нет персонажей.'); return; }
    npc.points.push([px, pz]);
    ctx.rebuildNPCRoutes?.();
    selected = { kind: 'wp', ni, pi: npc.points.length - 1 };
    renderProps();
    refreshWaypoints();
    status('Точка добавлена в конец маршрута персонажа ' + (ni + 1) + '.');
    return;
  }

  // дверь / окно / фото-стенд — рядом со стеной
  const hit = pickWallNear(world);
  if (!hit) { status('Поднесите курсор ближе к стене.'); return; }
  const { spec, g, pr } = hit;

  if (tool === 'door') {
    let at = snap(pr.t);
    at = Math.max(0.7, Math.min(g.L - 0.7, at));
    (spec.doors = spec.doors || []).push(at);
    spec.doors.sort((a, b) => a - b);
    ctx.rebuildShell(fi);
    status('Дверь добавлена.');
  } else if (tool === 'window') {
    if (!Array.isArray(spec.windows)) {
      spec.windows = [];
      if (spec.win) for (let i = 0; i < spec.win; i++) spec.windows.push(g.L * (i + 0.5) / spec.win);
      delete spec.win;
    }
    let at = snap(pr.t);
    at = Math.max(0.5, Math.min(g.L - 0.5, at));
    spec.windows.push(at);
    spec.windows.sort((a, b) => a - b);
    ctx.rebuildShell(fi);
    status('Окно добавлено.');
  } else if (tool === 'photo') {
    // точка строго на стене, поворот — к ближайшей нормали, округлённый до 90°
    const nx = -g.dz / g.L, nz = g.dx / g.L;
    let rotY = Math.round(Math.atan2(nx, nz) / (Math.PI / 2)) * (Math.PI / 2);
    ctx.PHOTO_SPOTS.push({ floor: fi, x: +pr.cx.toFixed(3), z: +pr.cz.toFixed(3), rotY, caption: '' });
    ctx.rebuildMuseum();
    status('Фото-стенд добавлен.');
  }
}

function pickWallNear(world) {
  const floor = ctx.FLOORS[fi];
  let best = null;
  (floor.walls || []).forEach(spec => {
    const g = wallGeom(spec);
    const pr = projectOnWall(g, world.x, world.z);
    if (pr.d > 1.2) return;
    if (!best || pr.d < best.pr.d) best = { spec, g, pr };
  });
  return best;
}

// ------------------------------------------------------------------ события canvas
function bindCanvas() {
  canvas.addEventListener('contextmenu', e => e.preventDefault());

  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0 && e.button !== 1) return;
    const world = { x: wx(e.clientX), z: wz(e.clientY) };
    down = { x: e.clientX, y: e.clientY, world, hit: pick(world.x, world.z), dist: 0, button: e.button };
    // панорама: средняя кнопка или пустое место инструментом «Выбор»
    if (e.button === 1 || (e.button === 0 && !down.hit && tool === 'select')) panning = true;
    if (e.button === 0 && down.hit && tool === 'select') {
      dragging = { hit: down.hit, moved: false };
      selected = down.hit;
      renderProps();
      status('Выбрано: ' + kindLabel(down.hit.kind) + '. Перетащите — двигать.');
      canvas.setPointerCapture(e.pointerId);
    }
  });

  canvas.addEventListener('pointermove', e => {
    lastPointer.x = e.clientX;
    lastPointer.y = e.clientY;
    if (!down) return;
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    down.dist += Math.hypot(dx, dy);           // накопленный путь — не зависит от частоты событий
    if (down.dist > 4) down.moved = true;
    if (panning) {
      view.cx -= dx / view.s;
      view.cz -= dy / view.s;
      down.x = e.clientX; down.y = e.clientY;
      return;
    }
    if (dragging && down.moved) {
      moveSel({ x: wx(e.clientX), z: wz(e.clientY) });
      down.x = e.clientX; down.y = e.clientY;
    }
  });

  canvas.addEventListener('pointerup', e => {
    if (!down) return;
    const d = down;
    down = null; panning = false;
    if (d.button === 1) return;              // средняя кнопка — только панорама

    if (dragging) {
      const moved = dragging.moved;
      dragging = null;
      if (moved) commitMove(d.hit);
      else renderProps();
      return;
    }
    if (d.moved) return;               // это была панорама

    const world = { x: wx(e.clientX), z: wz(e.clientY) };

    if (tool === 'select') {
      const hit = pick(world.x, world.z);
      if (hit) { selected = hit; renderProps(); status('Выбрано: ' + kindLabel(hit.kind)); }
      else clearSel();
      return;
    }
    if (tool === 'delete') {
      const hit = pick(world.x, world.z);
      if (hit) { selected = hit; deleteSel(); }
      return;
    }
    if (tool === 'route') {
      const hit = pick(world.x, world.z);       // клик по существующей точке — выбрать её
      if (hit && hit.kind === 'wp') {
        selected = hit; renderProps();
        status('Точка выбрана. Перетащите — двигать, клик по пустому месту — новая точка.');
        return;
      }
      placeAt(world);
      return;
    }
    placeAt(world);
  });

  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const k = Math.exp(-e.deltaY * 0.0012);
    const ns = Math.max(3, Math.min(120, view.s * k));
    // масштабируем вокруг курсора
    view.cx = wx(e.clientX) - (e.clientX - W() / 2) / ns;
    view.cz = wz(e.clientY) - (e.clientY - H() / 2) / ns;
    view.s = ns;
  }, { passive: false });

  window.addEventListener('keydown', e => {
    if (!open) return;
    if (e.key === 'Escape') {
      // первый Escape — инструмент «Выбор», второй — выйти в 3D
      if (tool !== 'select') setTool('select');
      else close();
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && selected) {
      const tag = (e.target.tagName || '').toLowerCase();
      if (tag !== 'input' && tag !== 'textarea' && tag !== 'select') { e.preventDefault(); deleteSel(); }
    }
    // R / К — вращение выбранного объекта на 15° (Shift — в обратную сторону)
    if ((e.key === 'r' || e.key === 'R' || e.key === 'к' || e.key === 'К') && selected) {
      const tag = (e.target.tagName || '').toLowerCase();
      if (tag !== 'input' && tag !== 'textarea' && tag !== 'select') {
        e.preventDefault();
        rotateSelected(e.shiftKey ? -15 : 15);
      }
    }
  });
}

// вращение выбранного объекта на step градусов (клавиша R или кнопка «⟳ 15°»)
function rotateSelected(step = 15) {
  const s = selected;
  if (!s) { status('Сначала выберите объект инструментом «Выбор».'); return false; }
  const floor = ctx.FLOORS[fi];
  const norm = a => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const rad = step * Math.PI / 180;
  const deg = a => Math.round(norm(a) * 180 / Math.PI);

  if (s.kind === 'furn') {
    const sp = floor.furniture[s.idx];
    if (!sp) return false;
    sp.ry = norm((sp.ry || 0) + rad);
    ctx.rebuildFurniture(fi);
    ctx.rebuildNPCRoutes?.();
    renderProps();
    status(`Мебель повёрнута на ${deg(sp.ry)}°.`);
    return true;
  }
  if (s.kind === 'photo') {
    const sp = ctx.PHOTO_SPOTS[s.idx];
    if (!sp) return false;
    sp.rotY = norm((sp.rotY || 0) + rad);
    ctx.rebuildMuseum();
    renderProps();
    status(`Фото-стенд развёрнут на ${deg(sp.rotY)}°.`);
    return true;
  }
  if (s.kind === 'audio') {
    const sp = ctx.AUDIO_SPOTS[s.idx];
    if (!sp) return false;
    sp.rotY = norm((sp.rotY ?? Math.PI) + rad);
    ctx.rebuildMuseum();
    renderProps();
    status(`Аудио-стойка развёрнута на ${deg(sp.rotY)}°.`);
    return true;
  }
  status(`Вращение недоступно для объекта «${kindLabel(s.kind)}».`);
  return false;
}

function kindLabel(k) {
  return ({ wall: 'стена', door: 'дверь', window: 'окно', stair: 'лестница', furn: 'мебель',
    photo: 'фото-стенд', audio: 'аудио-стойка', wp: 'точка маршрута' })[k] || k;
}

function moveSel(world) {
  const s = selected || (dragging && dragging.hit);
  const hit = dragging ? dragging.hit : s;
  if (!hit) return;
  const px = snap(world.x), pz = snap(world.z);
  const floor = ctx.FLOORS[fi];

  if (hit.kind === 'furn') {
    const sp = floor.furniture[hit.idx];
    sp.x = px; sp.z = pz;
  } else if (hit.kind === 'stair') {
    const sp = floor.stairs[hit.idx];
    sp.x = px; sp.z = pz;
  } else if (hit.kind === 'wall') {
    const sp = floor.walls[hit.wi];
    sp[hit.end] = [px, pz];
  } else if (hit.kind === 'photo') {
    const sp = ctx.PHOTO_SPOTS[hit.idx];
    sp.x = px; sp.z = pz;
  } else if (hit.kind === 'audio') {
    const sp = ctx.AUDIO_SPOTS[hit.idx];
    sp.x = px; sp.z = pz;
  } else if (hit.kind === 'wp') {
    ctx.npcs[hit.ni].points[hit.pi] = [px, pz];
  }
  dragging.moved = true;
  selected = hit;
}

function commitMove(hit) {
  if (hit.kind === 'furn') {
    ctx.rebuildFurniture(fi);
    ctx.rebuildNPCRoutes?.();
  }
  else if (hit.kind === 'stair' || hit.kind === 'wall') ctx.rebuildShell(fi);
  else if (hit.kind === 'photo' || hit.kind === 'audio') ctx.rebuildMuseum();
  else if (hit.kind === 'wp') {
    ctx.rebuildNPCRoutes?.();
    refreshWaypoints();
  }
  renderProps();
  status('Объект перемещён.');
}

// ------------------------------------------------------------------ отрисовка
function loop() {
  if (!open) return;
  draw();
  raf = requestAnimationFrame(loop);
}

function draw() {
  const w = W(), h = H();
  c2d.clearRect(0, 0, w, h);
  c2d.fillStyle = '#0e141b';
  c2d.fillRect(0, 0, w, h);

  drawGrid(w, h);
  drawSlabs();
  drawRooms();
  drawWalls();
  drawStairs();
  drawFurniture();
  drawMuseum();
  drawRoutes();
  drawDraft();
  drawSelection();
}

function drawGrid(w, h) {
  const step = SNAP;
  const x0 = wx(0), x1 = wx(w), z0 = wz(0), z1 = wz(h);
  c2d.lineWidth = 1;
  for (let x = Math.floor(x0 / step) * step; x <= x1; x += step) {
    const major = Math.abs(x % 5) < 1e-6;
    c2d.strokeStyle = major ? 'rgba(77,163,255,0.18)' : 'rgba(255,255,255,0.05)';
    c2d.beginPath(); c2d.moveTo(sx(x), 0); c2d.lineTo(sx(x), h); c2d.stroke();
  }
  for (let z = Math.floor(z0 / step) * step; z <= z1; z += step) {
    const major = Math.abs(z % 5) < 1e-6;
    c2d.strokeStyle = major ? 'rgba(77,163,255,0.18)' : 'rgba(255,255,255,0.05)';
    c2d.beginPath(); c2d.moveTo(0, sz(z)); c2d.lineTo(w, sz(z)); c2d.stroke();
  }
}

function drawSlabs() {
  const floor = ctx.FLOORS[fi];
  c2d.fillStyle = 'rgba(159,173,185,0.10)';
  (floor.slabs || []).forEach(s => {
    c2d.fillRect(sx(s.x0), sz(s.z0), (s.x1 - s.x0) * view.s, (s.z1 - s.z0) * view.s);
  });
}

function drawRooms() {
  const floor = ctx.FLOORS[fi];
  (floor.rooms || []).forEach((room, i) => {
    const hue = (i * 0.11 + floor.id * 0.07) % 1;
    c2d.fillStyle = `hsla(${hue * 360}, 28%, 62%, 0.14)`;
    c2d.fillRect(sx(room.x0), sz(room.z0), (room.x1 - room.x0) * view.s, (room.z1 - room.z0) * view.s);

    if (view.s < 6) return;
    const cx = (room.x0 + room.x1) / 2, cz = (room.z0 + room.z1) / 2;
    c2d.textAlign = 'center';
    c2d.fillStyle = '#e8edf2';
    c2d.font = `700 ${Math.min(22, 10 + view.s * 0.6)}px Arial`;
    c2d.fillText(room.n, sx(cx), sz(cz));
    if (view.s > 12 && room.name) {
      c2d.fillStyle = 'rgba(154,169,182,0.9)';
      c2d.font = `${Math.min(13, 7 + view.s * 0.25)}px Arial`;
      c2d.fillText(room.name.length > 22 ? room.name.slice(0, 21) + '…' : room.name, sx(cx), sz(cz) + 16);
    }
  });
}

function drawWalls() {
  const floor = ctx.FLOORS[fi];
  c2d.lineCap = 'butt';
  (floor.walls || []).forEach((spec, wi) => {
    const g = wallGeom(spec);

    // сплошные участки
    c2d.strokeStyle = '#d8d2c4';
    c2d.lineWidth = Math.max(2, 0.28 * view.s);
    c2d.beginPath();
    g.segs.forEach(([a, b]) => {
      c2d.moveTo(sx(g.x1 + g.dx * a / g.L), sz(g.z1 + g.dz * a / g.L));
      c2d.lineTo(sx(g.x1 + g.dx * b / g.L), sz(g.z1 + g.dz * b / g.L));
    });
    c2d.stroke();

    g.openings.forEach(op => {
      const ax = g.x1 + g.dx * (op.at - op.w / 2) / g.L, az = g.z1 + g.dz * (op.at - op.w / 2) / g.L;
      const bx = g.x1 + g.dx * (op.at + op.w / 2) / g.L, bz = g.z1 + g.dz * (op.at + op.w / 2) / g.L;
      if (op.type === 'window') {
        c2d.strokeStyle = '#8fc7e8';
        c2d.lineWidth = Math.max(1.5, 0.08 * view.s);
        c2d.beginPath(); c2d.moveTo(sx(ax), sz(az)); c2d.lineTo(sx(bx), sz(bz)); c2d.stroke();
      } else {
        // дверь: распашной лист + дуга
        const hx = ax, hz = az;
        const ux = (bx - ax) / op.w, uz = (bz - az) / op.w;
        const nx = -uz, nz = ux;   // одна из двух нормалей
        c2d.strokeStyle = '#a5794f';
        c2d.lineWidth = Math.max(1.5, 0.06 * view.s);
        c2d.beginPath();
        c2d.moveTo(sx(hx), sz(hz));
        c2d.lineTo(sx(hx + nx * op.w), sz(hz + nz * op.w));
        c2d.stroke();
        c2d.strokeStyle = 'rgba(165,121,79,0.5)';
        c2d.lineWidth = 1;
        const a0 = Math.atan2(uz, ux);
        const a1 = Math.atan2(nz, nx);
        c2d.beginPath();
        c2d.arc(sx(hx), sz(hz), op.w * view.s, a0, a1, ((a1 - a0 + Math.PI * 3) % (Math.PI * 2)) > Math.PI);
        c2d.stroke();
      }
    });
  });
}

function drawStairs() {
  const floor = ctx.FLOORS[fi];
  (floor.stairs || []).forEach(st => {
    const w = st.w ?? 2.4, d = st.d ?? 2.2;
    const steps = Math.max(2, Math.round(st.steps ?? 12));
    c2d.fillStyle = 'rgba(134,146,156,0.55)';
    c2d.fillRect(sx(st.x - w / 2), sz(st.z - d / 2), w * view.s, d * view.s);
    c2d.strokeStyle = 'rgba(20,30,40,0.7)';
    c2d.lineWidth = 1;
    for (let i = 1; i < steps; i++) {
      const z = st.z - d / 2 + d * i / steps;
      c2d.beginPath(); c2d.moveTo(sx(st.x - w / 2), sz(z)); c2d.lineTo(sx(st.x + w / 2), sz(z)); c2d.stroke();
    }
    // стрелка «вверх» (+Z)
    c2d.strokeStyle = '#e8edf2';
    c2d.lineWidth = 2;
    c2d.beginPath();
    c2d.moveTo(sx(st.x), sz(st.z - d / 2 + 0.2));
    c2d.lineTo(sx(st.x), sz(st.z + d / 2 - 0.35));
    c2d.stroke();
    c2d.beginPath();
    c2d.moveTo(sx(st.x), sz(st.z + d / 2 - 0.1));
    c2d.lineTo(sx(st.x - 0.18), sz(st.z + d / 2 - 0.45));
    c2d.lineTo(sx(st.x + 0.18), sz(st.z + d / 2 - 0.45));
    c2d.closePath();
    c2d.fillStyle = '#e8edf2';
    c2d.fill();
  });
}

function drawFurniture() {
  const floor = ctx.FLOORS[fi];
  (floor.furniture || []).forEach(item => {
    const t = FURN_TYPES[item.type];
    if (!t || !t.parts) return;
    c2d.save();
    c2d.translate(sx(item.x), sz(item.z));
    c2d.rotate(-(item.ry || 0));
    t.parts(item).forEach(p => {
      c2d.fillStyle = p.c || '#b08a5e';
      c2d.fillRect((p.x - p.w / 2) * view.s, (p.z - p.d / 2) * view.s, p.w * view.s, p.d * view.s);
      c2d.strokeStyle = 'rgba(10,16,22,0.55)';
      c2d.lineWidth = 1;
      c2d.strokeRect((p.x - p.w / 2) * view.s, (p.z - p.d / 2) * view.s, p.w * view.s, p.d * view.s);
    });
    if (t.circle) {
      c2d.strokeStyle = 'rgba(242,244,246,0.8)';
      c2d.lineWidth = 2;
      c2d.beginPath();
      c2d.arc(0, 0, 1.4 * view.s, 0, Math.PI * 2);
      c2d.stroke();
    }
    c2d.restore();
  });
}

function drawMuseum() {
  ctx.PHOTO_SPOTS.forEach((s, i) => {
    if (s.floor !== fi) return;
    c2d.save();
    c2d.translate(sx(s.x), sz(s.z));
    c2d.rotate(-(s.rotY || 0));
    c2d.fillStyle = '#5a4632';
    c2d.fillRect(-0.62 * view.s, -0.18 * view.s, 1.24 * view.s, 0.36 * view.s);
    c2d.fillStyle = '#eef1f4';
    c2d.font = `700 ${Math.max(10, Math.min(14, view.s * 0.5))}px Arial`;
    c2d.textAlign = 'center'; c2d.textBaseline = 'middle';
    c2d.fillText(String(i + 1), 0, 0);
    c2d.restore();
  });
  ctx.AUDIO_SPOTS.forEach((s, i) => {
    if (s.floor !== fi) return;
    c2d.fillStyle = '#37506b';
    c2d.beginPath();
    c2d.arc(sx(s.x), sz(s.z), Math.max(8, 0.32 * view.s), 0, Math.PI * 2);
    c2d.fill();
    c2d.strokeStyle = '#8fc7e8'; c2d.lineWidth = 1.5; c2d.stroke();
    c2d.fillStyle = '#e8f0f6';
    c2d.font = `700 ${Math.max(9, Math.min(13, view.s * 0.45))}px Arial`;
    c2d.textAlign = 'center'; c2d.textBaseline = 'middle';
    c2d.fillText('A' + (i + 1), sx(s.x), sz(s.z));
  });
}

function drawRoutes() {
  ctx.npcs.forEach((npc, ni) => {
    if (npc.group.parent !== ctx.floorGroups[fi]) return;
    const pts = npc.points;
    c2d.strokeStyle = 'rgba(255,207,64,0.75)';
    c2d.lineWidth = 2;
    c2d.setLineDash([6, 5]);
    c2d.beginPath();
    pts.forEach((p, i) => (i ? c2d.lineTo(sx(p[0]), sz(p[1])) : c2d.moveTo(sx(p[0]), sz(p[1]))));
    c2d.stroke();
    c2d.setLineDash([]);

    // текущее положение персонажа
    const gp = npc.group.position;
    c2d.fillStyle = '#6bd97b';
    c2d.beginPath();
    c2d.arc(sx(gp.x), sz(gp.z), 6, 0, Math.PI * 2);
    c2d.fill();
    c2d.strokeStyle = '#0e141b'; c2d.lineWidth = 2; c2d.stroke();

    pts.forEach((p, pi) => {
      const isSel = selected && selected.kind === 'wp' && selected.ni === ni && selected.pi === pi;
      c2d.fillStyle = isSel ? '#fff' : '#ffcf40';
      c2d.beginPath();
      c2d.arc(sx(p[0]), sz(p[1]), isSel ? 8 : 6, 0, Math.PI * 2);
      c2d.fill();
      c2d.strokeStyle = '#7a5c00'; c2d.lineWidth = 2; c2d.stroke();
    });
  });
}

function drawDraft() {
  // призрак будущей стены
  if (tool === 'wall' && wallStart) {
    c2d.strokeStyle = '#4da3ff';
    c2d.lineWidth = 2;
    c2d.setLineDash([7, 5]);
    c2d.beginPath();
    c2d.moveTo(sx(wallStart.x), sz(wallStart.z));
    c2d.lineTo(sx(snap(wx(lastPointer.x))), sz(snap(wz(lastPointer.y))));
    c2d.stroke();
    c2d.setLineDash([]);
    c2d.fillStyle = '#4da3ff';
    c2d.beginPath(); c2d.arc(sx(wallStart.x), sz(wallStart.z), 5, 0, Math.PI * 2); c2d.fill();
    return;
  }

  // призрак размещаемого объекта под курсором
  const ghost = { stair: [2.4, 2.2], audio: [0.7, 0.7] };
  let w = 0, d = 0;
  if (tool === 'stair') { w = ghost.stair[0]; d = ghost.stair[1]; }
  else if (tool === 'audio') { w = ghost.audio[0]; d = ghost.audio[1]; }
  else if (tool === 'furniture') {
    const t = FURN_TYPES[furnType];
    if (t && t.parts) {
      const ps = t.parts({});
      w = Math.max(...ps.map(p => Math.abs(p.x) + p.w / 2)) * 2;
      d = Math.max(...ps.map(p => Math.abs(p.z) + p.d / 2)) * 2;
    }
  }
  if (!w) {
    // дверь/окно/фото-стенд: подсветка ближайшей стены и точки установки
    if (tool !== 'door' && tool !== 'window' && tool !== 'photo') return;
    const hit = pickWallNear({ x: wx(lastPointer.x), z: wz(lastPointer.y) });
    if (!hit) return;
    const { g, pr } = hit;
    const cx = g.x1 + g.dx * pr.t / g.L, cz = g.z1 + g.dz * pr.t / g.L;
    c2d.save();
    c2d.strokeStyle = tool === 'window' ? '#8fc7e8' : tool === 'photo' ? '#c9a06a' : '#a5794f';
    c2d.fillStyle = c2d.strokeStyle;
    c2d.lineWidth = 3;
    c2d.beginPath();
    c2d.moveTo(sx(g.x1), sz(g.z1)); c2d.lineTo(sx(g.x1 + g.dx), sz(g.z1 + g.dz));
    c2d.stroke();
    c2d.beginPath(); c2d.arc(sx(cx), sz(cz), 9, 0, Math.PI * 2); c2d.fill();
    c2d.restore();
    return;
  }
  const px = snap(wx(lastPointer.x)), pz = snap(wz(lastPointer.y));
  c2d.save();
  c2d.globalAlpha = 0.55;
  c2d.fillStyle = tool === 'audio' ? '#37506b' : '#4da3ff';
  c2d.strokeStyle = '#e8edf2';
  c2d.lineWidth = 1;
  c2d.fillRect(sx(px - w / 2), sz(pz - d / 2), w * view.s, d * view.s);
  c2d.strokeRect(sx(px - w / 2), sz(pz - d / 2), w * view.s, d * view.s);
  c2d.restore();
}

const lastPointer = { x: typeof window !== 'undefined' ? window.innerWidth / 2 : 0,
                     y: typeof window !== 'undefined' ? window.innerHeight / 2 : 0 };

function drawSelection() {
  if (!selected) return;
  const floor = ctx.FLOORS[fi];
  c2d.strokeStyle = '#4da3ff';
  c2d.lineWidth = 3;

  const s = selected;
  if (s.kind === 'wall') {
    const sp = floor.walls[s.wi];
    if (!sp) return;
    c2d.beginPath();
    c2d.moveTo(sx(sp.a[0]), sz(sp.a[1]));
    c2d.lineTo(sx(sp.b[0]), sz(sp.b[1]));
    c2d.stroke();
    [sp.a, sp.b].forEach(p => {
      c2d.fillStyle = '#4da3ff';
      c2d.beginPath(); c2d.arc(sx(p[0]), sz(p[1]), 6, 0, Math.PI * 2); c2d.fill();
    });
  } else if (s.kind === 'door' || s.kind === 'window') {
    const sp = floor.walls[s.wi];
    if (!sp) return;
    const g = wallGeom(sp);
    const cx = g.x1 + g.dx * s.at / g.L, cz = g.z1 + g.dz * s.at / g.L;
    c2d.beginPath(); c2d.arc(sx(cx), sz(cz), 10, 0, Math.PI * 2); c2d.stroke();
  } else if (s.kind === 'stair') {
    const sp = floor.stairs[s.idx];
    if (!sp) return;
    c2d.strokeRect(sx(sp.x - sp.w / 2), sz(sp.z - sp.d / 2), sp.w * view.s, sp.d * view.s);
  } else if (s.kind === 'furn') {
    const sp = floor.furniture[s.idx];
    if (!sp) return;
    const t = FURN_TYPES[sp.type];
    if (!t) return;
    c2d.save();
    c2d.translate(sx(sp.x), sz(sp.z));
    c2d.rotate(-(sp.ry || 0));
    t.parts(sp).forEach(p => c2d.strokeRect((p.x - p.w / 2) * view.s, (p.z - p.d / 2) * view.s, p.w * view.s, p.d * view.s));
    c2d.restore();
  } else if (s.kind === 'photo' || s.kind === 'audio') {
    const arr = s.kind === 'photo' ? ctx.PHOTO_SPOTS : ctx.AUDIO_SPOTS;
    const sp = arr[s.idx];
    if (!sp) return;
    c2d.beginPath(); c2d.arc(sx(sp.x), sz(sp.z), 14, 0, Math.PI * 2); c2d.stroke();
  } else if (s.kind === 'wp') {
    const p = ctx.npcs[s.ni].points[s.pi];
    c2d.beginPath(); c2d.arc(sx(p[0]), sz(p[1]), 11, 0, Math.PI * 2); c2d.stroke();
  }
}

import * as THREE from 'three';

// Режим конструктора: можно расставлять и править фото/аудио-экспонаты, двери,
// окна, стены и траектории персонажей прямо в 3D.

let ctx = null;
let enabled = false;
let tool = 'select';
let selected = null;          // { type, obj, ... }
let dragging = null;
let wallStart = null;         // первая точка при рисовании стены
let hoverMarker = null;
let SNAP = 1;                 // шаг сетки в метрах плана
const snap = v => (typeof v === 'number' && isFinite(v)) ? Math.round(v / SNAP) * SNAP : v;

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const selectable = [];        // объекты, которые можно выбрать
const waypointMarkers = new THREE.Group();

let panel, toolRow, propsEl, statusEl;

const TOOLS = [
  ['select', 'Выбор'],
  ['furniture', 'Мебель'],
  ['photo', 'Фото-стенд'],
  ['audio', 'Аудио-стенд'],
  ['door', 'Дверь'],
  ['window', 'Окно'],
  ['wall', 'Стена'],
  ['stair', 'Лестница'],
  ['route', 'Маршруты'],
  ['delete', 'Удалить'],
];

export function initConstructor(context) {
  ctx = context;
  ctx.scene.add(waypointMarkers);
  buildPanel();
  bindPointer();
}

// ------------------------------------------------------------------ UI
function buildPanel() {
  panel = document.createElement('div');
  panel.id = 'ctorPanel';
  panel.innerHTML = `
    <div class="ctor-head">
      <b>Режим конструктора</b>
      <button id="ctorToggle">Включить</button>
    </div>
    <div class="ctor-body" style="display:none">
      <div class="ctor-row" id="ctorTools"></div>
      <div class="ctor-row" id="ctorFurnRow" style="display:none">
        <label class="ctor-grid">Тип
          <select id="ctorFurnType"></select>
        </label>
      </div>
      <div class="ctor-hint" id="ctorStatus">Выберите инструмент. R — повернуть выбранный объект на 15°.</div>
      <div class="ctor-props" id="ctorProps"></div>
      <div class="ctor-row">
        <label class="ctor-grid">Сетка
          <select id="ctorSnap">
            <option value="0.5">0.5 м</option>
            <option value="1" selected>1 м</option>
            <option value="2">2 м</option>
            <option value="0.25">0.25 м</option>
          </select>
        </label>
        <button id="ctorSave">Сохранить</button>
        <button id="ctorExport">Экспорт JSON</button>
        <button id="ctorReset">Сброс</button>
      </div>
    </div>`;
  document.body.appendChild(panel);

  toolRow = panel.querySelector('#ctorTools');
  propsEl = panel.querySelector('#ctorProps');
  statusEl = panel.querySelector('#ctorStatus');

  const furnRow = panel.querySelector('#ctorFurnRow');
  const furnSel = panel.querySelector('#ctorFurnType');
  if (ctx.FURN_TYPES) {
    Object.entries(ctx.FURN_TYPES).forEach(([key, t]) => {
      const o = document.createElement('option');
      o.value = key; o.textContent = t.label;
      furnSel.appendChild(o);
    });
  }
  panel._furnRow = furnRow;

  TOOLS.forEach(([id, label]) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.dataset.tool = id;
    b.className = 'ctor-tool' + (id === 'select' ? ' active' : '');
    b.onclick = () => setTool(id);
    toolRow.appendChild(b);
  });

  panel.querySelector('#ctorToggle').onclick = () => setEnabled(!enabled);
  panel.querySelector('#ctorSave').onclick = saveLayout;
  panel.querySelector('#ctorExport').onclick = exportJSON;
  panel.querySelector('#ctorReset').onclick = () => {
    if (confirm('Удалить все изменения конструктора и вернуть исходную раскладку?')) {
      localStorage.removeItem('maket_layout');
      location.reload();
    }
  };
  const snapSel = panel.querySelector('#ctorSnap');
  const applySnap = () => {
    SNAP = parseFloat(snapSel.value) || 1;
    if (ctx.updateGrid) ctx.updateGrid(SNAP * (ctx.MODEL_SCALE || 1.5));
    status('Шаг сетки: ' + SNAP + ' м.');
  };
  snapSel.onchange = applySnap;
  applySnap();
}

function setEnabled(v) {
  enabled = v;
  panel.querySelector('.ctor-body').style.display = v ? 'block' : 'none';
  panel.querySelector('#ctorToggle').textContent = v ? 'Выключить' : 'Включить';
  panel.classList.toggle('on', v);
  ctx.state.constructorMode = v;
  ctx.setStaticMerge?.(!v); // при редактировании объединение статики выключаем
  if (!v) { clearSelection(); updateWaypoints(); }
  else updateWaypoints();
  status(v ? 'Режим включён. Выберите инструмент.' : 'Режим выключен.');
}

function setTool(id) {
  tool = id;
  panel.querySelectorAll('.ctor-tool').forEach(b => b.classList.toggle('active', b.dataset.tool === id));
  wallStart = null;
  if (panel._furnRow) panel._furnRow.style.display = id === 'furniture' ? 'flex' : 'none';
  updateWaypoints();   // снимает старые точки и рисует новые, только если выбран «Маршруты»
  const hints = {
    select: 'Клик — выбрать объект. Перетащите — двигать. Del — удалить.',
    furniture: 'Выберите тип в списке и кликните по полу — предмет поставится на сетку.',
    photo: 'Клик по стене — поставить фото-стенд.',
    audio: 'Клик по полу — поставить аудио-стойку.',
    door: 'Клик по стене — поставить дверь.',
    window: 'Клик по стене — поставить окно.',
    wall: 'Клик — начало стены, второй клик — конец.',
    route: 'Перетащите точки маршрура. Кнопки ниже — добавить/удалить точку.',
    delete: 'Клик по объекту — удалить.',
  };
  status(hints[id] || '');
}

function status(msg) { if (statusEl) statusEl.textContent = msg; }

// ------------------------------------------------------------------ выбор/перетаскивание
function updateSelectable() {
  selectable.length = 0;
  ctx.registry.museumPhoto.forEach(o => selectable.push(o));
  ctx.registry.museumAudio.forEach(o => selectable.push(o));
  ctx.registry.doors.forEach(o => selectable.push(o));
  ctx.registry.glass.forEach(o => selectable.push(o));
  ctx.registry.walls.forEach(o => selectable.push(o));
  ctx.registry.stairs.forEach(o => selectable.push(o));
  ctx.registry.furniture.forEach(o => selectable.push(o));
  waypointMeshes.forEach(o => selectable.push(o));
}

function setPointer(e) {
  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
}

function pick(e, list) {
  setPointer(e);
  raycaster.setFromCamera(pointer, ctx.camera);
  const hits = raycaster.intersectObjects(list, true);
  return hits[0] || null;
}

function findEditable(obj) {
  let o = obj;
  while (o) {
    const ud = o.userData || {};
    if (ud.edit || ud.spec || ud.kind === 'photo' || ud.kind === 'audio' || ud.waypoint) return o;
    o = o.parent;
  }
  return null;
}

function floorIndexAt(hit) {
  // поднимаемся до дочернего объекта floorGroup
  let o = hit.object;
  while (o) {
    const idx = ctx.floorGroups.indexOf(o);
    if (idx >= 0) return idx;
    if (o.userData && typeof o.userData.floorIdx === 'number') return o.userData.floorIdx;
    o = o.parent;
  }
  return 0;
}

function bindPointer() {
  const dom = ctx.canvas;

  dom.addEventListener('pointerdown', e => {
    if (!enabled || e.button !== 0) return;
    updateSelectable();

    if (tool === 'wall') {
      const hit = pick(e, ctx.registry.slabs);
      if (hit) {
        const p = hit.point.clone();
        const fi = floorIndexAt(hit);
        if (!wallStart) { wallStart = { p, fi }; status('Кликните вторую точку стены.'); }
        else { addWall(wallStart.p, p, wallStart.fi); wallStart = null; status('Стена добавлена. Продолжайте.'); }
      }
      e.stopPropagation();
      return;
    }

    if (tool === 'delete') {
      const hit = pick(e, selectable);
      const ed = hit && findEditable(hit.object);
      if (ed) { deleteObject(ed); e.stopPropagation(); }
      return;
    }

    if (tool === 'photo' || tool === 'audio' || tool === 'door' || tool === 'window' || tool === 'stair' || tool === 'furniture') {
      placeObject(e);
      e.stopPropagation();
      return;
    }

    // select / route
    const hit = pick(e, selectable);
    const ed = hit && findEditable(hit.object);
    if (ed) {
      select(ed);
      dragging = { obj: ed, startY: e.clientY };
      ctx.controls.enabled = false;
      e.stopPropagation();
    } else {
      clearSelection();
    }
  }, true);

  dom.addEventListener('pointermove', e => {
    if (!enabled) return;
    if (dragging) {
      const hit = pick(e, ctx.registry.slabs);
      if (hit) moveSelected(hit.point, hit);
    }
  });

  dom.addEventListener('pointerup', () => {
    if (dragging) {
      dragging = null;
      ctx.controls.enabled = true;
      applyMove();
    }
  });

  window.addEventListener('keydown', e => {
    if (!enabled) return;
    // пока открыт полноэкранный 2D-редактор, клавиши конструктора не работают
    const ed = document.getElementById('ed2d');
    if (ed && ed.classList.contains('on')) return;
    const tag = (e.target.tagName || '').toLowerCase();
    const inField = tag === 'input' || tag === 'textarea' || tag === 'select';
    if ((e.key === 'Delete' || e.key === 'Backspace') && selected && !inField) { deleteObject(selected.obj); }
    if (e.key === 'Escape') { clearSelection(); wallStart = null; }
    // R / К — вращение выбранного объекта на 15° (Shift — в обратную сторону)
    if ((e.key === 'r' || e.key === 'R' || e.key === 'к' || e.key === 'К') && selected && !inField) {
      e.preventDefault();
      rotateSelected(e.shiftKey ? -15 : 15);
    }
  });
}

// ------------------------------------------------------------------ выбор
function select(obj) {
  clearSelection();
  selected = { obj };
  const ud = obj.userData;
  obj.traverse(m => {
    if (m.isMesh && m.material && m.material.emissive) {
      m.userData._em = m.material.emissive.getHex();
      m.material = m.material.clone();
      m.material.emissive.setHex(0x2b6cb0);
    }
  });
  renderProps(obj);
}

function clearSelection() {
  if (selected && selected.obj) {
    selected.obj.traverse(m => {
      if (m.isMesh && m.userData._em !== undefined && m.material) {
        m.material.emissive.setHex(m.userData._em);
        delete m.userData._em;
      }
    });
  }
  selected = null;
  if (propsEl) propsEl.innerHTML = '';
}

// вращение выбранного объекта на step градусов (клавиша R или кнопка «⟳ 15°»)
function rotateSelected(step = 15) {
  const obj = selected?.obj;
  if (!obj) { status('Сначала выберите объект.'); return false; }
  const ud = obj.userData;
  const norm = a => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const rad = step * Math.PI / 180;
  const deg = a => Math.round(norm(a) * 180 / Math.PI);

  if (ud.edit && ud.edit.kind === 'furniture') {
    const sp = ud.edit.spec;
    sp.ry = norm((sp.ry || 0) + rad);
    if (ctx.rebuildFurniture) ctx.rebuildFurniture(ud.edit.floorIdx);
    ctx.rebuildNPCRoutes?.();
    // предмет перестраивается — перепривязываем выбор к новому объекту
    const fresh = (ctx.registry.furniture || []).find(o => o.userData?.edit?.spec === sp);
    if (fresh) select(fresh); else clearSelection();
    status(`Мебель повёрнута на ${deg(sp.ry)}°.`);
    return true;
  }

  if (ud.kind === 'photo' || ud.kind === 'audio') {
    const spot = ud.kind === 'photo' ? ctx.PHOTO_SPOTS[ud.index] : ctx.AUDIO_SPOTS[ud.index];
    if (!spot) return false;
    spot.rotY = norm((spot.rotY ?? (ud.kind === 'audio' ? Math.PI : 0)) + rad);
    ctx.rebuildMuseum();
    const list = ud.kind === 'photo' ? ctx.registry.museumPhoto : ctx.registry.museumAudio;
    const fresh = (list || []).find(o => o.userData?.index === ud.index);
    if (fresh) select(fresh); else clearSelection();
    status(`${ud.kind === 'photo' ? 'Фото-стенд' : 'Аудио-стойка'} развёрнут(а) на ${deg(spot.rotY)}°.`);
    return true;
  }

  status('Вращение недоступно для этого объекта.');
  return false;
}

// ------------------------------------------------------------------ свойства
function renderProps(obj) {
  const ud = obj.userData;
  let html = '';
  const numField = (label, val, key) =>
    `<label>${label}<input data-key="${key}" value="${val}"></label>`;

  if (ud.kind === 'photo' || ud.kind === 'audio') {
    const spot = ud.kind === 'photo' ? ctx.PHOTO_SPOTS[ud.index] : ctx.AUDIO_SPOTS[ud.index];
    const isPhoto = ud.kind === 'photo';
    const esc = (val) => String(val ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    html = `<b>${isPhoto ? 'Фото-стенд' : 'Аудио-стенд'} ${ud.number}</b>`;
    html += numField('Этаж (1-3)', spot.floor + 1, 'floor');
    html += numField('X', +spot.x.toFixed(2), 'x');
    html += numField('Z', +spot.z.toFixed(2), 'z');
    html += numField('Поворот (°)', Math.round((spot.rotY ?? (isPhoto ? 0 : Math.PI)) * 180 / Math.PI), 'rotY');
    html += `<label>Заголовок<input data-key="title" value="${esc(spot.title)}"></label>`;
    html += `<label>Краткое описание (3–6 предложений)<textarea data-key="caption" rows="3">${esc(spot.caption)}</textarea></label>`;
    html += `<label>Полный текст (кнопка «Полный текст»)<textarea data-key="full" rows="5">${esc(spot.full)}</textarea></label>`;
    if (isPhoto) {
      const isFile = (spot.image || '').startsWith('data:');
      html += `<label>Фото — ссылка (URL)<input data-key="image" value="${isFile ? '' : esc(spot.image)}" placeholder="${isFile ? 'загружено из файла' : 'assets/exhibits/... или https://...'}"></label>`;
      html += `<div class="ctor-row"><button data-act="upload">Выбрать файл…</button><button data-act="clearphoto">Убрать фото</button></div>`;
      html += `<div class="ctor-row"><span class="ctor-note">${isFile ? 'Фото загружено из файла' : (spot.image ? 'Фото по ссылке' : 'Фото подставится автоматически')}</span></div>`;
    }
    html += `<div class="ctor-row"><button data-act="apply">Применить</button><button data-act="rotate">⟳ 15°</button><button data-act="del">Удалить</button></div>`;
  } else if (ud.edit && ud.edit.kind === 'door') {
    html = `<b>Дверь</b>`;
    html += numField('Позиция на стене (м)', +ud.edit.center.toFixed(2), 'center');
    html += `<div class="ctor-row"><button data-act="apply">Применить</button><button data-act="del">Удалить</button></div>`;
  } else if (ud.edit && ud.edit.kind === 'window') {
    html = `<b>Окно</b>`;
    html += numField('Позиция на стене (м)', +ud.edit.center.toFixed(2), 'center');
    html += `<div class="ctor-row"><button data-act="apply">Применить</button><button data-act="del">Удалить</button></div>`;
  } else if (ud.edit && ud.edit.kind === 'wall') {
    html = `<b>Стена</b>`;
    const sp = ud.edit.spec;
    html += numField('A.X', sp.a[0], 'ax'); html += numField('A.Z', sp.a[1], 'az');
    html += numField('B.X', sp.b[0], 'bx'); html += numField('B.Z', sp.b[1], 'bz');
    html += `<div class="ctor-row"><button data-act="apply">Применить</button><button data-act="del">Удалить стену</button></div>`;
    html += `<div class="ctor-row"><button data-act="adddoor">+ Дверь</button><button data-act="addwindow">+ Окно</button></div>`;
  } else if (ud.edit && ud.edit.kind === 'stair') {
    const sp = ud.edit.spec;
    html = `<b>Лестница</b>`;
    html += numField('X', sp.x, 'x');
    html += numField('Z', sp.z, 'z');
    html += numField('Ширина (м)', sp.w, 'w');
    html += numField('Длина (м)', sp.d, 'd');
    html += numField('Высота (м)', +(sp.height ?? (sp.steps ?? 12) * 0.17).toFixed(2), 'height');
    html += numField('Ступени', sp.steps ?? 12, 'steps');
    html += `<div class="ctor-row"><button data-act="apply">Применить</button><button data-act="del">Удалить</button></div>`;
  } else if (ud.edit && ud.edit.kind === 'furniture') {
    const sp = ud.edit.spec;
    const t = (ctx.FURN_TYPES || {})[sp.type];
    html = `<b>Мебель: ${t ? t.label : sp.type}</b>`;
    html += numField('X', +sp.x.toFixed(2), 'x');
    html += numField('Z', +sp.z.toFixed(2), 'z');
    html += numField('Поворот (°)', Math.round((sp.ry || 0) * 180 / Math.PI), 'ry');
    if (t && t.w !== undefined) html += numField('Ширина (м)', sp.w ?? t.w, 'w');
    if (t && t.d !== undefined) html += numField('Глубина (м)', sp.d ?? t.d, 'd');
    html += `<div class="ctor-row"><button data-act="apply">Применить</button><button data-act="rotate">⟳ 15°</button><button data-act="del">Удалить</button></div>`;
  } else if (ud.waypoint) {
    html = `<b>Точка маршрута (персонаж ${ud.npcIndex + 1}, №${ud.pointIndex + 1})</b>`;
    html += numField('X', +obj.position.x.toFixed(2), 'x');
    html += numField('Z', +obj.position.z.toFixed(2), 'z');
    html += `<div class="ctor-row"><button data-act="apply">Применить</button><button data-act="addwp">+ Точка</button><button data-act="delwp">Удалить точку</button></div>`;
  }

  propsEl.innerHTML = html;
  propsEl.querySelectorAll('button').forEach(b => b.onclick = () => propAction(b.dataset.act, obj));
}

function readProps() {
  const out = {};
  propsEl.querySelectorAll('input[data-key], textarea[data-key]').forEach(i => out[i.dataset.key] = i.value);
  return out;
}

function propAction(act, obj) {
  const ud = obj.userData;
  const v = readProps();
  if (act === 'del') return deleteObject(obj);
  if (act === 'delwp') return deleteWaypoint(ud);
  if (act === 'addwp') return addWaypoint(ud);
  if (act === 'adddoor') return addDoorToWall(ud.edit.spec, ud.edit.floorIdx, ud.edit.center);
  if (act === 'addwindow') return addWindowToWall(ud.edit.spec, ud.edit.floorIdx, ud.edit.center);
  if (act === 'rotate') return rotateSelected(15);
  if (act === 'upload') return uploadSpotPhoto(ud);
  if (act === 'clearphoto') {
    const spot = ctx.PHOTO_SPOTS[ud.index];
    if (spot) {
      spot.image = '';
      ctx.rebuildMuseum();
      renderProps();
      status('Фото убрано — на стенде подставится автоматически.');
    }
    return;
  }
  if (act !== 'apply') return;

  if (ud.kind === 'photo' || ud.kind === 'audio') {
    const spot = ud.kind === 'photo' ? ctx.PHOTO_SPOTS[ud.index] : ctx.AUDIO_SPOTS[ud.index];
    spot.x = snap(parseFloat(v.x)); spot.z = snap(parseFloat(v.z));
    spot.floor = Math.max(0, Math.min(2, parseInt(v.floor, 10) - 1));
    spot.title = v.title || '';
    spot.caption = v.caption || '';
    spot.full = v.full || '';
    if (ud.kind === 'photo') {
      spot.rotY = (parseFloat(v.rotY) || 0) * Math.PI / 180;
      const img = (v.image || '').trim();
      if (img) spot.image = img;
      else if (spot.image && !spot.image.startsWith('data:')) spot.image = '';
    } else {
      const r = parseFloat(v.rotY);
      spot.rotY = (Number.isFinite(r) ? r : Math.round((spot.rotY ?? Math.PI) * 180 / Math.PI)) * Math.PI / 180;
    }
    ctx.rebuildMuseum();
    status('Сохранено.');
  } else if (ud.edit && ud.edit.kind === 'door') {
    setDoorCenter(ud.edit.spec, ud.edit.floorIdx, ud.edit.center, snap(parseFloat(v.center)));
  } else if (ud.edit && ud.edit.kind === 'window') {
    setWindowCenter(ud.edit.spec, ud.edit.floorIdx, ud.edit.center, snap(parseFloat(v.center)));
  } else if (ud.edit && ud.edit.kind === 'wall') {
    const sp = ud.edit.spec;
    sp.a = [snap(parseFloat(v.ax)), snap(parseFloat(v.az))];
    sp.b = [snap(parseFloat(v.bx)), snap(parseFloat(v.bz))];
    ctx.rebuildShell(ud.edit.floorIdx);
    status('Стена обновлена.');
  } else if (ud.edit && ud.edit.kind === 'stair') {
    const sp = ud.edit.spec;
    sp.x = snap(parseFloat(v.x));
    sp.z = snap(parseFloat(v.z));
    sp.w = Math.max(0.6, parseFloat(v.w) || sp.w);
    sp.d = Math.max(0.6, parseFloat(v.d) || sp.d);
    sp.height = Math.max(0.5, parseFloat(v.height) || 2);
    sp.steps = Math.max(2, Math.min(60, parseInt(v.steps, 10) || 12));
    ctx.rebuildShell(ud.edit.floorIdx);
    status('Лестница обновлена.');
  } else if (ud.edit && ud.edit.kind === 'furniture') {
    const sp = ud.edit.spec;
    sp.x = snap(parseFloat(v.x));
    sp.z = snap(parseFloat(v.z));
    sp.ry = (parseFloat(v.ry) || 0) * Math.PI / 180;
    if (v.w !== undefined) sp.w = Math.max(0.1, parseFloat(v.w) || sp.w);
    if (v.d !== undefined) sp.d = Math.max(0.1, parseFloat(v.d) || sp.d);
    if (ctx.rebuildFurniture) ctx.rebuildFurniture(ud.edit.floorIdx);
    ctx.rebuildNPCRoutes?.();
    status('Предмет обновлён.');
  } else if (ud.waypoint) {
    obj.position.x = snap(parseFloat(v.x));
    obj.position.z = snap(parseFloat(v.z));
    const npc = ctx.npcs[ud.npcIndex];
    if (npc) {
      npc.points[ud.pointIndex] = [snap(parseFloat(v.x)), snap(parseFloat(v.z))];
      ctx.rebuildNPCRoutes?.();
    }
    status('Точка обновлена.');
  }
  clearSelection();
}

// ------------------------------------------------------------------ размещение
function floorGroupOf(fi) { return ctx.floorGroups[fi]; }

function placeObject(e) {
  if (tool === 'photo') {
    const hit = pick(e, ctx.registry.walls);
    if (!hit) return;
    const fi = floorIndexAt(hit);
    const local = floorGroupOf(fi).worldToLocal(hit.point.clone());
    const n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 0, 1);
    const rotY = Math.atan2(n.x, n.z);
    ctx.PHOTO_SPOTS.push({ floor: fi, x: snap(local.x), z: snap(local.z), rotY, caption: '' });
    ctx.rebuildMuseum();
    status('Фото-стенд добавлен.');
  } else if (tool === 'audio') {
    const hit = pick(e, ctx.registry.slabs);
    if (!hit) return;
    const fi = floorIndexAt(hit);
    const local = floorGroupOf(fi).worldToLocal(hit.point.clone());
    ctx.AUDIO_SPOTS.push({ floor: fi, x: snap(local.x), z: snap(local.z) });
    ctx.rebuildMuseum();
    status('Аудио-стойка добавлена.');
  } else if (tool === 'furniture') {
    const hit = pick(e, ctx.registry.slabs);
    if (!hit) return;
    const fi = floorIndexAt(hit);
    const local = floorGroupOf(fi).worldToLocal(hit.point.clone());
    const type = (document.getElementById('ctorFurnType') || {}).value || 'desk';
    if (!Array.isArray(ctx.FLOORS[fi].furniture)) ctx.FLOORS[fi].furniture = [];
    ctx.FLOORS[fi].furniture.push({ type, x: snap(local.x), z: snap(local.z), ry: 0 });
    if (ctx.rebuildFurniture) ctx.rebuildFurniture(fi);
    ctx.rebuildNPCRoutes?.();
    status('Предмет «' + (ctx.FURN_TYPES[type]?.label || type) + '» добавлен.');
  } else if (tool === 'stair') {
    const hit = pick(e, ctx.registry.slabs);
    if (!hit) return;
    const fi = floorIndexAt(hit);
    const local = floorGroupOf(fi).worldToLocal(hit.point.clone());
    if (!ctx.FLOORS[fi].stairs) ctx.FLOORS[fi].stairs = [];
    ctx.FLOORS[fi].stairs.push({ x: snap(local.x), z: snap(local.z), w: 2.4, d: 2.2, axis: 'x', steps: 12 });
    ctx.rebuildShell(fi);
    status('Лестница добавлена.');
  } else if (tool === 'door' || tool === 'window') {
    const hit = pick(e, ctx.registry.walls);
    if (!hit || !hit.object.userData.spec) return;
    const spec = hit.object.userData.spec;
    const fi = hit.object.userData.floorIdx;
    const local = floorGroupOf(fi).worldToLocal(hit.point.clone());
    const [x1, z1] = spec.a, [x2, z2] = spec.b;
    const dx = x2 - x1, dz = z2 - z1;
    const L = Math.hypot(dx, dz);
    let t = ((local.x - x1) * dx + (local.z - z1) * dz) / (L * L);
    t = Math.max(0.15, Math.min(0.85, t));
    const at = snap(t * L);
    if (tool === 'door') addDoorToWall(spec, fi, at);
    else addWindowToWall(spec, fi, at);
    status(tool === 'door' ? 'Дверь добавлена.' : 'Окно добавлено.');
  }
}

function addDoorToWall(spec, fi, at) {
  if (!spec.doors) spec.doors = [];
  spec.doors.push(at);
  spec.doors.sort((a, b) => a - b);
  ctx.rebuildShell(fi);
}
function addWindowToWall(spec, fi, at) {
  // переводим на явные окна, чтобы можно было двигать каждое
  if (!Array.isArray(spec.windows)) {
    const [x1, z1] = spec.a, [x2, z2] = spec.b;
    const L = Math.hypot(x2 - x1, z2 - z1);
    spec.windows = [];
    if (spec.win) for (let i = 0; i < spec.win; i++) spec.windows.push(L * (i + 0.5) / spec.win);
    delete spec.win;
  }
  spec.windows.push(at);
  spec.windows.sort((a, b) => a - b);
  ctx.rebuildShell(fi);
}
function setDoorCenter(spec, fi, oldAt, newAt) {
  const i = spec.doors.indexOf(oldAt);
  if (i >= 0) spec.doors[i] = newAt;
  spec.doors.sort((a, b) => a - b);
  ctx.rebuildShell(fi);
}
function setWindowCenter(spec, fi, oldAt, newAt) {
  if (!Array.isArray(spec.windows)) return addWindowToWall(spec, fi, newAt);
  const i = spec.windows.indexOf(oldAt);
  if (i >= 0) spec.windows[i] = newAt;
  spec.windows.sort((a, b) => a - b);
  ctx.rebuildShell(fi);
}

function addWall(a, b, fi) {
  const fg = floorGroupOf(fi);
  const la = fg.worldToLocal(a.clone());
  const lb = fg.worldToLocal(b.clone());
  ctx.FLOORS[fi].walls.push({ a: [la.x, la.z], b: [lb.x, lb.z] });
  ctx.rebuildShell(fi);
}

// ------------------------------------------------------------------ перемещение
function moveSelected(point, hit) {
  const ud = selected.obj.userData;
  const parent = selected.obj.parent;
  const local = parent ? parent.worldToLocal(point.clone()) : point.clone();
  if (ud.waypoint || ud.kind === 'photo' || ud.kind === 'audio' || ud.edit?.kind === 'furniture') {
    selected.obj.position.x = snap(local.x);
    selected.obj.position.z = snap(local.z);
  } else if (ud.edit && ud.edit.kind === 'wall') {
    const sp = ud.edit.spec;
    const fg = ctx.floorGroups[ud.edit.floorIdx];
    const wl = fg.worldToLocal(point.clone());
    const [x1, z1] = sp.a, [x2, z2] = sp.b;
    const d1 = Math.hypot(wl.x - x1, wl.z - z1);
    const d2 = Math.hypot(wl.x - x2, wl.z - z2);
    const end = d1 < d2 ? 'a' : 'b';
    sp[end] = [snap(wl.x), snap(wl.z)];
  } else if (ud.edit && ud.edit.kind === 'stair') {
    const fg = ctx.floorGroups[ud.edit.floorIdx];
    const wl = fg.worldToLocal(point.clone());
    ud.edit.spec.x = snap(wl.x);
    ud.edit.spec.z = snap(wl.z);
  }
  selected._moved = true;
}

function applyMove() {
  if (!selected || !selected._moved) return;
  const ud = selected.obj.userData;
  if (ud.waypoint) {
    const npc = ctx.npcs[ud.npcIndex];
    if (npc) {
      npc.points[ud.pointIndex] = [selected.obj.position.x, selected.obj.position.z];
      ctx.rebuildNPCRoutes?.();
    }
  } else if (ud.kind === 'photo' || ud.kind === 'audio') {
    const spot = ud.kind === 'photo' ? ctx.PHOTO_SPOTS[ud.index] : ctx.AUDIO_SPOTS[ud.index];
    spot.x = selected.obj.position.x;
    spot.z = selected.obj.position.z;
  } else if (ud.edit && ud.edit.kind === 'wall') {
    ctx.rebuildShell(ud.edit.floorIdx);
  } else if (ud.edit && ud.edit.kind === 'stair') {
    ctx.rebuildShell(ud.edit.floorIdx);
    status('Лестница перемещена.');
  } else if (ud.edit && ud.edit.kind === 'furniture') {
    const sp = ud.edit.spec;
    sp.x = selected.obj.position.x;
    sp.z = selected.obj.position.z;
    if (ctx.rebuildFurniture) ctx.rebuildFurniture(ud.edit.floorIdx);
    ctx.rebuildNPCRoutes?.();
    clearSelection();
    status('Предмет перемещён.');
  }
  selected._moved = false;
}

// ------------------------------------------------------------------ удаление
function deleteObject(obj) {
  const ud = obj.userData;
  if (ud.kind === 'photo') { ctx.PHOTO_SPOTS.splice(ud.index, 1); ctx.rebuildMuseum(); }
  else if (ud.kind === 'audio') { ctx.AUDIO_SPOTS.splice(ud.index, 1); ctx.rebuildMuseum(); }
  else if (ud.edit && ud.edit.kind === 'door') {
    const spec = ud.edit.spec, i = spec.doors.indexOf(ud.edit.center);
    if (i >= 0) spec.doors.splice(i, 1);
    ctx.rebuildShell(ud.edit.floorIdx);
  } else if (ud.edit && ud.edit.kind === 'window') {
    const spec = ud.edit.spec;
    if (Array.isArray(spec.windows)) {
      const i = spec.windows.indexOf(ud.edit.center);
      if (i >= 0) spec.windows.splice(i, 1);
    }
    ctx.rebuildShell(ud.edit.floorIdx);
  } else if (ud.edit && ud.edit.kind === 'wall') {
    const arr = ctx.FLOORS[ud.edit.floorIdx].walls;
    const i = arr.indexOf(ud.edit.spec);
    if (i >= 0) arr.splice(i, 1);
    ctx.rebuildShell(ud.edit.floorIdx);
  } else if (ud.edit && ud.edit.kind === 'stair') {
    const arr = ctx.FLOORS[ud.edit.floorIdx].stairs || [];
    const i = arr.indexOf(ud.edit.spec);
    if (i >= 0) arr.splice(i, 1);
    ctx.rebuildShell(ud.edit.floorIdx);
  } else if (ud.edit && ud.edit.kind === 'furniture') {
    const arr = ctx.FLOORS[ud.edit.floorIdx].furniture || [];
    const i = arr.indexOf(ud.edit.spec);
    if (i >= 0) arr.splice(i, 1);
    if (ctx.rebuildFurniture) ctx.rebuildFurniture(ud.edit.floorIdx);
    ctx.rebuildNPCRoutes?.();
  } else if (ud.waypoint) {
    deleteWaypoint(ud);
    return;
  }
  clearSelection();
  status('Объект удалён.');
}

// ------------------------------------------------------------------ маршруты
let waypointMeshes = [];
function updateWaypoints() {
  waypointMeshes.forEach(m => m.parent && m.parent.remove(m));
  waypointMeshes = [];
  if (!enabled || tool !== 'route') return;
  ctx.npcs.forEach((npc, ni) => {
    const fg = npc.group.parent;
    npc.points.forEach((pt, pi) => {
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(0.32, 12, 10),
        new THREE.MeshStandardMaterial({ color: 0xffcf40, emissive: 0x554400, roughness: 0.5 })
      );
      m.position.set(pt[0], 1.1, pt[1]);
      (fg || ctx.scene).add(m);
      m.userData.waypoint = true;
      m.userData.npcIndex = ni;
      m.userData.pointIndex = pi;
      waypointMeshes.push(m);
    });
  });
}

// принудительно обновить жёлтые точки маршрутов (вызывается из 2D-редактора)
export function refreshWaypoints() { updateWaypoints(); }

function addWaypoint(ud) {
  const npc = ctx.npcs[ud.npcIndex];
  if (!npc) return;
  const last = npc.points[npc.points.length - 1] || [0, 0];
  npc.points.push([last[0] + 2, last[1]]);
  ctx.rebuildNPCRoutes?.();
  updateWaypoints();
  status('Точка добавлена в конец маршрута.');
}

function deleteWaypoint(ud) {
  const npc = ctx.npcs[ud.npcIndex];
  if (!npc || npc.points.length <= 2) { status('Нужно минимум 2 точки маршрута.'); return; }
  npc.points.splice(ud.pointIndex, 1);
  ctx.rebuildNPCRoutes?.();
  clearSelection();
  updateWaypoints();
  status('Точка маршрута удалена.');
}

// ------------------------------------------------------------------ фото стенда
// Ручное фото: файл с компьютера хранится в раскладке как data-URL,
// либо ссылка (URL) на картинку.
function uploadSpotPhoto(ud) {
  const spot = ctx.PHOTO_SPOTS[ud.index];
  if (!spot) return;
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = 'image/*';
  inp.onchange = () => {
    const f = inp.files && inp.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      spot.image = String(reader.result || '');
      if (spot.image.length > 1.5e6) {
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

// ------------------------------------------------------------------ сохранение
function collectLayout() {
  return {
    photoSpots: ctx.PHOTO_SPOTS.map(s => ({ floor: s.floor, x: s.x, z: s.z, rotY: s.rotY, title: s.title || '', caption: s.caption || '', full: s.full || '', image: s.image || '' })),
    audioSpots: ctx.AUDIO_SPOTS.map(s => ({ floor: s.floor, x: s.x, z: s.z, rotY: s.rotY, title: s.title || '', caption: s.caption || '', full: s.full || '' })),
    routes: ctx.npcs.map(n => n.points),
    walls: ctx.FLOORS.map(f => f.walls.map(w => ({ a: w.a, b: w.b, doors: w.doors, windows: w.windows, win: w.win, h: w.h }))),
    stairs: ctx.FLOORS.map(f => (f.stairs || []).map(s => ({ x: s.x, z: s.z, w: s.w, d: s.d, axis: s.axis, steps: s.steps, height: s.height }))),
    furniture: ctx.FLOORS.map(f => (f.furniture || []).map(s => ({ type: s.type, x: s.x, z: s.z, ry: s.ry, w: s.w, d: s.d }))),
  };
}

export function saveLayout() {
  const raw = JSON.stringify(collectLayout());
  if (raw.length > 4.5e6) {
    status('Раскладка слишком большая для браузера: уберите крупные фото (ссылки вместо файлов).');
    return;
  }
  localStorage.setItem('maket_layout', raw);
  status('Раскладка сохранена в браузере.');
}

export function exportJSON() {
  const data = JSON.stringify(collectLayout(), null, 2);
  const blob = new Blob([data], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'maket_layout.json';
  a.click();
  status('JSON выгружен.');
}

export function loadLayoutIfAny() {
  const raw = localStorage.getItem('maket_layout');
  if (!raw) return false;
  try {
    const d = JSON.parse(raw);
    if (d.photoSpots) { ctx.PHOTO_SPOTS.length = 0; d.photoSpots.forEach(s => ctx.PHOTO_SPOTS.push(s)); }
    if (d.audioSpots) { ctx.AUDIO_SPOTS.length = 0; d.audioSpots.forEach(s => ctx.AUDIO_SPOTS.push(s)); }
    if (d.routes) d.routes.forEach((pts, i) => { if (ctx.npcs[i]) ctx.npcs[i].points = pts; });
    if (d.walls) d.walls.forEach((ws, fi) => { if (ctx.FLOORS[fi]) ctx.FLOORS[fi].walls = ws; });
    if (d.stairs) d.stairs.forEach((ss, fi) => { if (ctx.FLOORS[fi]) ctx.FLOORS[fi].stairs = ss; });
    if (d.furniture) d.furniture.forEach((fs, fi) => { if (ctx.FLOORS[fi]) ctx.FLOORS[fi].furniture = fs; });
    return true;
  } catch (e) { return false; }
}

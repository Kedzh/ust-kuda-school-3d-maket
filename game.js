import * as THREE from 'three';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { resolveExhibit, resolveAudioExhibit } from './exhibits.js';

const PROGRESS_KEY = 'maket_game_progress_v1';
const SETTINGS_KEY = 'maket_game_settings_v1';
const PLAYER_RADIUS = 0.42;
const EYE_HEIGHT = 1.62;

const CHARACTER_NAMES = {
  female_teacher: 'Учительница',
  male_student: 'Ученик',
  male_teacher: 'Учитель',
  principal: 'Директор',
  classroom_1: 'Ученик — модель 2',
  classroom_2: 'Ученик — модель 3',
};

const MODE_NAMES = {
  free: 'Свободная прогулка',
  tour: 'Экскурсия',
  tasks: 'Задания',
};

export function initGame(ctx) {
  const { camera, controls, canvas, scene, state, floorGroups, FLOORS, registry } = ctx;
  const centerPointer = new THREE.Vector2(0, 0);
  const raycaster = new THREE.Raycaster();
  const player = new THREE.Vector3();
  const npcWorldScratch = new THREE.Vector3();
  const keys = new Set();
  let active = false;
  let floorIdx = 0;
  let mode = 'free';
  let viewMode = 'first';
  let characterKey = 'male_student';
  let invertX = false;   // инверсия горизонтали мыши
  let invertY = true;    // инверсия вертикали мыши (по умолчанию включена)
  let yaw = Math.PI;
  let pitch = 0;
  let exhibitOpen = false;
  let navOpen = false;
  let savedView = null;
  let lastHudUpdate = 0;
  let promptTarget = null;
  let visited = loadVisited();
  // Сенсорное управление (телефон/планшет): джойстик движения + обзор пальцем,
  // захват указателя (pointer lock) на тач-экранах не используется.
  const isTouch = (navigator.maxTouchPoints || 0) > 0 || 'ontouchstart' in window;
  const inputActive = () => isTouch || document.pointerLockElement === canvas;
  const joy = { id: null, x: 0, y: 0 };
  const look = { id: null, x: 0, y: 0, moved: false };
  let playerVisual = new THREE.Group();
  playerVisual.visible = false;
  scene.add(playerVisual);
  let playerMixer = null;
  let playerWalkAction = null;
  let avatarReady = false;
  let avatarKey = null;

  const fallbackPlayer = new THREE.Group();
  const shirtMat = new THREE.MeshStandardMaterial({ color: 0x4da3ff, roughness: 0.9 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x283746, roughness: 0.95 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xe7bd9c, roughness: 0.95 });
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.62, 0.26), shirtMat);
  torso.position.y = 1.05;
  fallbackPlayer.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), skinMat);
  head.position.y = 1.53;
  fallbackPlayer.add(head);
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.08, 0.52, 8), shirtMat);
    arm.position.set(side * 0.29, 1.04, 0);
    arm.rotation.z = side * -0.08;
    fallbackPlayer.add(arm);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.58, 0.2), pantsMat);
    leg.position.set(side * 0.12, 0.34, 0);
    fallbackPlayer.add(leg);
  }
  playerVisual.add(fallbackPlayer);

  const menu = document.createElement('div');
  menu.id = 'gameMenu';
  menu.innerHTML = `
    <section class="game-card">
      <p class="game-kicker">ШКОЛЬНЫЙ МУЗЕЙ</p>
      <h2>Прогулка по школе</h2>
      <p class="game-intro">Исследуйте этажи и рассматривайте экспонаты. Можно гулять свободно, пройти экскурсию или выполнить необязательное задание.</p>
      <div class="game-modes">
        <label><input type="radio" name="game-mode" value="free" checked><span><b>Свободно</b><small>Исследуйте школу в своём темпе.</small></span></label>
        <label><input type="radio" name="game-mode" value="tour"><span><b>Экскурсия</b><small>Подсказка ведёт к следующему экспонату.</small></span></label>
        <label><input type="radio" name="game-mode" value="tasks"><span><b>Задания</b><small>Необязательная цель — осмотреть все экспонаты.</small></span></label>
      </div>
      <div class="game-view-options">
        <b>Вид камеры</b>
        <label><input type="radio" name="game-view" value="first" checked> От первого лица</label>
        <label><input type="radio" name="game-view" value="third"> От третьего лица</label>
      </div>
      <div class="game-view-options game-mouse-options">
        <b>Мышь</b>
        <label><input type="checkbox" id="gameInvertY"> Инверсия по вертикали</label>
        <label><input type="checkbox" id="gameInvertX"> Инверсия по горизонтали</label>
      </div>
      <label class="game-character-select">Персонаж
        <select id="gameCharacter">
          <option value="female_teacher">Учительница</option>
          <option value="male_student" selected>Ученик</option>
          <option value="male_teacher">Учитель</option>
          <option value="principal">Директор</option>
          <option value="classroom_1">Ученик — модель 2</option>
          <option value="classroom_2">Ученик — модель 3</option>
        </select>
      </label>
      <p class="game-controls">WASD — движение · мышь — обзор · V — сменить вид · E — осмотреть · M — карта · 1 / 2 / 3 — телепорт · Esc — пауза</p>
      <p class="game-message" id="gameMessage"></p>
      <div class="game-actions">
        <button id="gameStart" class="game-primary">Начать прогулку</button>
        <button id="gameContinue" class="game-primary" style="display:none">Продолжить</button>
        <button id="gameExit">Вернуться к макету</button>
      </div>
    </section>`;
  document.body.appendChild(menu);

  const hud = document.createElement('div');
  hud.id = 'gameHud';
  hud.innerHTML = `
    <div class="game-hud-main">
      <span class="game-hud-title">Музей школы</span>
      <span id="gameModeLabel"></span>
      <span id="gameViewLabel"></span>
      <span id="gameProgress"></span>
    </div>
    <div id="gameGuide"></div>
    <div id="gamePrompt"></div>
    <div id="gameReticle" aria-hidden="true">+</div>
    <div id="gameMiniMap">
      <div class="game-map-title">Карта · этаж <b id="gameMapFloor">1</b></div>
      <canvas id="gameMiniMapCanvas" width="240" height="140"></canvas>
      <div class="game-map-hint">M — карта · 1/2/3 — телепорт</div>
    </div>
    <div class="game-hud-help">WASD — ходить · мышь — смотреть · V — вид · E — осмотреть · M — карта · 1/2/3 — телепорт · Esc — пауза</div>`;
  document.body.appendChild(hud);

  const nav = document.createElement('div');
  nav.id = 'gameNav';
  nav.innerHTML = `
    <section class="game-card game-nav-card">
      <p class="game-kicker">НАВИГАЦИЯ</p>
      <h2>Карта школы</h2>
      <p class="game-intro" id="gameNavFloorName"></p>
      <canvas id="gameNavMapCanvas" width="720" height="340"></canvas>
      <div class="game-teleports">
        <span>Телепорт на этаж:</span>
        <button data-teleport="0">1 этаж</button>
        <button data-teleport="1">2 этаж</button>
        <button data-teleport="2">3 этаж</button>
      </div>
      <p class="game-note">На карте: вы — красная стрелка, фото-стенды — голубые точки, аудио-стойки — золотые.</p>
      <div class="game-actions">
        <button id="gameNavContinue" class="game-primary">Продолжить прогулку</button>
        <button id="gameNavPause">Пауза</button>
        <button id="gameNavExit">Вернуться к макету</button>
      </div>
    </section>`;
  document.body.appendChild(nav);

  const modal = document.createElement('div');
  modal.id = 'gameExhibit';
  modal.innerHTML = `
    <section class="game-card game-exhibit-card">
      <button class="game-close" id="gameExhibitClose" aria-label="Закрыть">×</button>
      <p class="game-kicker" id="gameExhibitFloor"></p>
      <h2 id="gameExhibitTitle"></h2>
      <div class="game-exhibit-image" id="gameExhibitImage">Изображение экспоната пока не добавлено</div>
      <p id="gameExhibitText" class="game-intro"></p>
      <div class="game-exhibit-more">
        <button id="gameExhibitMore" class="game-more-btn" style="display:none">Полный текст</button>
      </div>
      <div id="gameExhibitFull" class="game-exhibit-full"></div>
      <audio id="gameExhibitAudio" controls style="display:none;width:100%"></audio>
      <p id="gameExhibitAudioNote" class="game-note"></p>
      <div class="game-actions">
        <button id="gameResume" class="game-primary">Продолжить прогулку</button>
        <button id="gameCloseToMenu">Пауза</button>
      </div>
    </section>`;
  document.body.appendChild(modal);

  const $ = id => document.getElementById(id);
  const message = $('gameMessage');
  const guideEl = $('gameGuide');
  const promptEl = $('gamePrompt');
  const modeLabel = $('gameModeLabel');
  const viewLabel = $('gameViewLabel');
  const progressEl = $('gameProgress');
  const miniMapCanvas = $('gameMiniMapCanvas');
  const miniMapCtx = miniMapCanvas.getContext('2d');
  const navMapCanvas = $('gameNavMapCanvas');
  const navMapCtx = navMapCanvas.getContext('2d');
  const marker = makeGuideMarker();

  function loadVisited() {
    try {
      const value = JSON.parse(localStorage.getItem(PROGRESS_KEY) || '[]');
      return new Set(Array.isArray(value) ? value.filter(v => typeof v === 'string') : []);
    } catch {
      return new Set();
    }
  }

  function saveVisited() {
    try { localStorage.setItem(PROGRESS_KEY, JSON.stringify([...visited])); } catch {}
  }

  function keyFor(obj) {
    const data = obj?.userData || {};
    return `${data.kind}:${data.index}`;
  }

  function getExhibits() {
    return [...(registry.museumPhoto || []), ...(registry.museumAudio || [])]
      .filter(obj => obj?.parent)
      .sort((a, b) => {
        const fa = a.userData.floor ?? 0;
        const fb = b.userData.floor ?? 0;
        if (fa !== fb) return fa - fb;
        if (a.userData.kind !== b.userData.kind) return a.userData.kind === 'photo' ? -1 : 1;
        return (a.userData.index || 0) - (b.userData.index || 0);
      });
  }

  function getNextStop() {
    return getExhibits().find(obj => !visited.has(keyFor(obj))) || null;
  }

  function drawFloorMap(canvas, mapCtx) {
    const floor = FLOORS[floorIdx];
    const width = canvas.width;
    const height = canvas.height;
    const padding = 18;
    const slabs = floor.slabs || [];
    if (!slabs.length) return;

    const minX = Math.min(...slabs.map(s => s.x0));
    const maxX = Math.max(...slabs.map(s => s.x1));
    const minZ = Math.min(...slabs.map(s => s.z0));
    const maxZ = Math.max(...slabs.map(s => s.z1));
    const spanX = Math.max(1, maxX - minX);
    const spanZ = Math.max(1, maxZ - minZ);
    const scale = Math.min((width - padding * 2) / spanX, (height - padding * 2) / spanZ);
    const offsetX = (width - spanX * scale) / 2;
    const offsetY = (height - spanZ * scale) / 2;
    const mapX = x => offsetX + (x - minX) * scale;
    const mapY = z => offsetY + (z - minZ) * scale;

    mapCtx.clearRect(0, 0, width, height);
    mapCtx.fillStyle = '#111a22';
    mapCtx.fillRect(0, 0, width, height);
    mapCtx.fillStyle = '#283642';
    slabs.forEach(s => mapCtx.fillRect(mapX(s.x0), mapY(s.z0), (s.x1 - s.x0) * scale, (s.z1 - s.z0) * scale));

    // Комнаты — приглушённые подписи, стены — контрастный контур.
    mapCtx.fillStyle = 'rgba(217,230,240,.7)';
    mapCtx.font = `${Math.max(7, Math.min(10, scale * 0.38))}px Arial`;
    mapCtx.textAlign = 'center';
    mapCtx.textBaseline = 'middle';
    (floor.rooms || []).forEach(room => {
      mapCtx.fillText(String(room.n), mapX((room.x0 + room.x1) / 2), mapY((room.z0 + room.z1) / 2));
    });

    mapCtx.strokeStyle = '#aebdca';
    mapCtx.lineWidth = Math.max(1.5, Math.min(4, scale * 0.16));
    mapCtx.lineCap = 'round';
    mapCtx.beginPath();
    (floor.walls || []).forEach(wall => {
      mapCtx.moveTo(mapX(wall.a[0]), mapY(wall.a[1]));
      mapCtx.lineTo(mapX(wall.b[0]), mapY(wall.b[1]));
    });
    mapCtx.stroke();

    const drawSpots = (spots, color, shape) => {
      spots.forEach(spot => {
        if (spot.floor !== floorIdx) return;
        const x = mapX(spot.x), y = mapY(spot.z);
        mapCtx.fillStyle = color;
        if (shape === 'square') mapCtx.fillRect(x - 3, y - 3, 6, 6);
        else {
          mapCtx.beginPath();
          mapCtx.arc(x, y, 3.2, 0, Math.PI * 2);
          mapCtx.fill();
        }
      });
    };
    drawSpots(ctx.PHOTO_SPOTS, '#66c5ff', 'circle');
    drawSpots(ctx.AUDIO_SPOTS, '#ffd166', 'square');

    // Лестницы обозначены отдельным жёлтым маркером.
    (floor.stairs || []).forEach(stair => {
      mapCtx.fillStyle = '#e6b95e';
      mapCtx.fillRect(mapX(stair.x) - 3, mapY(stair.z) - 3, 6, 6);
    });

    const localPlayer = floorGroups[floorIdx].worldToLocal(player.clone());
    const localAhead = floorGroups[floorIdx].worldToLocal(
      player.clone().add(new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw))),
    );
    const px = mapX(localPlayer.x), py = mapY(localPlayer.z);
    let dx = mapX(localAhead.x) - px, dy = mapY(localAhead.z) - py;
    const length = Math.hypot(dx, dy) || 1;
    dx /= length; dy /= length;
    const sideX = -dy, sideY = dx;
    mapCtx.fillStyle = '#ff5e65';
    mapCtx.strokeStyle = '#fff';
    mapCtx.lineWidth = 1.5;
    mapCtx.beginPath();
    mapCtx.moveTo(px + dx * 9, py + dy * 9);
    mapCtx.lineTo(px - dx * 6 + sideX * 5, py - dy * 6 + sideY * 5);
    mapCtx.lineTo(px - dx * 6 - sideX * 5, py - dy * 6 - sideY * 5);
    mapCtx.closePath();
    mapCtx.fill();
    mapCtx.stroke();
  }

  function drawMaps() {
    $('gameMapFloor').textContent = String(floorIdx + 1);
    $('gameNavFloorName').textContent = `${FLOORS[floorIdx].title} · красная стрелка — ваше положение`;
    drawFloorMap(miniMapCanvas, miniMapCtx);
    drawFloorMap(navMapCanvas, navMapCtx);
    nav.querySelectorAll('button[data-teleport]').forEach(button => {
      button.classList.toggle('active', Number(button.dataset.teleport) === floorIdx);
    });
  }

  function makeGuideMarker() {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const c = cv.getContext('2d');
    c.beginPath(); c.arc(64, 64, 52, 0, Math.PI * 2);
    c.fillStyle = 'rgba(77,163,255,0.88)'; c.fill();
    c.lineWidth = 8; c.strokeStyle = '#eaf5ff'; c.stroke();
    c.fillStyle = '#fff'; c.font = 'bold 70px Arial';
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('↓', 64, 65);
    const texture = new THREE.CanvasTexture(cv);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: texture, transparent: true, depthTest: false, depthWrite: false,
    }));
    sprite.scale.set(1.05, 1.05, 1);
    sprite.visible = false;
    scene.add(sprite);
    return sprite;
  }

  function syncFloorVisibility() {
    floorGroups.forEach((group, i) => { group.visible = i === floorIdx; });
    document.querySelectorAll('#floorButtons button[data-floor]').forEach(button => {
      button.classList.toggle('active', button.dataset.floor === String(FLOORS[floorIdx].id));
    });
  }

  function spawnAtFloor(index) {
    floorIdx = Math.max(0, Math.min(FLOORS.length - 1, index));
    state.floor = String(FLOORS[floorIdx].id);
    state.explode = false;
    floorGroups.forEach((group, i) => {
      group.position.x = i === 2 ? (ctx.FLOOR3_SHIFT_X || 0) * (ctx.MODEL_SCALE || 1) : 0;
      group.position.y = i * 3.2;
      group.position.z = 0;
    });
    syncFloorVisibility();

    // Начинаем у музейного холла; этажи 2–3 — в соответствующих коридорах.
    // На третьем этаже план имеет собственное смещение вправо.
    const starts = [
      new THREE.Vector3(-4, 0.12, 9.2),
      new THREE.Vector3(-5, 0.12, 6.3),
      new THREE.Vector3(14, 0.12, 6),
    ];
    const start = starts[floorIdx];
    floorGroups[floorIdx].localToWorld(start);
    player.copy(start);
    yaw = Math.PI;
    pitch = 0;
    syncCamera();
  }

  function ensurePlayerAvatar() {
    if (avatarReady && avatarKey === characterKey) return;
    if (avatarKey !== characterKey) {
      if (playerMixer) playerMixer.stopAllAction();
      playerMixer = null;
      playerWalkAction = null;
      playerVisual.clear();
      playerVisual.add(fallbackPlayer);
      avatarReady = false;
      avatarKey = characterKey;
    }

    const source = (ctx.npcs || []).find(n =>
      n.modelKey === characterKey && (n.modelRoot || n.group?.userData?.modelRoot));
    if (!source) return;
    const modelRoot = source.modelRoot || source.group.userData.modelRoot;
    const avatar = skeletonClone(modelRoot);
    avatar.scale.multiplyScalar(0.68);
    avatar.traverse(object => {
      if (object.isMesh) object.frustumCulled = false;
    });
    playerVisual.clear();
    playerVisual.add(avatar);
    const clips = source.animations || source.group.userData.animations || [];
    const walk = clips.find(clip => /walk/i.test(clip.name)) || clips[0];
    if (walk) {
      playerMixer = new THREE.AnimationMixer(avatar);
      playerWalkAction = playerMixer.clipAction(walk);
      playerWalkAction.play();
      playerWalkAction.timeScale = 0;
    }
    avatarReady = true;
  }

  function syncCamera() {
    const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    playerVisual.position.set(player.x, player.y, player.z);
    playerVisual.rotation.y = Math.atan2(forward.x, forward.z);
    playerVisual.visible = active && viewMode === 'third';

    if (viewMode === 'first') {
      camera.position.set(player.x, player.y + EYE_HEIGHT, player.z);
      camera.rotation.order = 'YXZ';
      camera.rotation.set(pitch, yaw, 0);
      return;
    }

    const focus = player.clone();
    focus.y += 1.22;
    const distance = 4.3;
    const horizontal = distance * Math.cos(pitch);
    const desired = focus.clone().addScaledVector(forward, -horizontal);
    desired.y = player.y + 2.25 + distance * Math.sin(pitch);
    const cameraRay = desired.clone().sub(focus);
    const rayLength = cameraRay.length();
    cameraRay.normalize();
    const obstacles = [
      ...(registry.walls || []).filter(object => object.userData?.floorIdx === floorIdx),
      ...(registry.doors || []).filter(object => object.userData?.floorIdx === floorIdx),
      ...(registry.furniture || []).filter(object => object.userData?.floorIdx === floorIdx),
    ];
    raycaster.set(focus, cameraRay);
    raycaster.near = 0;
    raycaster.far = rayLength;
    const hit = raycaster.intersectObjects(obstacles, true)[0];
    if (hit) desired.copy(focus).addScaledVector(cameraRay, Math.max(0.8, hit.distance - 0.25));
    camera.position.copy(desired);
    camera.lookAt(focus);
  }

  function showMenu(paused = false) {
    menu.classList.add('on');
    $('gameStart').style.display = paused ? 'none' : '';
    $('gameContinue').style.display = paused ? '' : 'none';
    menu.querySelector('.game-modes').style.display = paused ? 'none' : '';
    menu.querySelector('.game-view-options:not(.game-mouse-options)').style.display = paused ? 'none' : '';
    message.textContent = paused ? 'Прогулка на паузе.' : '';
  }

  function hideMenu() {
    menu.classList.remove('on');
  }

  function openNavigation() {
    if (!active) return;
    navOpen = true;
    drawMaps();
    nav.classList.add('on');
    if (document.pointerLockElement === canvas) document.exitPointerLock();
  }

  function closeNavigation(resume = true) {
    navOpen = false;
    nav.classList.remove('on');
    if (resume) requestLock();
    else showMenu(true);
  }

  function requestLock() {
    if (isTouch) {
      // тач-экран: обзор ведётся пальцем, захват указателя не нужен
      hideMenu();
      hud.classList.add('on');
      return;
    }
    if (!canvas.requestPointerLock) {
      message.textContent = 'Браузер не поддерживает управление мышью для прогулки.';
      if (active) showMenu(true);
      return;
    }
    try {
      const result = canvas.requestPointerLock();
      if (result?.catch) result.catch(() => {
        message.textContent = 'Не удалось включить обзор мышью. Нажмите «Продолжить» и разрешите захват указателя.';
        if (active) showMenu(true);
      });
    } catch {
      message.textContent = 'Не удалось включить обзор мышью.';
      if (active) showMenu(true);
    }
  }

  function enterGame() {
    if (state.constructorMode) {
      message.textContent = 'Сначала выключите режим конструктора.';
      return;
    }
    if (document.getElementById('ed2d')?.classList.contains('on')) {
      message.textContent = 'Сначала закройте 2D-редактор.';
      return;
    }
    mode = menu.querySelector('input[name="game-mode"]:checked')?.value || 'free';
    viewMode = menu.querySelector('input[name="game-view"]:checked')?.value || 'first';
    characterKey = characterSelect?.value || characterKey || 'male_student';
    invertX = !!invertXInput?.checked;
    invertY = !!invertYInput?.checked;
    saveGameSettings();
    if (!savedView) {
      savedView = {
        position: camera.position.clone(),
        quaternion: camera.quaternion.clone(),
        rotationOrder: camera.rotation.order,
        target: controls.target.clone(),
        controlsEnabled: controls.enabled,
        floor: state.floor,
        explode: state.explode,
        visibility: {
          labels: state.labels,
          furniture: state.furniture,
          compass: state.compass,
          museumPhoto: state.museumPhoto,
          museumAudio: state.museumAudio,
          slabs: state.slabs,
          doors: state.doors,
          npc: state.npc,
        },
      };
    }
    active = true;
    exhibitOpen = false;
    state.explode = false;
    state.labels = false;
    state.compass = false;
    state.museumPhoto = true;
    state.museumAudio = true;
    state.slabs = true;
    state.doors = true;
    state.furniture = true;
    state.npc = true;
    registry.labels.forEach(obj => { obj.visible = false; });
    registry.compass.forEach(obj => { obj.visible = false; });
    registry.museumPhoto.forEach(obj => { obj.visible = true; });
    registry.museumAudio.forEach(obj => { obj.visible = true; });
    registry.slabs.forEach(obj => { obj.visible = true; });
    registry.doors.forEach(obj => { obj.visible = true; });
    registry.furniture.forEach(obj => { obj.visible = true; });
    registry.npcs.forEach(obj => { obj.visible = true; });
    document.body.classList.add('game-mode');
    spawnAtFloor(0);
    ensurePlayerAvatar();
    hideMenu();
    requestLock();
    refreshHud(true);
  }

  function exitGame() {
    active = false;
    exhibitOpen = false;
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    keys.clear();
    modal.classList.remove('on');
    nav.classList.remove('on');
    navOpen = false;
    menu.classList.remove('on');
    hud.classList.remove('on');
    marker.visible = false;
    playerVisual.visible = false;
    document.body.classList.remove('game-mode');
    if (savedView) {
      state.floor = savedView.floor;
      state.explode = savedView.explode;
      Object.assign(state, savedView.visibility);
      registry.labels.forEach(obj => { obj.visible = state.labels; });
      registry.furniture.forEach(obj => { obj.visible = state.furniture; });
      registry.compass.forEach(obj => { obj.visible = state.compass; });
      registry.museumPhoto.forEach(obj => { obj.visible = state.museumPhoto; });
      registry.museumAudio.forEach(obj => { obj.visible = state.museumAudio; });
      registry.slabs.forEach(obj => { obj.visible = state.slabs; });
      registry.doors.forEach(obj => { obj.visible = state.doors; });
      registry.npcs.forEach(obj => { obj.visible = state.npc; });
      floorGroups.forEach((group, i) => {
        group.visible = state.floor === 'all' || Number(state.floor) === FLOORS[i].id;
      });
      document.querySelectorAll('#floorButtons button[data-floor]').forEach(button => {
        button.classList.toggle('active', button.dataset.floor === state.floor);
      });
      controls.target.copy(savedView.target);
      camera.position.copy(savedView.position);
      camera.quaternion.copy(savedView.quaternion);
      camera.rotation.order = savedView.rotationOrder;
      controls.enabled = savedView.controlsEnabled;
      controls.update();
      savedView = null;
    }
  }

  function switchFloor(index) {
    if (!active || index === floorIdx) return;
    spawnAtFloor(index);
    refreshHud(true);
  }

  function isInsideSlab(worldPosition) {
    const local = floorGroups[floorIdx].worldToLocal(worldPosition.clone());
    return (FLOORS[floorIdx].slabs || []).some(s =>
      local.x >= s.x0 + 0.3 && local.x <= s.x1 - 0.3 &&
      local.z >= s.z0 + 0.3 && local.z <= s.z1 - 0.3
    );
  }

  function isBlocked(from, to) {
    if (!isInsideSlab(to)) return true;
    const delta = new THREE.Vector3(to.x - from.x, 0, to.z - from.z);
    const distance = delta.length();
    if (distance < 1e-5) return false;
    delta.normalize();
    const obstacles = [
      ...(registry.walls || []).filter(o => o.userData?.floorIdx === floorIdx),
      ...(registry.doors || []).filter(o => o.userData?.floorIdx === floorIdx),
      ...(registry.furniture || []).filter(o => o.userData?.floorIdx === floorIdx),
    ];
    for (const npc of ctx.npcs || []) {
      if (npc.floorIndex !== floorIdx) continue;
      npc.group.getWorldPosition(npcWorldScratch);
      const currentDistance = Math.hypot(from.x - npcWorldScratch.x, from.z - npcWorldScratch.z);
      const nextDistance = Math.hypot(to.x - npcWorldScratch.x, to.z - npcWorldScratch.z);
      if (nextDistance < 0.82 && nextDistance < currentDistance) return true;
    }
    const sideX = -delta.z, sideZ = delta.x;
    for (const lateral of [-PLAYER_RADIUS * 0.75, 0, PLAYER_RADIUS * 0.75]) {
      for (const height of [0.25, 0.7, 1.3]) {
        const origin = new THREE.Vector3(
          from.x + sideX * lateral,
          from.y + height,
          from.z + sideZ * lateral,
        );
        raycaster.set(origin, delta);
        raycaster.near = 0;
        raycaster.far = distance + PLAYER_RADIUS * 0.5;
        if (raycaster.intersectObjects(obstacles, true).length) return true;
      }
    }
    return false;
  }

  function movePlayer(dt) {
    // Камера смотрит вдоль локальной оси -Z.
    const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    let ix = 0, iy = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) iy += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) iy -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1;
    ix += joy.x; iy += -joy.y; // джойстик: вверх — вперёд
    if (Math.hypot(ix, iy) < 0.06) return false;
    const move = forward.multiplyScalar(iy).add(right.multiplyScalar(ix));
    if (move.lengthSq() > 1) move.normalize();
    move.multiplyScalar((keys.has('ShiftLeft') || keys.has('ShiftRight') ? 6.2 : 4.2) * dt);

    const from = player.clone();
    const tryX = player.clone(); tryX.x += move.x;
    if (!isBlocked(from, tryX)) player.x = tryX.x;
    const afterX = player.clone();
    const tryZ = player.clone(); tryZ.z += move.z;
    if (!isBlocked(afterX, tryZ)) player.z = tryZ.z;
    syncCamera();
    return true;
  }

  function findAimedExhibit() {
    const targets = getExhibits().filter(obj => obj.visible && obj.parent?.visible);
    raycaster.setFromCamera(centerPointer, camera);
    raycaster.near = 0.1;
    raycaster.far = 3.4;
    const hit = raycaster.intersectObjects(targets, true)[0];
    if (!hit) return null;
    let obj = hit.object;
    while (obj && !obj.userData?.kind) obj = obj.parent;
    return obj?.userData?.kind === 'photo' || obj?.userData?.kind === 'audio' ? obj : null;
  }

  function openExhibit(obj) {
    const data = obj.userData;
    const isPhoto = data.kind === 'photo';
    const label = isPhoto ? `Фото-стенд №${data.number}` : `Аудио-стойка ${data.number}`;
    const spots = isPhoto ? ctx.PHOTO_SPOTS : ctx.AUDIO_SPOTS;
    const spot = spots[data.index] || {};
    // ручные данные из редактора важнее данных музея; фото подставляется автоматически
    const item = isPhoto ? resolveExhibit(data.index, spot) : resolveAudioExhibit(data.index, spot);

    $('gameExhibitFloor').textContent = `Этаж ${data.floor + 1}`;
    $('gameExhibitTitle').textContent = item.title || label;
    $('gameExhibitText').textContent = item.caption || (
      isPhoto
        ? 'Для этого экспоната пока не добавлены фотография и описание.'
        : 'Для этой аудио-стойки пока не добавлено описание.'
    );

    const image = $('gameExhibitImage');
    image.replaceChildren();
    if (isPhoto && item.image) {
      const img = document.createElement('img');
      img.src = item.image;
      img.alt = item.title || label;
      image.appendChild(img);
      image.classList.add('has-image');
    } else {
      image.textContent = isPhoto
        ? 'Фотография этого экспоната пока не добавлена — читайте описание.'
        : 'Аудио-стойка: текстовое описание экспоната.';
      image.classList.remove('has-image');
    }

    // полный текст — по кнопке
    const moreBtn = $('gameExhibitMore');
    const fullEl = $('gameExhibitFull');
    fullEl.textContent = item.full || '';
    fullEl.classList.remove('on');
    moreBtn.style.display = item.full ? '' : 'none';
    moreBtn.textContent = 'Полный текст';
    moreBtn.onclick = () => {
      const opened = fullEl.classList.toggle('on');
      moreBtn.textContent = opened ? 'Свернуть' : 'Полный текст';
    };

    // аудио не воспроизводим: стойки пока описаниями, плеер скрыт
    const audio = $('gameExhibitAudio');
    const audioNote = $('gameExhibitAudioNote');
    audio.pause();
    audio.removeAttribute('src');
    audio.style.display = 'none';
    audioNote.textContent = '';

    visited.add(keyFor(obj));
    saveVisited();
    exhibitOpen = true;
    modal.classList.add('on');
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    refreshHud(true);
  }

  function getGuideDirection(targetPosition) {
    const dx = targetPosition.x - player.x;
    const dz = targetPosition.z - player.z;
    const distance = Math.hypot(dx, dz);
    const forwardX = -Math.sin(yaw), forwardZ = -Math.cos(yaw);
    const forward = dx * forwardX + dz * forwardZ;
    const side = dx * Math.cos(yaw) - dz * Math.sin(yaw);
    const angle = Math.atan2(side, forward);
    const arrows = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];
    const index = Math.round(((angle / (Math.PI * 2)) * 8 + 8) % 8);
    return { distance, arrow: arrows[index] };
  }

  function refreshHud(force = false) {
    if (!active) return;
    const exhibits = getExhibits();
    const count = exhibits.filter(obj => visited.has(keyFor(obj))).length;
    modeLabel.textContent = MODE_NAMES[mode];
    viewLabel.textContent = `${viewMode === 'first' ? 'От первого лица' : 'От третьего лица'} · ${CHARACTER_NAMES[characterKey] || characterKey}`;
    progressEl.textContent = `${count} / ${exhibits.length} осмотрено`;

    const currentFloorItems = exhibits.filter(obj => (obj.userData.floor ?? 0) === floorIdx);
    const currentFloorVisited = currentFloorItems.filter(obj => visited.has(keyFor(obj))).length;
    let guideText = mode === 'tasks'
      ? `Задание: осмотрите все экспонаты · этаж ${floorIdx + 1}: ${currentFloorVisited}/${currentFloorItems.length}`
      : '';
    const next = mode === 'tour' ? getNextStop() : null;
    marker.visible = false;
    if (next) {
      const position = next.getWorldPosition(new THREE.Vector3());
      const guide = getGuideDirection(position);
      const kind = next.userData.kind === 'photo' ? 'Фото-стенд' : 'Аудио-стойка';
      const number = next.userData.number;
      if (next.userData.floor !== floorIdx) {
        guideText = `Далее: этаж ${next.userData.floor + 1} · ${kind} ${number} — нажмите ${next.userData.floor + 1}`;
      } else {
        guideText = `Далее: ${kind} ${number} · ${guide.arrow} ${guide.distance.toFixed(1)} м`;
        marker.position.set(position.x, position.y + 2.0, position.z);
        marker.visible = true;
      }
    } else if (mode === 'tour') {
      guideText = 'Экскурсия завершена — вы осмотрели все экспонаты.';
    } else if (mode === 'tasks' && count === exhibits.length) {
      guideText = 'Задание выполнено — все экспонаты осмотрены!';
    }
    guideEl.textContent = guideText;
    drawMaps();

    promptTarget = findAimedExhibit();
    if (promptTarget && inputActive() && !exhibitOpen) {
      const d = promptTarget.userData;
      promptEl.textContent = `E — осмотреть ${d.kind === 'photo' ? 'фото-стенд ' + d.number : 'аудио-стойку ' + d.number}`;
      promptEl.classList.add('visible');
    } else {
      promptEl.textContent = '';
      promptEl.classList.remove('visible');
    }
    lastHudUpdate = performance.now();
  }

  // ---- настройки игры: персонаж и инверсия мыши (запоминаются) ----
  const characterSelect = $('gameCharacter');
  const invertXInput = $('gameInvertX');
  const invertYInput = $('gameInvertY');

  function saveGameSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({
        character: characterKey, invertX, invertY,
      }));
    } catch {}
  }

  function loadGameSettings() {
    try {
      const data = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
      if (data.character && CHARACTER_NAMES[data.character]) characterKey = data.character;
      if (typeof data.invertX === 'boolean') invertX = data.invertX;
      if (typeof data.invertY === 'boolean') invertY = data.invertY;
    } catch {}
    if (characterSelect) characterSelect.value = characterKey;
    if (invertXInput) invertXInput.checked = invertX;
    if (invertYInput) invertYInput.checked = invertY;
  }
  loadGameSettings();

  characterSelect?.addEventListener('change', () => {
    characterKey = characterSelect.value || 'male_student';
    saveGameSettings();
    ensurePlayerAvatar();
    message.textContent = `Выбран персонаж: ${CHARACTER_NAMES[characterKey] || characterKey}.`;
  });
  invertXInput?.addEventListener('change', () => { invertX = invertXInput.checked; saveGameSettings(); });
  invertYInput?.addEventListener('change', () => { invertY = invertYInput.checked; saveGameSettings(); });

  $('gameStart').addEventListener('click', enterGame);
  $('gameContinue').addEventListener('click', () => {
    exhibitOpen = false;
    modal.classList.remove('on');
    hideMenu();
    requestLock();
  });
  $('gameExit').addEventListener('click', exitGame);
  $('gameResume').addEventListener('click', () => {
    exhibitOpen = false;
    modal.classList.remove('on');
    requestLock();
  });
  $('gameExhibitClose').addEventListener('click', () => {
    exhibitOpen = false;
    modal.classList.remove('on');
    showMenu(true);
  });
  $('gameCloseToMenu').addEventListener('click', () => {
    exhibitOpen = false;
    modal.classList.remove('on');
    showMenu(true);
  });
  $('gameNavContinue').addEventListener('click', () => closeNavigation(true));
  $('gameNavPause').addEventListener('click', () => closeNavigation(false));
  $('gameNavExit').addEventListener('click', exitGame);
  nav.querySelectorAll('button[data-teleport]').forEach(button => {
    button.addEventListener('click', () => switchFloor(Number(button.dataset.teleport)));
  });
  $('btnWalk').addEventListener('click', () => {
    if (active) return;
    if (state.constructorMode || document.getElementById('ed2d')?.classList.contains('on')) {
      message.textContent = 'Сначала выключите редактор.';
      document.body.classList.add('game-mode');
      showMenu(false);
      return;
    }
    savedView = {
      position: camera.position.clone(),
      quaternion: camera.quaternion.clone(),
      rotationOrder: camera.rotation.order,
      target: controls.target.clone(),
      controlsEnabled: controls.enabled,
      floor: state.floor,
      explode: state.explode,
      visibility: {
        labels: state.labels,
        furniture: state.furniture,
        compass: state.compass,
        museumPhoto: state.museumPhoto,
        museumAudio: state.museumAudio,
        slabs: state.slabs,
        doors: state.doors,
        npc: state.npc,
      },
    };
    controls.enabled = false;
    document.body.classList.add('game-mode');
    showMenu(false);
  });

  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === canvas;
    if (!active) return;
    controls.enabled = false;
    if (locked) {
      navOpen = false;
      nav.classList.remove('on');
      hideMenu();
      modal.classList.remove('on');
      exhibitOpen = false;
      hud.classList.add('on');
    } else if (exhibitOpen) {
      modal.classList.add('on');
      hud.classList.add('on');
    } else if (navOpen) {
      nav.classList.add('on');
      menu.classList.remove('on');
      hud.classList.add('on');
    } else {
      hud.classList.add('on');
      showMenu(true);
    }
  });

  document.addEventListener('mousemove', event => {
    if (!active || document.pointerLockElement !== canvas) return;
    const dx = event.movementX * (invertX ? -1 : 1);
    const dy = event.movementY * (invertY ? -1 : 1);
    yaw -= dx * 0.0022;
    pitch = THREE.MathUtils.clamp(pitch - dy * 0.0022, -1.35, 1.35);
    syncCamera();
  });

  window.addEventListener('keydown', event => {
    if (!active) {
      if (event.key === 'Escape' && savedView) exitGame();
      return;
    }
    if (!inputActive()) {
      if ((event.code === 'KeyM' || event.code === 'Tab') && navOpen) {
        event.preventDefault();
        closeNavigation(true);
      } else if (event.key === 'Escape') {
        if (navOpen) {
          closeNavigation(true);
          return;
        }
        if (exhibitOpen) {
          exhibitOpen = false;
          modal.classList.remove('on');
          showMenu(true);
        } else exitGame();
      }
      return;
    }
    if (event.code === 'KeyM' || event.code === 'Tab') {
      event.preventDefault();
      openNavigation();
    } else if (event.code === 'KeyV') {
      viewMode = viewMode === 'first' ? 'third' : 'first';
      pitch = 0;
      syncCamera();
      refreshHud(true);
    } else if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'].includes(event.code)) {
      keys.add(event.code);
      event.preventDefault();
    } else if (event.code === 'KeyE') {
      const target = findAimedExhibit();
      if (target) { event.preventDefault(); openExhibit(target); }
    } else if (/^Digit[123]$/.test(event.code)) {
      switchFloor(Number(event.code.slice(-1)) - 1);
    }
  });
  window.addEventListener('keyup', event => keys.delete(event.code));
  window.addEventListener('blur', () => keys.clear());

  // ---------------------------------------------------------------- сенсорное управление
  function buildTouchUI() {
    const wrap = document.createElement('div');
    wrap.className = 'game-touch';
    wrap.innerHTML = `
      <div class="touch-joy" id="touchJoy"><div class="touch-thumb" id="touchThumb"></div></div>
      <div class="touch-btns">
        <div class="touch-floors">
          <button data-touch-floor="0">1 этаж</button>
          <button data-touch-floor="1">2 этаж</button>
          <button data-touch-floor="2">3 этаж</button>
        </div>
        <button id="touchE">E · Осмотреть</button>
        <button id="touchMap">Карта</button>
        <button id="touchView">V · Вид</button>
        <button id="touchMenu">Меню</button>
      </div>`;
    hud.appendChild(wrap);

    const joyEl = wrap.querySelector('#touchJoy');
    const thumb = wrap.querySelector('#touchThumb');
    const setJoy = (e) => {
      const r = joyEl.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      const max = r.width / 2;
      const len = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, max / len);
      thumb.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
      joy.x = THREE.MathUtils.clamp(dx / max, -1, 1);
      joy.y = THREE.MathUtils.clamp(dy / max, -1, 1);
    };
    const endJoy = (e) => {
      if (e.pointerId !== joy.id) return;
      joy.id = null; joy.x = 0; joy.y = 0;
      thumb.style.transform = 'translate(0, 0)';
    };
    joyEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      joy.id = e.pointerId;
      try { joyEl.setPointerCapture(e.pointerId); } catch { /* синтетические события */ }
      setJoy(e);
    });
    joyEl.addEventListener('pointermove', (e) => { if (e.pointerId === joy.id) setJoy(e); });
    joyEl.addEventListener('pointerup', endJoy);
    joyEl.addEventListener('pointercancel', endJoy);

    // обзор пальцем по сцене; короткое касание — осмотреть экспонат
    canvas.addEventListener('pointerdown', (e) => {
      if (!active || e.pointerType === 'mouse' || look.id !== null) return;
      look.id = e.pointerId;
      look.x = e.clientX; look.y = e.clientY; look.moved = false;
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!active || e.pointerId !== look.id) return;
      const dx = e.clientX - look.x, dy = e.clientY - look.y;
      look.x = e.clientX; look.y = e.clientY;
      if (Math.abs(dx) + Math.abs(dy) > 3) look.moved = true;
      yaw -= dx * 0.005 * (invertX ? -1 : 1);
      pitch = THREE.MathUtils.clamp(pitch - dy * 0.005 * (invertY ? -1 : 1), -1.35, 1.35);
      syncCamera();
    });
    const endLook = (e) => {
      if (e.pointerId !== look.id) return;
      const tap = !look.moved;
      look.id = null;
      if (tap && active && inputActive() && !exhibitOpen && !navOpen && !menu.classList.contains('on')) {
        const target = findAimedExhibit();
        if (target) openExhibit(target);
      }
    };
    canvas.addEventListener('pointerup', endLook);
    canvas.addEventListener('pointercancel', endLook);

    wrap.querySelector('#touchE').addEventListener('click', () => {
      const target = findAimedExhibit();
      if (target) openExhibit(target);
    });
    wrap.querySelector('#touchMap').addEventListener('click', () => openNavigation());
    wrap.querySelector('#touchView').addEventListener('click', () => {
      viewMode = viewMode === 'first' ? 'third' : 'first';
      pitch = 0;
      syncCamera();
      refreshHud(true);
    });
    wrap.querySelector('#touchMenu').addEventListener('click', () => {
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      showMenu(true);
    });
    wrap.querySelectorAll('[data-touch-floor]').forEach((button) => {
      button.addEventListener('click', () => switchFloor(Number(button.dataset.touchFloor)));
    });
  }

  if (isTouch) buildTouchUI();

  function update(dt) {
    if (!active) return;
    ensurePlayerAvatar();
    if (inputActive()) {
      const moving = movePlayer(dt);
      playerVisual.visible = viewMode === 'third';
      if (playerMixer) {
        if (playerWalkAction) playerWalkAction.timeScale = moving ? 1 : 0;
        playerMixer.update(dt);
      } else if (viewMode === 'third' && moving) {
        playerVisual.position.y += Math.sin(performance.now() * 0.02) * 0.025;
      }
      if (performance.now() - lastHudUpdate > 120) refreshHud();
    }
  }

  return {
    update,
    get isActive() { return active; },
    get position() { return player; },
    exit: exitGame,
  };
}

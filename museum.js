import * as THREE from 'three';
import { resolveExhibit } from './exhibits.js';

// Экспонаты школьного музея:
//  - фото-стенды на стенах (рамка + номер + фото + строка подписи с заголовком);
//  - аудио-стенды в коридорах (стойка + номер + динамик).
// Каждое место пронумеровано (фото — «1, 2, 3…», аудио — «A1, A2…»);
// содержимое (фото, заголовки) берётся из exhibits.js по номеру стенда.

// ---------- материалы ----------
const matCache = new Map();
function mat(hex, rough = 0.85) {
  const k = hex + '_' + rough;
  if (!matCache.has(k)) matCache.set(k, new THREE.MeshStandardMaterial({ color: hex, roughness: rough }));
  return matCache.get(k);
}
const frameMat = mat(0x5a4632, 0.7);
const photoMat = mat(0xd7dde2, 0.9);
const captionMat = mat(0xeef1f4, 0.9);
const kioskMat = mat(0x37506b, 0.8);
const screenMat = mat(0x1b2a38, 0.5);
const speakerMat = mat(0x9fb2c2, 0.6);

// ---------- табличка с номером ----------
const badgeCache = new Map();
function badgeTexture(text) {
  if (badgeCache.has(text)) return badgeCache.get(text);
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 128;
  const c = cv.getContext('2d');
  c.fillStyle = '#203446'; c.fillRect(0, 0, 256, 128);
  c.strokeStyle = '#e8f0f6'; c.lineWidth = 8; c.strokeRect(6, 6, 244, 116);
  c.fillStyle = '#e8f0f6'; c.font = 'bold 84px Arial';
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(text, 128, 70);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  badgeCache.set(text, tex);
  return tex;
}
function badge(text, w = 0.34, h = 0.17) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: badgeTexture(text), transparent: true })
  );
  return m;
}

// ---------- фото-стенд на стене ----------
// Текстуры фото: кэшируются, грузятся один раз и вешаются на плоскость
// передней стенкой рамки. MeshBasicMaterial (без освещения) — фото читается
// издалека и в тени коридора.
const texLoader = new THREE.TextureLoader();
const photoTexCache = new Map();
function photoTexture(url) {
  if (photoTexCache.has(url)) return photoTexCache.get(url);
  const tex = texLoader.load(url, undefined, undefined, () => photoTexCache.delete(url));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  photoTexCache.set(url, tex);
  return tex;
}

// Плашка подписи с заголовком экспоната (текст в 1–2 строки, шрифт подгоняется).
const titleCache = new Map();
function titleTexture(text) {
  if (titleCache.has(text)) return titleCache.get(text);
  const cv = document.createElement('canvas');
  cv.width = 640; cv.height = 88;
  const c = cv.getContext('2d');
  c.fillStyle = '#eef1f4'; c.fillRect(0, 0, cv.width, cv.height);
  c.fillStyle = '#14202b';
  c.textAlign = 'center';
  c.textBaseline = 'middle';

  // разбиваем длинный заголовок на две строки посередине
  let lines = [text];
  if (text.length > 32) {
    const words = text.split(' ');
    let best = 0, bestDiff = Infinity;
    for (let i = 1; i < words.length; i++) {
      const left = words.slice(0, i).join(' ').length;
      const diff = Math.abs(left - (text.length - left));
      if (diff < bestDiff) { bestDiff = diff; best = i; }
    }
    if (best > 0) lines = [words.slice(0, best).join(' '), words.slice(best).join(' ')];
  }

  let size = lines.length > 1 ? 30 : 36;
  const maxWidth = cv.width - 24;
  const fits = () => lines.every(l => c.measureText(l).width <= maxWidth);
  c.font = `bold ${size}px Arial`;
  while (!fits() && size > 14) { size -= 2; c.font = `bold ${size}px Arial`; }

  const y0 = cv.height / 2 - (lines.length - 1) * size * 0.6;
  lines.forEach((l, i) => c.fillText(l, cv.width / 2, y0 + i * size * 1.2));

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  titleCache.set(text, tex);
  return tex;
}

const PHOTO_W = 1.22, PHOTO_H = 0.86;   // окно под фото в рамке
const FRAME_W = 1.36, FRAME_H = 1.1;    // размер рамки стенда

function makePhotoStand(numberText, exhibit) {
  const g = new THREE.Group();
  // рамка
  const frame = new THREE.Mesh(new THREE.BoxGeometry(FRAME_W, FRAME_H, 0.05), frameMat);
  g.add(frame);
  // подложка под фото (с обеих сторон)
  for (const s of [1, -1]) {
    const photo = new THREE.Mesh(new THREE.BoxGeometry(PHOTO_W, PHOTO_H, 0.03), photoMat);
    photo.position.set(0, 0.09, s * 0.03);
    g.add(photo);
    const caption = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.15, 0.02), captionMat);
    caption.position.set(0, -0.46, s * 0.035);
    g.add(caption);
    const b = badge(numberText, 0.36, 0.18);
    b.position.set(-0.5 * s, 0.62, s * 0.04);
    if (s < 0) b.rotation.y = Math.PI;
    g.add(b);
  }

  // само фото + заголовок — по обеим сторонам рамки: стенд параллелен стене,
  // а если его переставят или развернут в конструкторе — картинка останется видна
  const planes = [];
  if (exhibit && exhibit.image) {
    for (const s of [1, -1]) {
      const plane = new THREE.Mesh(
        new THREE.PlaneGeometry(PHOTO_W, PHOTO_H),
        new THREE.MeshBasicMaterial({ map: photoTexture(exhibit.image) })
      );
      plane.position.set(0, 0.09, s * 0.046);
      if (s < 0) plane.rotation.y = Math.PI;
      plane.visible = false; // покажем, когда узнаем соотношение сторон
      g.add(plane);
      planes.push(plane);
    }
    texLoader.load(exhibit.image, (tex) => {
      const img = tex.image;
      if (!img || !img.width || !img.height) return;
      const a = img.width / img.height;
      let w = PHOTO_W, h = PHOTO_W / a;
      if (h > PHOTO_H) { h = PHOTO_H; w = PHOTO_H * a; }
      planes.forEach(p => {
        p.scale.set(w / PHOTO_W, h / PHOTO_H, 1);
        p.visible = true;
      });
    });
  }
  if (exhibit && exhibit.title) {
    for (const s of [1, -1]) {
      const plate = new THREE.Mesh(
        new THREE.PlaneGeometry(1.12, 0.15),
        new THREE.MeshBasicMaterial({ map: titleTexture(exhibit.title) })
      );
      plate.position.set(0, -0.46, s * 0.046);
      if (s < 0) plate.rotation.y = Math.PI;
      g.add(plate);
    }
  }
  return g;
}

// ---------- аудио-стойка в коридоре ----------
function makeAudioStand(numberText) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.15, 0.38), kioskMat);
  body.position.y = 0.575;
  g.add(body);
  const panel = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.36, 0.05), screenMat);
  panel.position.set(0, 1.16, 0.14);
  panel.rotation.x = -0.28;
  g.add(panel);
  const spk = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.03, 18), speakerMat);
  spk.rotation.x = Math.PI / 2;
  spk.position.set(0, 0.62, 0.2);
  g.add(spk);
  const b = badge(numberText, 0.34, 0.17);
  b.position.set(0, 1.16, 0.2);
  b.rotation.x = -0.28;
  g.add(b);
  return g;
}

// ---------- данные: где что размещено ----------
// rotY: 0 — стенд смотрит в +Z, Math.PI — в -Z (вглубь коридора/комнаты).
// Стенды параллельны стене, на которой висят (наклона нет).
const PHOTO_SPOTS = [
  // 1 этаж — восточный коридор (северная стена, окна в коридор)
  { floor: 0, x: 18, z: 4.8, rotY: Math.PI },
  { floor: 0, x: 24, z: 4.8, rotY: Math.PI },
  { floor: 0, x: 30, z: 4.8, rotY: Math.PI },
  { floor: 0, x: 36, z: 4.8, rotY: Math.PI },
  { floor: 0, x: 42, z: 4.8, rotY: Math.PI },
  // 1 этаж — восточный коридор (южная стена)
  { floor: 0, x: 21, z: 0.2, rotY: 0 },
  { floor: 0, x: 27, z: 0.2, rotY: 0 },
  { floor: 0, x: 39, z: 0.2, rotY: 0 },
  // 1 этаж — зал ожидания и столовая
  { floor: 0, x: -8, z: 11.5, rotY: Math.PI },
  { floor: 0, x: -4, z: 11.5, rotY: Math.PI },
  { floor: 0, x: 2, z: 11.5, rotY: Math.PI },
  { floor: 0, x: 6, z: 11.5, rotY: Math.PI },
  // 2 этаж — коридор (северная стена)
  { floor: 1, x: 18, z: 4.8, rotY: Math.PI },
  { floor: 1, x: 24, z: 4.8, rotY: Math.PI },
  { floor: 1, x: 30, z: 4.8, rotY: Math.PI },
  { floor: 1, x: 36, z: 4.8, rotY: Math.PI },
  { floor: 1, x: 42, z: 4.8, rotY: Math.PI },
  // 2 этаж — коридор (южная стена) и холл
  { floor: 1, x: 21, z: 0.2, rotY: 0 },
  { floor: 1, x: 33, z: 0.2, rotY: 0 },
  { floor: 1, x: -8, z: 6.9, rotY: 0 },
  { floor: 1, x: -4, z: 6.9, rotY: 0 },
  // 3 этаж — коридор (обе стены)
  { floor: 2, x: 5, z: 5.15, rotY: 0 },
  { floor: 2, x: 11, z: 5.15, rotY: 0 },
  { floor: 2, x: 17, z: 5.15, rotY: 0 },
  { floor: 2, x: 23, z: 5.15, rotY: 0 },
  { floor: 2, x: 8, z: 6.85, rotY: Math.PI },
  { floor: 2, x: 14, z: 6.85, rotY: Math.PI },
  { floor: 2, x: 20, z: 6.85, rotY: Math.PI },
];

const AUDIO_SPOTS = [
  { floor: 0, x: 20, z: 1.2 },
  { floor: 0, x: 30, z: 1.2 },
  { floor: 0, x: 40, z: 1.2 },
  { floor: 1, x: 25, z: 1.2 },
  { floor: 1, x: 35, z: 1.2 },
  { floor: 2, x: 8, z: 5.6 },
  { floor: 2, x: 18, z: 5.6 },
];

// ---------- построение ----------
let builtStands = []; // ранее построенные стенды, чтобы перестраивать при правках

function clearBuilt(floorGroups) {
  builtStands.forEach(o => o.parent && o.parent.remove(o));
  builtStands = [];
}

export function buildMuseum(floorGroups) {
  clearBuilt(floorGroups);
  PHOTO_SPOTS.forEach((s, i) => {
    const stand = makePhotoStand(String(i + 1), resolveExhibit(i, s));
    stand.position.set(s.x, 1.55, s.z);
    stand.rotation.y = s.rotY;
    stand.userData = { kind: 'photo', index: i, number: i + 1, floor: s.floor };
    (floorGroups[s.floor] || new THREE.Group()).add(stand);
    builtStands.push(stand);
    s._obj = stand;
  });
  AUDIO_SPOTS.forEach((s, i) => {
    const kiosk = makeAudioStand('A' + (i + 1));
    kiosk.position.set(s.x, 0, s.z);
    kiosk.rotation.y = s.rotY ?? Math.PI;
    kiosk.userData = { kind: 'audio', index: i, number: 'A' + (i + 1), floor: s.floor };
    (floorGroups[s.floor] || new THREE.Group()).add(kiosk);
    builtStands.push(kiosk);
    s._obj = kiosk;
  });
  return {
    photo: builtStands.filter(o => o.userData.kind === 'photo'),
    audio: builtStands.filter(o => o.userData.kind === 'audio'),
  };
}

// пере-нумеровать и перестроить после правок конструктора
export function rebuildMuseum(floorGroups) {
  return buildMuseum(floorGroups);
}

export const MUSEUM_INFO = {
  photoCount: () => PHOTO_SPOTS.length,
  audioCount: () => AUDIO_SPOTS.length,
};
export { PHOTO_SPOTS, AUDIO_SPOTS };

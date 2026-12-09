// Сборка однофайловой версии макета: Макет_школы.html
// Всё в один файл: код (esbuild-бандл), интерфейс, фото экспонатов и скины
// персонажей (data-URL). Тяжёлые 3D-модели персонажей (FBX, ~350 МБ) не
// встраиваются: вместо них работают запасные фигурки/спрайты.
// Запуск: node tools/build_single.mjs
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';
import os from 'os';

const require = createRequire(import.meta.url);
const esbuild = require('esbuild');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'Макет_школы.html');
const TMP = path.join(os.tmpdir(), 'maket_single_build');

const read = (p) => fs.readFileSync(p, 'utf8');
const dataUrl = (file, mime) => `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;

// ---------- 1. готовим временный проект ----------
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });

const MODULES = ['floors.js', 'furniture.js', 'museum.js', 'exhibits.js', 'npc.js', 'world.js', 'game.js', 'constructor.js', 'editor2d.js', 'app.js'];
for (const m of MODULES) fs.copyFileSync(path.join(ROOT, m), path.join(TMP, m));

// three.js как пакет, чтобы esbuild разрешил 'three' и 'three/addons/...'
const threeDir = path.join(TMP, 'node_modules', 'three');
fs.mkdirSync(threeDir, { recursive: true });
fs.copyFileSync(path.join(ROOT, 'vendor', 'three.module.js'), path.join(threeDir, 'three.module.js'));
fs.cpSync(path.join(ROOT, 'vendor', 'addons'), path.join(threeDir, 'addons'), { recursive: true });
fs.writeFileSync(path.join(threeDir, 'package.json'), JSON.stringify({
  name: 'three', type: 'module', main: 'three.module.js',
  exports: { '.': './three.module.js', './addons/*': './addons/*' },
}, null, 2));

// ---------- 2. вшиваем картинки ----------
// фото экспонатов: 'assets/exhibits/x.jpg' -> data-URL прямо в коде
let exhibitsSrc = read(path.join(TMP, 'exhibits.js'));
const exhibitsDir = path.join(ROOT, 'assets', 'exhibits');
for (const f of fs.readdirSync(exhibitsDir)) {
  if (!f.endsWith('.jpg')) continue;
  const url = dataUrl(path.join(exhibitsDir, f), 'image/jpeg');
  exhibitsSrc = exhibitsSrc.split(`'assets/exhibits/${f}'`).join(`'${url}'`);
}
fs.writeFileSync(path.join(TMP, 'exhibits.js'), exhibitsSrc);

// скины персонажей (аватары и pngtree-фигурки): карта data-URL в window.__EMBED_MEDIA
const embed = {};
for (const [dir, mime] of [['avatars', 'image/png'], ['pngtree', 'image/png']]) {
  const abs = path.join(ROOT, 'assets', dir);
  for (const f of fs.readdirSync(abs)) {
    embed[`./assets/${dir}/${f}`] = dataUrl(path.join(abs, f), mime);
  }
}

// npc.js читает картинки через карту
let npcSrc = read(path.join(TMP, 'npc.js'));
npcSrc = npcSrc
  .split(`texLoader.load('./assets/avatars/' + file)`)
  .join(`texLoader.load(window.__EMBED_MEDIA['./assets/avatars/' + file])`)
  .split(`texLoader.load('./assets/pngtree/' + file)`)
  .join(`texLoader.load(window.__EMBED_MEDIA['./assets/pngtree/' + file])`);
fs.writeFileSync(path.join(TMP, 'npc.js'), npcSrc);

// ---------- 3. бандл ----------
esbuild.buildSync({
  entryPoints: [path.join(TMP, 'app.js')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2020',
  legalComments: 'none', // иначе вложенный */ в лицензиях ломает inline-скрипт
  outfile: path.join(TMP, 'bundle.js'),
  logLevel: 'warning',
});
const bundle = read(path.join(TMP, 'bundle.js'));

// ---------- 4. собираем HTML ----------
let html = read(path.join(ROOT, 'index.html'));
html = html.replace(/<script type="importmap">[\s\S]*?<\/script>\s*/, '');
html = html.replace(/<script type="module" src="\.\/app\.js"><\/script>\s*/, '');
// подсказка «запустите bat» здесь не нужна: файл самодостаточный
html = html.replace(/<script>(?:(?!<\/script>)[\s\S])*Макет не запустился(?:(?!<\/script>)[\s\S])*<\/script>\s*/, '');
html = html.replace('</body>', () =>
  `<script>window.__EMBED_MEDIA = ${JSON.stringify(embed)};</script>\n` +
  `<script>\n${bundle}\n</script>\n</body>`);

fs.writeFileSync(OUT, html);
const mb = (fs.statSync(OUT).size / 1048576).toFixed(1);
console.log(`Готово: ${OUT} (${mb} МБ)`);

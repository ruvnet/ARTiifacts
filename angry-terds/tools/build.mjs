#!/usr/bin/env node
// Builds dist/: a small page and the files it loads.
//   index.html   markup, styles, two fonts and the loading screen with its script (web/boot.js), about 0.2 MB
//   app.js       our modules bundled with esbuild, NOT minified, so the code stays readable and editable
//   three.js     only the parts of three.js the game uses, minified by esbuild (the library is not ours to edit)
//   core.wasm    the Rust core
//   art/*.webp   the sprites the game draws; audio/*.mp3 the soundtrack and effects
// boot.js gets the list of files with their sizes, in the groups they are loaded in.
// Flags: --single   one self-contained file, build/angry-terds.html, with everything inside (to keep or open offline)
//        --greybox  use primitive stand-ins for the 3D art modules; --art 3d  the procedural 3D art; --synth  no recordings
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { build } from 'esbuild';
import { ROOT, THREE_VERSION } from './lib/config.mjs';

const has = (f) => process.argv.includes('--' + f);
const greybox = has('greybox'), single = has('single'), art3d = greybox || process.argv[process.argv.indexOf('--art') + 1] === '3d';
const at = (...p) => path.join(ROOT, ...p), kb = (n) => (n / 1024).toFixed(0) + ' KB', b64 = (file) => fs.readFileSync(file).toString('base64');
const out = single ? at('build') : at('dist');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

// ---------------------------------------------------------------- which pictures belong to which group
const META = JSON.parse(fs.readFileSync(at('web/assets/manifest.json'), 'utf8'));
const ALL = Object.keys(META), like = (...res) => ALL.filter((n) => res.some((r) => (r instanceof RegExp ? r.test(n) : r === n)));
// what throwing each kind of terd needs: its thrower, the terd, its tile in the tray
const CAST = [
  like(/^monkey_(body|part|tail|lids)/, 'poop', /^tile_poop/), like(/^llama_(body|part|tail)/, 'spit', /^tile_spit/), like(/^boar_(body|part|tail|lids)/, 'runs', /^tile_runs/),
  like(/^raccoon_(body|part|tail|lids)/, 'puke', /^tile_puke/), like(/^monkey_(body|part|tail|lids)/, 'dung', /^tile_blank/), like(/^boar_(body|part|tail|lids)/, 'pie', /^tile_blank/),
];
const START = like('title_bg', 'logo', /^btn_/, 'star', 'poop', 'puke', 'runs', 'spit', /^splat_/, 'puff', 'flame', /^cracks_/, /^shard_/);
const EVERY_WORLD = like(/^potty_[abc]/, 'rollo', 'spritz', 'crate', 'plank', 'post', 'ice', 'ice_tall', 'ice_pillar', 'stone', 'tnt', 'poop_ring');
const fresh = (names) => [...new Set(names)].filter((n) => !START.includes(n));
// What web/src/levels/needs.js asks for: a world, the cast of every terd, and what only some stages have.
const PARTS = {
  ...Object.fromEntries([0, 1, 2, 3, 4].map((w) => ['w' + w, [...like(new RegExp(`_${w}$`)).filter((n) => /^(plate|cliff|isle|strip|liquid)_/.test(n)), ...EVERY_WORLD, ...like(['cloud_a', 'cabin', /^wheel/, 'zz_nothing', 'cloud_dark'][w])]])),       // a cable car crosses the snow world's sky, a big wheel turns behind the fair, dark clouds drive over the storm
  ...Object.fromEntries(CAST.map((names, k) => ['k' + k, names])),
  gear: like('pad', /^jet_/, /^drain_/, 'buoy', 'bucket', 'chain', 'wheel_hub'),
  castle: like('king', 'gate', 'banner', 'bowl'),
};
const MAP = like('monkey_head');                                       // the level map; its world paintings come with the worlds
const sizeOf = (file) => fs.statSync(file).size;
const artRow = (n) => [`art/${n}.webp`, sizeOf(at('web/assets', n + '.webp'))];
const wasmFile = at('web/wasm/terd_core.wasm');
// The rules of the game as a fingerprint: the physics core and every file of the simulation and the stages. A game
// recorded under one set of rules can only be played back under the same, so the Daily board keeps a board per
// fingerprint (web/src/board.js, deploy/daily.js). A change to pictures, sound or screens leaves it as it is.
const MADE_HERE = '@@terdmade@@';                                  // where the script names its build: filled in once the build is known
const SIM = (() => {
  const hash = crypto.createHash('sha256');
  const files = ['web/src/sim', 'web/src/levels'].flatMap((dir) => fs.readdirSync(at(dir)).filter((f) => f.endsWith('.js')).sort().map((f) => dir + '/' + f));
  for (const file of files) { hash.update(file + '\0'); hash.update(fs.readFileSync(at(file))); hash.update('\0'); }
  hash.update(fs.readFileSync(wasmFile));
  return hash.digest('hex').slice(0, 8);
})();
const groups = { start: [['core.wasm', sizeOf(wasmFile)], ...[...START, ...MAP].map(artRow)] };
for (const [name, list] of Object.entries(PARTS)) groups[name] = fresh(list).map(artRow);
const shipped = new Set(Object.values(groups).flat().map(([p]) => p)), leftOut = ALL.filter((n) => !shipped.has(`art/${n}.webp`));

const audioDir = at('web/audio'), audioManifest = !has('synth') && fs.existsSync(path.join(audioDir, 'manifest.json')) ? JSON.parse(fs.readFileSync(path.join(audioDir, 'manifest.json'), 'utf8')) : null;
const audioFiles = audioManifest ? ['sfx', ...Object.keys(audioManifest.music)] : [];

// ---------------------------------------------------------------- scripts
const stub = at('web/src/render/stubs/greybox.js'), usedStubs = [];
const modules = (three) => ({
  name: 'terd-modules',
  setup(b) {
    b.onResolve({ filter: /^three(\/webgpu|\/tsl)?$/ }, () => three);
    const virtual = { 'terd-assets': () => `export const META = ${JSON.stringify(META)};\n`, 'terd-audio': () => `export const MANIFEST = ${JSON.stringify(audioManifest)};\n`, 'terd-sim': () => `export const SIM = ${JSON.stringify(SIM)};\n`,
      'terd-made': () => `export const MADE = ${JSON.stringify(MADE_HERE)};\n` };
    b.onResolve({ filter: /^terd-(assets|audio|sim|made)$/ }, (a) => ({ path: a.path, namespace: 'terd' }));
    b.onLoad({ filter: /.*/, namespace: 'terd' }, (a) => ({ contents: virtual[a.path](), loader: 'js' }));
    b.onResolve({ filter: /\/render\/art\.js$/ }, (a) => (art3d ? { path: path.resolve(a.resolveDir, a.path.replace(/art\.js$/, 'art3d.js')) } : null));
    b.onResolve({ filter: /\/render\/(creatures|foes|world|world-extra|vfx)\.js$/ }, (a) => {
      const abs = path.resolve(a.resolveDir, a.path);
      if (greybox || !fs.existsSync(abs)) { usedStubs.push(path.basename(abs)); return { path: stub }; }
      return null;
    });
  },
});
const bundle = async (three) => (await build({
  entryPoints: [at('web/src/main.js')], bundle: true, format: 'esm', target: 'es2022', minify: false, write: false, legalComments: 'none', plugins: [modules(three)], logLevel: 'warning', charset: 'utf8',
})).outputFiles[0].text;

let app = await bundle({ path: './three.js', external: true });
// the names our code takes from three.js: THREE.X on every namespace import, and the lists of named imports
const spaces = [...app.matchAll(/import \* as (\w+) from "\.\/three\.js"/g)].map((m) => m[1]);
const names = new Set([...app.matchAll(new RegExp(`\\b(?:${spaces.join('|')})\\.([A-Za-z_$][\\w$]*)`, 'g'))].map((m) => m[1]));
for (const m of app.matchAll(/import \{([^}]*)\} from "\.\/three\.js"/g)) for (const part of m[1].split(',')) names.add(part.trim().split(/\s+as\s+/)[0]);
names.delete('');
const vendor = (await build({
  stdin: { contents: `export { ${[...names].sort().join(', ')} } from 'three/webgpu';`, resolveDir: ROOT }, bundle: true, format: 'esm', target: 'es2022', minify: true, write: false, legalComments: 'none', logLevel: 'error', charset: 'utf8',
  banner: { js: `/* three.js ${THREE_VERSION}, MIT License, (c) 2010-2026 three.js authors, https://threejs.org. Only the parts this game uses, bundled and minified by tools/build.mjs. */` },
})).outputFiles[0].text;

// ---------------------------------------------------------------- page
const font = (family, weight, file) => `@font-face{font-family:'${family}';font-style:normal;font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${b64(at('node_modules', file))}) format('woff2')}`;
let html = fs.readFileSync(at('web/index.template.html'), 'utf8');
const put = (token, text) => { if (!html.includes(token)) throw new Error('template token missing: ' + token); html = html.replace(token, () => text); };
const safe = (js) => js.replace(/<\/script/gi, '<\\/script');
put('/*__FONTS__*/', [font('Titan One', 400, '@fontsource/titan-one/files/titan-one-latin-400-normal.woff2'), font('Baloo 2', 700, '@fontsource/baloo-2/files/baloo-2-latin-700-normal.woff2')].join('\n'));
for (const n of ['logo', 'poop', 'potty_a', 'splat_runs']) put(`/*__PIC:${n}__*/`, 'data:image/webp;base64,' + b64(at('web/assets', n + '.webp')));
const code = [['three.js', Buffer.byteLength(vendor)], ['app.js', Buffer.byteLength(app)]];
// fill.js goes first: it may change the height of the page, and is best done before anything is laid out
const fill = fs.readFileSync(at('web/fill.js'), 'utf8');
// The page and the script are two files, and a browser can end up holding one from a release and the other from
// the next. Each carries the name of the build it was made in (MADE): a hash of the script and of everything the
// page is made from. The script compares the two before it touches the page (web/src/main.js).
const made = (script) => crypto.createHash('sha256').update(script).update('\0').update(html).update('\0').update(fill).update('\0').update(fs.readFileSync(at('web/boot.js'))).digest('hex').slice(0, 12);
const named = (script) => { if (script.split(MADE_HERE).length !== 2) throw new Error('the script should name its build in exactly one place'); return script.replace(MADE_HERE, made(script)); };
const bootFor = (script) => fs.readFileSync(at('web/boot.js'), 'utf8').replace('/*__FILES__*/{ start: [] }', () => JSON.stringify(groups)).replace('/*__CODE__*/[]', () => JSON.stringify(single ? [] : code)).replace('/*__MADE__*/', made(script));

if (single) {
  const whole = await bundle({ path: at('node_modules/three/build/three.webgpu.js') });
  const inside = { 'core.wasm': b64(wasmFile) };
  for (const p of shipped) if (p.startsWith('art/')) inside[p] = b64(at('web/assets', p.slice(4)));
  for (const n of audioFiles) inside[`audio/${n}.mp3`] = b64(path.join(audioDir, n + '.mp3'));
  put('<!--__HINTS__-->\n', '');
  const boot = bootFor(whole);
  put('<!--__BOOT__-->', `<script type="application/json" id="embedded">${JSON.stringify(inside)}</script>\n<script>\n${safe(fill)}</script>\n<script>\n${safe(boot)}</script>`);
  put('<!--__SCRIPTS__-->', `<script type="module">\n${safe(named(whole))}\n</script>`);
  fs.writeFileSync(path.join(out, 'angry-terds.html'), html);
  console.log(`build/angry-terds.html ${kb(html.length)}`);
} else {
  // the scripts are asked for in the head, so they travel together with the files boot.js fetches
  put('<!--__HINTS__-->', '<link rel="modulepreload" href="./three.js">\n<link rel="modulepreload" href="./app.js">');
  const boot = bootFor(app);
  app = named(app);
  put('<!--__BOOT__-->', `<script>\n${safe(fill)}</script>\n<script>\n${safe(boot)}</script>`);
  put('<!--__SCRIPTS__-->', '<script type="module" src="./app.js" onerror="terdBoot.stuck(\'The pipes are blocked. Check your connection.\', () => location.reload())"></script>');
  fs.writeFileSync(path.join(out, 'index.html'), html);
  fs.writeFileSync(path.join(out, 'app.js'), app);
  fs.writeFileSync(path.join(out, 'three.js'), vendor);
  fs.copyFileSync(wasmFile, path.join(out, 'core.wasm'));
  fs.mkdirSync(path.join(out, 'art')); for (const p of shipped) if (p.startsWith('art/')) fs.copyFileSync(at('web/assets', p.slice(4)), path.join(out, p));
  fs.mkdirSync(path.join(out, 'audio')); for (const n of audioFiles) fs.copyFileSync(path.join(audioDir, n + '.mp3'), path.join(out, 'audio', n + '.mp3'));
  const sum = (g) => groups[g].reduce((n, [, b]) => n + b, 0);
  console.log(`dist/ index.html ${kb(html.length)}, app.js ${kb(app.length)}, three.js ${kb(vendor.length)} (${names.size} names), core.wasm ${kb(sizeOf(wasmFile))}, `
    + `${shipped.size - 1} sprites, ${audioFiles.length} recordings${art3d ? ', 3d art' : ''}\n  groups: ${Object.keys(groups).map((g) => `${g} ${kb(sum(g))}`).join(', ')}; not shipped: ${leftOut.join(' ') || 'nothing'}\n  rules ${SIM}`);
}
if (usedStubs.length) console.log(`  GREYBOX stand-ins: ${[...new Set(usedStubs)].join(', ')}`);

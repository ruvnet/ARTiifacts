// Build dist/index.html: one self-contained page holding the WebAssembly core and the same core
// translated to JavaScript, which the page uses wherever WebAssembly is blocked or switched off.
//
//   (cd reef-core && cargo build --release --target wasm32-unknown-unknown)
//   npm install && node build.js
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const p = __dirname, bin = path.join(p, 'node_modules', '.bin'), tmp = path.join(p, 'reef-core', 'target', 'js');
const wasmPath = path.join(p, 'reef-core/target/wasm32-unknown-unknown/release/reef_core.wasm');
fs.mkdirSync(tmp, { recursive: true });

// 1. Rust emits a few instructions newer than WebAssembly 1.0 (bulk memory, saturating conversions,
//    sign extension). wasm2js only speaks 1.0, so lower those first.
const features = ['--enable-bulk-memory', '--enable-bulk-memory-opt', '--enable-nontrapping-float-to-int', '--enable-sign-ext', '--enable-mutable-globals', '--enable-multivalue', '--enable-reference-types'];
execFileSync(path.join(bin, 'wasm-opt'), [wasmPath, ...features, '--llvm-memory-copy-fill-lowering', '--llvm-nontrapping-fptoint-lowering', '--signext-lowering', '-O2', '-o', path.join(tmp, 'lowered.wasm')], { stdio: ['ignore', 'ignore', 'inherit'] });

// 2. Translate to JavaScript. The output is an ES module that instantiates itself; turn it into a
//    factory the page can call only when it needs it.
execFileSync(path.join(bin, 'wasm2js'), [path.join(tmp, 'lowered.wasm'), '-O2', '--enable-mutable-globals', '-o', path.join(tmp, 'core.mjs')], { stdio: ['ignore', 'ignore', 'inherit'] });
let js = fs.readFileSync(path.join(tmp, 'core.mjs'), 'utf8');
const cut = js.indexOf('var retasmFunc = asmFunc(');
if (cut < 0 || /^\s*import\s/m.test(js)) throw new Error('wasm2js output is not the shape this build expects');
js = 'function GlyphCore() {\n' + js.slice(0, cut) + 'return asmFunc({});\n}\n';
fs.writeFileSync(path.join(tmp, 'core.factory.js'), js);

// 3. Minify. Mangling is safe here: nothing outside the factory refers to its names.
execFileSync(path.join(bin, 'terser'), [path.join(tmp, 'core.factory.js'), '--compress', 'passes=1,keep_fnames=false', '--mangle', 'reserved=[GlyphCore]', '-o', path.join(tmp, 'core.min.js')], { stdio: ['ignore', 'ignore', 'inherit'] });
const core = fs.readFileSync(path.join(tmp, 'core.min.js'), 'utf8');
if (core.includes('</script')) throw new Error('the translated core would close its own script tag');

// 3b. The two vector stores. Their loaders are ES modules; make each a plain factory the page calls
//     on demand, and ship their wasm beside the page so nobody downloads it who does not use it.
const stores = [
  { fn: 'RuvectorGlue', js: 'node_modules/@ruvector/wasm/pkg/ruvector_wasm.js', wasm: 'node_modules/@ruvector/wasm/pkg/ruvector_wasm_bg.wasm', out: 'ruvector.wasm', give: 'VectorDB, version, hnswAvailable' },
  { fn: 'RvliteGlue', js: 'node_modules/rvlite/dist/wasm/rvlite.js', wasm: 'node_modules/rvlite/dist/wasm/rvlite_bg.wasm', out: 'rvlite.wasm', give: 'RvLite, RvLiteConfig' },
];
fs.mkdirSync(path.join(p, 'dist', 'rv'), { recursive: true });
let glue = '';
for (const s of stores) {
  let g = fs.readFileSync(path.join(p, s.js), 'utf8');
  const tail = 'export { initSync, __wbg_init as default };';
  if (!g.includes(tail) || /^import\s/m.test(g)) throw new Error(s.js + ' is not the shape this build expects');
  g = g.replace(tail, 'return { initSync, load: __wbg_init, ' + s.give + ' };').replace(/import\.meta\.url/g, 'location.href').replace(/^export /gm, '');
  fs.writeFileSync(path.join(tmp, s.fn + '.js'), 'function ' + s.fn + '() {\n' + g + '\n}\n');
  execFileSync(path.join(bin, 'terser'), [path.join(tmp, s.fn + '.js'), '--compress', '--mangle', 'reserved=[' + s.fn + ']', '-o', path.join(tmp, s.fn + '.min.js')], { stdio: ['ignore', 'ignore', 'inherit'] });
  glue += fs.readFileSync(path.join(tmp, s.fn + '.min.js'), 'utf8') + '\n';
  fs.copyFileSync(path.join(p, s.wasm), path.join(p, 'dist', 'rv', s.out));
}
if (glue.includes('</script')) throw new Error('a vector store loader would close its own script tag');

// 3c. three.js, WebGPU build, for the Studio's moving 3D pictures. Two ES modules beside the page, loaded on demand.
fs.mkdirSync(path.join(p, 'dist', 'three'), { recursive: true });
for (const f of ['three.webgpu.js', 'three.core.js', 'three.tsl.js']) {
  const out = path.join(p, 'dist', 'three', f), src = path.join(p, 'node_modules', 'three', 'build', f);
  if (!fs.existsSync(out) || fs.statSync(out).mtimeMs < fs.statSync(src).mtimeMs) execFileSync(path.join(bin, 'terser'), [src, '--module', '--compress', 'passes=1', '--mangle', '-o', out], { stdio: ['ignore', 'ignore', 'inherit'] });
}

// 3d. The bloom pass from three's add-ons, with its two imports pointed at the files beside it.
{
  const src = path.join(p, 'node_modules', 'three', 'examples', 'jsm', 'tsl', 'display', 'BloomNode.js'), out = path.join(p, 'dist', 'three', 'bloom.js'), tmp = path.join(p, 'dist', 'three', '.bloom.src.js');
  const code = fs.readFileSync(src, 'utf8').replace("from 'three/webgpu'", "from './three.webgpu.js'").replace("from 'three/tsl'", "from './three.tsl.js'");
  if (/^import.*from 'three/m.test(code)) throw new Error('BloomNode.js has an import this build does not rewrite');
  fs.writeFileSync(tmp, code);
  execFileSync(path.join(bin, 'terser'), [tmp, '--module', '--compress', 'passes=1', '--mangle', '-o', out], { stdio: ['ignore', 'ignore', 'inherit'] });
  fs.unlinkSync(tmp);
}

// 4. Inline both into the page.
const wasm = fs.readFileSync(wasmPath);
const out = fs.readFileSync(path.join(p, 'template.html'), 'utf8').replace('/*__CORE__*/', () => core + '\n' + glue).replace('/*__WASM__*/', () => wasm.toString('base64'));
fs.mkdirSync(path.join(p, 'dist'), { recursive: true });
fs.writeFileSync(path.join(p, 'dist/index.html'), out);
console.log('built', out.length, 'bytes; wasm', wasm.length, 'bytes; javascript core', core.length, 'bytes');

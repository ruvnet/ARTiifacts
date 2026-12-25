// Rebuilds web/wasm/terd_core.wasm: cargo release build, wasm-opt, zero-import check.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const crate = join(root, 'crates/terd-core');
const target = process.env.CARGO_TARGET_DIR ?? join(crate, 'target');
const built = join(target, 'wasm32-unknown-unknown/release/terd_core.wasm');
const out = join(root, 'web/wasm/terd_core.wasm');
const wasmOpt = join(root, 'node_modules/.bin/wasm-opt');

execFileSync('cargo', ['build', '--release', '--target', 'wasm32-unknown-unknown'], {
  cwd: crate,
  stdio: 'inherit',
  env: { CARGO_BUILD_JOBS: '2', ...process.env },
});

mkdirSync(dirname(out), { recursive: true });
const features = ['--enable-bulk-memory', '--enable-nontrapping-float-to-int', '--enable-sign-ext',
  '--enable-mutable-globals', '--enable-multivalue', '--enable-reference-types'];
try {
  execFileSync(wasmOpt, ['-Oz', '--converge', ...features, '--strip-debug', '--strip-producers', built, '-o', out], {
    stdio: 'inherit',
  });
} catch (error) {
  console.warn(`wasm-opt failed (${error.message}); shipping the unoptimized module`);
  copyFileSync(built, out);
}

const imports = WebAssembly.Module.imports(new WebAssembly.Module(readFileSync(out)));
if (imports.length) {
  console.error('terd_core.wasm must have zero imports, found:', imports);
  process.exit(1);
}
console.log(`web/wasm/terd_core.wasm: ${statSync(built).size} -> ${statSync(out).size} bytes, 0 imports`);

// terds.ruv.io: serves the built site of this repository at ONE pinned commit.
//
// Nothing is uploaded to Cloudflare but this script. The site is the folder SITE_PATH of github.com/<REPO> at the
// commit SITE_SHA. A file is fetched from GitHub the first time it is asked for, checked against the size and SHA-256 that the
// commit's own site/files.json gives for it, and kept in KV under that hash. A file that does not match is neither
// kept nor served. files.json itself must match MANIFEST_SHA256. Only paths listed in files.json exist (and the list
// itself, at /files.json, for anyone who wants to check a release): anything else is a 404 and never reaches GitHub,
// so this is not a proxy.
//
//   release:   push, run `node tools/site.mjs`, then set SITE_SHA and MANIFEST_SHA256 (see deploy/README.md)
//   roll back: set the two values of the release before
//
// Bindings: FILES (KV namespace), REPO ("owner/name"), SITE_PATH (the site's folder in the repository, default "site"),
// SITE_SHA (40 hex), MANIFEST_SHA256 (64 hex). The Daily board under /api/ is daily.js, with bindings of its own.
import { daily } from './daily.js';

const TYPES = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', json: 'application/json; charset=utf-8', webmanifest: 'application/manifest+json; charset=utf-8',
  wasm: 'application/wasm', webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', svg: 'image/svg+xml', ico: 'image/x-icon', mp3: 'audio/mpeg', txt: 'text/plain; charset=utf-8',
};
// The page loads nothing from anywhere else, and this says so to the browser. Its own inline scripts and styles, the
// physics core (WebAssembly) and pictures and sounds it holds in memory (blob:, data:) are what it needs.
const CSP = [
  "default-src 'self'", "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "media-src 'self' data: blob:",
  "font-src 'self' data:", "connect-src 'self' data: blob:", "worker-src 'self' blob:", "manifest-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'none'", "frame-ancestors 'self'",
].join('; ');

const lists = new Map();                                                   // per isolate: MANIFEST_SHA256 -> { files, text }
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (buf) => hex(await crypto.subtle.digest('SHA-256', buf));
const plain = (text, status, more = {}) => new Response(text, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...more } });

async function fromGitHub(env, path) {
  const folder = (env.SITE_PATH || 'site').replace(/^\/+|\/+$/g, '');
  const r = await fetch(`https://raw.githubusercontent.com/${env.REPO}/${env.SITE_SHA}/${folder}/${path.split('/').map(encodeURIComponent).join('/')}`);
  if (!r.ok) throw new Error(`origin answered ${r.status} for ${path}`);
  return r.arrayBuffer();
}

/** The commit's list: { files: path -> { bytes, sha256 }, text: files.json as it is in the commit }. */
async function listOf(env) {
  let list = lists.get(env.MANIFEST_SHA256);
  if (list) return list;
  const key = 'list:' + env.MANIFEST_SHA256;
  let text = await env.FILES.get(key);
  if (!text) {
    const buf = await fromGitHub(env, 'files.json');
    if (await sha256(buf) !== env.MANIFEST_SHA256) throw new Error('files.json is not the one this release names');
    text = new TextDecoder().decode(buf);
    await env.FILES.put(key, text).catch(() => {});                       // a write that fails (a limit, a race between isolates) must not stop a list that is checked and in hand
  }
  list = { files: JSON.parse(text).files, text };
  lists.set(env.MANIFEST_SHA256, list);
  return list;
}

function headersFor(path, etag) {
  const ext = path.slice(path.lastIndexOf('.') + 1);
  const h = new Headers({
    'content-type': TYPES[ext] || 'application/octet-stream',
    etag,
    'cache-control': 'public, max-age=0, must-revalidate',               // always asked again: a 304 is cheap, a stale mix of versions is not
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'strict-transport-security': 'max-age=31536000',
  });
  if (ext === 'html') { h.set('content-security-policy', CSP); h.set('cross-origin-opener-policy', 'same-origin'); }
  return h;
}

async function serve(request, env, ctx) {
  const url = new URL(request.url);
  // plain http is sent on to https: a service worker (offline play) only runs there
  if (url.protocol === 'http:') { url.protocol = 'https:'; return new Response(null, { status: 301, headers: { location: url.href, 'cache-control': 'public, max-age=3600' } }); }
  if (url.pathname.startsWith('/api/')) return daily(request, env, ctx, url);   // the Daily board: the only thing here that is not a file
  if (request.method !== 'GET' && request.method !== 'HEAD') return plain('Method not allowed', 405, { allow: 'GET, HEAD' });
  let path;
  try { path = decodeURIComponent(url.pathname).slice(1); } catch { return plain('Not found', 404); }
  if (path === '' || path.endsWith('/')) path += 'index.html';
  const { files, text } = await listOf(env), isList = path === 'files.json';
  if (!isList && !Object.hasOwn(files, path)) return plain('Not found', 404);
  const { bytes, sha256: want } = isList ? { bytes: 0, sha256: env.MANIFEST_SHA256 } : files[path];
  const etag = `"${want.slice(0, 32)}"`, headers = headersFor(path, etag);
  headers.set('x-terds-release', env.SITE_SHA.slice(0, 12));
  const seen = request.headers.get('if-none-match');
  if (seen && seen.split(',').some((t) => t.trim().replace(/^W\//, '') === etag)) return new Response(null, { status: 304, headers });
  if (request.method === 'HEAD') return new Response(null, { headers });
  if (isList) return new Response(text, { headers });
  const key = 'file:' + want;
  let body = await env.FILES.get(key, { type: 'arrayBuffer', cacheTtl: 86400 });
  if (!body) {
    body = await fromGitHub(env, path);
    if (body.byteLength !== bytes || await sha256(body) !== want) throw new Error(`the origin's ${path} is not the file this release lists`);
    ctx.waitUntil(env.FILES.put(key, body).catch(() => {}));              // not kept this time: asked for again from the origin next time
  }
  return new Response(body, { headers });
}

export default {
  async fetch(request, env, ctx) {
    try { return await serve(request, env, ctx); } catch (e) {
      console.error(e && e.message ? e.message : String(e));
      return plain('The pipes are blocked. Try again in a moment.', 502, { 'retry-after': '20' });
    }
  },
};

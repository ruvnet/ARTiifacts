// The first script of the page. It runs before anything else has arrived: it starts every download at once, counts the
// bytes, and drives the loading screen. The game (app.js) asks it for files through `terdBoot`.
// Plain script, inlined into index.html by tools/build.mjs, which also fills in FILES: group name -> [path, bytes] rows.
(() => {
  const FILES = /*__FILES__*/{ start: [] };
  const CODE = /*__CODE__*/[];                       // [path, bytes] of the scripts: not fetched here, but counted
  const $ = (id) => document.getElementById(id);
  const box = $('loader'), TRIES = 3;
  const jobs = new Map(), got = new Map(), urls = new Map(), groups = new Map(), size = new Map();
  for (const rows of Object.values(FILES)) for (const [path, bytes] of rows) size.set(path, bytes);
  // pictures of the loading screen itself are in the page already: nobody downloads them twice
  for (const img of box.querySelectorAll('img[data-path]')) urls.set(img.dataset.path, img.src);
  // a page built with --single carries everything inside it
  const embedded = $('embedded') ? JSON.parse($('embedded').textContent) : null;
  const TYPE = { webp: 'image/webp', mp3: 'audio/mpeg', wasm: 'application/wasm' };
  const typeOf = (path) => TYPE[path.split('.').pop()] || '';

  function fromPage(path) {
    const text = atob(embedded[path]), out = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
    return new Blob([out], { type: typeOf(path) });
  }
  // A response whose bytes are counted as they stream past.
  function counted(path, response) {
    if (!response.body || typeof TransformStream !== 'function') return response;
    let n = 0;
    const tap = new TransformStream({ transform(chunk, out) { n += chunk.length; got.set(path, n); out.enqueue(chunk); progress(); } });
    return new Response(response.body.pipeThrough(tap), { headers: { 'content-type': typeOf(path) } });
  }
  async function request(path, low) {
    for (let attempt = 1; ; attempt++) {
      try {
        const r = await fetch(path, low ? { priority: 'low' } : undefined);
        if (!r.ok) throw new Error(`${path}: ${r.status}`);
        return counted(path, r);
      } catch (e) {
        if (attempt >= TRIES) throw e;
        got.set(path, 0);
        await new Promise((done) => setTimeout(done, 400 * attempt * attempt));
      }
    }
  }
  /** One file as a Blob. Asked for twice, downloaded once; a failed download may be asked for again. */
  function file(path, low = false) {
    let job = jobs.get(path);
    if (!job) {
      job = (embedded ? Promise.resolve(fromPage(path)) : request(path, low).then((r) => r.blob()))
        .then((blob) => { got.set(path, size.get(path) || blob.size); progress(); return blob; });
      job.catch(() => jobs.delete(path));
      jobs.set(path, job);
    }
    return job;
  }
  /** Every picture of a group, ready to be used through url(). */
  function load(group, low = false) {
    if (!groups.has(group)) {
      const work = Promise.all((FILES[group] || []).filter(([path]) => path.endsWith('.webp') && !urls.has(path)).map(([path]) =>
        file(path, low).then((blob) => { if (!urls.has(path)) urls.set(path, URL.createObjectURL(blob)); })));
      work.catch(() => groups.delete(group));
      groups.set(group, work);
    }
    return groups.get(group);
  }

  // ------------------------------------------------------------------------------------------- the loading screen
  const JOKES = ['Feeding the monkey beans', 'Rolling the terds', 'Polishing the thrones', 'Bribing the llama', 'Filling the lagoon', 'Waking the Toilet King'];
  let tracked = null, extra = 0, best = 0, joke = 0, timer = 0, creep = 0, leaving = 0, state = 'boot';
  const share = 0.88;                                // of the bar goes to downloads, the rest to getting ready

  function progress() {
    if (!tracked) return;
    let have = 0, all = 0;
    for (const [path, bytes] of tracked) { all += bytes; have += Math.min(bytes, urls.has(path) ? bytes : got.get(path) || 0); }
    paint((all ? have / all : 1) * share + Math.min(1, extra) * (1 - share));
  }
  function paint(p) {
    if (p <= best && p !== 0) return;                // the bar never runs backwards
    best = p;
    box.style.setProperty('--p', p.toFixed(4));
    box.classList.toggle('near', p > 0.62);
    $('ld-pct').textContent = Math.floor(p * 100) + '%';
    $('ld-bar').setAttribute('aria-valuenow', Math.floor(p * 100));
  }
  function talk() { $('ld-what').textContent = JOKES[joke++ % JOKES.length]; }
  function begin(rows) {
    clearTimeout(leaving);                           // PLAY may be pressed while the start screen is still clearing
    tracked = rows; extra = 0; best = 0; box.classList.remove('bye', 'near', 'stuck'); box.hidden = false; paint(0);
    clearInterval(timer); talk(); timer = setInterval(talk, 1500); progress();
  }
  // Nobody tells how far a script has come, only that it has arrived. Until then it is taken to come in steadily:
  // half of it in the first two and a half seconds, and never quite all of it.
  function guess(since) {
    const t = (performance.now() - since) / 1000;
    for (const [path, bytes] of CODE) if (got.get(path) !== Infinity) got.set(path, bytes * 0.92 * (1 - Math.exp(-t / 3.6)));
    progress();
  }

  globalThis.terdBoot = {
    /** The build this page was made in. The script names its own, and the two must be the same (see main.js). */
    made: '/*__MADE__*/',
    files: FILES, file, load,
    /** Address of a picture: the copy in memory if it is here, otherwise its place next to the page. */
    url: (path) => urls.get(path) || path,
    names: (group) => (FILES[group] || []).map(([path]) => path).filter((path) => path.startsWith('art/')).map((path) => path.slice(4, -5)),
    /** The physics core as a Response (so it compiles while it downloads), or as bytes. */
    core: async () => {
      if (embedded) return (await file('core.wasm')).arrayBuffer();
      coreJob ??= request('core.wasm');
      try { return await coreJob; } catch (e) { coreJob = null; throw e; }
    },
    /** A script has started to run, so it has arrived. */
    here(path) { clearInterval(creep); got.set(path, Infinity); progress(); },
    /** Getting ready, 0 to 1, after the downloads. */
    ready(part) { extra = Math.max(extra, part); progress(); },
    /** The loading window over the game while a stage's pictures arrive. */
    open(title, tip, names) {
      state = 'over'; box.classList.add('over');
      $('ld-title').textContent = title; $('ld-tip').textContent = tip;
      begin([...new Map(names.flatMap((group) => FILES[group] || [])).entries()].filter(([path]) => path.endsWith('.webp')));
    },
    /** The terd dives into the toilet and the screen clears. */
    close() {
      if (box.hidden || box.classList.contains('bye')) return;
      clearInterval(timer); tracked = null; best = 0; paint(1); box.classList.add('bye');
      const calm = matchMedia('(prefers-reduced-motion: reduce)').matches || globalThis.__TERD_TEST__;
      leaving = setTimeout(() => { box.hidden = true; box.classList.remove('bye', 'over'); state = 'idle'; }, calm ? 0 : state === 'boot' ? 620 : 380);
    },
    get busy() { return !box.hidden; },
    /** Something did not arrive. */
    stuck(text, again) {
      clearInterval(timer); box.classList.add('stuck'); $('ld-what').textContent = text; $('ld-again').onclick = () => { box.classList.remove('stuck'); again(); };
    },
  };

  begin([...CODE, ...(FILES.start || [])]);
  if (CODE.length) { const t0 = performance.now(); creep = setInterval(guess, 200, t0); }
  let coreJob = embedded ? null : request('core.wasm');
  if (coreJob) coreJob.catch(() => {});
  load('start').catch(() => {});
})();

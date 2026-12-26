// DOM interface: title, level map, HUD with the terd tray, pause and result sheets. Reads state, dispatches intents
// (the `on` callbacks), never touches the simulation. Timed sequences advance in update(dt) so tests can step them.
import { fitScale, mapPath, titleLayout } from '../rules.js';
import { URLS } from '../assets.js';

const $ = (id) => document.getElementById(id);
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const ABILITY_LABEL = { boost: 'Fart Boost', split3: 'Triple Spit', spray: 'Spray', acid: 'Acid Splash', slam: 'Slam', bomb: 'Stink Bomb' };
export const TERD_SHORT = ['Poop', 'Spit', 'Runs', 'Puke', 'Dung', 'Pie'];
const TILE = ['poop', 'spit', 'runs', 'puke'];   // the four terds of the reference tray have painted tiles of their own
const TILE_PIC = { 4: 'dung', 5: 'pie' };          // the two extra terds get a blank tile, their sprite and a label
const TRAY_ORDER = [0, 2, 3, 1, 4, 5];           // Poop, Runs, Puke, Spit, then the late-game extras
const ICON = (name) => `<svg class="ico"><use href="#i-${name}"/></svg>`;
// a star is a plain picture of the gold star (see .star in the page's styles)
const STAR = (on) => `<img class="star${on ? ' on' : ''}" alt="" src="${URLS.star}">`;
const STARS = (n) => [0, 1, 2].map((s) => STAR(n > s)).join('');
const MODE_NAME = ['Original', 'Remix', 'Twist'];
const BTN = (inner) => `<span class="shadow"></span><span class="side"></span><span class="face">${inner}</span>`;
// Node positions on a world map come from rules.mapPath: a path winding up on tall screens, running left to
// right on short wide ones. Both are written as CSS variables; a media query picks one.
const at = (p, l) => `--px:${p[0].toFixed(1)}%;--py:${p[1].toFixed(1)}%;--lx:${l[0].toFixed(1)}%;--ly:${l[1].toFixed(1)}%`;
const between = (a, b, t, sign) => { const bow = Math.sin(t * Math.PI) * 5 * sign; return [a[0] + (b[0] - a[0]) * t + bow, a[1] + (b[1] - a[1]) * t]; };
const betweenWide = (a, b, t, sign) => { const bow = Math.sin(t * Math.PI) * 7 * sign; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + bow]; };

export function createUI(on) {
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const el = {
    title: $('title'), levels: $('levels'), hud: $('hud'), pause: $('pause'), result: $('result'), worlds: $('worlds'),
    play: $('btn-play'), levelsBtn: $('btn-levels'), trophyBtn: $('btn-trophy'), badge: $('tech-badge'), bootNote: $('boot-note'),
    settings: $('settings'), trophies: $('trophies'), trophyList: $('trophy-list'), trophyTotal: $('trophy-total'),
    score: $('score'), best: $('best'), foes: $('foes'), tray: $('tray'), hint: $('hint'), liveStars: $('live-stars'),
    tapcue: $('tapcue'), tapWhat: $('tapcue-what'), finger: $('finger'), pops: $('pops'), lvlNum: $('lvl-num'),
    banner: $('banner'), bannerNum: $('banner-num'), bannerName: $('banner-name'), boss: $('boss'), bossFill: $('boss-fill'),
    resultH: $('result-h'), resultSub: $('result-sub'), rating: $('rating'), finalScore: $('final-score'), finalNote: $('final-note'),
    next: $('btn-next'), nextLabel: $('btn-next-label'), nextIco: $('btn-next-ico'), retry: $('btn-retry'), flash: $('flash'), fatal: $('fatal'), fatalMsg: $('fatal-msg'), fatalDetail: $('fatal-detail'),
    worldName: $('world-name'), starText: $('star-count-text'), pager: $('pager'), mapPlay: $('btn-map-play'), mapPlayLabel: $('btn-map-play-label'),
    prevWorld: $('btn-world-prev'), nextWorld: $('btn-world-next'),
    pull: $('pull'), pullRing: $('pull-ring'), pullBack: $('pull-back'), pullLine: $('pull-line'), pullDot: $('pull-dot'), pullKnob: $('pull-knob'),
    skip: $('skip'), skipLabel: $('skip-label'), haptics: $('btn-haptics'),
    endless: $('btn-endless'), endlessNote: $('endless-note'), daily: $('btn-daily'), dailyNote: $('daily-note'), chip: $('chip'), bannerTwist: $('banner-twist'),
    editor: $('editor'), ask: $('ask'), codes: $('codes'), watch: $('btn-watch'), share: $('btn-share'), replay: $('replay-badge'), build: $('btn-build'), codesBtn: $('btn-codes'),
    askWish: $('ask-wish'), askStatus: $('ask-status'), askGo: $('ask-go'), askWishes: $('ask-wishes'), codesOut: $('codes-out'), codesIn: $('codes-in'), codesStatus: $('codes-status'), codesMine: $('codes-mine'),
    more: $('btn-more'), away: $('btn-result-levels'), moreLabel: $('btn-more-label'), mapNote: $('map-note'), tabs: [0, 1, 2].map((m) => $('tab-' + m)), pauseRetry: $('btn-pause-retry'),
    board: $('board'), boardList: $('board-list'), boardStatus: $('board-status'), boardPost: $('btn-board-post'), boardWhat: $('board-what'), boardFine: $('board-fine'), boardDoor: $('btn-trophies-board')
  };
  // The title's buttons are laid out at the size their words fit at. In a frame too small for that (a preview card,
  // a small window, a short phone held sideways) they are shown scaled down to fit the box rules.titleLayout gave
  // them, rather than squeezed into each other. Measured, not worked out: what the menu holds changes (DECREE comes
  // and goes, a note appears, pictures arrive), so it is fitted again whenever its own size or its box changes.
  const menuBox = el.title.querySelector('.menu'), menuIn = el.title.querySelector('.menu-in');
  function fitMenu() {
    const w = menuIn.offsetWidth, h = menuIn.offsetHeight;                 // its own size: a transform does not change these
    if (!w || !h) return;                                                  // the title is not on screen
    const pad = parseFloat(getComputedStyle(menuBox).paddingBottom) || 0;
    el.title.style.setProperty('--menu-k', fitScale(menuBox.clientWidth, menuBox.clientHeight - pad, w, h).toFixed(4));
  }
  if (typeof ResizeObserver === 'function') { const ro = new ResizeObserver(fitMenu); ro.observe(menuIn); ro.observe(menuBox); }

  let soundState = '', act = { main: 'next', more: null }, open = null, askLabel = 'BUILD IT';
  // the reference sprites: plain images (the gold star of every star row is one) and backgrounds
  // (called once their files are here)
  const setArt = () => {
    for (const img of document.querySelectorAll('img[data-img]')) img.src = URLS[img.dataset.img];
    for (const node of document.querySelectorAll('[data-bg]')) node.style.backgroundImage = `url(${URLS[node.dataset.bg]})`;
  };
  const click = (id, fn) => $(id).addEventListener('click', (e) => { e.preventDefault(); on.sfx('ui_tap'); fn(); });
  click('btn-play', () => on.play());
  click('btn-endless', () => on.endless());
  click('btn-daily', () => on.daily());
  click('btn-more', () => on.result(act.more));
  click('btn-build', () => on.build());
  click('btn-codes', () => on.codes());
  click('btn-watch', () => on.watch());
  click('btn-share', () => on.share());
  click('replay-badge', () => on.stopWatch());
  click('btn-decree', () => on.decree());
  click('decree-go', () => on.decreeGo());
  click('decree-close', () => on.decreeClose());
  click('btn-coach', () => on.coach());
  click('coach-ask', () => on.coachAsk());
  click('coach-stop', () => on.coachStop());
  click('ask-go', () => on.askGo(el.askWish.value));
  click('ask-close', () => on.askClose());
  click('codes-open', () => on.openCode(el.codesIn.value));
  click('codes-close', () => on.codesClose());
  click('codes-copy', async () => {
    // the clipboard may be closed to a page in a frame: then the code is selected, ready to be copied by hand
    let done = false;
    try { await navigator.clipboard.writeText(el.codesOut.value); done = true; } catch (e) { el.codesOut.focus(); el.codesOut.select(); }
    $('codes-copy-label').textContent = done ? 'COPIED' : 'SELECTED';
  });
  el.tabs.forEach((t, m) => click('tab-' + m, () => on.version(m)));
  click('btn-levels', () => on.levels());
  click('btn-trophy', () => on.trophies());
  click('btn-settings', () => api.modal('settings'));
  click('btn-settings-close', () => api.modal(null));
  click('btn-trophies-close', () => api.modal(null));
  click('btn-trophies-board', () => on.board());
  click('btn-board-post', () => on.boardPost());
  click('btn-board-close', () => on.boardClose());
  click('btn-levels-back', () => on.title());
  click('btn-pause', () => on.pause());
  click('btn-resume', () => on.resume());
  click('btn-pause-retry', () => on.retry());
  click('btn-pause-levels', () => on.levels());
  click('btn-retry', () => on.retry());
  click('btn-result-levels', () => on.levels());
  click('btn-next', () => on.result(act.main));
  click('btn-map-play', () => on.playSelected());
  click('tech-badge', () => on.switchRenderer());
  click('btn-offline', () => on.offline());
  for (const id of ['btn-sound', 'btn-pause-sound']) click(id, () => on.toggleSound());
  for (const id of ['btn-music', 'btn-pause-music']) click(id, () => on.toggleMusic());
  click('btn-haptics', () => on.toggleHaptics());
  click('btn-output', () => on.switchOutput());
  // the vibration switch only shows where the device can vibrate
  el.haptics.hidden = !(typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function');

  // ---- score popups (pooled)
  const pops = [];
  for (let i = 0; i < 12; i++) { const d = document.createElement('div'); d.className = 'pop ol'; d.hidden = true; el.pops.appendChild(d); pops.push({ d, t: 0, life: 0, x: 0, y: 0 }); }
  let popNext = 0;

  // ---- result sequence, tray and map state
  const res = { phase: 'idle', target: 0, shown: 0, stars: 0, revealed: 0, timer: 0, tick: 0 };
  let shownScore = -1, shownStars = -1, traySig = '', trayCur = -2, bannerT = 0, worldTimer = 0;
  const trayCounts = new Map();
  const line = (node, x0, y0, x1, y1) => { node.setAttribute('x1', x0); node.setAttribute('y1', y0); node.setAttribute('x2', x1); node.setAttribute('y2', y1); };
  const map = { pages: [], record: null, open: () => false, note: () => '', levels: [], selected: 0, page: 0, mode: 0 };

  function pageOf() { const w = el.worlds.clientWidth || 1; return Math.max(0, Math.min(map.pages.length - 1, Math.round(el.worlds.scrollLeft / w))); }
  function showPage(p) {
    map.page = p;
    const { world, name, levels: idxs } = map.pages[p];
    el.worldName.textContent = name;
    if (URLS['plate_' + world]) el.levels.style.backgroundImage = `url(${URLS['plate_' + world]})`;   // each page shows its world's painting
    // long names shrink until they fit the plaque
    el.worldName.style.fontSize = '';
    let size = parseFloat(getComputedStyle(el.worldName).fontSize) || 24;
    while (size > 13 && el.worldName.scrollWidth > el.worldName.clientWidth + 1) { size -= 1; el.worldName.style.fontSize = size + 'px'; }
    // the scenery behind the map follows the page, once the swipe has settled
    clearTimeout(worldTimer);
    worldTimer = setTimeout(() => on.world(world), 240);
    const earned = idxs.reduce((s, i) => s + map.record.stars[i], 0);
    el.starText.textContent = `${earned}/${idxs.length * 3}`;
    [...el.pager.children].forEach((d, i) => d.classList.toggle('on', i === p));
    el.prevWorld.disabled = p <= 0;
    el.nextWorld.disabled = p >= map.pages.length - 1;
    // the PLAY button always belongs to the page in view: pick a level on it, or say it is locked
    const openHere = idxs.filter((i) => map.open(i));
    if (openHere.length && (!idxs.includes(map.selected) || !map.open(map.selected))) {
      map.selected = openHere.find((i) => map.record.stars[i] === 0) ?? openHere[openHere.length - 1];
      on.pick(map.selected);
    }
    el.mapPlay.disabled = openHere.length === 0;
    markSelected();
    if (!openHere.length) { el.mapPlayLabel.textContent = 'LOCKED'; el.mapNote.textContent = map.mode ? 'Beat the original to open its ' + MODE_NAME[map.mode] + '.' : 'Beat the levels before it first.'; }
  }
  function gotoPage(p, smooth) {
    p = Math.max(0, Math.min(map.pages.length - 1, p));
    const left = p * el.worlds.clientWidth;
    if (el.worlds.scrollTo) el.worlds.scrollTo({ left, behavior: smooth && !reduced ? 'smooth' : 'auto' }); else el.worlds.scrollLeft = left;
    showPage(p);
  }
  el.worlds.addEventListener('scroll', () => { const p = pageOf(); if (p !== map.page) showPage(p); }, { passive: true });
  click('btn-world-prev', () => gotoPage(map.page - 1, true));
  click('btn-world-next', () => gotoPage(map.page + 1, true));
  addEventListener('keydown', (e) => {
    if (el.levels.hidden) return;
    if (e.key === 'ArrowLeft') gotoPage(map.page - 1, true); else if (e.key === 'ArrowRight') gotoPage(map.page + 1, true);
  });

  function markSelected() {
    for (const b of el.worlds.querySelectorAll('.node')) {
      const i = +b.dataset.i, sel = i === map.selected;
      b.classList.toggle('sel', sel);
      const me = b.querySelector('.me');
      if (sel && !me) { const img = document.createElement('img'); img.className = 'me'; img.alt = ''; img.src = URLS.monkey_head; b.appendChild(img); }
      else if (!sel && me) me.remove();
    }
    el.mapPlayLabel.textContent = 'PLAY ' + (map.selected + 1);
    el.mapNote.textContent = map.note(map.selected);
  }

  const api = {
    reduced,
    // What the browser's audio engine is really doing, shown in Settings.
    setSound(state, output = '') {
      if (state + output === soundState) return;
      soundState = state + output;
      $('sound-state').textContent = state === 'running' ? `Audio is running: ${output}.` : state === 'none' ? 'Audio starts with your first tap.' : `Audio is blocked by the browser (${state}). Tap again.`;
    },
    setBootNote(text) { el.bootNote.textContent = text; },
    /** The line about offline play in Settings. Empty where there is no such thing (inside Claude). */
    setOffline(words) { const b = $('btn-offline'); b.hidden = !words; b.textContent = words; },
    /** Which world is on screen: the page's own colour follows it where that colour shows (html.fill in the styles). */
    setWorld(world) { document.documentElement.dataset.world = String(world); },
    /** What the screen and the page measure, in Settings (web/fill.js). Empty where it says nothing (inside Claude). */
    setScreen(words) { const p = $('screen-info'); p.hidden = !words; p.textContent = words; },
    // Places the title painting, logo and buttons for a w x h screen (see rules.titleLayout).
    fitMenu,
    layout(w, h) {
      const t = titleLayout(w, h), st = el.title.style;
      el.title.classList.toggle('wide', t.wide); el.title.classList.toggle('tight', t.tight);
      st.setProperty('--art-left', t.artLeft + 'px'); st.setProperty('--art-w', t.artW + 'px');
      st.setProperty('--logo-left', t.logo.left + 'px'); st.setProperty('--logo-top', t.logo.top + 'px'); st.setProperty('--logo-w', t.logo.width + 'px');
      st.setProperty('--menu-left', t.menuLeft + 'px'); st.setProperty('--menu-w', t.menuW + 'px'); st.setProperty('--menu-top', t.menuTop + 'px');
      st.setProperty('--play-w', t.playW + 'px');
      fitMenu();
    },
    setArt,
    /** The painting is being drawn live behind the page: let it show through. */
    setTitleLive(on) { el.title.classList.toggle('live', on); },
    setReady(backend) {
      for (const b of [el.play, el.levelsBtn, el.trophyBtn, el.endless, el.daily, el.build, el.codesBtn]) b.disabled = false;
      el.badge.textContent = (backend === 'webgpu' ? 'WebGPU' : 'WebGL2') + ' + Rust WASM';
      el.bootNote.textContent = '';
    },
    show(screen) {
      el.title.hidden = screen !== 'title';
      el.levels.hidden = screen !== 'levels';
      el.hud.hidden = screen !== 'play';
      el.editor.hidden = screen !== 'build';
      if (screen !== 'play') el.replay.hidden = true;
    },
    modal(name) {
      for (const layer of [el.title, el.levels, el.hud, el.editor]) layer.inert = !!name;   // nothing behind an open sheet takes focus or taps
      el.ask.hidden = name !== 'ask'; $('decree').hidden = name !== 'decree';
      el.codes.hidden = name !== 'codes';
      open = name || null;
      el.pause.hidden = name !== 'pause';
      el.result.hidden = name !== 'result';
      el.settings.hidden = name !== 'settings';
      el.trophies.hidden = name !== 'trophies';
      el.board.hidden = name !== 'board';
      if (name === 'board') $('btn-board-close').focus({ preventScroll: true });
      if (name === 'settings') $('btn-settings-close').focus({ preventScroll: true });
      if (name === 'trophies') $('btn-trophies-close').focus({ preventScroll: true });
      if (name === 'pause') $('btn-resume').focus({ preventScroll: true });
    },
    setToggles(sound, music, haptics = true) {
      { const b = el.haptics; b.querySelector('.face').innerHTML = ICON(haptics ? 'buzz' : 'nobuzz'); b.setAttribute('aria-pressed', String(haptics)); b.setAttribute('aria-label', haptics ? 'Vibration on' : 'Vibration off'); }
      for (const id of ['btn-sound', 'btn-pause-sound']) { const b = $(id); b.querySelector('.face').innerHTML = ICON(sound ? 'sound' : 'mute'); b.setAttribute('aria-pressed', String(sound)); b.setAttribute('aria-label', sound ? 'Sound effects on' : 'Sound effects off'); }
      for (const id of ['btn-music', 'btn-pause-music']) { const b = $(id); b.querySelector('.face').innerHTML = ICON(music ? 'music' : 'nomusic'); b.setAttribute('aria-pressed', String(music)); b.setAttribute('aria-label', music ? 'Music on' : 'Music off'); }
    },

    // ---- level map: five levels to a page, a winding path of nodes on little islands
    // pages: [{ name, world, levels: [index] }]; record: stars and best of the version on show; open(i): can it be
    // played; note(i): the line above PLAY; twist(i): its icon, on the Twist tab
    buildMap({ pages, levels, record, open, note, twist, selected, mode }) {
      Object.assign(map, { pages, levels, record, open, note, selected, mode });
      el.worlds.textContent = ''; el.pager.textContent = '';
      el.tabs.forEach((t, m) => { t.setAttribute('aria-selected', String(m === mode)); });
      pages.forEach(({ name, world, levels: idxs }) => {
        const page = document.createElement('section');
        page.className = 'map w' + world;
        page.setAttribute('aria-label', name);
        const n = idxs.length;
        const { tall: pos, wide: posW } = mapPath(n);
        let html = '';
        pos.forEach((p, k) => { html += `<i class="isle" style="${at(p, posW[k])}"></i>`; });
        for (let k = 0; k + 1 < n; k++) {
          const lit = open(idxs[k + 1]), sign = k % 2 ? -1 : 1;
          for (let d = 1; d <= 5; d++) html += `<i class="dot${lit ? '' : ' off'}" style="${at(between(pos[k], pos[k + 1], d / 6, sign), betweenWide(posW[k], posW[k + 1], d / 6, sign))}"></i>`;
        }
        page.innerHTML = html;
        idxs.forEach((i, k) => {
          const locked = !open(i), boss = levels[i].enemies.some((e) => e.k === 3), icon = !locked && twist(i);
          const b = document.createElement('button');
          b.type = 'button'; b.id = 'node-' + i; b.dataset.i = String(i);
          b.className = `btn3d round node ${locked ? 'grey' : ['teal', 'plum', 'leaf'][mode]}` + (boss ? ' boss' : '');
          b.style.cssText = at(pos[k], posW[k]);
          b.disabled = locked;
          b.setAttribute('aria-label', locked ? `Level ${i + 1}, locked` : `Level ${i + 1}, ${levels[i].name}${mode ? ', ' + MODE_NAME[mode] : ''}, ${record.stars[i]} of 3 stars`);
          b.innerHTML = BTN(`<span>${i + 1}</span>` + (locked ? ICON('lock') : `<span class="stars">${STARS(record.stars[i])}</span>`)) + (boss ? '<svg class="crown" viewBox="0 0 48 32"><use href="#i-crown"/></svg>' : '') + (icon ? `<span class="tw">${ICON(icon)}</span>` : '');
          b.addEventListener('click', () => { on.sfx('ui_tap'); if (map.selected === i) on.playSelected(); else { map.selected = i; markSelected(); on.pick(i); } });
          page.appendChild(b);
        });
        el.worlds.appendChild(page);
        el.pager.appendChild(document.createElement('i'));
      });
      markSelected();
      gotoPage(Math.max(0, pages.findIndex((p) => p.levels.includes(selected))), false);
    },
    /** The two small buttons of the title: what is written under ENDLESS and DAILY. */
    setModes(endless, daily) { el.endlessNote.textContent = endless; el.dailyNote.textContent = daily; },
    selected() { return map.selected; },

    // ---- HUD
    setLevel(label, name, twist = null) {
      el.lvlNum.textContent = label;
      el.bannerNum.textContent = label; el.bannerName.textContent = name;
      el.bannerTwist.hidden = !twist; el.bannerTwist.textContent = twist ? twist.name : '';
      api.setChip(null, twist);
      el.banner.hidden = true; void el.banner.offsetWidth; el.banner.hidden = false; bannerT = 2.4;
    },
    /** The badge under the pause button: the hearts of an endless run, and the Twist in force. */
    setChip(hearts, twist = null) {
      el.chip.hidden = hearts == null && !twist;
      el.chip.innerHTML = (hearts == null ? '' : [0, 1, 2].map((k) => `<svg class="${k < hearts ? 'heart' : 'off'}"><use href="#i-heart"/></svg>`).join('')) + (twist ? `<svg><use href="#i-${twist.icon}"/></svg><span>${hearts == null ? twist.name : ''}</span>` : '');
      el.chip.setAttribute('aria-label', [hearts == null ? '' : `${hearts} hearts left`, twist ? twist.name : ''].filter(Boolean).join(', '));
    },
    /** A stage that must not be started over for free has no restart button. */
    allowRetry(yes) { el.pauseRetry.hidden = !yes; },
    setScore(n, punch = false) {
      if (n === shownScore) return;
      shownScore = n; el.score.textContent = fmt(n);
      if (punch && !reduced) { el.score.classList.remove('punch'); void el.score.offsetWidth; el.score.classList.add('punch'); }
    },
    setStars(n) {
      if (n === shownStars) return;
      shownStars = n;
      [...el.liveStars.children].forEach((s, i) => s.classList.toggle('on', i < n));
    },
    setBest(n, word = 'best') { el.best.textContent = n > 0 ? word + ' ' + fmt(n) : ''; },
    setFoes(kinds) { el.foes.textContent = ''; for (const k of kinds) { const i = document.createElement('i'); i.className = 'k' + k; el.foes.appendChild(i); } },
    /** One more to beat: a guard the King called. */
    addFoe(kind) { const i = document.createElement('i'); i.className = 'k' + kind; el.foes.appendChild(i); },
    killFoe(kind) { const i = el.foes.querySelector(`i.k${kind}:not(.dead)`) || el.foes.querySelector('i:not(.dead)'); if (i) i.classList.add('dead'); },
    setBoss(hp01) {
      el.boss.hidden = hp01 == null;
      if (hp01 != null) el.bossFill.style.transform = `scaleX(${Math.max(0, Math.min(1, hp01)).toFixed(3)})`;
    },
    // remaining: [{ kind, count }] in firing order; current: the kind in hand, or -1 while a terd is flying
    setTray(remaining, current) {
      const sig = remaining.map((r) => r.kind + 'x' + r.count).join(',') + '|' + current;
      if (sig === traySig) return;
      traySig = sig;
      el.tray.textContent = '';
      const sorted = remaining.slice().sort((a, b) => TRAY_ORDER.indexOf(a.kind) - TRAY_ORDER.indexOf(b.kind));
      for (const r of sorted) {
        const b = document.createElement('button');
        b.type = 'button'; b.id = 'ammo-' + r.kind; b.className = 'ammo' + (r.kind === current ? ' cur' : '');
        b.setAttribute('aria-label', `${TERD_SHORT[r.kind]}, ${r.count} left` + (r.kind === current ? ', selected' : ''));
        b.setAttribute('aria-pressed', String(r.kind === current));
        const lit = r.kind === current ? 'on' : 'off';
        // the tile that has just become the one in hand pops up; a count that has just changed bumps
        if (r.kind === current && current !== trayCur && !reduced) b.classList.add('picked');
        const bump = trayCounts.has(r.kind) && trayCounts.get(r.kind) !== r.count && !reduced ? ' bump' : '';
        b.innerHTML = (TILE_PIC[r.kind]
          ? `<img class="tile" alt="" src="${URLS['tile_blank_' + lit]}"><img class="pic" alt="" src="${URLS[TILE_PIC[r.kind]]}"><span class="name ol">${TERD_SHORT[r.kind]}</span>`
          : `<img class="tile" alt="" src="${URLS[`tile_${TILE[r.kind]}_${lit}`]}">`) + (r.count > 1 ? `<span class="count${bump}">${r.count}</span>` : '');
        b.addEventListener('click', (e) => { e.preventDefault(); on.select(r.kind); });
        el.tray.appendChild(b);
      }
      trayCur = current;
      trayCounts.clear();
      for (const r of remaining) trayCounts.set(r.kind, r.count);
    },
    /**
     * The pull band while a finger aims: from where the drag began (sx, sy) to the knob (x, y), inside a ring of
     * radius maxPx. power 0..1 colours the knob from green to red; armed is false while the pull is too short to fire.
     * Call with null to hide it.
     */
    /** `offer`: the finger is back in the ring at the start after a real pull, where letting go calls the throw off. */
    setPull(sx, sy, x, y, maxPx, power, armed, offer = false, zone = 0) {
      if (sx == null) { if (!el.pull.hidden) el.pull.hidden = true; return; }
      el.pull.hidden = false;
      el.pull.classList.toggle('weak', !armed); el.pull.classList.toggle('offer', offer);
      const ring = $('pull-zone'), word = $('pull-cancel'), r = zone * maxPx;
      ring.setAttribute('cx', sx); ring.setAttribute('cy', sy); ring.setAttribute('r', r);
      // the words sit over the ring, or under it near the top of the screen, and never run off the side
      word.setAttribute('x', Math.min(innerWidth - 82, Math.max(82, sx))); word.setAttribute('y', sy - r - 12 < 96 ? sy + r + 24 : sy - r - 12);
      el.pullRing.setAttribute('cx', sx); el.pullRing.setAttribute('cy', sy); el.pullRing.setAttribute('r', maxPx);
      el.pullDot.setAttribute('cx', sx); el.pullDot.setAttribute('cy', sy);
      line(el.pullBack, sx, sy, x, y); line(el.pullLine, sx, sy, x, y);
      el.pullKnob.setAttribute('cx', x); el.pullKnob.setAttribute('cy', y);
      el.pullKnob.style.fill = `hsl(${Math.round(120 - 120 * power)} 88% 52%)`;
    },
    /** state: null hides it, 'offer' invites a tap to hurry the world along, 'on' shows it is running fast. */
    showSkip(state) {
      el.skip.hidden = !state;
      el.skip.classList.toggle('on', state === 'on');
      if (state) el.skipLabel.textContent = state === 'on' ? 'x3' : 'TAP to speed up';
    },
    /** Closes the settings or trophies sheet if one is open. Returns true if it did. */
    closeSheet() { if (open === 'settings' || open === 'trophies') { api.modal(null); return true; } if (open === 'board') { on.boardClose(); return true; } return false; },
    setHint(text) { el.hint.textContent = text || ''; el.hint.style.opacity = text ? '1' : '0'; },
    fadeHint() { el.hint.style.opacity = '0'; },
    showTapCue(ability) { el.tapcue.hidden = !ability; if (ability) el.tapWhat.textContent = ABILITY_LABEL[ability] || ''; },
    showFinger(flag) { el.finger.hidden = !flag || reduced; },
    popup(x, y, text, big = false) {
      const p = pops[popNext]; popNext = (popNext + 1) % pops.length;
      p.t = 0; p.life = big ? 1.2 : 0.9; p.x = x; p.y = y;
      p.d.textContent = text; p.d.className = big ? 'pop ol big' : 'pop ol'; p.d.hidden = false;
    },
    /** Drops any score popups still floating (a new level starts clean). */
    clearPops() { for (const p of pops) { p.d.hidden = true; p.t = p.life; } },
    flash(amount) { if (!reduced && el.flash.animate) el.flash.animate([{ opacity: amount }, { opacity: 0 }], { duration: 150, easing: 'ease-out' }); },

    // ---- result sheet. main and more are { label, icon, act }: act comes back through on.result
    showResult({ won, stars, score, heading, sub, note = '', main, more = null, retry = false, home = false }) {
      el.resultH.textContent = heading;
      el.resultSub.textContent = sub;
      el.rating.hidden = !won;
      for (const s of el.rating.children) s.classList.remove('on');
      el.finalScore.textContent = '0';
      el.finalNote.textContent = note;
      act = { main: main.act, more: more && more.act };
      el.nextLabel.textContent = main.label;
      el.nextIco.setAttribute('href', '#i-' + main.icon);
      el.more.hidden = !more; if (more) el.moreLabel.textContent = more.label;
      el.retry.hidden = !retry;
      el.away.querySelector('use').setAttribute('href', home ? '#i-back' : '#i-map'); el.away.setAttribute('aria-label', home ? 'Back to the title' : 'Level map');
      res.phase = 'count'; res.target = score; res.shown = 0; res.stars = won ? stars : 0; res.revealed = 0; res.timer = 0.35; res.tick = 0;
      api.modal('result');
      el.next.focus({ preventScroll: true });
    },
    /** The two small buttons of the result sheet: watch that game again, get a code for it. */
    setExtras(watch, share) { el.watch.hidden = !watch; el.share.hidden = !share; },
    /** The sign that says a recorded game is playing; a tap on it stops the show. */
    showReplay(text) { el.replay.hidden = !text; if (text) $('replay-text').textContent = text; },
    /** The Coach's whistle: there or not, and whether it can be blown right now. */
    setCoach(there, ready = true) { $('btn-coach').hidden = !there; $('btn-coach').disabled = !ready; },
    /**
     * What the Coach says, or null to put the bubble away. `sub` is a smaller second line (what the physics says of a
     * throw that Claude suggested), `ask` offers a second opinion, `busy` shows that someone is thinking, `stop` offers
     * to end that. All of it is set as plain text.
     */
    coach(say) {
      const box = $('coach');
      box.hidden = !say;
      if (!say) return;
      $('coach-text').textContent = say.text; box.classList.toggle('busy', !!say.busy);
      $('coach-sub').hidden = !say.sub; $('coach-sub').textContent = say.sub || '';
      $('coach-ask').hidden = !say.ask; $('coach-stop').hidden = !say.stop;
    },
    /** The Ask Claude sheet. `wishes` are ready-made wishes to tap; `busy` turns the button into Stop. */
    /** The DECREE button on the title: there only where Claude is. */
    setDecree(there) { $('btn-decree').hidden = !there; $('btn-decree').disabled = false; },
    /**
     * The Royal Decree sheet. Before one has been heard: the introduction. With one: its name on the plaque, the King's
     * words, and what they mean in the game's own terms (the last line is the rule). All of it as plain text.
     */
    showDecree({ title = '', words = '', terms = [], status = '', bad = false, busy = false, go = 'HEAR IT' } = {}) {
      const heard = !!words || terms.length > 0, list = $('decree-terms');
      $('decree-h').textContent = title || 'Royal Decree';
      $('decree-intro').hidden = heard; $('decree-small').hidden = heard;
      $('decree-words').hidden = !words; $('decree-words').textContent = words;
      list.hidden = !terms.length; list.textContent = '';
      for (const line of terms) { const li = document.createElement('li'); li.textContent = line; list.appendChild(li); }
      const st = $('decree-status'); st.textContent = status; st.classList.toggle('bad', bad); st.classList.toggle('busy', busy);
      $('decree-go-label').textContent = go;
      if (open !== 'decree') api.modal('decree');
    },
    showAsk({ title = 'Ask Claude', intro, wishes = [], placeholder = '', go = 'BUILD IT' }) {
      $('ask-h').textContent = title; $('ask-intro').textContent = intro; askLabel = go;
      el.askWish.placeholder = placeholder; el.askWishes.textContent = '';
      for (const wish of wishes) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'chipbtn'; b.textContent = wish;
        b.addEventListener('click', () => { el.askWish.value = wish; });
        el.askWishes.appendChild(b);
      }
      api.askStatus('', false, false); api.modal('ask');
    },
    askStatus(text, bad = false, busy = false) {
      el.askStatus.textContent = text; el.askStatus.classList.toggle('bad', bad);
      $('ask-go-label').textContent = busy ? 'STOP' : askLabel;
      el.askWish.disabled = busy;
    },
    /** The Codes sheet. `mine` is a code to pass on (with `what` it is), or null to only take one in. */
    showCodes({ mine = null, what = '' } = {}) {
      el.codesMine.hidden = !mine; el.codesOut.value = mine || ''; $('codes-what').textContent = what; $('codes-copy-label').textContent = 'COPY';
      el.codesIn.value = ''; api.codeStatus('');
      api.modal('codes');
    },
    codeStatus(text, bad = false) { el.codesStatus.textContent = text; el.codesStatus.classList.toggle('bad', bad); },
    // rows: [{ name, stars, of }], total: { stars, of, score }
    showTrophies(rows, total, extra) {
      el.trophyList.innerHTML = rows.map((r) => `<div><span>${r.name}</span><b>${STAR(false)}${r.stars}/${r.of}</b></div>`).join('') + extra.map((r) => `<div><span>${r.name}</span><b>${r.text}</b></div>`).join('');
      el.trophyTotal.textContent = `${total.stars} of ${total.of} stars. Best scores add up to ${fmt(total.score)}.`;
      api.modal('trophies');
    },
    // ---- the Daily board (the site only). Everything in a row comes from other players: it is set as text, never as markup.
    /** Whether there is a board to open from the Trophies sheet. */
    setBoard(there) { el.boardDoor.hidden = !there; },
    /** Opens the sheet. rows: [{ name, score, state: 'wait' | 'ok', me }], best first. */
    showBoard({ what, rows = [], status = '', bad = false, post = false }) {
      el.boardWhat.textContent = what;
      api.boardRows(rows); api.boardStatus(status, bad); api.boardPost(post);
      if (open !== 'board') api.modal('board');
    },
    boardRows(rows) {
      const cell = (tag, text) => { const c = document.createElement(tag); c.textContent = text; return c; };
      el.boardList.replaceChildren(...rows.map((r, i) => {
        const b = document.createElement('button'), name = r.me ? 'You' : r.name;
        b.type = 'button'; b.className = r.state + (r.me ? ' me' : ''); b.disabled = r.state !== 'ok'; b.setAttribute('role', 'listitem');
        b.setAttribute('aria-label', `${i + 1}. ${name}, ${fmt(r.score)}. ${r.state === 'ok' ? 'Watch this game' : 'Being checked'}`);
        b.append(cell('i', String(i + 1)), cell('span', name), cell('b', fmt(r.score)), cell('em', r.state === 'ok' ? '\u2713' : '\u2026'));
        b.addEventListener('click', (e) => { e.preventDefault(); on.sfx('ui_tap'); on.boardWatch(i); });
        return b;
      }));
    },
    boardStatus(text, bad = false) { el.boardStatus.textContent = text; el.boardStatus.classList.toggle('bad', bad); },
    /** The POST button: there or not, and whether a post is on its way. */
    boardPost(there, busy = false) { el.boardPost.hidden = !there; el.boardPost.disabled = busy; el.boardFine.hidden = !there; },
    fatal(message, detail) { el.fatalMsg.textContent = message; el.fatalDetail.textContent = detail || ''; el.fatal.hidden = false; },

    update(dt) {
      if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) el.banner.hidden = true; }
      for (const p of pops) {
        if (p.d.hidden) continue;
        p.t += dt;
        if (p.t >= p.life) { p.d.hidden = true; continue; }
        const k = p.t / p.life, rise = 46 * (1 - Math.pow(1 - k, 3)), pop = k < 0.15 ? 0.6 + (k / 0.15) * 0.6 : 1.2 - Math.min(0.2, (k - 0.15) * 0.6);
        p.d.style.transform = `translate3d(${p.x.toFixed(1)}px, ${(p.y - rise).toFixed(1)}px, 0) translate(-50%, -50%) scale(${pop.toFixed(3)})`;
        p.d.style.opacity = String(Math.min(1, (1 - k) * 2.4));
      }
      if (res.phase === 'count') {
        res.timer -= dt;
        if (res.timer <= 0) {
          res.shown = Math.min(res.target, res.shown + Math.max(res.target / 0.9, 2000) * dt);
          el.finalScore.textContent = fmt(res.shown);
          res.tick -= dt;
          if (res.tick <= 0 && res.shown < res.target) { res.tick = 0.055; on.sfx('score_tick'); }
          if (res.shown >= res.target) { res.phase = res.stars > 0 ? 'stars' : 'idle'; res.timer = 0.25; }
        }
      } else if (res.phase === 'stars') {
        res.timer -= dt;
        if (res.timer <= 0) {
          el.rating.children[res.revealed].classList.add('on');
          on.sfx('star', { pitch: 1 + res.revealed * 0.14 });
          res.revealed++; res.timer = 0.36;
          if (res.revealed >= res.stars) res.phase = 'idle';
        }
      }
    }
  };
  return api;
}

// The Workshop: a strip of pieces to tap and a stage to put them on. It edits a build (levels/custom.js); the game
// itself draws the result behind it, so what is seen here is what will be played.
import { URLS } from '../assets.js';
import { GROUNDS, MOST, PIECES, TWIST_KEYS, place, settle } from '../levels/custom.js';
import { TWISTS } from '../levels/variants.js';

const $ = (id) => document.getElementById(id);
const LABEL = ['Crate', 'Plank', 'Beam', 'Post', 'Ball', 'Roof', 'Powder', 'Potty', 'Rollo', 'Spritz', 'Bucket', 'King', 'Ring', 'Plunger', 'Blade', 'Geyser', 'Wind', 'Drain', 'Star', 'Spare', 'Ledge', 'Weight'];
const MATERIAL = ['wood', 'glass', 'stone'], TERDS = ['poop', 'spit', 'runs', 'puke', 'dung', 'pie'];
/** What each variant of a piece is called. */
const KINDS = { 11: ['just sits', 'swats', 'blows', 'bats', 'calls guards', 'shields'], 14: ['turning', 'turning back', 'double'], 15: ['steady', 'in bursts'], 16: ['headwind', 'tailwind'], 19: TERDS };
/** The picture on a piece's button, per variant where it matters. */
const ICON = [['crate', 'ice', 'stone'], ['plank', 'ice', 'stone'], ['plank', 'ice', 'stone'], ['post', 'ice_tall', 'stone'], ['crate', 'ice', 'stone'], ['crate', 'ice', 'stone'], ['tnt'], ['potty_a'], ['rollo'],
  ['spritz'], ['bucket'], ['king'], ['poop_ring'], ['pad'], ['wheel_hub'], ['jet_0'], ['puff'], ['drain_rim'], ['star'], TERDS, ['stone'], ['chain']];
const SHAPE = { 1: 'wide', 2: 'wide', 3: 'tall', 4: 'round', 5: 'peak', 20: 'wide' };
const HISTORY = 40;

export function createEditor({ rig, worlds, on }) {
  const el = { layer: $('editor'), name: $('ed-name'), note: $('ed-note'), palette: $('ed-palette'), ammo: $('ed-ammo'), ghost: $('ed-ghost'),
    world: $('ed-world'), ground: $('ed-ground'), twist: $('ed-twist'), undo: $('ed-undo'), erase: $('ed-erase'), remove: $('ed-remove'), ask: $('ed-ask'), test: $('ed-test') };
  const variant = PIECES.map(() => 0), past = [], point = { x: 0, y: 0 }, a = { x: 0, y: 0 }, b = { x: 0, y: 0 };
  // tool: the sort of piece a tap on the stage puts down. tapped: the one whose button was touched last, or whose
  // piece was picked on the stage: only a second touch turns it into its next kind.
  let build = null, tool = 0, tapped = -1, picked = -1, erasing = false, drag = null, ghost = null, material = 0;

  const kindName = (t, v) => (KINDS[t] ? KINDS[t][v] : PIECES[t].kinds === 3 ? MATERIAL[v] : '');
  const spanOf = (p) => { const d = PIECES[p.t]; return { x0: p.x - d.w / 2, x1: p.x + d.w / 2, y0: p.y, y1: p.y + d.h }; };
  /** The piece under a point of the stage, the one put down last first. */
  const pieceAt = (x, y, slack = 0.12) => {
    for (let i = build.pieces.length - 1; i >= 0; i -= 1) { const s = spanOf(build.pieces[i]); if (x >= s.x0 - slack && x <= s.x1 + slack && y >= s.y0 - slack && y <= s.y1 + slack) return i; }
    return -1;
  };
  const changed = (keep = false) => { if (!keep) picked = Math.min(picked, build.pieces.length - 1); on.change(build); paint(); };
  const remember = () => { past.push(JSON.stringify(build)); if (past.length > HISTORY) past.shift(); };

  // ---- the strip of pieces
  const buttons = PIECES.map((d, t) => {
    const btn = document.createElement('button'), img = document.createElement('img'), label = document.createElement('span'), sub = document.createElement('small');
    btn.type = 'button'; btn.className = 'piece ' + (SHAPE[t] || ''); btn.setAttribute('role', 'option'); img.alt = '';
    btn.append(img, label, sub); label.textContent = LABEL[t];
    btn.addEventListener('click', () => {
      on.sfx('ui_tap');
      // a second tap on the piece in hand turns it into its next kind: another material, another move
      if (tapped === t && !erasing && d.kinds > 1) { variant[t] = (variant[t] + 1) % d.kinds; if (d.kinds === 3 && d.group === 'blocks') material = variant[t]; }
      else if (tool !== t && d.kinds === 3 && d.group === 'blocks') variant[t] = material;
      tool = t; tapped = t; erasing = false;
      // the piece that is picked on the stage follows, if it is of this sort
      if (picked >= 0 && build.pieces[picked].t === t && build.pieces[picked].v !== variant[t]) { remember(); build.pieces[picked] = { ...build.pieces[picked], v: variant[t] }; changed(true); }
      paint();
    });
    el.palette.append(btn);
    return { btn, img, sub };
  });
  // ---- what to throw: a tap adds one of a kind, up to three; at three the next tap takes them all away
  const ammoButtons = TERDS.map((name, kind) => {
    const btn = document.createElement('button'), img = document.createElement('img'), n = document.createElement('b');
    btn.type = 'button'; btn.className = 'terd'; btn.setAttribute('aria-label', name); img.alt = ''; btn.append(img, n);
    btn.addEventListener('click', () => {
      const have = build.ammo.filter((k) => k === kind).length, rest = build.ammo.filter((k) => k !== kind);
      const want = have >= 3 || build.ammo.length >= MOST.throws ? 0 : have + 1;
      if (want === 0 && !rest.length) { on.sfx('nope'); return; }                 // there must be something to throw
      on.sfx('ui_tap'); remember();
      build = { ...build, ammo: [...rest, ...Array(want).fill(kind)].sort((p, q) => p - q) };
      changed(true);
    });
    el.ammo.append(btn);
    return { btn, img, n };
  });
  const cycle = (key, size, sound = 'ui_tap') => { on.sfx(sound); remember(); build = { ...build, [key]: (build[key] + 1) % size }; if (key === 'ground') build = settle(build); changed(); };
  el.world.addEventListener('click', () => cycle('world', worlds.length));
  el.ground.addEventListener('click', () => cycle('ground', GROUNDS.length));
  el.twist.addEventListener('click', () => cycle('twist', TWIST_KEYS.length));
  el.undo.addEventListener('click', () => { if (!past.length) { on.sfx('nope'); return; } on.sfx('erase'); build = JSON.parse(past.pop()); picked = -1; changed(); });
  el.erase.addEventListener('click', () => { on.sfx('ui_tap'); erasing = !erasing; picked = -1; paint(); });
  el.remove.addEventListener('click', () => { if (picked < 0) return; on.sfx('erase'); remember(); build = { ...build, pieces: build.pieces.filter((_, i) => i !== picked) }; picked = -1; changed(); });
  $('ed-tidy').addEventListener('click', () => { on.sfx('place'); remember(); build = settle(build); picked = -1; changed(); });
  $('ed-clear').addEventListener('click', () => { if (!build.pieces.length) return; on.sfx('erase'); remember(); build = { ...build, pieces: [] }; picked = -1; changed(); });
  $('ed-back').addEventListener('click', () => { on.sfx('ui_tap'); on.back(); });
  $('ed-code').addEventListener('click', () => { on.sfx('ui_tap'); on.codes(); });
  el.ask.addEventListener('click', () => { on.sfx('ui_tap'); on.ask(); });
  el.test.addEventListener('click', () => { on.sfx('ui_tap'); on.test(); });

  function paint() {
    buttons.forEach(({ btn, img, sub }, t) => {
      const icons = ICON[t], name = icons[Math.min(variant[t], icons.length - 1)];
      if (URLS[name] && img.dataset.name !== name) { img.src = URLS[name]; img.dataset.name = name; }
      sub.textContent = kindName(t, variant[t]);
      btn.setAttribute('aria-selected', String(!erasing && tool === t));
    });
    ammoButtons.forEach(({ btn, img, n }, kind) => {
      const have = build.ammo.filter((k) => k === kind).length;
      if (URLS[TERDS[kind]] && !img.src) img.src = URLS[TERDS[kind]];
      n.textContent = have ? String(have) : ''; btn.classList.toggle('none', !have);
    });
    el.world.textContent = worlds[build.world];
    el.ground.textContent = GROUNDS[build.ground].name;
    el.twist.textContent = TWIST_KEYS[build.twist] ? TWISTS[TWIST_KEYS[build.twist]].name : 'No twist';
    el.erase.setAttribute('aria-pressed', String(erasing));
    el.remove.disabled = picked < 0; el.undo.disabled = !past.length;
  }

  /** The frame around the picked piece, or around where the dragged one would land. */
  function frame() {
    const p = ghost || (picked >= 0 ? { ...build.pieces[picked], ok: true } : null);
    el.ghost.hidden = !p;
    if (!p) return;
    const d = PIECES[p.t];
    rig.worldToScreen(p.x - d.w / 2, p.y + d.h, a); rig.worldToScreen(p.x + d.w / 2, p.y, b);
    el.ghost.style.cssText = `left:${a.x}px;top:${a.y}px;width:${b.x - a.x}px;height:${b.y - a.y}px`;
    el.ghost.className = p.ok ? (ghost ? 'moving' : '') : 'bad';
  }

  return {
    get build() { return build; },
    /** Starts on a build. `fresh` forgets the steps that led to the last one. */
    open(next, fresh = true) { build = next; if (fresh) { past.length = 0; tapped = -1; } picked = -1; drag = null; ghost = null; erasing = false; paint(); },
    /** A build from elsewhere (Ask Claude, a code) replaces the one on the bench; Undo brings the old one back. */
    replace(next) { remember(); build = next; picked = -1; changed(); },
    setName(text) { el.name.textContent = text; },
    setNote(text, bad = false) { el.note.textContent = text; el.note.classList.toggle('bad', bad); },
    setAsk(on) { el.ask.hidden = !on; },
    setTest(label, ready) { el.test.querySelector('.face').textContent = label; el.test.classList.toggle('grey', !ready); },
    update: frame,
    /** What the panels take of the screen on each side, in pixels: the stage is framed in the rest. */
    insets() {
      const all = el.layer.getBoundingClientRect(), free = $('ed-space').getBoundingClientRect();
      return { l: Math.max(0, free.left - all.left), r: Math.max(0, all.right - free.right), t: Math.max(0, free.top - all.top), b: Math.max(0, all.bottom - free.bottom) + 6 };
    },
    down(px, py) {
      rig.screenToWorld(px, py, point);
      const hit = pieceAt(point.x, point.y);
      if (erasing) {
        if (hit >= 0) { on.sfx('erase'); remember(); build = { ...build, pieces: build.pieces.filter((_, i) => i !== hit) }; changed(); }
        return;
      }
      if (hit >= 0) {
        const p = build.pieces[hit];
        picked = hit; tool = p.t; tapped = p.t; variant[p.t] = p.v;
        drag = { index: hit, dx: point.x - p.x, dy: point.y - p.y, sx: px, sy: py, moved: false };
        paint(); return;
      }
      const at = place(build, tool, point.x, point.y);
      if (!at || build.pieces.length >= MOST.pieces) { on.sfx('nope'); on.nope(build.pieces.length >= MOST.pieces ? `${MOST.pieces} pieces is the most.` : 'No room there.'); return; }
      on.sfx('place'); remember();
      build = { ...build, pieces: [...build.pieces, { t: tool, ...at, v: variant[tool] }] };
      picked = build.pieces.length - 1;
      changed(true);
    },
    move(px, py) {
      if (!drag) return;
      if (!drag.moved && Math.hypot(px - drag.sx, py - drag.sy) < 9) return;      // a tap, so far
      drag.moved = true;
      rig.screenToWorld(px, py, point);
      const p = build.pieces[drag.index], d = PIECES[p.t];
      // the finger holds the piece where it took it; standing pieces look for a rest under the finger
      const at = place(build, p.t, point.x - drag.dx, d.stands ? point.y : point.y - drag.dy + d.h / 2, drag.index);
      ghost = at ? { t: p.t, ...at, ok: true } : { t: p.t, x: point.x - drag.dx, y: point.y - drag.dy, ok: false };
    },
    up() {
      if (drag && drag.moved && ghost) {
        if (ghost.ok) { on.sfx('place'); remember(); build.pieces[drag.index] = { ...build.pieces[drag.index], x: ghost.x, y: ghost.y }; build = { ...build, pieces: [...build.pieces] }; ghost = null; drag = null; changed(true); return; }
        on.sfx('nope');
      }
      drag = null; ghost = null;
    },
    cancel() { drag = null; ghost = null; },
  };
}

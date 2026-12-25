// The scene side of the game.
//   'level': drives the renderer-free Session at a fixed 1/60 s, mirrors the core's body buffer into the scene
//            (interpolated) and turns core events into VFX, audio, camera feel and HUD updates;
//   'title' and 'map': with the sprite art these screens are paintings drawn by the page, so the scene is empty
//            and nothing is rendered ('menu'); with the 3D art they are a posed trio and a world's scenery.
// Update order per frame: input intents -> fixed physics -> events -> views -> VFX / camera / UI.
import * as THREE from 'three/webgpu';
import { Session, firstPieceId, STAR_POINTS } from './sim/session.js';
import { TapePlayer } from './sim/replay.js';
import { CLASS, EVT, STATIC, ENEMY, MAT, BOSS, BOSS_DID, SOURCE_TNT, STRIDE_BODY, STRIDE_EVENT, DT, TERD_INFO, BODY_FLAG, launchVelocity } from './sim/constants.js';
import { createAnimal, createTerd, createEnemy, createEnvironment, createBlock, createStatic, createWheel, createChain, createCable, createDecor, createGeyser, createWind, createDrain, createPickup, createDark, createBossFx, ART } from './render/art.js';
import { createVfx } from './render/vfx.js';
import { createFx2d } from './render/fx2d.js';
import { createLighting } from './render/lighting.js';
import { clamp, lerp, damp } from './render/kit.js';
import { TIERS } from './render/boot.js';
import { aimFromDrag, shouldFire, dragRange, createFollower, nudgeAim, pullBand, marchDot, KEY_MIN_POWER, FIRE_THRESHOLD } from './aim.js';
import { liveStars } from './rules.js';

const ANIMAL_YAW = -0.6;            // throwers are seen in 3/4 view, facing the targets
const HAND_Y = 1.6;                 // launch origin height above the ground the thrower stands on
const THROWER_SCALE = ART.flat ? 1 : 1.5, WAIT_SCALE = 1.0;   // sprites are painted at their stage size
const HOLD_DX = -0.78, HOLD_DY = -0.38;   // where the terd rests in the thrower's hand, relative to the launch origin
const PULL_VISUAL = 1.1;            // how far the hand winds back at full power, in world units
const TERD_VISUAL = ART.flat ? 1 : 1.15;   // terds are drawn a touch larger than their colliders (sprites carry that in their size)
const HIT_SOUND = ['hit_wood', 'hit_glass', 'hit_stone', 'hit_wood', 'plunger_hit'];
const BREAK_SOUND = ['break_wood', 'break_glass', 'break_stone', 'break_wood', 'bonk'];
const GLOAT_EVERY = 3, OUCH_EVERY = 1.2;      // seconds between two laughs or two yelps of a King
const DIE_SOUND = ['enemy_die_toilet', 'enemy_die_tp', 'enemy_die_spray', 'enemy_die_toilet', 'break_glass', 'enemy_die_toilet'];
const PLUNGE_SOUND = ['plunge', 'ice_crack', 'plunge', 'sizzle', 'plunge'];
const WHO = ['monkey', 'llama', 'boar', 'raccoon', 'monkey', 'boar'];   // whose voice goes with each kind of terd
const LIQUID_TOP = -1.65;           // surface of the water, ice or lava past the cliff
const ABILITY_SOUND = { boost: 'ability_boost', split3: 'ability_split', spray: 'ability_spray', acid: 'ability_acid', slam: 'ability_slam', bomb: 'ability_bomb' };
const ABILITY_TIP = { boost: 'Poop: tap in flight for a fart boost.', split3: 'Spit: tap in flight to split in three.', spray: 'Runs: tap in flight to spray.', acid: 'Puke: tap in flight for an acid splash.', slam: 'Dung: tap in flight to slam down.', bomb: 'Pie: tap in flight to blow up.' };
const SKY = [0x49d0ee, 0xf3b7cf, 0x241845, 0xf08a4f, 0x3d4c68];
const TITLE_BOUNDS = { minX: -9.5, maxX: 9.5, maxY: 12 };
const AIM_DOTS = 16, TRAIL_DOTS = 44;
const MARCH_SPEED = 2.4;            // predicted points per second that the dotted arc marches toward the target
const FAST = 3;                     // how much quicker the world runs after a tap asks it to hurry up
const SHATTER = [[2, 2], [2, 2], [3, 2], [3, 3], [4, 3], [2, 2]];   // pieces (columns, rows) a toilet, roll, can, the King, the cable car and a Buckethead break into
const BUCKET_OFF = 0.6;              // share of his health at which a Buckethead loses his bucket

const _m = new THREE.Matrix4();
const _hide = new THREE.Matrix4().makeScale(0, 0, 0);
const _v3 = new THREE.Vector3();
const _scr = { x: 0, y: 0 }, _dot = { x: 0, y: 0, s: 0 };
const wrapPi = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

function makeDots(count, radius, color, opacity, order = 6) {
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
  const im = new THREE.InstancedMesh(new THREE.CircleGeometry(radius, 18), mat, count);
  im.frustumCulled = false; im.castShadow = false; im.renderOrder = order;
  for (let i = 0; i < count; i++) im.setMatrixAt(i, _hide);
  return im;
}

export class Game {
  constructor({ renderer, core, audio, ui, rig, reducedMotion = false }) {
    this.renderer = renderer; this.core = core; this.ui = ui; this.rig = rig;
    // the names of the sounds the game asked for, for the tests: the audio itself may be locked or muted
    this.heard = [];
    // frozen: the Workshop shows a stage that does not run. player: a recorded game is being played back.
    this.frozen = false; this.player = null;
    this.audio = { __proto__: audio, play: (name, opts) => { if (this.heard.length < 600) this.heard.push(name); return audio.play(name, opts); } };
    this.reduced = reducedMotion;
    this.rig.shake = !reducedMotion;
    this.scene = new THREE.Scene();
    this.mode = 'none'; this.theme = -1; this.light = null; this.env = null; this.tier = 1;
    this.vfx = createVfx(this.scene, { tier: this.tier });
    this.fx = ART.flat ? createFx2d(this.scene) : null;      // painted breakage, dust, stars and splats for the sprite art
    // the dotted arc: cream dots on a dark purple backing, so it reads on sky, snow and lava alike
    this.aimBack = makeDots(AIM_DOTS, 0.165, 0x2f1233, 0.85, 5);
    this.aimDots = makeDots(AIM_DOTS, 0.115, 0xfff3d9, 1, 6);
    this.trailDots = makeDots(TRAIL_DOTS, 0.065, 0xfff3d9, 0.7);
    // the Coach's suggestion: a gold arc under the player's own, with a ring where to tap
    this.hintBack = makeDots(AIM_DOTS + 1, 0.19, 0x2f1233, 0.8, 3);
    this.hintDots = makeDots(AIM_DOTS + 1, 0.135, 0xffc21a, 1, 4);
    this.hint = null; this.thinking = false; this.cancels = 0; this.toldWide = false;
    this.scene.add(this.aimBack, this.aimDots, this.trailDots, this.hintBack, this.hintDots);
    this.views = new Map(); this.stamp = 0;
    this.crew = []; this.pouch = null; this.cast = [];
    this.wheel = null; this.cables = []; this.ties = []; this.jets = []; this.drains = []; this.pickups = []; this.dark = null; this.warps = 0; this.caught = 0; this.edge = -99; this.lastVoice = -9; this.pops = 0; this.splashes = 0; this.said = []; this.kills = 0; this.screamT = 0; this.sweatT = 0;
    this.session = null; this.level = null;
    this.aim = { active: false, keys: false, sx: 0, sy: 0, maxPx: 160, angle: 0.7, power: 0, lastPower: 0.62, lastCreak: 0, full: false };
    this.follow = createFollower(); this.clockMs = 0;        // steadies the aim point; runs on the frame clock
    this.fast = false; this.waitT = 0; this.skipShown = null; this.haptics = true; this.march = 0;
    this.time = 0; this.accum = 0; this.hitstopT = 0; this.slowT = 0; this.paused = false;
    this.ended = false; this.endT = 0; this.reported = false; this.introT = 0; this.turn = 0; this.shots = 0;
    this.trailN = 0; this.trailTick = 0; this.shownScore = 0; this.tapCue = false; this.hintT = 0;
    this.hasBoss = false; this.bossShown = -1; this.bossOf = new Map(); this.bossFx = new Map(); this.bossActs = 0; this.gloatAt = -9; this.ouchAt = -9; this.gustT = 3; this.gustN = 0; this.inJet = false; this.titleT = 0; this.titleN = 0;
    this.terdState = { vx: 0, vy: 0, angle: 0, flying: false, spent: false, aiming: false };
    this.enemyState = { hp01: 1, vx: 0, vy: 0, threatX: 0, threatY: 0, threatDist: 99, x: 0, y: 0 };
    this.onEnd = null; this.onShot = null; this.onReady = null; this.onTapeEnd = null; this.onHintGone = null;
  }

  // ------------------------------------------------------------------ setup
  setTier(tier) {
    this.tier = tier;
    this.vfx.setQuality(tier);
    if (this.fx) this.fx.setQuality(tier);
    if (this.env) this.env.setQuality(tier);
    if (this.light) this.light.setShadowSize(ART.flat ? 0 : TIERS[tier].shadow);
  }

  setTheme(theme, bounds) {
    if (this.env) { this.scene.remove(this.env.group); this.env.dispose(); }
    if (this.light) this.light.dispose();
    this.theme = theme;
    this.light = createLighting(this.scene, theme);
    this.light.setBounds(bounds.minX, bounds.maxX, bounds.maxY);
    this.light.setShadowSize(ART.flat ? 0 : TIERS[this.tier].shadow);
    this.renderer.toneMappingExposure = this.light.preset.exposure;
    this.env = createEnvironment(theme, bounds, { reduced: this.reduced });
    this.scene.background = new THREE.Color(this.env.sky ?? SKY[theme] ?? SKY[0]);
    this.env.setQuality(this.tier);
    this.scene.add(this.env.group);
  }

  clearLevel() {
    for (const v of this.views.values()) this.dropView(v);
    this.views.clear();
    for (const c of this.crew) { this.scene.remove(c.api.group); c.api.dispose(); }
    this.crew.length = 0;
    for (const c of this.cast) { this.scene.remove(c.api.group); c.api.dispose(); if (c.terd) this.dropView(c.terd); }
    this.cast.length = 0;
    if (this.pouch) { this.dropView(this.pouch); this.pouch = null; }
    for (const s of [this.wheel, this.dark, ...this.cables, ...this.jets, ...this.drains, ...this.pickups, ...this.bossFx.values()]) if (s) { this.scene.remove(s.group); s.dispose(); }
    this.bossFx.clear(); this.bossOf.clear();
    for (const c of this.ties) { this.scene.remove(c.chain.mesh); c.chain.dispose(); }
    this.wheel = null; this.dark = null; for (const list of [this.cables, this.ties, this.jets, this.drains, this.pickups]) list.length = 0;
    this.vfx.clear();
    if (this.fx) this.fx.clear();
    this.hideAim(); this.hideDots(this.trailDots); this.trailN = 0; this.clearHint(); this.thinking = false;
    this.ui.setPull(null); this.setSkip(null);
  }

  // The title diorama: llama, monkey and raccoon ready to throw, in front of the lagoon.
  loadTitle() {
    this.clearLevel();
    this.session = null; this.level = null; this.mode = 'title';
    this.paused = false; this.ended = false; this.time = 0; this.titleT = 1.2; this.titleN = 0;
    if (ART.flat) { this.mode = 'menu'; return; }
    if (this.theme !== 0) this.setTheme(0, TITLE_BOUNDS);
    const add = (kind, x, z, scale, yaw, hold, terdKind, terdScale) => {
      const api = createAnimal(kind);
      api.group.position.set(x, 0, z); api.group.scale.setScalar(scale); api.group.rotation.y = yaw;
      this.scene.add(api.group);
      const c = { api, kind, hold: hold || null, terd: null, phase: this.cast.length * 1.7 };
      if (hold) {
        const t = createTerd(terdKind);
        const holder = new THREE.Group();
        holder.add(t.group); holder.scale.setScalar(terdScale); holder.position.copy(hold);
        this.scene.add(holder);
        c.terd = { api: t, holder };
      }
      this.cast.push(c);
    };
    add(1, -2.5, -1.1, 1.65, -0.5, null);
    add(3, 2.55, -0.7, 1.5, -2.5, new THREE.Vector3(1.55, 1.6, 0.3), 3, 1.25);
    add(0, 0.05, 0.7, 2.0, -0.95, new THREE.Vector3(1.7, 3.3, 1.2), 0, 1.7);
    this.rig.setOverview(-4.5, 4.5, 6.8);
    this.rig.setMenuFraming(true);
    this.rig.toOverview(); this.rig.snap();
  }

  // Behind the level map: the scenery of the world whose page is showing.
  loadMap(theme) {
    if (ART.flat) { if (this.mode !== 'menu') { this.clearLevel(); this.session = null; this.level = null; this.mode = 'menu'; this.paused = false; this.ended = false; } return; }
    if (this.mode !== 'map') {
      this.clearLevel();
      this.session = null; this.level = null; this.mode = 'map';
      this.paused = false; this.ended = false; this.time = 0;
    }
    if (this.theme !== theme) this.setTheme(theme, TITLE_BOUNDS);
    this.rig.setOverview(-6.5, 6.5, 8.5);
    this.rig.setMenuFraming(true);
    this.rig.toOverview(); this.rig.snap();
  }

  /** Puts a stage on: a level in one of its versions, or a generated one. `label` is what the sign at the top says. */
  loadLevel(level, label) {
    this.clearLevel();
    this.level = level; this.mode = 'level';
    if (level.world !== this.theme) this.setTheme(level.world, level.bounds);
    this.edge = level.edge ?? 99;
    if (this.env.setLevel) this.env.setLevel({ edge: level.edge, wheel: !!level.wheel });
    this.session = new Session(this.core, level);
    this.session.step();
    this.time = 0; this.accum = 0; this.hitstopT = 0; this.slowT = 0; this.paused = false;
    this.ended = false; this.endT = 0; this.reported = false; this.turn = 0; this.shots = 0; this.shownScore = 0;
    this.aim.active = false; this.aim.keys = false; this.aim.power = 0; this.tapCue = false; this.hintT = 0;
    this.fast = false; this.waitT = 0; this.frozen = false; this.player = null; this.thinking = false;
    this.hasBoss = level.enemies.some((e) => e.k === 3); this.bossShown = -1;
    // ids count up in load order: which enemy is a King with a move of his own
    level.enemies.forEach((e, i) => { if (e.boss) this.bossOf.set(firstPieceId(level) + level.blocks.length + i, e.boss); });
    this.bossActs = 0; this.gloatAt = -9; this.ouchAt = -9; this.gustT = 3; this.gustN = 0; this.inJet = false;
    // steady wind is heard as a gust now and then; wind that comes in gusts is heard when it comes
    this.windy = !!(level.twist && level.twist.wind) || (level.jets || []).some((j) => j.ax && !j.period);
    this.stormT = 2.5; this.stormN = 0; this.thunderT = -1;

    level.ammo.forEach((kind, i) => {
      const api = createAnimal(kind);
      if (!api.flat) api.group.rotation.y = ANIMAL_YAW;
      const c = { api, kind, x: 0, y: 0, z: 0, s: 1, slot: 99, gone: false };
      this.scene.add(api.group);
      this.crew.push(c);
      this.placeCrew(c, i, true);
    });
    this.makePouch();
    this.syncBodies();
    this.buildSet(level);
    this.vfx.setGround((x) => x < this.edge - 0.35 || level.statics.some((s) => Math.abs(s.y + s.h / 2) < 0.05 && Math.abs(x - s.x) < s.w / 2 - 0.35));
    this.kills = 0; this.screamT = 0; this.sweatT = 0; this.lastVoice = -9; this.pops = 0; this.splashes = 0; this.warps = 0; this.caught = 0; this.said.length = 0; this.heard.length = 0;

    // Camera: overview rectangle from the level data, then a short look at the target first.
    const lx = level.launcher.x;
    let maxX = 2, top = 3, minSX = 99;
    for (const b of level.blocks) { maxX = Math.max(maxX, b.x + Math.max(b.w, b.h) / 2); top = Math.max(top, b.y + Math.max(b.w, b.h) / 2); minSX = Math.min(minSX, b.x - b.w / 2); }
    for (const e of level.enemies) { maxX = Math.max(maxX, e.x + 0.8); top = Math.max(top, e.y + 0.9); minSX = Math.min(minSX, e.x - 0.8); }
    for (const s of level.statics || []) { maxX = Math.max(maxX, s.x + s.w / 2 - (s.y < 0 ? 0.35 : 0)); top = Math.max(top, s.y + s.h / 2); }
    for (const b of level.bumpers || []) { maxX = Math.max(maxX, b.x + b.w / 2); top = Math.max(top, b.y + b.w / 2); }
    for (const m of level.movers || []) { maxX = Math.max(maxX, m.cx + (m.rx || 0) + m.w / 2); top = Math.max(top, m.cy + (m.ry || 0) + 0.9); minSX = Math.min(minSX, m.cx - (m.rx || 0) - m.w / 2); }
    for (const p of level.portals || []) { maxX = Math.max(maxX, p.ax + p.r, p.bx + p.r); top = Math.max(top, p.ay + p.r, p.by + p.r); }
    for (const r of level.rotors || []) { maxX = Math.max(maxX, r.x + r.w / 2); top = Math.max(top, r.y + r.w / 2); }
    for (const p of level.pickups || []) top = Math.max(top, p.y);
    this.rig.setMenuFraming(false);
    // room on the left for the whole thrower (a painted thrower reaches back further than a 3D one)
    const back = this.crew.reduce((m, c) => Math.max(m, c.api.flat ? c.api.handRest.x + c.api.reachBack * 0.7 + 0.1 : 3.15), 0);      // the tip of a tail may leave the picture
    this.rig.setOverview(lx - back, maxX + 0.3, Math.max(top + 1.6, 7.2));
    this.idleTop = Math.max(top + 1.1, 6.2);
    this.rig.focus((minSX + maxX) / 2, Math.max(maxX - minSX + 1.6, 7), top + 1.6, 4); this.rig.snap(); this.introT = 1.2;

    this.ui.clearPops();
    this.ui.setLevel(label, level.name, level.twist);
    this.ui.setFoes(level.enemies.map((e) => e.k));
    this.ui.setBoss(this.hasBoss ? 1 : null);
    this.ui.setScore(0); this.ui.setStars(0);
    // a long-range stage is drawn small on an upright screen: say once a visit that sideways shows it larger
    const tip = level.wide && this.rig.aspect < 0.8 && !this.toldWide;
    if (tip) { this.toldWide = true; this.wideHint = `${level.hint || ''} Sideways shows it larger.`.trim(); }
    this.ui.setHint(tip ? `${level.hint || ''} Sideways shows it larger.`.trim() : level.hint || '');
    this.ui.showTapCue(null);
    this.refreshAmmo();
    // No renderer.compileAsync() here on purpose: in three r187 a precompile that overlaps normal renders, or a
    // second level load, can leave the renderer pointed at its internal target, which freezes the canvas (ADR-012).
  }

  // Scenery that belongs to the moving parts: the wheel behind its baskets, the chains things hang from, cables.
  buildSet(level) {
    if (level.wheel) { this.wheel = createWheel(level.wheel); this.scene.add(this.wheel.group); }
    for (const c of level.cables || []) { const k = createCable(c.x0, c.y0, c.x1, c.y1); this.cables.push(k); this.scene.add(k.group); }
    for (const d of level.decor || []) { const k = createDecor(d); this.cables.push(k); this.scene.add(k.group); }
    const put = (list, api) => { list.push(api); this.scene.add(api.group); };
    for (const j of level.jets || []) { const made = j.ay > 0 ? createGeyser(j, this.theme) : createWind(j, this.theme); made.blows = !(j.ay > 0); put(this.jets, made); }
    const wind = level.twist && level.twist.wind;
    if (wind) put(this.jets, createWind({ x: 0.3, y: 3.6, w: 11, h: 6.6, ax: wind * 3 }, this.theme, 0.8));
    (level.portals || []).forEach((p, i) => put(this.drains, createDrain(p, i)));
    for (const p of level.pickups || []) put(this.pickups, createPickup(p));
    if (level.twist && level.twist.dark) { this.dark = createDark(); this.scene.add(this.dark.group); this.dark.look(level.launcher.x, 2.4, 1, 99); }
    // ids count up in load order, so the piece a tie belongs to can be worked out from its place in the list
    let id = firstPieceId(level);
    for (const p of [...level.blocks, ...level.enemies]) {
      if (p.tie && !p.tie.hidden) {
        const chain = createChain(1), v = this.views.get(id);
        // where on the piece the chain is hooked: straight below its anchor, at the top edge
        const hook = v ? { x: p.tie.x - v.x, y: Math.min(v.hh, p.tie.y - v.y) } : { x: 0, y: 0 };
        chain.mesh.position.z = -0.06; this.scene.add(chain.mesh);
        this.ties.push({ id, chain, x: p.tie.x, y: p.tie.y, hook });
      }
      id++;
    }
  }

  updateSet(dt, t) {
    if (this.wheel) {
      const w = this.level.wheel, b = this.views.get(this.level.statics.length + (this.level.bumpers || []).length + 1);
      if (b) this.wheel.turn(Math.atan2(b.holder.position.y - w.cy, b.holder.position.x - w.cx));
    }
    for (const c of this.cables) c.update(dt, t);
    const now = this.session.frame * DT;
    for (const j of this.jets) {
      j.update(dt, t, now);
      // a geyser that comes on is heard, and so is a gust
      if (j.up != null) { const on = j.up > 0.5; if (on && j.wasOn === false) this.audio.play(j.blows ? 'gust' : 'geyser_on', { gain: j.blows ? 0.6 : 0.7 }); j.wasOn = on; }
    }
    // the storm world: lightning now and then, and its thunder a moment later. Never where motion is reduced.
    if (this.theme === 4 && !this.reduced && this.env && this.env.flash) {
      this.stormT -= dt;
      if (this.stormT <= 0) { this.stormN++; this.stormT = 6.5 + ((this.stormN * 3.7) % 5); this.env.flash(); this.thunderT = 0.35 + ((this.stormN * 1.3) % 0.6); }
      if (this.thunderT >= 0) { this.thunderT -= dt; if (this.thunderT < 0) this.audio.play(this.stormN % 2 ? 'thunder' : 'thunder_2', { gain: 0.5 }); }
    }
    if (this.windy && !this.ended) {
      this.gustT -= dt;
      if (this.gustT <= 0) { this.gustN++; this.gustT = 4.5 + ((this.gustN * 2.3) % 3); this.audio.play('gust', { gain: 0.55 }); }
    }
    for (const d of this.drains) d.update(dt, t);
    for (const p of this.pickups) p.update(dt, t);
    for (const c of this.ties) {
      const v = this.views.get(c.id);
      c.chain.mesh.visible = !!v;
      if (!v) continue;
      const a = v.holder.rotation.z, ca = Math.cos(a), sa = Math.sin(a);
      c.chain.span(c.x, c.y, v.holder.position.x + ca * c.hook.x - sa * c.hook.y, v.holder.position.y + sa * c.hook.x + ca * c.hook.y);
    }
  }

  /** A King who has just stopped a throw laughs, but not every time. */
  gloat() {
    if (this.time - this.gloatAt < GLOAT_EVERY) return;
    this.gloatAt = this.time; this.audio.play('king_laugh', { gain: 0.9 });
  }

  // A thrower's voice. Never two on top of each other, except when it matters.
  voice(kind, mood, gain = 0.8, force = false) {
    if (!force && this.time - this.lastVoice < 0.35) return;
    this.lastVoice = this.time; if (this.said.length < 40) this.said.push(`${WHO[kind]} ${mood}`);
    const big = kind >= 4 ? 0.82 : 1;                            // the two bonus throwers sound larger
    this.audio.play(`voice_${WHO[kind] || 'monkey'}_${mood}`, { gain, pitch: big });
  }

  refreshAmmo() {
    const s = this.session;
    this.ui.setTray(s.remaining(), s.phase === 'aim' && !this.ended ? s.currentKind : -1);
  }

  // Lights out: the searchlight follows what flies, goes where the aim points, and otherwise sweeps the set.
  moveLight(dt, lead) {
    if (!this.dark) return;
    if (lead) this.dark.look(lead.holder.position.x, lead.holder.position.y, dt, 14);
    else if (this.aim.active && this.aimEnd) this.dark.look(this.aimEnd.x, this.aimEnd.y, dt, 7);
    else if (this.session.phase !== 'flight') { const s = this.time * 0.55; this.dark.look(1.3 + 2.6 * Math.sin(s), 2.1 + 1.5 * Math.sin(s * 1.7), dt, 2.2); }
  }

  // Something in a bubble was caught: a spare terd joins the end of the line with its thrower, a star is points.
  catchPickup(p, i) {
    const api = this.pickups[i];
    this.caught++;
    if (api) api.group.visible = false;
    if (this.fx) { this.fx.stars(p.x, p.y, 9, 6.5); this.fx.puff(p.x, p.y, 0.6, 3, 0xfff6c8); }
    this.vfx.ring(p.x, p.y, 1.1);
    this.audio.play('bubble_pop'); this.audio.play('star', { pitch: 1.25 }); this.buzz(20);
    if (p.k === 'terd') {
      const thrower = createAnimal(p.kind);
      if (!thrower.flat) thrower.group.rotation.y = ANIMAL_YAW;
      const c = { api: thrower, kind: p.kind, x: 0, y: 0, z: 0, s: 1, slot: 99, gone: false };
      this.scene.add(thrower.group); this.crew.push(c); this.placeCrew(c, this.crew.length - 1, true);
      this.popup(p.x, p.y + 0.4, '+1 throw', true); this.refreshAmmo();
    } else this.popup(p.x, p.y + 0.4, '+' + STAR_POINTS.toLocaleString('en-US'), true);
  }

  // The terd waiting in the thrower's hand.
  makePouch() {
    const kind = this.session.currentKind;
    if (kind < 0) { this.pouch = null; return; }
    const api = createTerd(kind);
    const holder = new THREE.Group();
    holder.add(api.group);
    holder.scale.setScalar(TERD_VISUAL * ((this.level.twist && this.level.twist.size) || 1));
    const { x, y } = this.level.launcher;
    holder.position.set(x + HOLD_DX, y + HOLD_DY, 0.3);
    this.scene.add(holder);
    this.pouch = { id: 0, cls: CLASS.projectile, kind, shape: 1, hw: TERD_INFO[kind].radius, hh: TERD_INFO[kind].radius, api, holder, x: x + HOLD_DX, y: y + HOLD_DY, a: 0, px: x + HOLD_DX, py: y + HOLD_DY, pa: 0, vx: 0, vy: 0, hp: 1, flags: 0, dmg: 0, seen: 0 };
  }

  // Where crew member i stands relative to whose turn it is.
  placeCrew(c, i, snap) {
    const lx = this.level.launcher.x, gy = this.level.launcher.y - HAND_Y;
    const rel = i - this.turn;
    let x, z, s, vis = true;
    // Only the thrower is on stage (the tray shows what is left). It stands behind the terd it holds (z < 0)
    // so the terd stays visible in front of it. Those waiting stand just off the left edge.
    // A painted thrower stands so that its hand rests just behind the launch point.
    const stand = c.api.flat ? lx - 0.12 - c.api.handRest.x : lx - 1.6;
    if (rel === 0) { x = stand; z = ART.flat ? -0.2 : -0.5; s = THROWER_SCALE; }
    else if (rel > 0) { x = stand - 3.2; z = ART.flat ? -0.2 : -0.5; s = WAIT_SCALE; vis = false; }
    else { x = stand - 4.4; z = ART.flat ? -0.25 : -1.0; s = WAIT_SCALE; }
    if (c.slot !== rel) { if (!snap && vis) c.api.play('hop'); c.slot = rel; }
    c.tx = x; c.tz = z; c.ts = s; c.vis = vis; c.ty = gy;
    if (snap || !vis) { c.x = x; c.y = gy; c.z = z; c.s = s; c.gone = rel < 0; }
  }

  // ------------------------------------------------------------------ body views
  makeView(b, i) {
    const cls = b[i + 1], kind = b[i + 2], shape = b[i + 3], hw = b[i + 7], hh = b[i + 8];
    let api;
    if (cls === CLASS.static) {
      const mover = this.level.movers && this.level.movers[b[i] - 1 - this.level.statics.length - (this.level.bumpers || []).length];
      api = createStatic(hw * 2, hh * 2, this.theme, kind, b[i + 5] - hh, mover && mover.skin);
    }
    else if (cls === CLASS.block) api = createBlock(kind, shape, hw * 2, hh * 2);
    else if (cls === CLASS.enemy) {
      const move = this.bossOf.get(b[i]) || 0, extra = createBossFx(move, this.theme);
      api = createEnemy(kind, move);
      if (extra) { this.scene.add(extra.group); this.bossFx.set(b[i], extra); }
    }
    else api = createTerd(kind);
    const holder = new THREE.Group();
    holder.add(api.group);
    if (cls === CLASS.projectile && kind < 6) holder.scale.setScalar(TERD_VISUAL * (hw / TERD_INFO[kind].radius));
    this.scene.add(holder);
    const x = b[i + 4], y = b[i + 5], a = b[i + 6];
    return { id: b[i], cls, kind, shape, hw, hh, api, holder, x, y, a, px: x, py: y, pa: a, vx: 0, vy: 0, hp: 1, flags: 0, dmg: 0, seen: 0 };
  }

  dropView(v) {
    const extra = this.bossFx.get(v.id);
    if (extra) { this.scene.remove(extra.group); extra.dispose(); this.bossFx.delete(v.id); }
    if (this.fx) this.fx.release(v.api.group);
    this.scene.remove(v.holder);
    if (v.api.dispose) v.api.dispose();
  }

  syncBodies() {
    const b = this.core.bodies, n = this.core.bodyCount;
    this.stamp++;
    for (let k = 0; k < n; k++) {
      const i = k * STRIDE_BODY, id = b[i];
      let v = this.views.get(id);
      if (!v) { v = this.makeView(b, i); this.views.set(id, v); }
      else { v.px = v.x; v.py = v.y; v.pa = v.a; }
      const pvx = v.vx, pvy = v.vy;
      v.x = b[i + 4]; v.y = b[i + 5]; v.a = b[i + 6]; v.hp = b[i + 9]; v.vx = b[i + 10]; v.vy = b[i + 11]; v.flags = b[i + 13]; v.fuse = b[i + 15]; v.seen = this.stamp;
      if (v.cls === CLASS.block) {
        const lvl = v.hp > 0.66 ? 0 : v.hp > 0.33 ? 1 : 2;
        if (lvl !== v.dmg) {
          v.dmg = lvl; v.api.setDamage(lvl);
          if (this.fx && lvl > 0 && v.api.sprite) this.fx.chips(v.api.sprite.name, v.x, v.y, v.hw * 2, v.hh * 2, v.a, 3);
        }
      } else if (v.cls === CLASS.projectile && v.api.squash) {
        // a sudden change of velocity is a hit: the terd squashes against whatever it struck
        // (not the first step of a throw or of a newly split piece, which starts from a view at rest)
        const jolt = Math.hypot(v.vx - pvx, v.vy - pvy);
        if ((pvx !== 0 || pvy !== 0) && jolt > 3.5) {
          v.api.squash(jolt / 12);
          // bounces after the first hit
          if ((v.flags & BODY_FLAG.spent) && v.kind < 6 && this.time - (v.boingAt || -1) > 0.12) { v.boingAt = this.time; this.audio.play('boing', { gain: clamp(jolt / 14, 0.2, 0.8), pitch: 1.25 - v.hw }); }
        }
      }
    }
    for (const [id, v] of this.views) if (v.seen !== this.stamp) { this.dropView(v); this.views.delete(id); }
  }

  // Between throws the whole set stays in view, exactly as wide as while aiming: the sets are narrow enough for a
  // phone held upright, so nothing has to be cropped to see it large.
  frameIdle(lambda = 2.2) {
    const ow = this.rig.x1 - this.rig.x0, w = ow;
    this.rig.focus(this.rig.x1 - w / 2, w, this.idleTop, lambda);
  }

  // ------------------------------------------------------------------ input intents
  buzz(pattern) {
    if (!this.haptics) return;                                 // its own switch in Settings; not tied to reduced motion
    try { if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(pattern); } catch (e) { /* no vibration here */ }
  }

  startAim(keys) {
    const a = this.aim;
    a.active = true; a.keys = keys; a.full = false; a.lastCreak = 0;
    if (this.introT > 0) { this.introT = 0; if (this.onReady) this.onReady(); }
    this.ui.showFinger(false);
    this.rig.toOverview(6.5);
  }

  pointerDown(px, py) {
    if (this.mode !== 'level' || this.paused || this.ended || this.frozen || this.thinking) return;
    // a recorded game plays itself: a tap only hurries it along, or lets it run at its own pace again
    if (this.player) { this.fast = !this.fast; return; }
    if (this.session.phase === 'aim' && this.pouch) {
      const a = this.aim;
      a.sx = px; a.sy = py; a.power = 0; a.armed = false;
      a.maxPx = dragRange(this.rig.w, this.rig.h, px, py);
      this.follow.reset(); this.follow.push(px, py, this.clockMs);
      this.startAim(false);
    } else if (this.session.phase === 'flight') {
      this.tapOrSkip();
    }
  }

  // The aim comes from the steadied finger position, never from the raw one.
  readAim() {
    const a = this.aim, f = this.follow.settle(this.clockMs);
    const r = aimFromDrag(f.x - a.sx, f.y - a.sy, a.maxPx, a.angle);
    a.angle = r.angle; a.power = r.power;
    if (Math.abs(a.power - a.lastCreak) > 0.14) {
      a.lastCreak = a.power;
      this.audio.play('stretch', { pitch: 0.8 + a.power * 0.7, gain: 0.5 });
    }
    if (a.power >= 1 && !a.full) this.buzz(8);                 // a tick in the hand at full power
    a.full = a.power >= 1;
    const band = pullBand(a.sx, a.sy, f.x, f.y, a.maxPx), live = shouldFire(a.power);
    a.armed = a.armed || live;
    // back inside the ring after having pulled out of it: letting go now calls the throw off, and the ring says so
    this.ui.setPull(a.sx, a.sy, band.x, band.y, a.maxPx, a.power, live, a.armed && !live, FIRE_THRESHOLD);
  }

  pointerMove(px, py) {
    if (!this.aim.active || this.aim.keys) return;
    this.follow.push(px, py, this.clockMs);
    this.readAim();
  }

  // The shot is not taken from the last finger position: the follower decides whether the final movement was
  // the twitch of lifting off (then the aim from just before it counts) or part of the aim (then where it let go).
  pointerUp() {
    const a = this.aim;
    if (!a.active || a.keys) return;
    const f = this.follow.release(this.clockMs);
    const r = aimFromDrag(f.x - a.sx, f.y - a.sy, a.maxPx, a.angle);
    a.angle = r.angle; a.power = r.power;
    if (!shouldFire(a.power)) { this.cancelAim(a.armed); return; }
    a.active = false;
    this.fire(a.angle, a.power);
  }

  /** Ends an aim without a throw. `said`: the player called it off on purpose, so it is confirmed in a word and a sound. */
  cancelAim(said = false) {
    const a = this.aim, was = a.active;
    a.active = false; a.keys = false; a.power = 0; a.lastCreak = 0; a.armed = false;
    this.hideAim(); this.ui.setPull(null);
    if (was && this.mode === 'level' && !this.ended && this.session.phase === 'aim') this.frameIdle(1.6);
    if (was && said) { this.cancels++; this.audio.play('ui_tap', { gain: 0.6, pitch: 0.8 }); this.ui.setHint('Throw called off.'); this.hintT = 1.4; }
  }
  /** Calls off the throw that is being aimed: a second finger, the right mouse button, Esc. True if there was one. */
  abortAim() {
    if (!this.aim.active) return false;
    this.cancelAim(true);
    return true;
  }

  // Keyboard: arrows turn the aim and set the power, starting from the last throw's power.
  keyAim(dAngle, dPower) {
    if (this.mode !== 'level' || this.paused || this.ended || this.frozen || this.player || this.session.phase !== 'aim' || !this.pouch) return false;
    const a = this.aim;
    if (a.active && !a.keys) return false;                     // a finger is already aiming
    if (!a.active) { a.power = Math.max(KEY_MIN_POWER, a.lastPower); this.startAim(true); }
    const r = nudgeAim(a.angle, a.power, dAngle, dPower);
    a.angle = r.angle; a.power = r.power;
    return true;
  }

  keyFire() {
    const a = this.aim;
    if (!a.active || !a.keys) return false;
    a.active = false; a.keys = false;
    return !!this.fire(a.angle, a.power);
  }

  tap() {
    if (this.mode !== 'level' || this.session.phase !== 'flight') return false;
    const ok = this.session.tap();
    if (ok) { this.tapCue = false; this.ui.showTapCue(null); }
    return ok;
  }

  // A tap while a terd is out: its trick if it still has one, otherwise hurry the world along until the next throw.
  tapOrSkip() {
    if (this.mode !== 'level' || this.paused || this.ended || this.player || this.session.phase !== 'flight') return false;
    if (this.tap()) return true;
    if (!this.fast) { this.fast = true; this.audio.play('ui_tap', { gain: 0.5, pitch: 1.3 }); }
    return false;
  }

  setSkip(state) {
    if (state === this.skipShown) return;
    this.skipShown = state;
    this.ui.showSkip(state);
  }

  // The tray: bring another terd (and its thrower) to the front. Only while aiming.
  selectAmmo(kind) {
    if (this.mode !== 'level' || this.paused || this.ended || this.thinking) return false;
    const s = this.session;
    if (s.phase !== 'aim' || s.currentKind === kind || !s.select(kind)) return false;
    this.clearHint();                                     // the advice was for the terd that was in hand
    const from = this.crew.findIndex((c, i) => i >= this.turn && c.kind === kind);
    if (from > this.turn) { const [c] = this.crew.splice(from, 1); this.crew.splice(this.turn, 0, c); }
    this.crew.forEach((c, i) => this.placeCrew(c, i, false));
    this.cancelAim();
    if (this.pouch) this.dropView(this.pouch);
    this.makePouch();
    this.refreshAmmo();
    this.voice(kind, 'pick', 0.9, true);
    this.ui.setHint(ABILITY_TIP[TERD_INFO[kind].ability] || ''); this.hintT = 3;
    return true;
  }

  fire(angle, power) {
    if (this.mode !== 'level' || this.ended || this.thinking || this.session.phase !== 'aim' || !this.pouch) return 0;
    const kind = this.session.currentKind;
    const id = this.session.fire(angle, power);
    if (!id) return 0;
    const v = this.pouch; this.pouch = null;
    v.id = id; v.flags = BODY_FLAG.active;
    this.views.set(id, v);
    this.shots++;
    this.aim.active = false; this.aim.keys = false; this.aim.lastPower = power; this.aim.power = 0; this.aim.lastCreak = 0;
    this.hideAim(); this.hideDots(this.trailDots); this.trailN = 0; this.trailTick = 0; this.clearHint();
    this.ui.setPull(null); this.fast = false; this.waitT = 0;
    this.buzz(12);
    const c = this.crew[this.turn];
    if (c) { c.api.setAim(0, 1, 0, null); c.api.play('throw'); }
    this.audio.play('launch', { gain: 0.6 + power * 0.4 }); this.audio.play('fart', { pitch: 0.9 + power * 0.3 });
    this.voice(kind, 'throw', 1, true); this.audio.play('whoosh', { gain: 0.5 });
    this.kills = 0;
    this.rig.addTrauma(0.08 + power * 0.08);
    this.ui.fadeHint(); this.ui.showFinger(false); this.hintT = 0;
    this.tapCue = !!TERD_INFO[kind].ability;
    this.ui.showTapCue(TERD_INFO[kind].ability);
    this.refreshAmmo();
    if (this.onShot) this.onShot(this.shots);
    return id;
  }

  /** Numbers for the tests: where the thrower's hand is, how far its arm has turned, which effects are alive. */
  motion() {
    const th = this.crew[this.turn], out = { hand: null, arm: 0, pieces: 0, stains: 0, ambient: null, fast: this.fast };
    if (th && th.api.hand) { th.api.hand(_v3); out.hand = [_v3.x, _v3.y]; out.arm = th.api.limbAngle ? th.api.limbAngle() : 0; }
    if (this.fx) Object.assign(out, this.fx.count());
    if (this.env && this.env.info) out.ambient = this.env.info();
    out.pops = this.pops; out.splashes = this.splashes; out.warps = this.warps; out.caught = this.caught; out.light = this.dark ? this.dark.at() : null; out.jets = this.jets.map((j) => (j.up == null ? null : j.up)); out.bossActs = this.bossActs; out.heard = this.heard.slice(); out.boss = [...this.bossFx.values()].map((f) => f.group.visible); out.said = this.said.slice(); out.ppu = this.rig.ppu;
    out.cancels = this.cancels; out.aiming = !!this.aim.active;
    out.hint = this.hint ? { angle: this.hint.angle, power: this.hint.power, tapFrame: this.hint.tapFrame, dots: this.hint.n - 1, tapAt: this.hint.tapAt } : null; out.thinking = this.thinking;
    out.fidget = th && th.api.doing ? th.api.doing() : null; out.wheel = this.wheel ? this.wheel.angle() : null;
    // the screen rectangle of everything that can be hit, islands included
    out.fit = [1e9, 1e9, -1e9, -1e9];
    for (const v of this.views.values()) {
      if (v.cls === CLASS.projectile) continue;
      for (const s of [-1, 1]) { this.rig.worldToScreen(v.x + s * v.hw, v.y + s * v.hh, _scr); out.fit = [Math.min(out.fit[0], _scr.x), Math.min(out.fit[1], _scr.y), Math.max(out.fit[2], _scr.x), Math.max(out.fit[3], _scr.y)]; }
    }
    return out;
  }

  // ------------------------------------------------------------------ feel helpers
  hitstop(seconds) { if (!this.reduced) this.hitstopT = Math.max(this.hitstopT, seconds); }
  popup(x, y, text, big) {
    this.rig.worldToScreen(x, y, _scr);
    this.ui.popup(_scr.x, _scr.y, text, big);
  }
  hideDots(im) { for (let i = 0; i < im.count; i++) im.setMatrixAt(i, _hide); im.instanceMatrix.needsUpdate = true; }
  hideAim() { this.hideDots(this.aimDots); this.hideDots(this.aimBack); }

  /**
   * Shows a throw the Coach suggests: its arc in gold, and a larger dot where the tap belongs. It stays until the
   * next throw or until another terd is taken in hand. The arc is the game's own preview, so wind and jets count.
   */
  showHint(shot) {
    this.clearHint(true);
    if (this.mode !== 'level' || !this.pouch || !shot) return;
    const lx = this.level.launcher.x, ly = this.level.launcher.y, EVERY = 3;
    const { vx, vy } = launchVelocity(this.pouch.kind, shot.angle, shot.power);
    const pts = this.core.predict(lx, ly, vx, vy, (AIM_DOTS + 1) * EVERY, EVERY);
    let n = Math.min(AIM_DOTS + 1, pts.length / 2);
    for (let i = 1; i < n; i++) if (pts[i * 2 + 1] <= 0.05 && (pts[i * 2] < this.edge || pts[i * 2 + 1] < LIQUID_TOP)) { n = i + 1; break; }
    const tapAt = shot.tapFrame == null || shot.tapFrame < 0 ? -1 : Math.min(n - 1, Math.max(1, Math.round(shot.tapFrame / EVERY)));
    this.hint = { angle: shot.angle, power: shot.power, tapFrame: shot.tapFrame ?? -1, kind: this.pouch.kind, pts, n, tapAt, t: 0 };
  }
  /** Puts the arc away. `quiet`: another one is about to take its place, so nobody needs to be told. */
  clearHint(quiet = false) {
    if (!this.hint) return;
    this.hint = null; this.hideDots(this.hintDots); this.hideDots(this.hintBack);
    if (!quiet && this.onHintGone) this.onHintGone();
  }
  /** The gold arc breathes, so it is not taken for the player's own, and steps back while the player is aiming. */
  drawHint(dtReal) {
    const h = this.hint;
    if (!h) return;
    h.t += dtReal;
    const back = this.aim.active ? 0.55 : 1;
    if (this.hintDots.material.opacity !== back) { this.hintDots.material.opacity = back; this.hintBack.material.opacity = 0.8 * back; }
    for (let i = 0; i <= AIM_DOTS; i++) {
      if (i >= 1 && i < h.n) {
        const wave = this.reduced ? 1 : 0.86 + 0.14 * Math.sin(h.t * 4 - i * 0.55), s = (i === h.tapAt ? 2.1 : 1) * wave * (1 - 0.35 * (i / h.n));
        _m.makeScale(s, s, s); _m.setPosition(h.pts[i * 2], h.pts[i * 2 + 1], 0.8); this.hintDots.setMatrixAt(i, _m);
        _m.setPosition(h.pts[i * 2], h.pts[i * 2 + 1] - 0.02, 0.76); this.hintBack.setMatrixAt(i, _m);
      } else { this.hintDots.setMatrixAt(i, _hide); this.hintBack.setMatrixAt(i, _hide); }
    }
    this.hintDots.instanceMatrix.needsUpdate = true; this.hintBack.instanceMatrix.needsUpdate = true;
  }

  /**
   * The stage stands still and takes no throws: the Workshop builds on it. The camera shows the building site up to
   * `top`, in the part of the screen that `insets` (pixels taken by panels on each side) leave free.
   */
  freeze({ x0 = -2.7, x1 = 6.5, top = 8.2, insets = null, snap = true } = {}) {
    this.frozen = true; this.introT = 0; this.cancelAim();
    this.ui.showFinger(false); this.ui.showTapCue(null);
    // the thrower's cliff is just off the left edge: the room to build takes all the width
    this.rig.frameWithin(x0, x1, top, insets || {});
    if (snap) this.rig.snap();
  }

  /** Plays a recorded game back on the stage that is loaded: its throws and taps come from the tape. */
  watch(tape) {
    this.player = new TapePlayer(tape);
    this.hands = { fire: (a, p) => this.fire(a, p), tap: () => this.tap(), select: (k) => this.selectAmmo(k) || this.session.currentKind === k };
  }

  // ------------------------------------------------------------------ simulation step
  stepOnce() {
    const s = this.session;
    if (this.player) {
      this.player.act(s, this.hands);
      // the waits between throws are hurried through
      if (!this.ended && s.phase === 'aim') this.fast = this.player.wait(s) > 24;
      // A tape that does not fit, or one whose game was never finished: the show is over. A game that is going to
      // end by itself (the last toilet is still falling) is left to do so.
      if (this.player.over(s)) { const failed = this.player.failed; this.player = null; this.fast = false; this.ended = true; this.reported = true; this.onTapeEnd?.(failed); }
    }
    const before = s.phase;
    const count = s.step();
    if (count) this.handleEvents(count);
    this.syncBodies();
    s.pickups.forEach((p, i) => { if (p.taken && !p.seen) { p.seen = true; this.catchPickup(p, i); } });
    // trails for everything still flying, and breadcrumbs of the main shot
    let lead = null;
    for (const v of this.views.values()) {
      if (v.cls !== CLASS.projectile || (v.flags & BODY_FLAG.spent)) continue;
      this.vfx.trail(v.x, v.y, v.vx, v.vy, v.kind);
      if (!lead || (v.flags & BODY_FLAG.active)) lead = v;
    }
    if (lead && this.trailN < TRAIL_DOTS && ++this.trailTick % 3 === 0) {
      _m.makeScale(1, 1, 1); _m.setPosition(lead.x, lead.y, 0.88);
      this.trailDots.setMatrixAt(this.trailN++, _m); this.trailDots.instanceMatrix.needsUpdate = true;
    }
    if (before === 'flight' && s.phase === 'aim') this.readyNext();
    if (s.result && !this.ended) this.finish(s.result);
  }

  readyNext() {
    const prev = this.crew[this.turn];
    this.turn = Math.min(this.session.ammoIndex, this.crew.length - 1);
    const next = this.crew[this.turn];
    this.crew.forEach((c, i) => this.placeCrew(c, i, false));
    // the same kind of animal throws again: it simply stays where it is
    if (prev && next && prev !== next && prev.kind === next.kind && !this.session.result) { next.x = prev.x; next.y = prev.y; next.z = prev.z; next.s = prev.s; prev.gone = true; }
    // a throw that got nobody: the toilets have a little dance, and a giggle
    if (!this.kills && !this.ended) {
      let n = 0;
      for (const v of this.views.values()) if (v.cls === CLASS.enemy && v.api.phew) { v.api.phew(); n++; }
      if (n) this.audio.play('toilet_giggle', { gain: 0.8 });
    }
    this.makePouch();
    this.frameIdle(2.2);
    this.tapCue = false; this.ui.showTapCue(null);
    this.fast = false; this.waitT = 0;
    this.refreshAmmo();
  }

  finish(result) {
    this.ended = true; this.endT = result.won ? 1.7 : 1.2;
    this.cancelAim();
    this.tapCue = false; this.ui.showTapCue(null);
    this.refreshAmmo();
    this.fast = false; this.waitT = 0;
    for (const c of this.crew) if (!c.gone) c.api.play(result.won ? (c.slot === 0 ? 'flip' : 'cheer') : 'sad');
    const last = this.crew[this.turn];
    this.voice(last ? last.kind : 0, result.won ? 'happy' : 'sad', 1, true);
    if (!result.won) this.audio.play('toilet_giggle', { gain: 0.9 });
    if (result.won) {
      this.vfx.confetti(this.level.launcher.x, 3.4); this.vfx.confetti(this.rig.cx + 2, 5);
      if (this.fx) { this.fx.stars(this.level.launcher.x, 2.6, 8, 7); this.fx.stars(this.rig.cx + 2, 4.5, 8, 7); }
      this.buzz([18, 50, 18, 50, 40]);
      this.rig.toOverview(1.6);
    }
  }

  handleEvents(count) {
    const ev = this.core.events;
    for (let k = 0; k < count; k++) {
      const i = k * STRIDE_EVENT;
      const type = ev[i], x = ev[i + 1], y = ev[i + 2], a = ev[i + 3], b = ev[i + 4], c = ev[i + 5], d = ev[i + 6], id = ev[i + 7];
      switch (type) {
        case EVT.IMPACT: {
          const clsA = b >> 3, kindA = b & 7, clsB = c >> 3, kindB = c & 7;
          const mat = clsA === CLASS.block ? kindA : clsB === CLASS.block ? kindB : -1;
          if (mat >= 0) this.audio.play(HIT_SOUND[mat], { gain: 0.25 + 0.75 * a });
          // a bumper ring was hit: it swells and boings
          const springy = (cls, kind) => cls === CLASS.static && (kind === STATIC.bumper || kind === STATIC.pad);
          if (springy(clsA, kindA) || springy(clsB, kindB)) {
            let near = null, best = 9;
            for (const v of this.views.values()) if (springy(v.cls, v.kind)) { const q = Math.hypot(v.x - x, v.y - y) - v.hw; if (q < best) { best = q; near = v; } }
            if (near && near.api.hit) near.api.hit();
            this.audio.play(near && near.kind === STATIC.pad ? 'sproing' : 'boing', { gain: 1 }); if (this.fx) this.fx.stars(x, y, 4, 5);
          }
          const blade = (cls, kind) => cls === CLASS.static && kind === STATIC.rotor;
          if (blade(clsA, kindA) || blade(clsB, kindB)) this.audio.play('blade_hit', { gain: 0.35 + 0.65 * a });
          // chips fly off whatever was struck hard but did not break
          if (this.fx && a > 0.4 && mat >= 0) this.fx.chips(mat === 1 ? 'ice' : mat === 2 ? 'stone' : 'crate', x, y, 0.8, 0.8, 0, a > 0.75 ? 5 : 3);
          if (a > 0.3 && y < 0.6) { if (this.fx) this.fx.puff(x, Math.max(0.12, y), 0.4 + 0.45 * a, 2); else this.vfx.dust(x, Math.max(0.05, y), a); }
          else if (a > 0.55 && this.fx) this.fx.puff(x, y, 0.3 + 0.3 * a, 1);
          if (a > 0.7) this.rig.addTrauma(0.1 * a);
          break;
        }
        case EVT.DAMAGE: {
          // acid ticks arrive every frame with tiny amounts: only real hits get the squash and the squeak
          if (c === CLASS.enemy && a > 1.5) {
            const v = this.views.get(id);
            if (v) v.api.hit(clamp(a / 18));
            const lost = d === ENEMY.bucket && b < BUCKET_OFF && b > 0 && v && v.api.loseBucket ? v.api.loseBucket() : null;
            if (lost) { if (this.fx) { this.fx.shatter(lost.name, x, y + lost.oy, lost.w, lost.h, v.a + Math.PI, { cols: 3, rows: 2, power: 5 }); this.fx.stars(x, y + 0.6, 4, 5); } this.audio.play('bonk', { gain: 0.9 }); this.popup(x, y + 0.8, 'BONK', false); }
            this.audio.play('enemy_hit', { gain: 0.4 + clamp(a / 30) * 0.6 });
            if (d === ENEMY.toilet && a > 6 && this.bossOf.has(id) && this.time - this.ouchAt > OUCH_EVERY) { this.ouchAt = this.time; this.audio.play('king_ouch', { gain: 0.9 }); }
          }
          break;
        }
        case EVT.BREAK: {
          const v = this.views.get(id);
          if (this.fx && v && v.api.sprite) {
            // the block flies apart in pieces of its own painting, with a puff of dust
            const w = v.hw * 2, h = v.hh * 2, long = Math.max(w, h) / Math.min(w, h);
            const cols = w >= h ? (long > 2.2 ? 4 : 2) : 2, rows = h > w ? (long > 2.2 ? 4 : 2) : 2;
            this.fx.shatter(v.api.sprite.name, x, y, w, h, d, { cols, rows, power: 3.4, tint: b === 1 ? 0xeafcff : 0xffffff });
            this.fx.puff(x, y, 0.5 + 0.25 * Math.min(2, Math.max(w, h)), 2, b === 1 ? 0xdff6ff : 0xffffff);
            if (b === 1) this.fx.shards(x, y, 4 + Math.round(2 * Math.max(w, h)), 5.5);
          } else this.vfx.debris(x, y, b, c, v ? v.hw * 2 : 1, v ? v.hh * 2 : 1, d);
          this.audio.play(BREAK_SOUND[b] || BREAK_SOUND[0]);
          if (a > 0) this.popup(x, y, '+' + a, false);
          this.rig.addTrauma(b === MAT.plunger ? 0.05 : 0.15);
          break;
        }
        case EVT.KILL: {
          this.kills++;
          const v = this.views.get(id), sp = this.fx && v && v.api.sprite ? v.api.sprite() : null;
          if (sp) {
            // the toilet bursts into pieces of itself, in a puff and a ring of stars, and splashes
            const ca = Math.cos(v.a), sa = Math.sin(v.a), [cols, rows] = SHATTER[b] || SHATTER[0];
            this.fx.shatter(sp.name, x + ca * sp.ox - sa * sp.oy, y + sa * sp.ox + ca * sp.oy, sp.w, sp.h, v.a, { cols, rows, power: b === 3 ? 6 : 4.6 });
            this.fx.puff(x, y, b === 3 ? 1.5 : 0.95, b === 3 ? 6 : 4);
            this.fx.stars(x, y + 0.2, b === 3 ? 12 : 6, b === 3 ? 8 : 5.5);
            this.vfx.splat(x, y, 1, 0, 1, b === 3 ? 1 : 0.7);
          } else this.vfx.poof(x, y, b);
          this.buzz(b === 3 ? 45 : 20);
          this.audio.play(DIE_SOUND[b] || DIE_SOUND[0]);
          if (b === ENEMY.cabin) { for (const k of this.cables) if (k.twang) k.twang(0.5); this.audio.play('twang'); this.audio.play('enemy_die_toilet'); if (this.fx) { this.fx.shards(x, y, 10, 7); this.fx.puff(x, y, 1.6, 6); } }
          if (b === 3) this.audio.play('king_roar', { pitch: 1.2 });
          if (this.turn < this.crew.length) this.voice(this.crew[this.turn].kind, 'happy', 0.9);
          this.popup(x, Math.max(y, -0.9) + 0.4, '+' + a, true);
          this.rig.addTrauma(b >= 3 ? 0.8 : 0.3);
          this.hitstop(b === 3 ? 0.12 : 0.07);
          this.ui.killFoe(b);
          for (const m of this.crew) if (!m.gone) m.api.play(b >= 3 ? 'flip' : 'cheer');
          if (this.session.enemiesAlive === 0 && !this.reduced) this.slowT = 0.85;
          break;
        }
        case EVT.EXPLOSION: {
          if (b < 5 && this.fx) {
            // a terd at the end of its bounce
            this.pops++;
            this.fx.burst(x, y, b, a); this.fx.puff(x, y, 0.5 + 0.35 * a, 3); this.vfx.splat(x, y, b, 0, 1, 1); this.vfx.ring(x, y, a * 0.9);
            this.audio.play('terd_pop', { pitch: 1.35 - a * 0.25 });
            this.rig.addTrauma(0.12 + 0.12 * a); this.buzz(14);
            break;
          }
          if (this.fx) this.fx.blaze(x, y, a);
          if (b === SOURCE_TNT) { this.audio.play('explosion', { pitch: 0.8 }); if (this.fx) this.fx.puff(x, y, 1.7, 6, 0xd8c4b8); }
          this.vfx.explosion(x, y, a);
          if (this.fx) { this.fx.puff(x, y, 0.9 + 0.4 * a, 5, 0xfff0d0); this.fx.stars(x, y, 5, 7); }
          this.buzz(35);
          this.audio.play('explosion');
          this.rig.addTrauma(0.7);
          this.hitstop(0.09);
          this.ui.flash(0.45);
          break;
        }
        case EVT.SPLAT: {
          this.vfx.splat(x, y, a, b, c, d);
          this.audio.play('splat', { gain: 0.45 + 0.55 * d });
          const v = id ? this.views.get(id) : null;
          if (v && v.cls === CLASS.block && v.kind === MAT.plunger) {
            // batted back by the King's plunger
            this.audio.play('plunger_hit'); this.popup(x, y + 0.5, 'BONK!', false); this.gloat();
            if (this.fx) this.fx.stars(x, y, 5, 6);
          } else if (v && v.cls !== CLASS.projectile) {
            const ca = Math.cos(-v.a), sa = Math.sin(-v.a), rx = x - v.x, ry = y - v.y;
            const lx = clamp(ca * rx - sa * ry, -v.hw * 0.75, v.hw * 0.75), ly = clamp(sa * rx + ca * ry, -v.hh * 0.75, v.hh * 0.75);
            if (this.fx) this.fx.stain(v.api.group, lx, ly, a, 0.03);
            else this.vfx.stain(v.api.group, lx, ly, a, v.cls === CLASS.enemy ? 0.42 : v.cls === CLASS.static ? 0.72 : 0.47);
          }
          if (this.fx) this.fx.splash(x, y, a, d);
          break;
        }
        case EVT.ABILITY: {
          const info = TERD_INFO[a];
          if (info && info.ability) this.audio.play(ABILITY_SOUND[info.ability]);
          if (info && (info.ability === 'boost' || info.ability === 'split3' || info.ability === 'slam' || info.ability === 'spray')) this.vfx.ring(x, y, 0.9);
          if (info && info.ability === 'boost') this.vfx.dust(x, y, 1);
          this.rig.addTrauma(0.12);
          break;
        }
        case EVT.ZONE: {
          this.vfx.acid(x, y, a, b);
          this.audio.play('acid');
          break;
        }
        case EVT.SPLASH: {
          this.splashes++;
          const s = clamp(0.35 + c * 0.06 + d * 0.5, 0.4, 1.3);
          if (this.fx) this.fx.plunge(x, LIQUID_TOP, this.theme, s);
          if (this.env.splash) this.env.splash(x, s);
          this.audio.play(PLUNGE_SOUND[this.theme] || 'plunge', { gain: 0.5 + 0.4 * s, pitch: 1.3 - 0.35 * s });
          break;
        }
        case EVT.WARP: {
          this.warps++;
          for (const [i, p] of (this.level.portals || []).entries()) if (Math.hypot(p.ax - x, p.ay - y) < 0.1 || Math.hypot(p.bx - x, p.by - y) < 0.1) this.drains[i].pass();
          this.audio.play('drain_in', { gain: 0.9 }); this.audio.play('drain_out', { gain: 0.9 });
          this.vfx.ring(x, y, 0.8); this.vfx.ring(a, b, 1);
          if (this.fx) this.fx.puff(a, b, 0.5, 3, 0xbff4ff);
          this.trailN = Math.min(this.trailN, TRAIL_DOTS);
          break;
        }
        case EVT.SNAP: {
          const n = this.ties.findIndex((q) => q.id === id);
          if (n >= 0) {
            const q = this.ties[n]; this.ties.splice(n, 1);
            if (this.fx) this.fx.chips('chain', q.x, (q.y + y) / 2, 0.6, 1.4, 0, 6);
            this.scene.remove(q.chain.mesh); q.chain.dispose();
          }
          this.audio.play('snap');
          if (this.fx) this.fx.stars(x, y, 4, 5);
          this.rig.addTrauma(0.2);
          break;
        }
        case EVT.BOSS: {
          // a = his move, b = what he did, c and d = details; id = the King
          const v = this.views.get(id), extra = this.bossFx.get(id), lunge = () => { if (v && v.api.lunge) v.api.lunge(); };
          this.bossActs++;
          if (a === BOSS.swat) {
            // (c, d) is where he sent it; the terd was about an arm's length that way
            const hx = x + c * 1.3, hy = y + d * 1.3;
            lunge(); this.audio.play('king_swat'); this.vfx.ring(hx, hy, 0.9); if (this.fx) this.fx.stars(hx, hy, 6, 6);
            this.popup(hx, hy + 0.5, 'BONK!', true); this.rig.addTrauma(0.3); this.gloat();
          } else if (a === BOSS.blow) {
            if (b === BOSS_DID.warn) this.audio.play('gust', { gain: 0.7, pitch: 0.7 });            // he breathes in
            else if (b === BOSS_DID.act) { this.audio.play('king_blow'); this.rig.addTrauma(0.15); }
          } else if (a === BOSS.throw) {
            if (b === BOSS_DID.act) { lunge(); this.audio.play('king_throw'); }
          } else if (a === BOSS.summon) {
            lunge(); this.audio.play('king_summon'); this.ui.addFoe(ENEMY.bucket);
            if (this.fx) { this.fx.puff(x, y, 1.0, 5); this.fx.stars(x, y, 6, 6); }
            this.popup(x, y + 1.2, 'GUARDS!', true); this.rig.addTrauma(0.25);
          } else if (a === BOSS.shield) {
            if (b === BOSS_DID.stopped) {
              if (extra) extra.hit();
              this.audio.play('shield_hit'); this.vfx.ring(x, y, 0.7); if (this.fx) this.fx.stars(x, y, 5, 6); this.gloat();
            } else if (b === 1) this.audio.play('shield_up');
            else if (b === 0) this.audio.play('shield_down');
          }
          break;
        }
        case EVT.SPENT: {
          if (a >= 5) { if (this.fx) this.fx.puff(x, y, 0.45, 2); else this.vfx.dust(x, y, 0.5); }
          break;
        }
        default: break;
      }
    }
  }

  // ------------------------------------------------------------------ frame update
  update(dtReal) {
    if (this.mode === 'menu') return;
    if (this.mode === 'title' || this.mode === 'map') { this.updateTitle(dtReal); return; }
    if (this.mode !== 'level') return;
    this.clockMs += dtReal * 1000;
    if (this.aim.active && !this.aim.keys && !this.paused) this.readAim();      // the aim point keeps closing in on a resting finger
    if (this.hitstopT > 0) this.hitstopT -= dtReal;
    if (this.slowT > 0) this.slowT -= dtReal;
    // a replay runs through its aiming a good deal faster than through its throws
    const hurry = this.fast && !this.ended ? (this.player && this.session.phase === 'aim' ? 10 : FAST) : 1;
    const scale = this.paused || this.frozen || this.thinking ? 0 : this.hitstopT > 0 ? 0.05 : (this.slowT > 0 ? 0.35 : 1) * hurry;
    const gdt = dtReal * scale;
    if (!this.paused && !this.frozen) {
      this.accum += gdt;
      const most = hurry > 3 ? 30 : hurry > 1 ? 9 : 4;
      let steps = 0;
      while (this.accum >= DT && steps < most) { this.stepOnce(); this.accum -= DT; steps++; }
      if (steps === most) this.accum = 0;
    }
    const alpha = clamp(this.accum / DT);
    this.time += gdt;
    const t = this.time;

    // bodies
    let lead = null, threat = null, bossHp = 0, scared = null;
    for (const v of this.views.values()) {
      if (v.cls === CLASS.projectile && !(v.flags & BODY_FLAG.spent)) { if (!threat || (v.flags & BODY_FLAG.active)) threat = v; }
    }
    for (const v of this.views.values()) {
      const x = lerp(v.px, v.x, alpha), y = lerp(v.py, v.y, alpha);
      v.holder.position.set(x, y, 0);
      if (v.cls === CLASS.projectile) {
        const st = this.terdState;
        st.vx = v.vx; st.vy = v.vy; st.angle = v.pa + wrapPi(v.a - v.pa) * alpha;
        st.spent = (v.flags & BODY_FLAG.spent) !== 0; st.flying = !st.spent; st.aiming = false; st.fuse = v.fuse || 0;
        v.api.update(gdt, t, st);
        if (v.flags & BODY_FLAG.active) lead = v;
      } else {
        v.holder.rotation.z = v.pa + wrapPi(v.a - v.pa) * alpha;
        if (v.cls === CLASS.block || v.cls === CLASS.static) { if (v.api.update) v.api.update(gdt, t); }
        else if (v.cls === CLASS.enemy) {
          const es = this.enemyState;
          es.hp01 = v.hp; es.vx = v.vx; es.vy = v.vy; es.x = x; es.y = y;
          if (threat) { es.threatX = threat.x; es.threatY = threat.y; es.threatDist = Math.hypot(threat.x - v.x, threat.y - v.y); }
          else { es.threatX = this.level.launcher.x; es.threatY = this.level.launcher.y; es.threatDist = 99; }
          es.gloat = this.ended && this.session.result && !this.session.result.won;
          es.power = (v.flags & BODY_FLAG.power) !== 0; es.soon = (v.flags & BODY_FLAG.soon) !== 0;
          v.api.update(gdt, t, es);
          const extra = this.bossFx.get(v.id);
          if (extra) extra.update(gdt, t, es);
          if (v.api.scared && threat && es.threatDist < 3.2) scared = scared && scared.d < es.threatDist ? scared : { d: es.threatDist, x, y, kind: v.kind, side: Math.sign(x - threat.x) || 1 };
          if (v.kind === 3) bossHp = v.hp;
        }
      }
    }
    this.updateSet(gdt, t); this.moveLight(gdt, lead || threat);
    // a terd caught by a geyser is heard as it is lifted
    const flyer = lead || threat, now = this.session.frame * DT;
    let lifted = false;
    if (flyer) for (const j of this.level.jets || []) {
      if (j.ay > 0 && Math.abs(flyer.x - j.x) < j.w / 2 && Math.abs(flyer.y - j.y) < j.h / 2 && (!j.period || (now / j.period) % 1 < j.duty)) lifted = true;
    }
    if (lifted && !this.inJet) this.audio.play('jet_lift', { gain: 0.8 });
    this.inJet = lifted;
    // the toilet in the line of fire screams once per throw, and sweats
    if (this.screamT > 0) this.screamT -= gdt;
    if (scared) {
      if (this.screamT <= 0) { this.screamT = 1.6; this.audio.play(scared.kind === 3 ? 'king_roar' : 'toilet_scream', { gain: 0.8, pitch: scared.kind === 1 ? 1.3 : scared.kind === 2 ? 1.5 : 1 }); }
      this.sweatT -= gdt;
      if (this.sweatT <= 0 && this.fx && !this.reduced) { this.sweatT = 0.09; this.fx.sweat(scared.x + scared.side * 0.2, scared.y + 0.35, scared.side); }
    }
    if (this.hasBoss && bossHp !== this.bossShown) { this.bossShown = bossHp; this.ui.setBoss(bossHp); }

    this.drawHint(dtReal);
    // the terd in hand: held at rest, wound back while aiming, with the dotted arc
    const lx = this.level.launcher.x, ly = this.level.launcher.y;
    const thrower = this.crew[this.turn];
    if (this.pouch) {
      const st = this.terdState;
      // inside the cancel ring nothing would be thrown, so no arc is promised there
      const p = this.aim.active && (this.aim.keys || shouldFire(this.aim.power)) ? this.aim.power : 0;
      const dirX = Math.cos(this.aim.angle), dirY = Math.sin(this.aim.angle);
      let px = lx + HOLD_DX - dirX * p * PULL_VISUAL, py = ly + HOLD_DY - dirY * p * PULL_VISUAL;
      if (thrower && thrower.api.hand) {
        // painted throwers: the terd sits in the hand (which leans back with the wind-up) and is drawn back a little further
        thrower.api.setAim(Math.max(p, 0.03), dirX, dirY, null);
        thrower.api.hand(_v3);
        px = _v3.x - dirX * p * 0.3; py = _v3.y - dirY * p * 0.3;
      }
      if (p > 0.02) {
        const { vx, vy } = launchVelocity(this.pouch.kind, this.aim.angle, p);
        const pts = this.core.predict(lx, ly, vx, vy, (AIM_DOTS + 1) * 3, 3);
        // the arc stops where it meets the ground, and marches toward the target
        let n = Math.min(AIM_DOTS + 1, pts.length / 2);
        for (let i = 1; i < n; i++) { const X = pts[i * 2], Y = pts[i * 2 + 1]; if (Y <= 0.05 && (X < this.edge || Y < LIQUID_TOP)) { n = i; break; }
          const k = (this.level.portals || []).findIndex((q) => Math.hypot(q.ax - X, q.ay - Y) < q.r || Math.hypot(q.bx - X, q.by - Y) < q.r);
          if (k >= 0) { n = i + 1; this.drains[k].point(); break; } }      // the arc ends in a drain, which lights up with its partner
        this.aimEnd = { x: pts[(n - 1) * 2], y: pts[(n - 1) * 2 + 1] };
        this.march = this.reduced ? 0.5 : (this.march + dtReal * MARCH_SPEED) % 1;
        for (let i = 0; i < AIM_DOTS; i++) {
          if (marchDot(pts, n, i, this.march, _dot)) {
            const s = Math.max(0.001, _dot.s);
            _m.makeScale(s, s, s); _m.setPosition(_dot.x, _dot.y, 0.9); this.aimDots.setMatrixAt(i, _m);
            _m.setPosition(_dot.x, _dot.y - 0.02, 0.86); this.aimBack.setMatrixAt(i, _m);
          } else { this.aimDots.setMatrixAt(i, _hide); this.aimBack.setMatrixAt(i, _hide); }
        }
        this.aimDots.instanceMatrix.needsUpdate = true; this.aimBack.instanceMatrix.needsUpdate = true;
      } else if (this.aim.active) this.hideAim();
      this.pouch.x = this.pouch.px = px; this.pouch.y = this.pouch.py = py;
      this.pouch.holder.position.set(px, py, 0.3);
      if (thrower && !thrower.api.hand) thrower.api.setAim(Math.max(p, 0.03), dirX, dirY, _v3.set(px, py, 0.3));
      st.vx = 0; st.vy = 0; st.angle = 0; st.flying = false; st.spent = false; st.aiming = p > 0.02;
      this.pouch.api.update(gdt, t, st);
    }

    // crew
    for (let i = 0; i < this.crew.length; i++) {
      const c = this.crew[i];
      c.x = damp(c.x, c.tx, 5, gdt); c.y = damp(c.y, c.ty, 8, gdt); c.z = damp(c.z, c.tz, 5, gdt); c.s = damp(c.s, c.ts, 6, gdt);
      if (c.slot < 0 && Math.abs(c.x - c.tx) < 0.3) c.gone = true;
      c.api.group.visible = c.vis && !c.gone;
      if (!c.api.group.visible) continue;
      c.api.group.position.set(c.x, c.y, c.z);
      c.api.group.scale.setScalar(c.s);
      if (lead) c.api.lookAt(lead.x, lead.y); else c.api.lookAt(this.rig.x1 - 2, 2.5);
      // nobody aiming: the thrower gets bored and fidgets, with noises
      if (c.slot === 0 && c.api.idle && !this.aim.active && !this.ended && this.session.phase === 'aim' && this.introT <= 0 && !this.reduced) {
        if (c.api.idle(gdt)) this.voice(c.kind, 'idle', 0.7);
      }
      c.api.update(gdt, t);
    }

    this.vfx.update(gdt, t);
    if (this.fx) this.fx.update(gdt);

    // once the terd is spent a tap hurries things along: offer it if the wait drags on, show it while it runs
    if (this.session.phase === 'flight' && !this.ended) {
      if (!lead) this.waitT += dtReal;
      this.setSkip(this.fast ? 'on' : this.waitT > 0.9 && !this.tapCue ? 'offer' : null);
    } else this.setSkip(null);

    // the TAP cue is only shown while an ability can still fire
    if (this.tapCue) {
      const f = lead || threat;
      if (this.session.phase !== 'flight' || !f || (f.flags & BODY_FLAG.abilityUsed)) { this.tapCue = false; this.ui.showTapCue(null); }
    }
    if (this.hintT > 0) { this.hintT -= dtReal; if (this.hintT <= 0) this.ui.fadeHint(); }

    // camera
    if (this.introT > 0) { this.introT -= dtReal; if (this.introT <= 0) { this.frameIdle(1.7); if (this.onReady) this.onReady(); } }
    else if (!this.ended && this.session.phase === 'flight') {
      const f = lead || threat;
      if (f) {
        // the set stays put; the view only leans after the terd. On a long-range stage it closes in and goes with it,
        // so what the terd does out there is seen as large as on any other stage
        const ow = this.rig.x1 - this.rig.x0, w = Math.min(ow, Math.max(this.level.wide ? 11.5 : ow * 0.92, 9.5));
        const cx = clamp(f.x + f.vx * 0.3, this.rig.x0 + w / 2, this.rig.x1 - w / 2 + 0.01);
        this.rig.focus(cx, w, Math.max(f.y + 3.2, 6.2), 3.2);
      }
    }
    this.rig.update(dtReal);
    if (this.env) this.env.update(gdt, t, this.rig.camera);

    // HUD score ticks toward the real score; stars light up as the thresholds fall
    const target = this.session.score;
    if (this.shownScore !== target) {
      const step = Math.max(10, Math.ceil(Math.abs(target - this.shownScore) * 0.2));
      this.shownScore = Math.min(target, this.shownScore + step);
      this.ui.setScore(this.shownScore, this.shownScore === target);
      this.ui.setStars(liveStars(this.shownScore, this.level.stars));
    }

    // end of level
    if (this.ended && !this.reported) {
      this.endT -= dtReal;
      if (this.endT <= 0) { this.reported = true; if (this.onEnd) this.onEnd(this.session.result, this.session.enemiesAlive); }
    }
  }

  updateTitle(dtReal) {
    this.time += dtReal;
    const t = this.time, st = this.terdState;
    this.titleT -= dtReal;
    if (this.titleT <= 0 && this.cast.length) { this.titleT = 3.1; this.cast[this.titleN++ % this.cast.length].api.play('cheer'); }
    for (const c of this.cast) {
      if (c.hold) {
        const bob = Math.sin(t * 2.1 + c.phase) * 0.07;
        c.terd.holder.position.set(c.hold.x, c.hold.y + bob, c.hold.z);
        c.api.setAim(0.3, 0.6, 0.8, _v3.set(c.hold.x, c.hold.y + bob, c.hold.z));
        st.vx = 0; st.vy = 0; st.angle = 0; st.flying = false; st.spent = false; st.aiming = false;
        c.terd.api.update(dtReal, t, st);
      }
      c.api.lookAt(this.rig.cx + Math.sin(t * 0.6 + c.phase) * 2, 3 + Math.cos(t * 0.5 + c.phase));
      c.api.update(dtReal, t);
    }
    this.vfx.update(dtReal, t);
    if (this.fx) this.fx.update(dtReal);
    this.rig.update(dtReal);
    if (this.env) this.env.update(dtReal, t, this.rig.camera);
  }
}

// Sprite art. Every piece is a textured quad cut from the reference paintings (tools/sprites), drawn by three.js
// on WebGPU or WebGL2 with no lighting and no tone mapping, so the colours are the paintings' own.
// Same interface as the procedural 3D art (art3d.js): createAnimal, createTerd, createEnemy, createEnvironment,
// createBlock, createStatic. Motion is procedural: squash, stretch, lean, hop and frame swaps.
import * as THREE from 'three/webgpu';
import { META } from '../assets.js';
import { tex, ownTex, softDot } from './textures.js';
import { createAmbient } from './ambient.js';
import { createLife } from './life.js';
import { createWarp } from './warp.js';
import { createStage, createIsle, createBumper, createPlatform, createBasket } from './stage.js';
import { createPlunger } from './boss.js';
import { nineSlice, plateMapping, stripWindow } from './layout2d.js';
import { clamp, damp } from './kit.js';
import { TERD_INFO, ENEMY_INFO } from '../sim/constants.js';

export { createTitleScene } from './title.js';
export { createWheel, createChain, createCable, createDecor } from './stage.js';
export { createGeyser, createWind, createDrain, createPickup, createDark } from './gadgets.js';
export { createBossFx } from './boss.js';
import { createPad, createBlade, createBoat } from './gadgets.js';
export const ART = { flat: true, toneMapped: false };

const QUAD = new THREE.PlaneGeometry(1, 1);
const TAN15 = Math.tan((15 * Math.PI) / 180);
const _a = new THREE.Matrix4(), _b = new THREE.Matrix4(), _dir = new THREE.Vector3();

function paint(name, opts) {
  return new THREE.MeshBasicMaterial({ map: tex(name), transparent: true, depthWrite: false, toneMapped: false, ...opts });
}
function card(name, width, opts) {
  const m = META[name];
  const mesh = new THREE.Mesh(QUAD, paint(name, opts));
  mesh.scale.set(width, (width * m.h) / m.w, 1);
  mesh.userData.sprite = name;
  return mesh;
}
function glowMaterial(color, opacity, additive) {
  return new THREE.MeshBasicMaterial({ map: softDot(), color, opacity, transparent: true, depthWrite: false, depthTest: false, toneMapped: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
}
const ease = (u) => Math.sin(Math.min(1, Math.max(0, u)) * Math.PI);

// ------------------------------------------------------------------------------------------------ throwers
// One painted pose each. The hand (the mouth for the llama) is where the terd is held and released.
// kinds: 0 poop, 1 spit, 2 runs, 3 puke, 4 dung, 5 pie.
const ANIMAL_SPRITE = ['monkey', 'llama', 'boar', 'raccoon', 'monkey', 'boar'];
const ONE_SHOT = { throw: 0.42, cheer: 1.0, sad: 1.3, hop: 0.45, flip: 0.85, taunt: 1.15, scratch: 1.4, duck: 0.6, stomp: 0.9 };
const IDLES = ['taunt', 'scratch', 'hop', 'stomp'];       // what a thrower gets up to when nobody aims for a while
const SHADOW = 0.52;                 // darkest point of the soft contact shadow
const SLING = 2.36;                  // a fully wound-back throwing arm points 135 degrees down and behind
const FOLLOW = 0.55;                 // how far past its rest pose the arm swings up after the release
const WHIP = 0.2;                    // share of the throw spent whipping the arm forward; the rest is the settle

export function createAnimal(kind) {
  const name = ANIMAL_SPRITE[kind] || 'monkey', m = META[name], r = m.rig;
  const H = m.height, W = (H * m.w) / m.h;
  const group = new THREE.Group();
  // Two-piece cutout puppet: the body, and the throwing arm (the head for the llama) turning about its joint.
  const body = new THREE.Mesh(QUAD, paint(r ? name + '_body' : name));
  const limb = r ? new THREE.Mesh(QUAD, paint(name + '_part')) : null;
  // a soft contact shadow, as in the paintings; it tightens when the thrower leaves the ground
  const shadow = new THREE.Mesh(QUAD, glowMaterial(0x1c0b22, SHADOW, false));
  shadow.material.depthTest = true;
  shadow.position.set(0.04 * W, 0.02, -0.04); shadow.scale.set(W * 0.8, 0.44, 1);
  group.add(shadow);
  // tail, ribbons or scarf ends, each swinging about its own root behind the body; and the closed eyes
  const loose = ((r && r.loose) || []).map((d, i) => ({ d, i, mesh: new THREE.Mesh(QUAD, paint(d.name)), lag: 0, vel: 0 }));
  const lids = META[name + '_lids'] ? new THREE.Mesh(QUAD, paint(name + '_lids')) : null;
  if (lids) lids.visible = false;
  for (const mesh of [...loose.map((l) => l.mesh), body, limb, lids]) if (mesh) { mesh.matrixAutoUpdate = false; mesh.frustumCulled = false; group.add(mesh); }
  // the sprite frame placed so the point between the feet is the origin; the limb sits a hair in front or behind
  const base = new THREE.Matrix4().makeTranslation((0.5 - m.pivot) * W, (m.feet - 0.5) * H, 0).multiply(new THREE.Matrix4().makeScale(W, H, 1));
  const local = (u, v) => ({ x: (u - m.pivot) * W, y: (m.feet - v) * H });
  const hand = local(m.hand[0], m.hand[1]);
  const joint = r ? local(r.pivot[0], r.pivot[1]) : hand;
  const phase = kind * 1.7;
  for (const l of loose) l.root = local(l.d.pivot[0], l.d.pivot[1]);
  let aim = 0, aimTarget = 0, shot = null, shotT = 0, time = 0, swingFrom = 0, angle = 0, blinkIn = 1.4 + kind * 0.6, blinkT = 0, idleIn = 4.5, idleN = kind, lastDx = 0, lastRot = 0;
  const p = { k: 0, sx: 1, sy: 1, rot: 0, dx: 0, dy: 0, a: 1, b: 0, c: 0, d: 1 };
  // An arm winds up underarm: down past the knees and back until the hand is low behind the thrower, so the terd
  // never crosses the face; the release scoops forward and up. The llama, whose moving part is its head and neck,
  // just rears back a little before it spits.
  const rest = Math.atan2(hand.y - joint.y, hand.x - joint.x);
  const arm = !!(r && r.front);
  const windup = !r ? 0 : arm ? -(rest + SLING) : r.windup, swing = !r ? 0 : arm ? FOLLOW : r.swing;

  function pose() {
    p.k = 0; p.sx = 1; p.sy = 1; p.rot = 0; p.dx = 0; p.dy = 0;
    const breath = Math.sin(time * 2.4 + phase);
    p.sy *= 1 + 0.016 * breath; p.sx *= 1 - 0.01 * breath; p.k += 0.012 * Math.sin(time * 1.3 + phase);
    // wind-up: the limb swings back while the body leans and crouches; it trembles at full power
    const wind = aim * aim * (3 - 2 * aim);
    angle = windup * wind + 0.035 * Math.sin(time * 2.1 + phase);
    p.k -= (arm ? 0.1 : 0.16) * aim; p.sy *= 1 - 0.07 * aim; p.sx *= 1 + 0.045 * aim; p.rot += 0.045 * aim; p.dx -= 0.1 * aim;
    if (aim > 0.85) { const tr = (aim - 0.85) / 0.15; p.dx += Math.sin(time * 58) * 0.012 * tr; angle += Math.sin(time * 47) * 0.02 * tr; }
    if (shot) {
      const u = shotT / ONE_SHOT[shot];
      if (shot === 'throw') {
        // whip forward past the rest pose, then settle; the body lunges with it
        const whip = u < WHIP ? swingFrom + (swing - swingFrom) * (1 - Math.pow(1 - u / WHIP, 3)) : swing * (1 - ease(((u - WHIP) / (1 - WHIP)) * 0.5));
        angle = whip;
        const f = ease(u * 1.5); p.k += 0.3 * f; p.sx *= 1 + 0.09 * f; p.sy *= 1 - 0.05 * f; p.dx += 0.22 * f;
      } else if (shot === 'cheer') {
        const hop = Math.abs(Math.sin(u * Math.PI * 2)); p.dy += 0.42 * hop; p.sy *= 1 + 0.07 * hop; p.sx *= 1 - 0.04 * hop; p.rot += 0.07 * Math.sin(u * Math.PI * 4);
        angle = (r && r.front ? 0.75 : 0.16) * ease(u) * (1 + 0.3 * Math.sin(u * Math.PI * 6));
      } else if (shot === 'sad') {
        const f = ease(u); p.sy *= 1 - 0.1 * f; p.sx *= 1 + 0.04 * f; p.k -= 0.1 * f; angle = (r && r.front ? -0.7 : -0.2) * f;
      } else if (shot === 'flip') {
        // a backflip about the middle of the body
        const f = ease(u), turn = -Math.PI * 2 * (u * u * (3 - 2 * u)), my = H * 0.42;
        p.rot += turn; p.dy += 1.15 * f + my * (1 - Math.cos(turn)); p.dx += my * Math.sin(turn); angle = (arm ? 0.9 : 0.1) * f;
      } else if (shot === 'taunt') {
        // shakes a fist at the toilets
        const f = ease(u); angle = (arm ? 0.55 + 0.38 * Math.sin(u * Math.PI * 11) : 0.1 * Math.sin(u * Math.PI * 9)) * f;
        const b = Math.abs(Math.sin(u * Math.PI * 4)); p.dy += 0.1 * b * f; p.k += 0.09 * f; p.rot -= 0.03 * f;
      } else if (shot === 'scratch') {
        // pats its behind, or whatever it keeps down there
        const f = Math.min(1, ease(u) * 1.6); angle = (arm ? windup * 0.62 + 0.16 * Math.sin(u * Math.PI * 16) : -0.12 + 0.05 * Math.sin(u * Math.PI * 14)) * f;
        p.sy *= 1 - 0.05 * f; p.k -= 0.07 * f; p.dx += 0.02 * f * Math.sin(u * Math.PI * 16);
      } else if (shot === 'stomp') {
        const f = ease(u), b = Math.sin(u * Math.PI * 6); p.rot += 0.07 * b * f; p.dy += 0.09 * Math.abs(b) * f; p.sy *= 1 + 0.05 * Math.abs(b) * f; angle = (arm ? 0.22 : 0.08) * b * f;
      } else if (shot === 'duck') {
        const f = ease(u); p.sy *= 1 - 0.24 * f; p.sx *= 1 + 0.12 * f; p.k -= 0.1 * f; angle = (arm ? 0.5 : -0.12) * f;
      } else if (shot === 'hop') { const f = ease(u); p.dy += 0.45 * f; p.sy *= 1 + 0.08 * f; p.sx *= 1 - 0.05 * f; angle = 0.3 * f * (r && r.front ? 1 : 0.4); }
    }
    // 2 x 2 part of R(rot) * ShearX(k) * S(sx, sy)
    const c = Math.cos(p.rot), s = Math.sin(p.rot);
    p.a = c * p.sx; p.b = (c * p.k - s) * p.sy; p.c = s * p.sx; p.d = (s * p.k + c) * p.sy;
    _a.set(p.a, p.b, 0, p.dx, p.c, p.d, 0, p.dy, 0, 0, 1, 0, 0, 0, 0, 1);
    body.matrix.multiplyMatrices(_a, base);
    body.matrixWorldNeedsUpdate = true;
    const lift = Math.min(1, Math.max(0, p.dy) * 1.6);
    shadow.scale.set(W * 0.8 * (1 - 0.3 * lift) * p.sx, 0.44 * (1 - 0.3 * lift), 1);
    shadow.position.x = 0.04 * W + p.dx * 0.6;
    shadow.material.opacity = SHADOW * (1 - 0.45 * lift);
    if (limb) {
      // pose * turn about the joint * frame
      const ca = Math.cos(angle), sa = Math.sin(angle);
      const limbZ = arm ? 0.02 : -0.02;
      _b.set(ca, -sa, 0, joint.x - ca * joint.x + sa * joint.y, sa, ca, 0, joint.y - sa * joint.x - ca * joint.y, 0, 0, 1, limbZ, 0, 0, 0, 1);
      limb.matrix.multiplyMatrices(_a, _b).multiply(base);
      limb.matrixWorldNeedsUpdate = true;
    }
  }
  // Tails and ribbons: a steady swish, plus the drag of whatever the body just did (a damped spring).
  function dangle(dt) {
    const pull = dt > 0 ? clamp((p.dx - lastDx) / dt * 0.12 - (p.rot - lastRot) / dt * 0.1, -0.7, 0.7) : 0;
    lastDx = p.dx; lastRot = p.rot;
    for (const l of loose) {
      l.vel += ((pull - l.lag) * 90 - l.vel * 9) * dt; l.lag += l.vel * dt;
      const wag = l.d.amp * (1 + 0.8 * aim) * (Math.sin(time * l.d.rate * (1 + 0.5 * aim) + phase + l.i * 1.9) + 0.35 * Math.sin(time * l.d.rate * 2.3 + l.i));
      const q = wag + clamp(l.lag, -0.8, 0.8), ca = Math.cos(q), sa = Math.sin(q), j = l.root;
      _b.set(ca, -sa, 0, j.x - ca * j.x + sa * j.y, sa, ca, 0, j.y - sa * j.x - ca * j.y, 0, 0, 1, -0.03 - l.i * 0.004, 0, 0, 0, 1);
      l.mesh.matrix.multiplyMatrices(_a, _b).multiply(base); l.mesh.matrixWorldNeedsUpdate = true;
    }
    if (lids) {
      const shut = blinkT > 0 || shot === 'cheer' || shot === 'flip' || (shot === 'sad' && shotT > 0.25);
      lids.visible = shut;
      if (shut) { _b.makeTranslation(0, 0, 0.012); lids.matrix.multiplyMatrices(_a, _b).multiply(base); lids.matrixWorldNeedsUpdate = true; }
    }
  }
  pose(); dangle(0);

  return {
    group, flat: true, handRest: hand, width: W, height: H, reachBack: m.pivot * W,
    update(dt, t) {
      time += dt;
      aim = damp(aim, aimTarget, 16, dt);
      if (shot) { shotT += dt; if (shotT >= ONE_SHOT[shot]) shot = null; }
      blinkIn -= dt; if (blinkT > 0) blinkT -= dt;
      if (blinkIn <= 0) { blinkT = 0.12; blinkIn = Math.sin(time * 7) > 0.55 ? 0.28 : 1.8 + 2.4 * Math.abs(Math.sin(time * 3.1)); }
      pose(); dangle(dt);
    },
    /** Time spent waiting for the player: now and then it fidgets. Returns the name of a fidget that just began. */
    idle(dt) {
      if (shot || aimTarget > 0) { idleIn = Math.max(idleIn, 2.6); return null; }
      idleIn -= dt;
      if (idleIn > 0) return null;
      idleIn = 4 + 3 * Math.abs(Math.sin(time * 5.3)); shot = IDLES[idleN++ % IDLES.length]; shotT = 0;
      return shot;
    },
    setAim(strength01) { aimTarget = strength01 > 0.05 ? clamp(strength01) : 0; if (aimTarget > 0 && shot && shot !== 'throw') shot = null; },
    play(what) { if (ONE_SHOT[what]) { if (what === 'throw') { swingFrom = angle; aim = 0; aimTarget = 0; } shot = what; shotT = 0; } },
    lookAt() {},
    /** The one-off animation that is playing, or null. */
    doing() { return shot; },
    /** How far the throwing arm (or the llama's head) has turned from its painted pose, in radians. */
    limbAngle() { return angle; },
    /** World position of the hand (or mouth) in the current pose: the held terd is placed here. */
    hand(out) {
      const ca = Math.cos(angle), sa = Math.sin(angle), hx = hand.x - joint.x, hy = hand.y - joint.y;
      const x = joint.x + ca * hx - sa * hy, y = joint.y + sa * hx + ca * hy;
      out.set(p.a * x + p.b * y + p.dx, p.c * x + p.d * y + p.dy, 0.3);
      return group.localToWorld(out);
    },
    dispose() { body.material.dispose(); shadow.material.dispose(); if (limb) limb.material.dispose(); if (lids) lids.material.dispose(); for (const l of loose) l.mesh.material.dispose(); }
  };
}

// ------------------------------------------------------------------------------------------------ terds
// size: sprite width in world units (a little larger than the collider, so it reads on a phone).
// spin: turns with the physics body. dir: points along its velocity. landed: what it looks like once spent.
const TERD_SPRITE = [
  { name: 'poop', size: 0.86, spin: true },
  { name: 'spit', size: 0.66, dir: true, landed: 'splat_spit' },
  { name: 'runs', size: 0.92, dir: true, landed: 'splat_runs' },
  { name: 'puke', size: 0.98, dir: true, landed: 'splat_puke' },
  { name: 'dung', size: 1.26, spin: true },
  { name: 'pie', size: 1.0, spin: true },
  { name: 'spit', size: 0.46, dir: true, landed: 'splat_spit' },
  { name: 'runs', size: 0.3, dir: true, landed: 'splat_runs' },
];

export function createTerd(kind) {
  const def = TERD_SPRITE[kind] || TERD_SPRITE[0];
  const group = new THREE.Group();
  const body = card(def.name, def.size);
  const sx0 = body.scale.x, sy0 = body.scale.y;
  group.add(body);
  let puddle = null, wasSpent = false, angle = 0, squashT = 0, squashA = 0;
  return {
    group, flat: true,
    /** A quick squash, for the moment it hits something. */
    squash(strength = 1) { squashT = 0.2; squashA = 0.16 + 0.24 * clamp(strength); },
    update(dt, t, s) {
      const speed = Math.hypot(s.vx, s.vy);
      if (s.spent && def.landed && !(s.fuse > 0)) {
        if (!wasSpent) { wasSpent = true; puddle = card(def.landed, def.size * 1.25); puddle.scale.y *= 0.5; group.add(puddle); body.visible = false; }
        group.rotation.z = 0;
        return;
      }
      if (def.spin) angle = s.flying || s.spent ? s.angle : Math.sin(t * 3 + kind) * 0.06;
      else if (s.flying && speed > 0.5) angle = Math.atan2(s.vy, s.vx);
      else angle = Math.sin(t * 3 + kind) * 0.08;
      group.rotation.z = angle;
      // stretch along the direction of travel (dir sprites point along +x)
      const stretch = s.flying && def.dir ? Math.min(0.22, speed * 0.014) : 0;
      const pulse = s.aiming ? 0.05 * Math.sin(t * 16) : 0;
      // about to pop: it swells and shivers
      const swell = s.fuse > 0 && s.fuse < 0.34 && s.spent ? (1 - s.fuse / 0.34) : 0;
      if (swell > 0) { const k = 1 + 0.42 * swell + 0.07 * Math.sin(t * 70); body.scale.set(sx0 * k, sy0 * k, 1); return; }
      let q = 0;
      if (squashT > 0) { squashT = Math.max(0, squashT - dt); q = Math.sin((1 - squashT / 0.2) * Math.PI) * squashA; }
      body.scale.set(sx0 * (1 + stretch + pulse + q), sy0 * (1 - stretch * 0.6 - pulse - q * 0.8), 1);
    },
    setExpression() {},
    dispose() { body.material.dispose(); if (puddle) puddle.material.dispose(); }
  };
}

// ------------------------------------------------------------------------------------------------ enemies
let pottyCount = 0;
function crackLayer(w, h) {
  const one = card('cracks_1', w, { opacity: 0.85 }), two = card('cracks_2', w, { opacity: 0.9 });
  one.scale.set(w, h, 1); two.scale.set(w, h, 1);
  one.position.z = two.position.z = 0.01; one.visible = two.visible = false;
  return { one, two, set(level) { one.visible = level === 1; two.visible = level >= 2; }, dispose() { one.material.dispose(); two.material.dispose(); } };
}

/** `boss`: the move of a King who fights back (BOSS in constants.js). He then turns his plunger hand to the thrower. */
export function createEnemy(kind, boss = 0) {
  const info = ENEMY_INFO[kind] || ENEMY_INFO[0];
  const group = new THREE.Group();
  group.position.z = 0.06;
  const inner = new THREE.Group();
  group.add(inner);
  const frames = [];
  let cracks = null, bucket = null;
  if (kind === 0 || kind === 5) {
    // two worried faces to tell neighbours apart, and one terrified face for when a terd is coming
    const calm = card(pottyCount++ % 2 ? 'potty_c' : 'potty_a', 0.96), scared = card('potty_b', 0.96);
    for (const f of [calm, scared]) { f.position.y = f.scale.y / 2 - info.h / 2 - 0.02; inner.add(f); frames.push(f); }
    scared.visible = false;
    cracks = crackLayer(0.62, 0.62); cracks.one.position.y = cracks.two.position.y = -0.05;
    if (kind === 5) {
      // a wooden bucket upside down on his head, its handles over his ears
      bucket = card('bucket', 0.92); bucket.rotation.z = Math.PI; bucket.position.set(0.04, info.h / 2 - 0.27, 0.03); inner.add(bucket);
    }
  } else if (kind === 1) {
    const f = card('rollo', 0.96); inner.add(f); frames.push(f);
  } else if (kind === 2) {
    const f = card('spritz', 0.7); f.scale.y = 1.0; inner.add(f); frames.push(f);
  } else if (kind === 4) {
    // the cable car: two toilets behind glass, its trolley above the collider
    const m = META.cabin, w = info.w * 1.04, f = card('cabin', w);
    f.position.y = (0.59 - 0.5) * ((w * m.h) / m.w); inner.add(f); frames.push(f);
    cracks = crackLayer(1.7, 1.2); cracks.one.position.set(0, 0.05, 0.01); cracks.two.position.set(0, 0.05, 0.01);
  } else {
    // the King: crown and plunger rise above his collider, his pedestal stands on its bottom edge
    const f = card('king', 2.5, boss ? { side: THREE.DoubleSide } : undefined), turn = boss ? -1 : 1;
    f.scale.x *= turn;
    f.position.set(0.14 * turn, f.scale.y / 2 - info.h / 2 - 0.03, 0); inner.add(f); frames.push(f);
    cracks = crackLayer(0.95, 0.95); cracks.one.position.set(-0.05 * turn, -0.1, 0.01); cracks.two.position.set(-0.05 * turn, -0.1, 0.01);
  }
  if (cracks) inner.add(cracks.one, cracks.two);
  // eyelids over each painted face
  const lids = kind === 0 || kind === 5 ? frames.map((f) => {
    const l = card(f.userData.sprite + '_lids', 0.96); l.position.copy(f.position); l.position.z = 0.008; l.visible = false; inner.add(l);
    return l;
  }) : [];
  const phase = (pottyCount * 2.39) % 6.28;
  let blinkIn = 0.6 + (pottyCount * 1.37) % 3, blinkT = 0, gigT = 0, leanTo = 0;
  let hitT = 0, hitAmp = 0, fear = 0, level = 0, hopT = 0, near = false;
  let lungeT = 0, swell = 0, blowing = 0, windup = 0;
  const red = new THREE.Color(1, 0.55, 0.5), white = new THREE.Color(1, 1, 1);
  return {
    group, flat: true,
    /** The frame on show: its sprite, size and where it sits, for breaking it into pieces. */
    sprite() {
      const f = frames.find((x) => x.visible) || frames[0];
      return { name: f.userData.sprite, w: Math.abs(f.scale.x), h: f.scale.y, ox: f.position.x, oy: f.position.y };
    },
    update(dt, t, s) {
      const close = s.threatDist < 3.6;
      if (close && !near) hopT = 0.36;                     // a startled little jump when a terd comes near
      near = close;
      if (hopT > 0) hopT = Math.max(0, hopT - dt);
      const hop = hopT > 0 ? Math.sin((1 - hopT / 0.36) * Math.PI) : 0;
      const afraid = close || hitT > 0;
      fear = damp(fear, afraid ? 1 : 0, 10, dt);
      if (frames.length === 2) { frames[0].visible = fear < 0.5; frames[1].visible = fear >= 0.5; }
      if (hitT > 0) hitT = Math.max(0, hitT - dt);
      const squash = hitT > 0 ? Math.sin(hitT * 38) * hitAmp * (hitT / 0.3) : 0;
      const breath = Math.sin(t * 2.2 + phase) * 0.015;
      inner.scale.set((1 + squash + breath) * (1 - 0.07 * hop), (1 - squash - breath) * (1 + 0.1 * hop), 1);
      // relief or glee: a little dance after a miss, a big one when the player has run out
      if (gigT > 0) gigT = Math.max(0, gigT - dt);
      const gig = s.gloat ? 1 : Math.min(1, gigT * 2), beat = Math.abs(Math.sin(t * 7.5 + phase));
      blinkIn -= dt; if (blinkT > 0) blinkT -= dt;
      if (blinkIn <= 0) { blinkT = 0.13; blinkIn = 1.6 + 2.6 * Math.abs(Math.sin(t * 2.3 + phase)); }
      for (let i = 0; i < lids.length; i++) lids[i].visible = frames[i].visible && (blinkT > 0 || (gig > 0.5 && fear < 0.4));
      inner.position.y = hop * (kind === 3 ? 0.08 : 0.16) + gig * beat * (kind === 4 ? 0.05 : 0.15);
      // nervous sway when calm, trembling when a terd is close (the rolling one does not sway, it rolls)
      inner.rotation.z = kind === 1 ? 0 : Math.sin(t * (2.2 + fear * 30) + phase) * (0.025 + fear * 0.02);
      if (kind !== 1) inner.rotation.z += gig * 0.16 * Math.sin(t * 7.5 + phase);
      // shrinks away from a terd on its way, leans in for a better look when nothing is flying
      leanTo = damp(leanTo, close ? clamp((s.x - s.threatX) * 0.6, -1, 1) : 0, 9, dt);
      if (kind === 0 || kind === 2 || kind === 5) inner.rotation.z -= leanTo * 0.13;
      if (bucket) { bucket.rotation.z = Math.PI + squash * 0.8 + Math.sin(t * 2.6 + phase) * 0.03; bucket.position.y = info.h / 2 - 0.27 + hop * 0.1; }
      inner.position.x = (fear > 0.5 ? Math.sin(t * 47 + phase) * 0.012 : 0) + leanTo * 0.05;
      if (boss) {
        // a King's moves: he lunges to swat, throw or call, swells as he breathes in, and leans into his breath
        if (lungeT > 0) lungeT = Math.max(0, lungeT - dt);
        const lunge = lungeT > 0 ? Math.sin((1 - lungeT / 0.3) * Math.PI) : 0;
        swell = damp(swell, boss === 2 && s.soon ? 1 : 0, 5, dt);
        blowing = damp(blowing, boss === 2 && s.power ? 1 : 0, 12, dt);
        windup = damp(windup, boss === 3 && s.soon ? 1 : 0, 20, dt);
        inner.scale.x *= 1 + 0.17 * swell - 0.05 * blowing; inner.scale.y *= 1 + 0.12 * swell - 0.03 * blowing;
        inner.rotation.z += 0.3 * lunge - 0.11 * swell + 0.13 * blowing + 0.015 * blowing * Math.sin(t * 44) - 0.2 * windup;
        inner.position.x -= 0.16 * lunge + 0.05 * blowing;
      }
      const want = s.hp01 > 0.66 ? 0 : s.hp01 > 0.33 ? 1 : 2;
      if (want !== level) { level = want; if (cracks) cracks.set(level); }
      const flash = hitT > 0.16 ? 1 : 0;
      for (const f of frames) f.material.color.copy(white).lerp(red, flash ? 0.9 : level * 0.16);
    },
    /** Knocks the bucket off, once. Returns where it was, for the splinters. */
    loseBucket() {
      if (!bucket || !bucket.visible) return null;
      bucket.visible = false;
      return { name: 'bucket', w: bucket.scale.x, h: bucket.scale.y, oy: bucket.position.y };
    },
    /** A King swats, throws or calls his guards: a lunge towards the thrower. */
    lunge() { lungeT = 0.3; },
    /** A short dance: the throw missed. */
    phew() { if (hitT <= 0) gigT = 0.9; },
    get scared() { return fear > 0.6; },
    hit(strength) { gigT = 0; hitT = 0.3; hitAmp = 0.1 + 0.14 * clamp(strength); },
    dispose() { if (bucket) bucket.material.dispose(); for (const f of frames) f.material.dispose(); for (const l of lids) l.material.dispose(); if (cracks) cracks.dispose(); }
  };
}

// ------------------------------------------------------------------------------------------------ blocks
// mat: 0 wood, 1 ice, 2 stone. shape: 0 box, 1 ball, 2 triangle. Painted faces keep their border (nine-slice).
const FACE = {
  crate: [0.12, 0.15], plank: [0.07, 0.2], post: [0.2, 0.07], ice: [0.16, 0.15], ice_tall: [0.16, 0.11], ice_pillar: [0.1, 0.05], stone: [0.1, 0.14], tnt: [0.1, 0.1]
};
function faceFor(mat, w, h) {
  const aspect = w / h;
  if (mat === 3) return 'tnt';
  if (mat === 1) return aspect < 0.8 ? (h > 1.7 ? 'ice_pillar' : 'ice_tall') : 'ice';
  if (mat === 2) return 'stone';
  return aspect > 2.1 ? 'plank' : aspect < 1 / 2.1 ? 'post' : 'crate';
}
function shapeGeometry(shape, w, h, face) {
  const g = new THREE.BufferGeometry();
  if (shape === 1) return new THREE.CircleGeometry(w / 2, 28);
  if (shape === 2) {
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-w / 2, -h / 3, 0, w / 2, -h / 3, 0, 0, (2 * h) / 3, 0]), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0.04, 0.06, 0.96, 0.06, 0.5, 0.96]), 2));
    g.setIndex([0, 1, 2]);
    return g;
  }
  const [bu, bv] = FACE[face];
  const s = nineSlice(w, h, Math.min(w, h) * 0.22, bu, bv);
  g.setAttribute('position', new THREE.BufferAttribute(s.positions, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(s.uvs, 2));
  g.setIndex(s.indices);
  return g;
}

export function createBlock(mat = 0, shape = 0, w = 1, h = 1) {
  if (mat === 4) return createPlunger(w);
  const group = new THREE.Group();
  const face = faceFor(mat, w, h);
  const geo = shapeGeometry(shape, w, h, face);
  const material = paint(face, mat === 1 ? { opacity: 0.93 } : {});      // all sprites are 'transparent' so they sort by depth
  const mesh = new THREE.Mesh(geo, material);
  group.add(mesh);
  // cracks use plain 0..1 texture coordinates over the same outline
  const plain = shape === 0 ? new THREE.PlaneGeometry(w, h) : shape === 1 ? new THREE.CircleGeometry(w * 0.46, 20) : shapeGeometry(2, w * 0.8, h * 0.8, face);
  const crackMat = paint('cracks_1', { opacity: mat === 1 ? 0.75 : 0.9 });
  const crack = new THREE.Mesh(plain, crackMat);
  crack.position.z = 0.01; crack.visible = false;
  group.add(crack);
  const tints = [new THREE.Color(1, 1, 1), new THREE.Color(0.92, 0.9, 0.88), new THREE.Color(0.8, 0.76, 0.74)];
  // the fuse of a TNT crate glows and spits
  const spark = mat === 3 ? new THREE.Mesh(QUAD, glowMaterial(0xffc24a, 0.9, true)) : null;
  if (spark) { spark.position.set(w * 0.28, h * 0.5, 0.03); group.add(spark); }
  let punch = 0, age = w * 7;
  return {
    group, flat: true, sprite: { name: face, w, h },
    update(dt) {
      if (spark) { age += dt; const k = 0.34 + 0.12 * Math.sin(age * 23) + 0.08 * Math.sin(age * 41); spark.scale.set(k, k, 1); }
      if (punch <= 0) return;
      punch = Math.max(0, punch - dt);
      const k = 1 + 0.09 * Math.sin((punch / 0.2) * Math.PI);
      group.scale.set(k, k, 1);
    },
    tint(color) { material.color.set(color); },
    setDamage(level) {
      if (level > 0) punch = 0.2;
      crack.visible = level > 0;
      if (level > 0) crackMat.map = tex(level > 1 ? 'cracks_2' : 'cracks_1');
      material.color.copy(tints[Math.min(2, level)]);
    },
    dispose() { geo.dispose(); plain.dispose(); material.dispose(); crackMat.dispose(); if (spark) spark.material.dispose(); }
  };
}

// ------------------------------------------------------------------------------------------------ worlds
// Per world: how tall the ground tile of a ledge is in world units, and the colour behind everything.
const WORLD = [
  { groundH: 3.3, sky: 0x49d0ee },    // lagoon
  { groundH: 3.2, sky: 0xc9d3f6 },    // frozen lake
  { groundH: 3.3, sky: 0x241845 },    // sewer fair
  { groundH: 3.4, sky: 0xf08a4f },    // volcano
  { groundH: 3.3, sky: 0x3d4c68 },    // the lagoon in a storm
];
const PLATE_DEPTH = 14;

export function createEnvironment(theme = 0, bounds = { minX: -9.5, maxX: 9.5, maxY: 12 }, { reduced = false } = {}) {
  const world = WORLD[theme] || WORLD[0];
  const group = new THREE.Group();
  const cx = (bounds.minX + bounds.maxX) / 2;

  // the painting, on a grid that always fills the view far behind the play plane; parts of it move (warp.js)
  const pm = META['plate_' + theme];
  const plateTex = ownTex('plate_' + theme, 'x');
  const warp = createWarp(theme, pm.w, pm.h, { still: reduced });
  const plateMat = new THREE.MeshBasicMaterial({ map: plateTex, depthTest: false, depthWrite: false, toneMapped: false });
  const plate = new THREE.Mesh(warp.geometry, plateMat);
  plate.renderOrder = -20; plate.frustumCulled = false;
  group.add(plate);

  const stage = createStage(theme, group, { still: reduced });
  const ambient = createAmbient(theme, group, { still: reduced });
  const life = createLife(theme, group, { still: reduced });

  return {
    group, flat: true, sky: world.sky,
    /** Called for every level: where the thrower's cliff ends, and whether the level brings its own Ferris wheel. */
    setLevel({ edge = -3.2, wheel = false } = {}) { stage.setEdge(edge); life.setWheel(!wheel); },
    splash(x, strength) { stage.splash(x, strength); },
    update(dt, t, camera) {
      if (camera) {
        const d = camera.position.z + PLATE_DEPTH;
        camera.getWorldDirection(_dir);
        const reach = -d / _dir.z;
        const px = camera.position.x + _dir.x * reach, py = camera.position.y + _dir.y * reach;
        const hh = TAN15 * d * 1.09, hw = hh * camera.aspect;         // 9% over, so camera shake never shows an edge
        plate.position.set(px, py, -PLATE_DEPTH);
        plate.scale.set(hw * 2, hh * 2, 1);
        const map = plateMapping({
          camX: camera.position.x, camY: camera.position.y, camZ: camera.position.z, depth: PLATE_DEPTH,
          viewTop: py + hh, viewBottom: py - hh, halfW: hw, plateW: pm.w, plateH: pm.h,
          anchorRow: pm.anchor * pm.h, focusPx: pm.focus * pm.w, parallax: 0.22, refX: cx - 1
        });
        warp.update(t, map);
        ambient.update(dt, t, camera, plate, map);
        life.update(dt, t, plate, map);
      }
      stage.update(dt, t);
    },
    setQuality(tier) { ambient.setQuality(tier); warp.setQuality(tier); },
    info() { return { ...ambient.info(), life: life.info(), ...stage.info() }; },
    flash() { ambient.flash(); },
    dispose() { ambient.dispose(); life.dispose(); stage.dispose(); warp.dispose(); plateMat.dispose(); plateTex.dispose(); }
  };
}

/** Fixed and moving scenery. kind: 0 ledge (a wide one standing in the water is an island), 1 bumper ring,
 *  2 pad, 3 lift, 4 wheel basket. */
export function createStatic(w = 3, h = 1, theme = 0, kind = 0, bottom = 0, skin = '') {
  if (kind === 1) return createBumper(w);
  if (kind === 2) return createPad(w, h);
  if (kind === 5) return createBlade(w, h, createBlock(0, 0, w, h));
  if (skin === 'boat') return createBoat(w, h);
  if (kind === 3) return createPlatform(w, h, createBlock(0, 0, w, h));
  if (kind === 4) return createBasket(w, h);
  if (bottom < -1 && w > 0.9) return createIsle(w, h, theme);
  if (bottom > 2 && w > 1.4) return createIsle(w, h, theme, true);          // a lump of island in mid-air, to hang things from
  // anything else that never moves, a wall or a ramp, is dark masonry with a strip of the world's ground on top
  if (Math.min(w, h) < 1) {
    const wall = createBlock(2, 0, w, h), cap = Math.min(0.26, h * 0.45), ground = createGround(w + 0.06, cap, theme);
    wall.tint(0x9a90ac); ground.group.position.set(0, h / 2 - cap / 2 + 0.05, 0.02); wall.group.add(ground.group);
    return { group: wall.group, flat: true, dispose() { wall.dispose(); ground.dispose(); } };
  }
  return createGround(w, h, theme);
}

/** A piece of the world's own ground tile, grass (or snow, slime, hot rock) on top. */
function createGround(w, h, theme) {
  const world = WORLD[theme] || WORLD[0], sm = META['strip_' + theme];
  const group = new THREE.Group();
  const tileW = (world.groundH * sm.w) / sm.h;
  const win = stripWindow(w, h, { tileW, tileH: world.groundH, top: Math.min(0.2, sm.feet * 0.55) });
  const geo = new THREE.PlaneGeometry(w, h);
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([win.u0, win.v1, win.u1, win.v1, win.u0, win.v0, win.u1, win.v0]), 2));
  const t = ownTex('strip_' + theme, 'x');
  const material = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false });
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.z = -0.05;
  group.add(mesh);
  return { group, flat: true, dispose() { geo.dispose(); material.dispose(); t.dispose(); } };
}

// What a King's moves look like: the plunger he throws, his breath, his shield. The King himself leans, swells and
// lunges in sprites.js; what is here lives in world space, so it does not turn with him.
import * as THREE from 'three/webgpu';
import { META } from '../assets.js';
import { BOSS } from '../sim/constants.js';
import { softDot } from './textures.js';
import { spriteMesh } from './stage.js';
import { createWind } from './gadgets.js';
import { canvasTex, damp } from './kit.js';

const QUAD = new THREE.PlaneGeometry(1, 1);
/** The box the core blows through, from tuning.rs: it starts half a unit in front of him. */
const BREATH = { w: 3.4, h: 3.0, gap: 0.5, rise: 0.3 };
/** The shield in the core: its middle above his own, and its radius. */
export const SHIELD = { rise: 0.28, radius: 1.45 };
let goldTex = null, bubbleTex = null;

/** The golden handle of the King's plunger, like the one painted in his hand. */
function gold() {
  goldTex ??= canvasTex(16, 64, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, w, 0);
    for (const [at, color] of [[0, '#7a4c0e'], [0.25, '#f2ae24'], [0.5, '#ffe58a'], [0.8, '#e39a17'], [1, '#6e430b']]) g.addColorStop(at, color);
    c.fillStyle = g; c.fillRect(0, 0, w, h);
  });
  return goldTex;
}

function bubble() {
  bubbleTex ??= canvasTex(128, 128, (c, w) => {
    const r = w / 2, g = c.createRadialGradient(r, r, r * 0.5, r, r, r);
    for (const [at, color] of [[0, 'rgba(120,220,255,0.04)'], [0.7, 'rgba(110,215,255,0.2)'], [0.93, 'rgba(215,250,255,0.95)'], [1, 'rgba(120,200,255,0)']]) g.addColorStop(at, color);
    c.fillStyle = g; c.beginPath(); c.arc(r, r, r, 0, 7); c.fill();
    const shine = c.createRadialGradient(r * 0.6, r * 0.48, 0, r * 0.6, r * 0.48, r * 0.36);
    shine.addColorStop(0, 'rgba(255,255,255,0.8)'); shine.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = shine; c.beginPath(); c.arc(r * 0.6, r * 0.48, r * 0.36, 0, 7); c.fill();
  });
  return bubbleTex;
}

/** A plunger in flight: the cup of the King's own, on a golden handle. `d` is the diameter of the ball the core throws. */
export function createPlunger(d = 0.56) {
  const group = new THREE.Group(), m = META.pad, cupW = d * 1.25, cupH = (cupW * m.h) / m.w;
  const cup = spriteMesh('pad', cupW, cupH);
  const handleMat = new THREE.MeshBasicMaterial({ map: gold(), transparent: true, depthWrite: false, toneMapped: false });
  const handle = new THREE.Mesh(QUAD, handleMat);
  handle.scale.set(d * 0.17, d * 1.3, 1); handle.position.set(0, -d * 0.5, 0.01);
  cup.position.set(0, d * 0.38, 0.02);
  group.add(handle, cup); group.position.z = 0.08;
  return {
    group, flat: true, sprite: { name: 'pad', w: cupW, h: cupH },
    update() {}, tint() {}, setDamage() {},
    dispose() { cup.material.dispose(); handleMat.dispose(); }
  };
}

/** His breath: the streaks of any wind, in the box the core blows through, kept in front of him as he moves. */
function createBreath(theme) {
  const wind = createWind({ x: 0, y: 0, w: BREATH.w, h: BREATH.h, ax: -34 }, theme, 1.25);
  let on = 0;
  wind.group.visible = false;
  return {
    group: wind.group,
    update(dt, t, s) {
      on = damp(on, s.power ? 1 : 0, 14, dt);
      wind.group.visible = on > 0.04;
      if (!wind.group.visible) return;
      wind.group.position.set(s.x - BREATH.gap - BREATH.w / 2, s.y + BREATH.rise, 0);
      wind.group.scale.set(1, on, 1);                       // it opens out of his mouth and closes again
      wind.update(dt, t);
    },
    dispose() { wind.dispose(); }
  };
}

/** His shield: a bubble that flickers before it drops, glows before it comes back, and flares when hit. */
function createShield() {
  const group = new THREE.Group(), size = SHIELD.radius * 2;
  const mat = new THREE.MeshBasicMaterial({ map: bubble(), transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
  const glowMat = new THREE.MeshBasicMaterial({ map: softDot(), color: 0x7fe0ff, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending });
  const ball = new THREE.Mesh(QUAD, mat), glow = new THREE.Mesh(QUAD, glowMat);
  ball.position.z = 0.25; glow.position.z = 0.24; ball.renderOrder = 3; glow.renderOrder = 3;
  group.add(glow, ball);
  let up = 0, hitT = 0;
  return {
    group,
    hit() { hitT = 0.3; },
    get up() { return up; },
    update(dt, t, s) {
      up = damp(up, s.power ? 1 : 0, 14, dt);
      hitT = Math.max(0, hitT - dt);
      const flicker = s.power && s.soon ? (Math.sin(t * 40) > 0 ? 1 : 0.35) : 1;
      const gather = !s.power && s.soon ? 0.5 + 0.5 * Math.sin(t * 22) : 0, flare = hitT / 0.3;
      const k = (0.7 + 0.3 * up) * (1 + 0.025 * Math.sin(t * 3.1) + 0.1 * flare);
      group.position.set(s.x, s.y + SHIELD.rise, 0);
      ball.scale.set(size * k, size * k, 1); glow.scale.set(size * 1.5, size * 1.5, 1);
      mat.opacity = up * flicker;
      glowMat.opacity = 0.2 * up * flicker + 0.32 * gather + 0.55 * flare;
      group.visible = mat.opacity > 0.01 || glowMat.opacity > 0.01;
    },
    dispose() { mat.dispose(); glowMat.dispose(); }
  };
}

/** Whatever goes with a King's move and is not the King himself; null for moves that need nothing. */
export function createBossFx(move, theme) {
  if (move === BOSS.blow) return createBreath(theme);
  if (move === BOSS.shield) return createShield();
  return null;
}

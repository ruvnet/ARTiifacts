#!/usr/bin/env node
// How a casual player does: every throw is aimed at a toilet that is still standing (now and then at a crate of
// powder or a weight on a chain instead), with a shaky hand. The aim uses
// what the dotted preview shows (gravity, wind, steady jets, drains), not the walls in the way.
//   node tools/casual.mjs [games] [--only ids] [--mode 0|1|2]   prints the share of games won and the average stars
import { pathToFileURL } from 'node:url';
import { chosen, loadWasm, rngOf } from './solve.mjs';
import { Session } from '../web/src/sim/session.js';
import { CLASS, GRAVITY, MAT, STRIDE_BODY, TERD_INFO, MIN_SPEED } from '../web/src/sim/constants.js';

const STEP = 1 / 30;

/** Closest a throw comes to the target. */
function miss(level, target, angle, speed) {
  const g = GRAVITY * (level.twist?.gravity ?? 1), wind = level.twist?.wind ?? 0;
  const jets = (level.jets ?? []).filter((j) => !j.period), drains = level.portals ?? [];
  let warped = false;
  let x = level.launcher.x, y = level.launcher.y, vx = Math.cos(angle) * speed, vy = Math.sin(angle) * speed, best = 99;
  for (let t = 0; t < 3 && y > -2; t += STEP) {
    x += vx * STEP; y += vy * STEP + 0.5 * g * STEP * STEP; vx += wind * STEP; vy += g * STEP;
    for (const j of jets) if (Math.abs(x - j.x) < j.w / 2 && Math.abs(y - j.y) < j.h / 2) { vx += j.ax * STEP; vy += j.ay * Math.max(0, 1 - vy / 10) * STEP; }
    for (const p of drains) if (!warped) {
      if (Math.hypot(x - p.ax, y - p.ay) < p.r) { warped = true; x += p.bx - p.ax; y += p.by - p.ay; vx *= 0.45; vy *= 0.45; }
      else if (Math.hypot(x - p.bx, y - p.by) < p.r) { warped = true; x += p.ax - p.bx; y += p.ay - p.by; vx *= 0.45; vy *= 0.45; }
    }
    best = Math.min(best, Math.hypot(x - target.x, y - target.y));
  }
  return best;
}

function aimAt(level, kind, target, rng) {
  const power = 0.72 + rng() * 0.28, speed = MIN_SPEED + (TERD_INFO[kind].maxSpeed - MIN_SPEED) * power, high = rng() < 0.3;
  let low = null, top = null, best = { angle: Math.PI / 4, miss: 99 };
  for (let angle = -0.2; angle <= 1.4; angle += 0.04) {
    const d = miss(level, target, angle, speed);
    if (d < best.miss) best = { angle, miss: d };
    if (d < 0.35) { low ??= angle; top = angle; }
  }
  const angle = low == null ? best.angle : high ? top : low;
  return { angle: angle + (rng() + rng() - 1) * 0.09, power: Math.min(1, power + (rng() - 0.5) * 0.08) };
}

/** One game. Returns the session's result. */
export function casual(core, level, seed) {
  const rng = rngOf(seed), s = new Session(core, level);
  for (let guard = 0; guard < 14 && !s.result; guard += 1) {
    for (let i = 0, wait = 60 + Math.floor(rng() * 90); i < wait; i += 1) s.step();
    if (s.result) break;
    const foes = [];
    for (let i = 0; i < core.bodies.length; i += STRIDE_BODY) if (core.bodies[i + 1] === CLASS.enemy) foes.push({ x: core.bodies[i + 4], y: core.bodies[i + 5] });
    if (s.phase === 'aim' && foes.length) {
      // now and then something heavy on a chain, or a crate of powder that is still there, looks more tempting than a toilet
      const powder = [];
      for (let i = 0; i < core.bodies.length; i += STRIDE_BODY) if (core.bodies[i + 1] === CLASS.block && core.bodies[i + 2] === MAT.tnt) powder.push({ x: core.bodies[i + 4], y: core.bodies[i + 5] });
      const bait = rng() < 0.35 ? [...level.blocks.filter((b) => b.tie && b.tie.snap > 0), ...powder] : [], from = bait.length ? bait : foes;
      const shot = aimAt(level, s.currentKind, from[Math.floor(rng() * from.length)], rng);
      s.fire(shot.angle, shot.power);
      const tap = rng() < 0.5 ? 12 + Math.floor(rng() * 22) : -1;
      for (let i = 0; s.phase === 'flight' && i < 1500; i += 1) { if (i === tap) s.tap(); s.step(); }
    }
  }
  for (let i = 0; !s.result && i < 1500; i += 1) s.step();
  return s.result;
}

/** Share of games won and the average stars of a win. */
export function casualRate(core, level, games) {
  let won = 0, stars = 0;
  for (let g = 0; g < games; g += 1) { const r = casual(core, level, 900 + g * 13); if (r?.won) { won += 1; stars += r.stars; } }
  return { rate: won / games, stars: stars / Math.max(1, won) };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const games = Number(process.argv[2]) || 60;
  loadWasm().then((core) => {
    for (const level of chosen(process.argv)) {
      const { rate, stars } = casualRate(core, level, games);
      console.log(`${level.id.padEnd(6)} ${level.name.padEnd(20)} ${(level.twist?.name ?? '').padEnd(15)} casual win ${String(Math.round(100 * rate)).padStart(3)}%  stars when won ${stars.toFixed(1)}`);
    }
  });
}

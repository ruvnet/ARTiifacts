// Camera director. A narrow-FOV perspective camera frames a rectangle of the XY play plane.
// Portrait first: the whole level fits the width, the ground line sits in the lower third so a thumb
// has room to drag, and the sky above holds the arc.
import * as THREE from 'three/webgpu';
import { damp, clamp, lerp } from './render/kit.js';

const FOV = 30;
const TAN = Math.tan((FOV * Math.PI) / 360);
const _v = new THREE.Vector3();

// Deterministic value noise in -1..1 (per-axis seed keeps axes independent).
function noise(t, seed) {
  const x = Math.sin(t * 12.9898 + seed * 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

export class CameraRig {
  constructor() {
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 1, 700);
    this.w = 1; this.h = 1; this.aspect = 1;
    this.x0 = -8; this.x1 = 8; this.top = 8;         // overview rectangle of the current level
    this.cx = 0; this.width = 16; this.need = 8;      // smoothed framing
    this.tcx = 0; this.twidth = 16; this.tneed = 8; this.lambda = 3;
    this.trauma = 0; this.time = 0; this.shake = true;
    this.lift = 0; this.liftTarget = 0;               // extra ground share, used to raise the scene above the title buttons
    this.visW = 16; this.visH = 9; this.ppu = 20; this.centerY = 0; this.dist = 40;
  }
  resize(w, h) {
    this.w = Math.max(1, w); this.h = Math.max(1, h); this.aspect = this.w / this.h;
    this.camera.aspect = this.aspect; this.camera.updateProjectionMatrix();
  }
  // Share of the screen height below the ground line.
  baseFrac() { return clamp(lerp(0.3, 0.19, (this.aspect - 0.6) / 1.0), 0.19, 0.3); }
  groundFrac() { return this.baseFrac() + this.lift; }
  /**
   * Frames a rectangle of the play plane in what panels leave free of the screen: x0..x1 between the left and right
   * insets, the ground line on the bottom inset and `top` under the top one. Insets are in pixels. Whichever of
   * width and height is the tighter fit decides the size; the rectangle is centred in the free part either way.
   */
  frameWithin(x0, x1, top, { l = 0, r = 0, t = 0, b = 0 } = {}, lambda = 6) {
    const g = clamp(b / this.h, 0.04, 0.6), above = (1 - g) * this.h;
    const byWidth = Math.max(1, this.w - l - r) / (x1 - x0), byHeight = Math.max(40, above - t) / (top * 1.03), perUnit = Math.min(byWidth, byHeight);
    this.x0 = x0; this.x1 = x1; this.top = top;
    this.twidth = this.w / byWidth; this.tcx = (x0 + x1) / 2 + (r - l) / (2 * perUnit);
    this.tneed = (top * above) / Math.max(40, above - t);
    this.liftTarget = g - this.baseFrac(); this.lambda = lambda;
  }
  // Title and level select put controls low on the screen, so the diorama moves up to stay visible.
  setMenuFraming(on) { this.liftTarget = on ? (this.aspect < 1 ? 0.15 : 0.06) : 0; }
  setOverview(x0, x1, top) { this.x0 = x0; this.x1 = x1; this.top = top; }
  toOverview(lambda = 2.4) { this.tcx = (this.x0 + this.x1) / 2; this.twidth = this.x1 - this.x0; this.tneed = this.top; this.lambda = lambda; }
  focus(cx, width, need, lambda = 4) { this.tcx = cx; this.twidth = width; this.tneed = need; this.lambda = lambda; }
  snap() { this.cx = this.tcx; this.width = this.twidth; this.need = this.tneed; this.lift = this.liftTarget; }
  addTrauma(amount) { if (this.shake) this.trauma = Math.min(1, this.trauma + amount); }
  update(dt) {
    this.time += dt;
    this.cx = damp(this.cx, this.tcx, this.lambda, dt);
    this.width = damp(this.width, this.twidth, this.lambda, dt);
    this.need = damp(this.need, this.tneed, this.lambda, dt);
    this.lift = damp(this.lift, this.liftTarget, 4, dt);
    const g = this.groundFrac();
    let dist = this.width / 2 / (TAN * this.aspect);
    const distForTop = (this.need * 1.03) / ((1 - g) * 2 * TAN);   // 3% headroom covers the slight downward tilt
    if (dist < distForTop) dist = distForTop;
    const H = 2 * dist * TAN;
    const cy = H * (0.5 - g);
    this.dist = dist; this.centerY = cy; this.visH = H; this.visW = H * this.aspect; this.ppu = this.h / H;
    const cam = this.camera;
    cam.position.set(this.cx, cy + dist * 0.05, dist);
    cam.lookAt(this.cx, cy, 0);
    this.trauma = Math.max(0, this.trauma - 1.4 * dt);
    if (this.trauma > 0) {
      const s = this.trauma * this.trauma, f = this.time * 32, amp = 0.035 * this.visW;
      cam.position.x += amp * s * noise(f, 1);
      cam.position.y += amp * s * noise(f, 2);
      cam.rotation.z += 0.06 * s * noise(f, 3);
    }
    cam.updateMatrixWorld();
  }
  /** The point of the play plane under a place on the screen. */
  screenToWorld(px, py, out) {
    _v.set((px / this.w) * 2 - 1, 1 - (py / this.h) * 2, 0.5).unproject(this.camera);
    const eye = this.camera.position, t = eye.z / (eye.z - _v.z);
    out.x = eye.x + (_v.x - eye.x) * t;
    out.y = eye.y + (_v.y - eye.y) * t;
    return out;
  }
  worldToScreen(x, y, out) {
    _v.set(x, y, 0).project(this.camera);
    out.x = (_v.x * 0.5 + 0.5) * this.w;
    out.y = (-_v.y * 0.5 + 0.5) * this.h;
    return out;
  }
}

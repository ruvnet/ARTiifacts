//! C ABI over one global world. No imports, no host state.
use crate::world::{Rules, World, BODY_STRIDE};
use std::cell::RefCell;

thread_local! {
    static WORLD: RefCell<World> = RefCell::new(World::new(-9.81, -11.0, 12.0, 13.0));
    /// The world as it was at the last `tc_snapshot`.
    static SAVED: RefCell<Option<World>> = const { RefCell::new(None) };
}

fn with<R>(f: impl FnOnce(&mut World) -> R) -> R {
    WORLD.with(|w| f(&mut w.borrow_mut()))
}

/// Rejects NaN and infinities at the boundary; they would poison the solver.
fn finite(values: &[f32]) -> bool {
    values.iter().all(|v| v.is_finite())
}

#[no_mangle]
pub extern "C" fn tc_version() -> u32 {
    crate::tuning::VERSION
}

#[no_mangle]
pub extern "C" fn tc_reset(gravity_y: f32, min_x: f32, max_x: f32, max_y: f32) {
    if finite(&[gravity_y, min_x, max_x, max_y]) && max_x > min_x {
        with(|w| *w = World::new(gravity_y, min_x, max_x, max_y));
    }
}

#[no_mangle]
pub extern "C" fn tc_set_seed(seed: u32) {
    with(|w| w.set_seed(seed));
}

#[no_mangle]
pub extern "C" fn tc_add_static(x: f32, y: f32, w: f32, h: f32, angle: f32) -> u32 {
    if !finite(&[x, y, w, h, angle]) || w <= 0.0 || h <= 0.0 {
        return 0;
    }
    with(|world| world.add_static(x, y, w, h, angle))
}

#[no_mangle]
pub extern "C" fn tc_add_block(mat: u32, shape: u32, x: f32, y: f32, w: f32, h: f32, angle: f32) -> u32 {
    if !finite(&[x, y, w, h, angle]) || w <= 0.0 || h <= 0.0 {
        return 0;
    }
    with(|world| world.add_block(mat, shape, x, y, w, h, angle))
}

/// Ends the ground at x = `edge`: a cliff over the liquid.
#[no_mangle]
pub extern "C" fn tc_set_edge(edge: f32) {
    if edge.is_finite() {
        with(|w| w.set_edge(edge));
    }
}

#[no_mangle]
pub extern "C" fn tc_add_bumper(kind: u32, x: f32, y: f32, w: f32, h: f32, angle: f32) -> u32 {
    if !finite(&[x, y, w, h, angle]) || w <= 0.0 || h <= 0.0 {
        return 0;
    }
    with(|world| world.add_bumper(kind, x, y, w, h, angle))
}

#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn tc_add_mover(kind: u32, w: f32, h: f32, cx: f32, cy: f32, rx: f32, ry: f32, rate: f32, phase: f32) -> u32 {
    if !finite(&[w, h, cx, cy, rx, ry, rate, phase]) || w <= 0.0 || h <= 0.0 {
        return 0;
    }
    with(|world| world.add_mover(kind, (w, h), (cx, cy), (rx, ry), rate, phase))
}

/// Makes enemy `id` a boss with a move of its own: 1 swat, 2 breath, 3 thrown plungers, 4 guards, 5 shield.
#[no_mangle]
pub extern "C" fn tc_set_boss(id: u32, kind: u32) -> u32 {
    with(|w| u32::from(w.set_boss(id, kind)))
}

/// Keeps a copy of the whole world. `tc_restore` puts it back, as often as wanted.
#[no_mangle]
pub extern "C" fn tc_snapshot() {
    let copy = with(|w| w.snapshot());
    SAVED.with(|s| *s.borrow_mut() = Some(copy));
}

/// 1 if there was a snapshot to go back to.
#[no_mangle]
pub extern "C" fn tc_restore() -> u32 {
    let copy = SAVED.with(|s| s.borrow().as_ref().map(World::snapshot));
    match copy {
        Some(world) => {
            with(|w| *w = world);
            1
        }
        None => 0,
    }
}

/// What a Twist changes: wind (m/s^2), bounce and size of terds (1 = normal), and whether every terd explodes.
#[no_mangle]
pub extern "C" fn tc_set_rules(wind: f32, bounce: f32, boom: u32, size: f32) {
    if finite(&[wind, bounce, size]) && bounce > 0.0 && size > 0.0 {
        with(|w| w.set_rules(Rules { wind, bounce, boom: boom != 0, size }));
    }
}

#[no_mangle]
pub extern "C" fn tc_add_rotor(w: f32, h: f32, x: f32, y: f32, rate: f32, phase: f32) -> u32 {
    if !finite(&[w, h, x, y, rate, phase]) || w <= 0.0 || h <= 0.0 {
        return 0;
    }
    with(|world| world.add_rotor((w, h), (x, y), rate, phase))
}

#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn tc_add_jet(x: f32, y: f32, w: f32, h: f32, ax: f32, ay: f32, period: f32, duty: f32) {
    if finite(&[x, y, w, h, ax, ay, period, duty]) && w > 0.0 && h > 0.0 {
        with(|world| world.add_jet((x, y), (w, h), (ax, ay), period, duty));
    }
}

#[no_mangle]
pub extern "C" fn tc_add_portal(ax: f32, ay: f32, bx: f32, by: f32, radius: f32) {
    if finite(&[ax, ay, bx, by, radius]) && radius > 0.0 {
        with(|w| w.add_portal((ax, ay), (bx, by), radius));
    }
}

/// Hangs or balances a body on a fixed point; a projectile hit of `snap` N*s or more lets it go (0 = never).
#[no_mangle]
pub extern "C" fn tc_add_tie(id: u32, x: f32, y: f32, snap: f32) -> u32 {
    if !finite(&[x, y, snap]) {
        return 0;
    }
    with(|w| u32::from(w.add_tie(id, x, y, snap)))
}

#[no_mangle]
pub extern "C" fn tc_add_enemy(kind: u32, x: f32, y: f32) -> u32 {
    if !finite(&[x, y]) {
        return 0;
    }
    with(|w| w.add_enemy(kind, x, y))
}

#[no_mangle]
pub extern "C" fn tc_launch(kind: u32, x: f32, y: f32, vx: f32, vy: f32) -> u32 {
    if !finite(&[x, y, vx, vy]) {
        return 0;
    }
    with(|w| w.launch(kind, x, y, vx, vy))
}

#[no_mangle]
pub extern "C" fn tc_ability() -> u32 {
    with(|w| u32::from(w.ability()))
}

#[no_mangle]
pub extern "C" fn tc_step() {
    with(World::step);
}

#[no_mangle]
pub extern "C" fn tc_bodies_ptr() -> *const f32 {
    with(|w| w.bodies().as_ptr())
}

#[no_mangle]
pub extern "C" fn tc_bodies_len() -> u32 {
    with(|w| (w.bodies().len() / BODY_STRIDE) as u32)
}

#[no_mangle]
pub extern "C" fn tc_events_ptr() -> *const f32 {
    with(|w| w.events().as_ptr())
}

#[no_mangle]
pub extern "C" fn tc_events_len() -> u32 {
    with(|w| (w.events().len() / 8) as u32)
}

#[no_mangle]
pub extern "C" fn tc_score() -> u32 {
    with(|w| w.score())
}

#[no_mangle]
pub extern "C" fn tc_enemies_alive() -> u32 {
    with(|w| w.enemies_alive())
}

#[no_mangle]
pub extern "C" fn tc_active_projectile() -> u32 {
    with(|w| w.active_projectile())
}

#[no_mangle]
pub extern "C" fn tc_settled() -> u32 {
    with(|w| u32::from(w.settled()))
}

#[no_mangle]
pub extern "C" fn tc_frame() -> u32 {
    with(|w| w.frame())
}

#[no_mangle]
pub extern "C" fn tc_predict(x: f32, y: f32, vx: f32, vy: f32, steps: u32, every: u32) -> *const f32 {
    let steps = if finite(&[x, y, vx, vy]) { steps } else { 0 };
    with(|w| w.predict(x, y, vx, vy, steps, every).as_ptr())
}

/// Number of x,y pairs written by the last `tc_predict`.
#[no_mangle]
pub extern "C" fn tc_predict_len() -> u32 {
    with(|w| (w.predicted().len() / 2) as u32)
}

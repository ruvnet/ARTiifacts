#![allow(dead_code)]
use terd_core::world::World;

pub const IMPACT: f32 = 1.0;
pub const DAMAGE: f32 = 2.0;
pub const BREAK: f32 = 3.0;
pub const KILL: f32 = 4.0;
pub const EXPLOSION: f32 = 5.0;
pub const SPLAT: f32 = 6.0;
pub const ABILITY: f32 = 7.0;
pub const ZONE: f32 = 8.0;
pub const SPENT: f32 = 9.0;

pub const WOOD: u32 = 0;
pub const GLASS: u32 = 1;
pub const STONE: u32 = 2;
pub const BOX: u32 = 0;

pub fn world() -> World {
    World::new(-9.81, -11.0, 12.0, 13.0)
}

pub fn body(w: &World, id: u32) -> Option<[f32; 16]> {
    w.bodies().chunks_exact(16).find(|b| b[0] as u32 == id).map(|b| b.try_into().unwrap())
}

pub fn hp01(w: &World, id: u32) -> f32 {
    body(w, id).map_or(0.0, |b| b[9])
}

/// Steps n frames, returning every event emitted on the way.
pub fn run(w: &mut World, n: u32) -> Vec<[f32; 8]> {
    let mut all = Vec::new();
    for _ in 0..n {
        w.step();
        all.extend(w.events().chunks_exact(8).map(|e| <[f32; 8]>::try_from(e).unwrap()));
    }
    all
}

pub fn of(events: &[[f32; 8]], kind: f32) -> Vec<[f32; 8]> {
    events.iter().copied().filter(|e| e[0] == kind).collect()
}

/// Fires a terd horizontally from just left of `x` so gravity barely matters.
pub fn shoot_at(w: &mut World, kind: u32, x: f32, y: f32, speed: f32) -> u32 {
    let gap = 0.7;
    let t = gap / speed;
    w.launch(kind, x - gap, y - 4.905 * t * t, speed, 9.81 * t)
}

pub const TNT: u32 = 3;
pub const SPLASH: f32 = 10.0;
pub const SNAP: f32 = 11.0;

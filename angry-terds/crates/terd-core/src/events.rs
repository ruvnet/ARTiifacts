//! Per-step event buffer, stride 8: [type, x, y, a, b, c, d, id].

pub const IMPACT: f32 = 1.0;
pub const DAMAGE: f32 = 2.0;
pub const BREAK: f32 = 3.0;
pub const KILL: f32 = 4.0;
pub const EXPLOSION: f32 = 5.0;
pub const SPLAT: f32 = 6.0;
pub const ABILITY: f32 = 7.0;
pub const ZONE: f32 = 8.0;
pub const SPENT: f32 = 9.0;
pub const SPLASH: f32 = 10.0;
pub const SNAP: f32 = 11.0;
/// Went into a drain at x, y and came out at a, b; c = kind.
pub const WARP: f32 = 12.0;

/// The King did something at x, y: a = move, b = phase or what happened, c, d = details; id = the King.
pub const BOSS: f32 = 13.0;

/// Events raised since the last publish are queued, so ones raised between
/// steps (abilities) show up in the next step's buffer.
#[derive(Default, Clone)]
pub struct Events {
    out: Vec<f32>,
    queued: Vec<f32>,
}

impl Events {
    pub fn push(&mut self, kind: f32, at: (f32, f32), args: [f32; 4], id: u32) {
        let [a, b, c, d] = args;
        self.queued.extend_from_slice(&[kind, at.0, at.1, a, b, c, d, id as f32]);
    }

    pub fn publish(&mut self) {
        std::mem::swap(&mut self.out, &mut self.queued);
        self.queued.clear();
    }

    pub fn published(&self) -> &[f32] {
        &self.out
    }
}

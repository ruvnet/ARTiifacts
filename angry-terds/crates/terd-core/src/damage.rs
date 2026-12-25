//! Hit points, breaking, killing and attacker multipliers.
use crate::entity::*;
use crate::events;
use crate::tuning as t;
use crate::world::World;

/// Who dealt the damage: (class, kind).
pub type Attacker = (u8, u8);

pub fn multiplier(attacker: Attacker, class: u8, kind: u8) -> f32 {
    if attacker.0 != PROJECTILE {
        return 1.0;
    }
    let block = class == BLOCK;
    match (attacker.1, kind) {
        (1 | 6, 1) if block => 2.5,
        (1 | 6, 2) if block => 0.4,
        (7, 1) if block => 2.2,
        (7, _) if class == ENEMY => 3.0,
        (0, 0) if block => 1.2,
        (4, 2) if block => 2.0,
        (4, 0) if block => 1.4,
        _ => 1.0,
    }
}

/// Damage for a contact impulse `j` on a block or enemy.
pub fn impulse_damage(attacker: Attacker, class: u8, kind: u8, j: f32) -> f32 {
    let k = kind as usize;
    let (mut threshold, gain) = match class {
        BLOCK => (t::BLOCK_J0[k], t::BLOCK_K[k]),
        ENEMY => (t::ENEMY_J0[k], t::ENEMY_K[k]),
        _ => return 0.0,
    };
    if attacker.0 == PROJECTILE && attacker.1 >= 6 {
        threshold *= t::SUB_J0_SCALE;
    }
    (j - threshold).max(0.0) * gain * multiplier(attacker, class, kind)
}

impl World {
    /// Applies damage to entity `i`; returns true if it was destroyed by this call.
    pub(crate) fn damage(&mut self, i: usize, amount: f32) -> bool {
        let at = self.position(i);
        if amount > 0.0 && self.shield_stops(i) {
            return false;
        }
        let ent = &mut self.ents[i];
        if ent.dead || amount <= 0.0 || !matches!(ent.class, BLOCK | ENEMY) {
            return false;
        }
        let dealt = amount.min(ent.hp);
        ent.hp -= dealt;
        let args = [dealt, ent.hp / ent.max_hp, ent.class as f32, ent.kind as f32];
        let (id, destroyed) = (ent.id, ent.hp <= 1e-4);
        self.damage_points += dealt * t::POINTS_PER_HP;
        self.events.push(events::DAMAGE, (at.x, at.y), args, id);
        if destroyed {
            self.destroy(i);
        }
        destroyed
    }

    pub(crate) fn destroy(&mut self, i: usize) {
        if self.ents[i].class == ENEMY {
            self.kill_enemy(i);
            return;
        }
        let at = self.position(i);
        let angle = self.physics.bodies[self.ents[i].body].rotation().angle();
        let ent = &mut self.ents[i];
        ent.dead = true;
        let (mat, shape, id) = (ent.kind as usize, ent.shape as f32, ent.id);
        let score = t::BREAK_SCORE[mat];
        self.score += score;
        let args = [score as f32, mat as f32, shape, angle];
        self.events.push(events::BREAK, (at.x, at.y), args, id);
        if mat == t::TNT {
            self.queue_tnt(at, id);
        }
    }
}

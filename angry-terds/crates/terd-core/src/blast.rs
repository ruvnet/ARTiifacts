//! Area effects: explosions, acid zones and cow pie fuses.
use crate::damage::multiplier;
use crate::entity::*;
use crate::events;
use crate::tuning as t;
use crate::world::World;
use rapier2d::prelude::*;

#[derive(Clone)]
pub struct Blast {
    pub at: Vector,
    pub radius: f32,
    pub damage: f32,
    /// Velocity kick at the centre, in N*s.
    pub impulse: f32,
    pub stone_mult: f32,
    /// No EXPLOSION event: a knock-on effect of something that already has its own.
    pub silent: bool,
    /// Terd kind, or SOURCE_ENEMY_BASE + enemy kind.
    pub source_kind: u32,
    pub source_id: u32,
    pub delay: u32,
}

#[derive(Clone)]
pub struct Zone {
    pub at: Vector,
    pub left: f32,
}

impl World {
    pub(crate) fn queue_can_blast(&mut self, at: Vector, id: u32) {
        self.blasts.push(Blast {
            at,
            radius: t::SPRAY_CAN_RADIUS,
            damage: t::SPRAY_CAN_DAMAGE,
            impulse: t::BLAST_IMPULSE,
            stone_mult: 1.0,
            silent: false,
            source_kind: t::SOURCE_ENEMY_BASE + 2,
            source_id: id,
            delay: t::CHAIN_DELAY_FRAMES,
        });
    }

    pub(crate) fn queue_bomb(&mut self, at: Vector, id: u32) {
        self.blasts.push(Blast {
            at,
            radius: t::BOMB_RADIUS,
            damage: t::BOMB_DAMAGE,
            impulse: t::BLAST_IMPULSE,
            stone_mult: 1.0,
            silent: false,
            source_kind: 5,
            source_id: id,
            delay: 0,
        });
    }

    pub(crate) fn queue_slam(&mut self, at: Vector, id: u32) {
        self.blasts.push(Blast {
            at,
            radius: t::SLAM_RADIUS,
            damage: t::SLAM_DAMAGE,
            impulse: t::BLAST_IMPULSE,
            stone_mult: t::SLAM_STONE_MULT,
            silent: false,
            source_kind: 4,
            source_id: id,
            delay: 0,
        });
    }

    pub(crate) fn queue_tnt(&mut self, at: Vector, id: u32) {
        self.blasts.push(Blast {
            at,
            radius: t::TNT_RADIUS,
            damage: t::TNT_DAMAGE,
            impulse: t::BLAST_IMPULSE,
            stone_mult: 1.0,
            silent: false,
            source_kind: t::SOURCE_TNT,
            source_id: id,
            delay: t::CHAIN_DELAY_FRAMES,
        });
    }

    /// A terd at the end of its bounce.
    fn queue_pop(&mut self, kind: u8, at: Vector, id: u32) {
        let k = kind as usize;
        if self.rules.boom {
            let (radius, damage) = if kind == 6 { (t::BOOM_GLOB.0, t::BOOM_GLOB.1) } else { (t::BOOM_RADIUS, t::BOOM_DAMAGE) };
            self.queue_bomb(at, id);
            if let Some(blast) = self.blasts.last_mut() {
                (blast.radius, blast.damage) = (radius, damage);
            }
            return;
        }
        self.blasts.push(Blast {
            at,
            radius: t::POP_RADIUS[k],
            damage: t::POP_DAMAGE[k],
            impulse: t::POP_IMPULSE[k],
            stone_mult: 1.0,
            silent: false,
            source_kind: kind as u32,
            source_id: id,
            delay: 0,
        });
    }

    /// Pushes things without an event of its own: the jolt of a hit, the burst of a dying enemy.
    pub(crate) fn queue_push(&mut self, at: Vector, radius: f32, impulse: f32, damage: f32, id: u32, delay: u32) {
        if radius > 0.0 {
            let source_kind = t::SOURCE_ENEMY_BASE;
            self.blasts.push(Blast { at, radius, damage, impulse, stone_mult: 1.0, silent: true, source_kind, source_id: id, delay });
        }
    }

    pub(crate) fn open_zone(&mut self, at: Vector) {
        let id = self.alloc_id();
        self.zones.push(Zone { at, left: t::ACID_DURATION });
        let args = [t::ACID_RADIUS, t::ACID_DURATION, 3.0, 0.0];
        self.events.push(events::ZONE, (at.x, at.y), args, id);
    }

    /// Distance from `point` to the surface of entity `i` (0 inside).
    fn distance_to(&self, i: usize, point: Vector) -> f32 {
        let ent = &self.ents[i];
        let local = self.physics.bodies[ent.body].position().inverse_transform_point(point);
        if ent.shape == BALL {
            return (local.length() - ent.hw).max(0.0);
        }
        let half = Vector::new(ent.hw, ent.hh);
        (local - local.clamp(-half, half)).length()
    }

    pub(crate) fn tick_blasts(&mut self) {
        let mut waiting = Vec::new();
        // Newly queued blasts (chains) land in self.blasts while we iterate.
        for mut blast in std::mem::take(&mut self.blasts) {
            if blast.delay > 0 {
                blast.delay -= 1;
                waiting.push(blast);
            } else {
                self.explode(&blast);
            }
        }
        self.blasts.append(&mut waiting);
    }

    fn explode(&mut self, blast: &Blast) {
        let args = [blast.radius, blast.source_kind as f32, 0.0, 0.0];
        if !blast.silent {
            self.events.push(events::EXPLOSION, (blast.at.x, blast.at.y), args, blast.source_id);
        }
        for i in 0..self.ents.len() {
            let ent = &self.ents[i];
            if ent.dead || ent.class == STATIC || ent.id == blast.source_id {
                continue;
            }
            let d = self.distance_to(i, blast.at);
            if d >= blast.radius {
                continue;
            }
            self.kick(i, blast, d / blast.radius);
            let stone = self.ents[i].class == BLOCK && self.ents[i].kind == 2;
            let mult = if stone { blast.stone_mult } else { 1.0 };
            let u = d / blast.radius;
            self.damage(i, blast.damage * (1.0 - u * u) * mult);
        }
    }

    /// Radial velocity kick with some lift and spin; lighter bodies fly further.
    fn kick(&mut self, i: usize, blast: &Blast, u: f32) {
        // A live pie or a terd in flight is not knocked off course by the jolt of its own hit.
        if blast.silent && self.ents[i].class == PROJECTILE {
            return;
        }
        let wobble = self.random_signed();
        let body = &mut self.physics.bodies[self.ents[i].body];
        let away = (body.translation() - blast.at).normalize_or(Vector::Y);
        let lift = if blast.silent { 0.0 } else { t::BLAST_LIFT };
        let dir = (away + Vector::Y * lift).normalize_or(Vector::Y);
        let dv = (blast.impulse * (1.0 - u) / body.mass().max(0.05)).min(t::BLAST_MAX_DV);
        body.set_linvel(body.linvel() + dir * dv, true);
        body.set_angvel(body.angvel() + (wobble - away.x * 0.6) * dv * t::BLAST_SPIN, true);
        if !blast.silent && dv > 1.5 {
            self.cut_tie(self.ents[i].id, f32::INFINITY);
        }
    }

    pub(crate) fn tick_zones(&mut self) {
        let zones: Vec<Vector> = self.zones.iter().map(|z| z.at).collect();
        for at in zones {
            self.corrode(at);
        }
        for zone in &mut self.zones {
            zone.left -= t::DT;
        }
        self.zones.retain(|z| z.left > 0.0);
    }

    fn corrode(&mut self, at: Vector) {
        for i in 0..self.ents.len() {
            let ent = &self.ents[i];
            let (class, kind) = (ent.class, ent.kind);
            let dps = match class {
                BLOCK => t::ACID_DPS_BLOCK[kind as usize],
                ENEMY => t::ACID_DPS_ENEMY,
                _ => continue,
            };
            if self.distance_to(i, at) <= t::ACID_RADIUS {
                self.damage(i, dps * t::DT * multiplier((PROJECTILE, 3), class, kind));
            }
        }
    }

    pub(crate) fn tick_fuses(&mut self) {
        for i in 0..self.ents.len() {
            let Some(left) = self.ents[i].shot.fuse else { continue };
            let left = left - t::DT;
            self.ents[i].shot.fuse = Some(left);
            if left <= 0.0 && !self.ents[i].dead {
                let (at, id) = (self.position(i), self.ents[i].id);
                self.ents[i].shot.fuse = None;
                match self.ents[i].kind {
                    5 => self.queue_bomb(at, id),
                    kind => self.queue_pop(kind, at, id),
                }
                self.vanish(i);
            }
        }
    }
}

//! Tap abilities and on-contact effects of projectiles.
use crate::events;
use crate::tuning as t;
use crate::world::World;
use rapier2d::prelude::*;

fn rotated(v: Vector, degrees: f32) -> Vector {
    let (sin, cos) = libm::sincosf(degrees.to_radians());
    Vector::new(v.x * cos - v.y * sin, v.x * sin + v.y * cos)
}

impl World {
    /// Fires the active projectile's ability. Once per projectile, only before it is spent.
    pub fn ability(&mut self) -> bool {
        let Some(i) = self.index_of(self.active) else { return false };
        let ent = &self.ents[i];
        if !ent.is_unspent_shot() || ent.shot.ability_used || ent.kind > 5 {
            return false;
        }
        let (kind, id, at) = (ent.kind, ent.id, self.position(i));
        let vel = self.physics.bodies[ent.body].linvel();
        self.ents[i].shot.ability_used = true;
        self.events.push(events::ABILITY, (at.x, at.y), [kind as f32, 0.0, 0.0, 0.0], id);
        match kind {
            0 => self.boost(i, vel),
            1 => self.split(i, at, vel),
            2 => self.spray(i, at, vel),
            3 => self.consume(i, |w| w.open_zone(at)),
            4 => self.slam(i, vel),
            _ => self.consume(i, |w| w.queue_bomb(at, id)),
        }
        true
    }

    fn set_velocity(&mut self, i: usize, vel: Vector) {
        self.physics.bodies[self.ents[i].body].set_linvel(vel, true);
    }

    fn boost(&mut self, i: usize, vel: Vector) {
        let fast = vel * t::BOOST_FACTOR;
        let cap = t::BOOST_CAP / fast.length().max(t::BOOST_CAP);
        self.set_velocity(i, fast * cap);
    }

    fn slam(&mut self, i: usize, vel: Vector) {
        self.ents[i].shot.slam_armed = true;
        self.set_velocity(i, Vector::new(vel.x * t::SLAM_VX_FACTOR, t::SLAM_VY));
    }

    /// Removes the projectile right away, then runs what replaces it.
    fn consume(&mut self, i: usize, replace: impl FnOnce(&mut World)) {
        self.vanish(i);
        self.remove_dead();
        replace(self);
    }

    fn split(&mut self, i: usize, at: Vector, vel: Vector) {
        let angles = [-t::SPLIT_ANGLE_DEG, 0.0, t::SPLIT_ANGLE_DEG];
        self.consume(i, |w| {
            for (n, angle) in angles.into_iter().enumerate() {
                let id = w.spawn_shot(6, at, rotated(vel * t::SPLIT_SPEED, angle));
                if n == 1 {
                    w.active = id;
                }
            }
        });
    }

    fn spray(&mut self, i: usize, at: Vector, vel: Vector) {
        let step = 2.0 * t::SPRAY_HALF_ANGLE_DEG / (t::SPRAY_COUNT - 1) as f32;
        self.consume(i, |w| {
            for n in 0..t::SPRAY_COUNT {
                let speed = t::SPRAY_SPEED * (1.0 + t::SPRAY_JITTER * w.random_signed());
                let angle = -t::SPRAY_HALF_ANGLE_DEG + step * n as f32;
                let id = w.spawn_shot(7, at, rotated(vel * speed, angle));
                if n == t::SPRAY_COUNT / 2 {
                    w.active = id;
                }
            }
        });
    }

    pub(crate) fn on_first_contact(&mut self, i: usize, point: Vector) {
        let (kind, id, slam) = (self.ents[i].kind, self.ents[i].id, self.ents[i].shot.slam_armed);
        match kind {
            3 => self.open_zone(point),
            4 if slam => self.queue_slam(point, id),
            5 => self.ents[i].shot.fuse = Some(t::COWPIE_FUSE),
            _ => {}
        }
        let pop = t::POP_AFTER[kind as usize];
        if pop > 0.0 {
            self.ents[i].shot.fuse = Some(pop * (1.0 + t::RUBBER_TIME * (self.rules.bounce - 1.0).max(0.0)));
        } else if kind == 6 && self.rules.boom {
            self.ents[i].shot.fuse = Some(t::BOOM_GLOB.2);
        }
    }
}

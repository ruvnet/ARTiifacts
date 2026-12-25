//! Wind, jets and drains: what moves a terd in mid-air.
use crate::entity::*;
use crate::events;
use crate::tuning as t;
use crate::world::World;
use rapier2d::prelude::*;

impl World {
    /// Change of velocity over one step from the wind and the jets. Without a time only steady jets count (the preview).
    pub(crate) fn push_on(&self, at: Vector, vel: Vector, time: Option<f32>) -> Vector {
        let on = |jet: &&Jet| time.map_or(jet.period <= 0.0, |now| jet.is_on(now));
        let wind = Vector::new(self.rules.wind * t::DT, 0.0);
        self.jets.iter().filter(on).fold(wind, |sum, jet| sum + jet.kick(at, vel))
    }

    pub(crate) fn blow(&mut self, time: f32) {
        // a King who is blowing is one more jet, for as long as he blows
        let breath = self.breaths();
        if self.jets.is_empty() && breath.is_empty() && self.rules.wind == 0.0 {
            return;
        }
        for i in 0..self.ents.len() {
            let ent = &self.ents[i];
            if ent.class == STATIC || ent.dead {
                continue;
            }
            let body = &self.physics.bodies[ent.body];
            let (at, vel) = (body.translation(), body.linvel());
            let blown = breath.iter().fold(Vector::ZERO, |sum, jet| sum + jet.kick(at, vel));
            let kick = if ent.class == PROJECTILE {
                self.push_on(at, vel, Some(time)) + blown
            } else if vel.length() > t::JET_STIR {
                let now = |jet: &&Jet| jet.is_on(time);
                (self.jets.iter().filter(now).fold(Vector::ZERO, |sum, jet| sum + jet.kick(at, vel)) + blown) * t::JET_ON_THINGS
            } else {
                Vector::ZERO
            };
            if kick != Vector::ZERO {
                let handle = self.ents[i].body;
                self.physics.bodies[handle].set_linvel(vel + kick, true);
            }
        }
    }

    pub(crate) fn pass_drains(&mut self) {
        if self.portals.is_empty() {
            return;
        }
        for i in 0..self.ents.len() {
            if self.ents[i].class != PROJECTILE || self.ents[i].dead {
                continue;
            }
            let at = self.position(i);
            let into = self.portals.iter().find_map(|p| {
                let end = p.ends.iter().position(|e| (at - *e).length() < p.radius)?;
                Some((p.ends[end], p.ends[1 - end]))
            });
            let Some((from, to)) = into else {
                self.ents[i].shot.in_drain = false;
                continue;
            };
            if self.ents[i].shot.in_drain {
                continue;
            }
            self.ents[i].shot.in_drain = true;
            let body = &mut self.physics.bodies[self.ents[i].body];
            body.set_translation(to + (at - from), true);
            let vel = body.linvel();
            body.set_linvel(vel * t::WARP_KEEP, true);
            let (kind, id) = (self.ents[i].kind as f32, self.ents[i].id);
            self.events.push(events::WARP, (from.x, from.y), [to.x, to.y, kind, 0.0], id);
        }
    }
}

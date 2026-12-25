//! Turns solved contacts into gameplay: splats, impacts, damage and punch-through.
use crate::damage::impulse_damage;
use crate::entity::*;
use crate::events;
use crate::tuning as t;
use crate::world::World;
use rapier2d::prelude::*;

/// One touching pair after a step. Side 0 is the first collider.
pub struct Hit {
    /// Entity index per side; None is the ground.
    pub ent: [Option<usize>; 2],
    /// Contact impulse magnitude in N*s.
    pub j: f32,
    /// Unit normal from side 0 to side 1.
    pub normal: Vector,
    pub point: Vector,
    /// Approximate approach speed before the step.
    pub closing: f32,
}

struct Impact {
    strength: f32,
    at: (f32, f32),
    args: [f32; 4],
    id: u32,
}

impl World {
    fn entity_of(&self, collider: ColliderHandle) -> Option<usize> {
        let body = self.physics.colliders[collider].parent()?;
        self.index_of(self.physics.bodies[body].user_data as u32)
    }

    fn closing_speed(&self, ent: [Option<usize>; 2], normal: Vector) -> f32 {
        let motion = |side: Option<usize>| {
            side.map_or((Vector::ZERO, 0.0), |i| {
                let e = &self.ents[i];
                // A spinning ball does not approach along the normal; a tumbling box does.
                let arm = if e.shape == BALL { 0.0 } else { e.hw.max(e.hh) };
                (e.prev_vel, e.prev_spin.abs() * arm)
            })
        };
        let ((va, sa), (vb, sb)) = (motion(ent[0]), motion(ent[1]));
        (va - vb).dot(normal).abs() + sa + sb
    }

    fn collect_hits(&self) -> Vec<Hit> {
        let mut hits = Vec::new();
        for pair in self.physics.narrow_phase.contact_pairs() {
            let j = pair.total_impulse_magnitude();
            if j <= 0.0 {
                continue;
            }
            let Some(manifold) = pair.solver_manifolds().iter().find(|m| !m.points.is_empty()) else {
                continue;
            };
            let first = &self.physics.colliders[pair.collider1];
            let ent = [self.entity_of(pair.collider1), self.entity_of(pair.collider2)];
            let normal = manifold.data.normal;
            let point = *first.position() * manifold.points[0].local_p1;
            let closing = self.closing_speed(ent, normal);
            hits.push(Hit { ent, j, normal, point, closing });
        }
        hits
    }

    pub(crate) fn resolve_contacts(&mut self) {
        let hits = self.collect_hits();
        for hit in &hits {
            self.first_contacts(hit);
        }
        self.emit_impacts(&hits);
        for hit in &hits {
            self.damage_side(hit, 0);
            self.damage_side(hit, 1);
        }
    }

    fn who(&self, side: Option<usize>) -> (u8, u8, u32) {
        side.map_or((STATIC, 0, 0), |i| (self.ents[i].class, self.ents[i].kind, self.ents[i].id))
    }

    fn damage_side(&mut self, hit: &Hit, side: usize) {
        let Some(target) = hit.ent[side] else { return };
        if hit.closing < t::MIN_CLOSING_SPEED {
            return;
        }
        let other = hit.ent[1 - side];
        let (class, kind, _) = self.who(other);
        if class == PROJECTILE {
            self.cut_tie(self.ents[target].id, hit.j);
        }
        let ent = &self.ents[target];
        let is_block = ent.class == BLOCK;
        let amount = impulse_damage((class, kind), ent.class, ent.kind, hit.j);
        let keep = if ent.kind == 1 { t::PUNCH_KEEP_GLASS } else { t::PUNCH_KEEP };
        if self.damage(target, amount) && is_block && class == PROJECTILE {
            self.punch_through(other, keep);
        }
    }

    /// A lively bounce even off something light enough to be carried along. `n` points at the projectile.
    fn rebound(&mut self, i: usize, n: Vector, closing: f32) {
        let want = closing * (t::REBOUND[self.ents[i].kind as usize] * self.rules.bounce).min(0.85);
        let body = &mut self.physics.bodies[self.ents[i].body];
        let v = body.linvel();
        let along = v.dot(n);
        if along < want {
            body.set_linvel(v + n * (want - along), true);
        }
    }

    /// A projectile that broke a block ploughs on with part of its speed.
    fn punch_through(&mut self, shot: Option<usize>, keep: f32) {
        let Some(i) = shot else { return };
        let ent = &self.ents[i];
        self.physics.bodies[ent.body].set_linvel(ent.prev_vel * keep, true);
    }

    fn emit_impacts(&mut self, hits: &[Hit]) {
        let mut impacts: Vec<Impact> = hits
            .iter()
            .filter(|h| h.j >= t::IMPACT_MIN_J && h.closing >= t::MIN_CLOSING_SPEED)
            .map(|h| self.impact(h))
            .collect();
        impacts.sort_by(|a, b| b.strength.total_cmp(&a.strength));
        for i in impacts.iter().take(t::MAX_IMPACTS_PER_STEP) {
            self.events.push(events::IMPACT, i.at, i.args, i.id);
        }
    }

    fn impact(&self, hit: &Hit) -> Impact {
        let (a, b) = (self.who(hit.ent[0]), self.who(hit.ent[1]));
        let strength = (hit.j / t::IMPACT_FULL_J).clamp(0.0, 1.0);
        let code = |s: (u8, u8, u32)| (s.0 * 8 + s.1) as f32;
        let args = [strength, code(a), code(b), hit.normal.y.atan2(hit.normal.x)];
        Impact { strength, at: (hit.point.x, hit.point.y), args, id: a.2 }
    }

    fn first_contacts(&mut self, hit: &Hit) {
        for side in 0..2 {
            let Some(i) = hit.ent[side] else { continue };
            if !self.ents[i].is_unspent_shot() {
                continue;
            }
            if let Some(plunger) = hit.ent[1 - side].filter(|p| self.ents[*p].is_plunger()) {
                // the plunger has done its job, or met its match
                self.destroy(plunger);
                // dung is too heavy to bat away, and so is a terd that has been given a boost
                let ent = &self.ents[i];
                if ent.kind == t::HEAVY || (ent.kind == 0 && ent.shot.ability_used) {
                    self.punch_through(Some(i), t::PLUNGER_KEEP);
                    continue;
                }
            }
            self.ents[i].shot.spent_for = Some(0.0);
            // Surface normal pointing out of the body that was hit, toward the projectile.
            let n = if side == 0 { -hit.normal } else { hit.normal };
            let other = self.who(hit.ent[1 - side]).2;
            let strength = (hit.j / t::IMPACT_FULL_J).clamp(0.0, 1.0);
            let args = [self.ents[i].kind as f32, n.x, n.y, strength];
            self.events.push(events::SPLAT, (hit.point.x, hit.point.y), args, other);
            self.rebound(i, n, hit.closing);
            self.on_first_contact(i, hit.point);
            if self.ents[i].kind < 6 {
                let id = self.ents[i].id;
                self.queue_push(hit.point, t::SHOCK_RADIUS, t::SHOCK_IMPULSE * strength, 0.0, id, 0);
            }
        }
    }
}

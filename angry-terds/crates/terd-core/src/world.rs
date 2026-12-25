//! The simulation world and its fixed-step loop.
use crate::blast::{Blast, Zone};
use crate::entity::*;
use crate::events::{self, Events};
use crate::tuning as t;
use rapier2d::prelude::*;

pub const BODY_STRIDE: usize = 16;

/// What a level can change about throwing. Gravity is set with the world.
#[derive(Clone, Copy)]
pub struct Rules {
    /// Sideways push on everything thrown, m/s^2.
    pub wind: f32,
    /// Multiplies how bouncy terds are.
    pub bounce: f32,
    /// Every terd ends in an explosion.
    pub boom: bool,
    /// Multiplies the radius of terds.
    pub size: f32,
}

impl Default for Rules {
    fn default() -> Self {
        Rules { wind: 0.0, bounce: 1.0, boom: false, size: 1.0 }
    }
}

pub struct World {
    pub(crate) physics: PhysicsWorld,
    pub(crate) ents: Vec<Ent>,
    pub(crate) events: Events,
    pub(crate) blasts: Vec<Blast>,
    pub(crate) zones: Vec<Zone>,
    pub(crate) movers: Vec<Mover>,
    pub(crate) ties: Vec<Tie>,
    pub(crate) rotors: Vec<Rotor>,
    pub(crate) jets: Vec<Jet>,
    pub(crate) portals: Vec<Portal>,
    pub(crate) bosses: Vec<Boss>,
    pub(crate) rules: Rules,
    ground: ColliderHandle,
    /// The stage ends here; past it things fall into the liquid.
    edge: Option<f32>,
    /// Unrounded points earned from damage.
    pub(crate) damage_points: f32,
    pub(crate) next_id: u32,
    pub(crate) score: u32,
    pub(crate) enemies_alive: u32,
    pub(crate) active: u32,
    pub(crate) calm_frames: u32,
    pub(crate) rng: u32,
    frame: u32,
    min_x: f32,
    max_x: f32,
    body_buf: Vec<f32>,
    predict_buf: Vec<f32>,
}

fn new_physics(gravity_y: f32) -> PhysicsWorld {
    let mut physics = PhysicsWorld::new();
    physics.gravity = Vector::new(0.0, gravity_y);
    physics.integration_parameters.dt = t::DT;
    physics
}

impl World {
    pub fn new(gravity_y: f32, min_x: f32, max_x: f32, _max_y: f32) -> Self {
        let mut physics = new_physics(gravity_y);
        let half = (max_x - min_x) * 0.5 + 30.0;
        let ground = ColliderBuilder::cuboid(half, 1.0)
            .translation(Vector::new((min_x + max_x) * 0.5, -1.0))
            .friction(t::GROUND_FRICTION);
        let ground = physics.colliders.insert(ground);
        World {
            physics,
            ents: Vec::with_capacity(128),
            events: Events::default(),
            blasts: Vec::new(),
            zones: Vec::new(),
            movers: Vec::new(),
            ties: Vec::new(),
            rotors: Vec::new(),
            jets: Vec::new(),
            portals: Vec::new(),
            bosses: Vec::new(),
            rules: Rules::default(),
            ground,
            edge: None,
            damage_points: 0.0,
            next_id: 0,
            score: 0,
            enemies_alive: 0,
            active: 0,
            calm_frames: 0,
            rng: 0x9E37_79B9,
            frame: 0,
            min_x,
            max_x,
            body_buf: Vec::with_capacity(128 * BODY_STRIDE),
            predict_buf: Vec::new(),
        }
    }

    /// Cuts the ground off at x = `edge`.
    pub fn set_edge(&mut self, edge: f32) {
        self.physics.remove_collider(self.ground);
        let left = self.min_x - 30.0;
        let ground = ColliderBuilder::cuboid((edge - left) * 0.5, 1.0)
            .translation(Vector::new((edge + left) * 0.5, -1.0))
            .friction(t::GROUND_FRICTION);
        self.ground = self.physics.colliders.insert(ground);
        self.edge = Some(edge);
    }

    /// Before anything is thrown.
    pub fn set_rules(&mut self, rules: Rules) {
        self.rules = rules;
    }

    pub fn set_seed(&mut self, seed: u32) {
        self.rng = seed ^ 0x9E37_79B9;
    }

    /// xorshift32 in -1.0..1.0.
    pub(crate) fn random_signed(&mut self) -> f32 {
        let mut x = self.rng.max(1);
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.rng = x;
        (x >> 8) as f32 / 8_388_608.0 - 1.0
    }

    pub(crate) fn index_of(&self, id: u32) -> Option<usize> {
        self.ents.binary_search_by_key(&id, |e| e.id).ok()
    }

    pub(crate) fn position(&self, i: usize) -> Vector {
        self.physics.bodies[self.ents[i].body].translation()
    }

    /// Advances exactly 1/60 s and refills the body and event buffers.
    pub fn step(&mut self) {
        self.frame += 1;
        self.remember_velocities();
        let time = self.frame as f32 * t::DT;
        for mover in &self.movers {
            self.physics.bodies[mover.body].set_next_kinematic_translation(mover.at(time));
        }
        for rotor in &self.rotors {
            let turn = Rotation::new(rotor.phase + rotor.rate * time);
            self.physics.bodies[rotor.body].set_next_kinematic_rotation(turn);
        }
        self.tick_bosses(time);
        self.blow(time);
        self.physics.step();
        self.resolve_contacts();
        self.pass_drains();
        self.tick_fuses();
        self.tick_zones();
        self.tick_blasts();
        self.age_shots();
        self.remove_out_of_bounds();
        self.remove_dead();
        self.update_settled();
        self.fill_body_buffer();
        self.events.publish();
    }

    fn remember_velocities(&mut self) {
        for ent in &mut self.ents {
            let body = &self.physics.bodies[ent.body];
            ent.prev_vel = body.linvel();
            ent.prev_spin = body.angvel();
        }
    }

    fn age_shots(&mut self) {
        for i in 0..self.ents.len() {
            self.ents[i].age += t::DT;
            let ent = &self.ents[i];
            if ent.class != PROJECTILE || ent.dead {
                continue;
            }
            if ent.is_unspent_shot() && ent.age > t::LOST_AFTER {
                self.vanish(i);
                continue;
            }
            let Some(spent_for) = ent.shot.spent_for else { continue };
            let slow = self.physics.bodies[ent.body].linvel().length() < t::SLOW_SPEED;
            let shot = &mut self.ents[i].shot;
            shot.spent_for = Some(spent_for + t::DT);
            shot.slow_for = if slow { shot.slow_for + t::DT } else { 0.0 };
            if self.ents[i].shot.fuse.is_none() && self.shot_expired(i) {
                self.vanish(i);
            }
        }
    }

    fn shot_expired(&self, i: usize) -> bool {
        let ent = &self.ents[i];
        let spent = ent.shot.spent_for.unwrap_or(0.0);
        if ent.kind == 7 {
            return spent >= t::DROPLET_LIFETIME;
        }
        spent >= t::SPENT_LIFETIME || ent.shot.slow_for >= t::SLOW_LIFETIME
    }

    /// Removes a projectile, announcing it first.
    pub(crate) fn vanish(&mut self, i: usize) {
        let at = self.position(i);
        let ent = &mut self.ents[i];
        ent.dead = true;
        let (kind, id) = (ent.kind as f32, ent.id);
        self.events.push(events::SPENT, (at.x, at.y), [kind, 0.0, 0.0, 0.0], id);
    }

    fn remove_out_of_bounds(&mut self) {
        for i in 0..self.ents.len() {
            let ent = &self.ents[i];
            if ent.class == STATIC || ent.dead {
                continue;
            }
            let p = self.position(i);
            let inside = p.x >= self.min_x - t::OOB_MARGIN && p.x <= self.max_x + t::OOB_MARGIN;
            let line = if ent.class == PROJECTILE { t::SINK_TERD_Y } else { t::SINK_Y };
            let sunk = self.edge.is_some() && p.y < line;
            if inside && p.y >= t::OOB_FLOOR && !sunk {
                continue;
            }
            if sunk {
                let (class, kind, id) = (ent.class as f32, ent.kind as f32, ent.id);
                let speed = self.physics.bodies[ent.body].linvel().length();
                self.events.push(events::SPLASH, (p.x, t::SINK_Y), [class, kind, speed, ent.hw], id);
            }
            match ent.class {
                ENEMY => self.kill_enemy(i),
                PROJECTILE => self.vanish(i),
                _ => self.ents[i].dead = true,
            }
        }
    }

    pub(crate) fn kill_enemy(&mut self, i: usize) {
        let at = self.position(i);
        let ent = &mut self.ents[i];
        ent.dead = true;
        ent.hp = 0.0;
        let (kind, id) = (ent.kind as usize, ent.id);
        let score = t::KILL_SCORE[kind];
        self.score += score;
        self.enemies_alive = self.enemies_alive.saturating_sub(1);
        self.events.push(events::KILL, (at.x, at.y), [score as f32, kind as f32, 0.0, 0.0], id);
        if kind == 2 {
            self.queue_can_blast(at, id);
        }
        self.queue_push(at, t::BURST_RADIUS[kind], t::BURST_IMPULSE[kind], t::BURST_DAMAGE, id, 2);
    }

    pub(crate) fn remove_dead(&mut self) {
        for ent in self.ents.iter().filter(|e| e.dead) {
            self.physics.remove_body(ent.body);
        }
        let ents = &self.ents;
        self.ties.retain(|tie| ents.iter().any(|e| e.id == tie.ent && !e.dead));
        self.ents.retain(|e| !e.dead);
        if !self.ents.iter().any(|e| e.id == self.active && e.is_unspent_shot()) {
            let next = self.ents.iter().find(|e| e.is_unspent_shot());
            self.active = next.map_or(0, |e| e.id);
        }
    }

    fn is_calm(&self, ent: &Ent, riding: f32) -> bool {
        let body = &self.physics.bodies[ent.body];
        ent.class == STATIC
            || body.is_sleeping()
            || (body.linvel().length() < t::SETTLE_SPEED + riding && body.angvel().abs() < t::SETTLE_ANGVEL)
    }

    fn update_settled(&mut self) {
        let pending = !self.blasts.is_empty()
            || !self.zones.is_empty()
            || self.ents.iter().any(|e| e.shot.fuse.is_some());
        // Passengers of a moving basket count as calm while they only move with it.
        let riding = self.movers.iter().map(|m| m.top_speed() * 1.1).fold(0.0, f32::max);
        let calm = !pending && self.active == 0 && self.ents.iter().all(|e| self.is_calm(e, riding));
        self.calm_frames = if calm { self.calm_frames + 1 } else { 0 };
    }

    fn fill_body_buffer(&mut self) {
        self.body_buf.clear();
        for ent in &self.ents {
            let body = &self.physics.bodies[ent.body];
            let (p, v) = (body.translation(), body.linvel());
            let flags = u32::from(body.is_sleeping())
                | u32::from(ent.shot.ability_used) << 1
                | u32::from(ent.shot.spent_for.is_some()) << 2
                | u32::from(ent.id == self.active) << 3
                | self.boss_flags(ent.id);
            self.body_buf.extend_from_slice(&[
                ent.id as f32,
                ent.class as f32,
                ent.kind as f32,
                ent.shape as f32,
                p.x,
                p.y,
                body.rotation().angle(),
                ent.hw,
                ent.hh,
                (ent.hp / ent.max_hp).clamp(0.0, 1.0),
                v.x,
                v.y,
                body.angvel(),
                flags as f32,
                ent.age,
                ent.shot.fuse.unwrap_or(0.0),
            ]);
        }
    }

    /// A copy of everything, to try something on and throw away. It goes on exactly as this world would.
    pub fn snapshot(&self) -> World {
        let from = &self.physics;
        let mut physics = new_physics(from.gravity.y);
        physics.integration_parameters = from.integration_parameters;
        physics.islands = from.islands.clone();
        physics.broad_phase = from.broad_phase.clone();
        physics.narrow_phase = from.narrow_phase.clone();
        physics.bodies = from.bodies.clone();
        physics.colliders = from.colliders.clone();
        physics.impulse_joints = from.impulse_joints.clone();
        physics.multibody_joints = from.multibody_joints.clone();
        physics.ccd_solver = from.ccd_solver.clone();
        World {
            physics,
            ents: self.ents.clone(),
            events: self.events.clone(),
            blasts: self.blasts.clone(),
            zones: self.zones.clone(),
            movers: self.movers.clone(),
            ties: self.ties.clone(),
            rotors: self.rotors.clone(),
            jets: self.jets.clone(),
            portals: self.portals.clone(),
            bosses: self.bosses.clone(),
            rules: self.rules,
            ground: self.ground,
            edge: self.edge,
            damage_points: self.damage_points,
            next_id: self.next_id,
            score: self.score,
            enemies_alive: self.enemies_alive,
            active: self.active,
            calm_frames: self.calm_frames,
            rng: self.rng,
            frame: self.frame,
            min_x: self.min_x,
            max_x: self.max_x,
            body_buf: self.body_buf.clone(),
            predict_buf: Vec::new(),
        }
    }

    /// Free flight of a lone ball using the engine's own integrator.
    pub fn predict(&mut self, x: f32, y: f32, vx: f32, vy: f32, steps: u32, every: u32) -> &[f32] {
        let mut scratch = new_physics(self.physics.gravity.y);
        let body = crate::spawn::projectile_body(x, y, vx, vy);
        let (handle, _) = scratch.insert(body, crate::spawn::projectile_collider(0, &self.rules));
        self.predict_buf.clear();
        let every = every.max(1);
        for step in 1..=steps.min(1200) {
            let body = &scratch.bodies[handle];
            let kick = self.push_on(body.translation(), body.linvel(), None);
            if kick != Vector::ZERO {
                let vel = body.linvel() + kick;
                scratch.bodies[handle].set_linvel(vel, true);
            }
            scratch.step();
            if step % every == 0 {
                let p = scratch.bodies[handle].translation();
                self.predict_buf.extend_from_slice(&[p.x, p.y]);
            }
        }
        &self.predict_buf
    }

    pub fn predicted(&self) -> &[f32] {
        &self.predict_buf
    }
    pub fn bodies(&self) -> &[f32] {
        &self.body_buf
    }
    pub fn events(&self) -> &[f32] {
        self.events.published()
    }
    pub fn score(&self) -> u32 {
        self.score + self.damage_points.round() as u32
    }
    pub fn enemies_alive(&self) -> u32 {
        self.enemies_alive
    }
    pub fn active_projectile(&self) -> u32 {
        self.active
    }
    pub fn settled(&self) -> bool {
        self.calm_frames >= t::SETTLE_FRAMES
    }
    pub fn frame(&self) -> u32 {
        self.frame
    }
}

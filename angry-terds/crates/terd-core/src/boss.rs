//! The King fights back: one move per world. Everything here runs inside the fixed step, so it replays exactly.
use crate::entity::*;
use crate::events;
use crate::tuning as t;
use crate::world::World;
use rapier2d::prelude::*;

pub const SWAT: u8 = 1;
pub const BLOW: u8 = 2;
pub const THROW: u8 = 3;
pub const SUMMON: u8 = 4;
pub const SHIELD: u8 = 5;

// What a BOSS event says in its second number.
/// Breath: resting, breathing in, blowing. Swat, throw and guards report ACT when they happen.
pub const REST: u8 = 0;
pub const WARN: u8 = 1;
pub const ACT: u8 = 2;
/// Shield: bit 0 = up, bit 1 = about to change. A hit it stopped reports STOPPED.
pub const STOPPED: u8 = 4;
/// Body flags of a boss: his power is on (blowing, shield up), and it is about to change.
const POWER: u32 = 16;
const SOON: u32 = 32;

fn breath_phase(time: f32) -> u8 {
    let at = time % (t::BLOW_REST + t::BLOW_WARN + t::BLOW_TIME);
    if at < t::BLOW_REST {
        REST
    } else if at < t::BLOW_REST + t::BLOW_WARN {
        WARN
    } else {
        ACT
    }
}

fn shield_phase(time: f32) -> u8 {
    let at = time % (t::SHIELD_UP + t::SHIELD_FLICKER + t::SHIELD_DOWN + t::SHIELD_GATHER);
    if at < t::SHIELD_UP {
        1
    } else if at < t::SHIELD_UP + t::SHIELD_FLICKER {
        3
    } else if at < t::SHIELD_UP + t::SHIELD_FLICKER + t::SHIELD_DOWN {
        0
    } else {
        2
    }
}

impl World {
    /// Gives enemy `id` a move. False if there is no such enemy or no such move.
    pub fn set_boss(&mut self, id: u32, kind: u32) -> bool {
        let known = (SWAT as u32..=SHIELD as u32).contains(&kind);
        let is_enemy = self.index_of(id).is_some_and(|i| self.ents[i].class == ENEMY);
        if !known || !is_enemy || self.bosses.iter().any(|b| b.ent == id) {
            return false;
        }
        self.bosses.push(Boss { ent: id, kind: kind as u8, cooldown: 0.0, called: 0, target: 0, throwing: None, phase: 255, spark: 0 });
        true
    }

    fn boss_of(&self, id: u32) -> Option<&Boss> {
        self.bosses.iter().find(|b| b.ent == id)
    }

    /// Flag bits for the body buffer.
    pub(crate) fn boss_flags(&self, id: u32) -> u32 {
        let Some(boss) = self.boss_of(id) else { return 0 };
        match (boss.kind, boss.phase) {
            (BLOW, ACT) => POWER,
            (BLOW, WARN) => SOON,
            (THROW, _) if boss.throwing.is_some() => SOON,
            (SHIELD, phase @ 0..=3) => (u32::from(phase & 1) * POWER) | (u32::from(phase >> 1) * SOON),
            _ => 0,
        }
    }

    fn report(&mut self, n: usize, at: Vector, what: u8, details: (f32, f32)) {
        let (kind, id) = (self.bosses[n].kind as f32, self.bosses[n].ent);
        self.events.push(events::BOSS, (at.x, at.y), [kind, what as f32, details.0, details.1], id);
    }

    /// Reports a phase once, when it begins.
    fn enter(&mut self, n: usize, at: Vector, phase: u8) {
        if self.bosses[n].phase != phase {
            self.bosses[n].phase = phase;
            self.report(n, at, phase, (0.0, 0.0));
        }
    }

    pub(crate) fn tick_bosses(&mut self, time: f32) {
        if self.bosses.is_empty() {
            return;
        }
        // a plunger that met nothing does not lie about for long
        for i in 0..self.ents.len() {
            if self.ents[i].is_plunger() && self.ents[i].age > t::PLUNGER_LIFE {
                self.destroy(i);
            }
        }
        for n in 0..self.bosses.len() {
            let Some(i) = self.index_of(self.bosses[n].ent) else { continue };
            if self.ents[i].dead {
                continue;
            }
            let at = self.position(i);
            self.bosses[n].cooldown = (self.bosses[n].cooldown - t::DT).max(0.0);
            match self.bosses[n].kind {
                SWAT => self.swat(n, at),
                BLOW => self.enter(n, at, breath_phase(time)),
                THROW => self.throw_plunger(n, at),
                SUMMON => self.call_guards(n, i, at),
                _ => {
                    self.enter(n, at, shield_phase(time));
                    if self.bosses[n].phase & 1 == 1 {
                        self.deflect(n, at);
                    }
                }
            }
        }
    }

    /// The headwind of every King who is blowing right now.
    pub(crate) fn breaths(&self) -> Vec<Jet> {
        let blowing = |b: &&Boss| b.kind == BLOW && b.phase == ACT;
        let jet = |b: &Boss| {
            let at = self.position(self.index_of(b.ent)?);
            let half = Vector::new(t::BLOW_REACH * 0.5, t::BLOW_HALF_HEIGHT);
            let centre = at + Vector::new(-0.5 - half.x, t::BLOW_RISE);
            Some(Jet { centre, half, push: Vector::new(-t::BLOW_PUSH, 0.0), period: 0.0, duty: 1.0 })
        };
        self.bosses.iter().filter(blowing).filter_map(jet).collect()
    }

    fn swat(&mut self, n: usize, king: Vector) {
        if self.bosses[n].cooldown > 0.0 {
            return;
        }
        let in_reach = |j: &usize| {
            let from = self.position(*j) - king;
            self.ents[*j].is_unspent_shot() && from.length() < t::SWAT_REACH && from.y > t::SWAT_FLOOR
        };
        let Some(j) = (0..self.ents.len()).find(in_reach) else { return };
        let at = self.position(j);
        let away = (at - king + Vector::new(0.0, t::SWAT_LIFT)).normalize_or(Vector::Y);
        let body = &mut self.physics.bodies[self.ents[j].body];
        let speed = (body.linvel().length() * t::SWAT_KEEP).max(t::SWAT_SPEED);
        body.set_linvel(away * speed, true);
        // the plunger was its first contact: it is spent, and whatever it does on contact happens here
        self.ents[j].shot.spent_for = Some(0.0);
        let kind = self.ents[j].kind as f32;
        self.events.push(events::SPLAT, (at.x, at.y), [kind, away.x, away.y, 1.0], 0);
        self.on_first_contact(j, at);
        self.bosses[n].cooldown = t::SWAT_COOLDOWN;
        self.report(n, king, ACT, (away.x, away.y));
    }

    /// Where something thrown will be after each of the next `steps` steps, wind and steady jets included.
    fn flight(&self, mut at: Vector, mut vel: Vector, steps: usize) -> Vec<Vector> {
        let gravity = self.physics.gravity * t::DT;
        let mut path = Vec::with_capacity(steps);
        for _ in 0..steps {
            vel += self.push_on(at, vel, None) + gravity;
            at += vel * t::DT;
            path.push(at);
        }
        path
    }

    /// True if a ball of radius `r` at `at` would touch nothing that stands, hangs or lies there.
    fn is_free(&self, at: Vector, r: f32) -> bool {
        let clear_of = |e: &Ent| {
            let body = &self.physics.bodies[e.body];
            let local = body.position().inverse_transform_point(at);
            if e.shape == BALL {
                return local.length() > e.hw + r;
            }
            local.x.abs() > e.hw + r || local.y.abs() > e.hh + r
        };
        at.y > r && self.ents.iter().filter(|e| !e.dead && e.class != PROJECTILE).all(clear_of)
    }

    fn throw_plunger(&mut self, n: usize, king: Vector) {
        if self.bosses[n].throwing.is_none() {
            self.notice(n, king);
        }
        let Some((wait, aim)) = self.bosses[n].throwing else { return };
        if wait > 0 {
            self.bosses[n].throwing = Some((wait - 1, aim));
            return;
        }
        self.bosses[n].throwing = None;
        let hand = king + Vector::new(t::THROW_HAND.0, t::THROW_HAND.1);
        if !self.is_free(hand, t::PLUNGER_SIZE * 0.5) {
            return;
        }
        // so thrown, it is at the spot after THROW_FLIGHT steps
        let steps = t::THROW_FLIGHT as f32;
        let fall = self.physics.gravity * (t::DT * t::DT * steps * (steps + 1.0) * 0.5);
        let aimed = (aim - hand - fall) / (steps * t::DT);
        let speed = aimed * (t::THROW_MAX_SPEED / aimed.length().max(t::THROW_MAX_SPEED));
        let id = self.add_block(t::PLUNGER as u32, BALL as u32, hand.x, hand.y, t::PLUNGER_SIZE, t::PLUNGER_SIZE, 0.0);
        let handle = self.ents[self.ents.len() - 1].body;
        let plunger = &mut self.physics.bodies[handle];
        plunger.set_linvel(speed, true);
        plunger.set_angvel(-9.0, true);
        plunger.enable_ccd(true);
        self.calm_frames = 0;
        self.bosses[n].cooldown = t::THROW_COOLDOWN;
        self.report(n, hand, ACT, (id as f32, 0.0));
    }

    /// Sees the terd that is coming for him and commits to where he will meet it.
    fn notice(&mut self, n: usize, king: Vector) {
        let Some(a) = self.index_of(self.active) else { return };
        let shot = &self.ents[a];
        let busy = self.bosses[n].cooldown > 0.0 || shot.id == self.bosses[n].target;
        if busy || shot.kind >= 6 || !shot.is_unspent_shot() || shot.age < t::THROW_DELAY {
            return;
        }
        let body = &self.physics.bodies[shot.body];
        let path = self.flight(body.translation(), body.linvel(), t::THROW_SEES);
        let Some(close) = path.iter().position(|p| (*p - king).length() < t::THROW_ALERT) else { return };
        self.bosses[n].target = shot.id;
        // anything that is on him sooner than he can wind up and throw catches him out
        let Some(meet) = close.checked_sub(t::THROW_LEAD).filter(|steps| *steps >= t::THROW_FLIGHT + t::THROW_WINDUP) else { return };
        let aim = path[meet];
        self.bosses[n].throwing = Some(((meet + 1 - t::THROW_FLIGHT) as u32, aim));
        self.report(n, king, WARN, (aim.x, aim.y));
    }

    fn call_guards(&mut self, n: usize, i: usize, king: Vector) {
        let health = self.ents[i].hp / self.ents[i].max_hp;
        let due = t::GUARD_AT.iter().filter(|share| health <= **share).count() as u8;
        while self.bosses[n].called < due {
            self.bosses[n].called += 1;
            let spot = t::GUARD_SPOTS.iter().map(|s| king + Vector::new(s.0, s.1)).find(|at| self.is_free(*at, t::GUARD_ROOM));
            // with no room anywhere near him, nobody comes
            let Some(at) = spot else { continue };
            let guard = self.add_enemy(5, at.x, at.y);
            self.calm_frames = 0;
            self.report(n, at, ACT, (guard as f32, at.x - king.x));
        }
    }

    /// While his shield is up, whatever is thrown at it glances off.
    fn deflect(&mut self, n: usize, king: Vector) {
        let centre = king + Vector::new(0.0, t::SHIELD_RISE);
        for j in 0..self.ents.len() {
            let ent = &self.ents[j];
            if ent.class != PROJECTILE || ent.dead {
                continue;
            }
            let body = &self.physics.bodies[ent.body];
            let (from, vel) = (body.translation() - centre, body.linvel());
            let out = from.normalize_or(Vector::Y);
            let inward = -vel.dot(out);
            if from.length() > t::SHIELD_RADIUS + ent.hw || inward <= 0.0 {
                continue;
            }
            let handle = ent.body;
            self.physics.bodies[handle].set_linvel(vel + out * (inward * (1.0 + t::SHIELD_BOUNCE)), true);
            let at = centre + out * t::SHIELD_RADIUS;
            if self.ents[j].is_unspent_shot() {
                self.ents[j].shot.spent_for = Some(0.0);
                let kind = self.ents[j].kind as f32;
                self.events.push(events::SPLAT, (at.x, at.y), [kind, out.x, out.y, 1.0], 0);
                self.on_first_contact(j, at);
            }
            self.spark(n, at);
        }
    }

    /// Reports a hit his shield stopped, not too often.
    fn spark(&mut self, n: usize, at: Vector) {
        let frame = self.frame();
        if frame >= self.bosses[n].spark + t::SHIELD_SPARK_FRAMES {
            self.bosses[n].spark = frame;
            self.report(n, at, STOPPED, (0.0, 0.0));
        }
    }

    /// True if entity `i` is behind a shield that is up.
    pub(crate) fn shield_stops(&mut self, i: usize) -> bool {
        let id = self.ents[i].id;
        let Some(n) = self.bosses.iter().position(|b| b.ent == id && b.kind == SHIELD && b.phase <= 3 && b.phase & 1 == 1) else {
            return false;
        };
        let at = self.position(i);
        self.spark(n, at);
        true
    }
}

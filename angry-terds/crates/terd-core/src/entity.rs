//! Game objects layered over rigid bodies.
use crate::tuning as t;
use rapier2d::prelude::*;

pub const STATIC: u8 = 0;
pub const BLOCK: u8 = 1;
pub const ENEMY: u8 = 2;
pub const PROJECTILE: u8 = 3;

// Kinds of STATIC.
#[allow(dead_code)]
pub const LEDGE: u8 = 0;
pub const BUMPER: u8 = 1;
pub const PAD: u8 = 2;
pub const PLATFORM: u8 = 3;
pub const BASKET: u8 = 4;
pub const ROTOR: u8 = 5;

pub const BOX: u8 = 0;
pub const BALL: u8 = 1;
pub const TRIANGLE: u8 = 2;

/// Projectile-only state.
#[derive(Default, Clone, Copy)]
pub struct Shot {
    /// Seconds since first contact; None while unspent.
    pub spent_for: Option<f32>,
    pub slow_for: f32,
    pub ability_used: bool,
    pub slam_armed: bool,
    /// Seconds until it goes off: a cow pie explodes, the others pop.
    pub fuse: Option<f32>,
    /// It has just come out of a drain and not left it yet.
    pub in_drain: bool,
}

#[derive(Clone)]
pub struct Ent {
    pub id: u32,
    pub class: u8,
    pub kind: u8,
    pub shape: u8,
    pub body: RigidBodyHandle,
    pub hw: f32,
    pub hh: f32,
    pub hp: f32,
    pub max_hp: f32,
    pub age: f32,
    pub shot: Shot,
    pub dead: bool,
    /// Velocity before the current physics step.
    pub prev_vel: Vector,
    pub prev_spin: f32,
}

/// Something that travels on a fixed ellipse: a lift, a sliding wall, a basket on a Ferris wheel.
#[derive(Clone)]
pub struct Mover {
    pub body: RigidBodyHandle,
    pub centre: Vector,
    pub reach: Vector,
    /// Radians per second.
    pub rate: f32,
    pub phase: f32,
}

impl Mover {
    pub fn at(&self, time: f32) -> Vector {
        let (sin, cos) = libm::sincosf(self.phase + self.rate * time);
        self.centre + Vector::new(self.reach.x * cos, self.reach.y * sin)
    }
    pub fn top_speed(&self) -> f32 {
        self.reach.x.abs().max(self.reach.y.abs()) * self.rate.abs()
    }
}

/// A bar that spins about its middle.
#[derive(Clone)]
pub struct Rotor {
    pub body: RigidBodyHandle,
    pub rate: f32,
    pub phase: f32,
}

/// A geyser, fountain or fan: a box of moving air, water or steam.
#[derive(Clone)]
pub struct Jet {
    pub centre: Vector,
    pub half: Vector,
    /// m/s^2.
    pub push: Vector,
    /// Seconds of one on-off round; 0 = always on.
    pub period: f32,
    /// Share of the period it is on, from the start.
    pub duty: f32,
}

impl Jet {
    pub fn is_on(&self, time: f32) -> bool {
        self.period <= 0.0 || (time / self.period).fract() < self.duty
    }
    /// Change of velocity over one step for something at `at` that moves at `vel`.
    pub fn kick(&self, at: Vector, vel: Vector) -> Vector {
        let d = at - self.centre;
        if d.x.abs() > self.half.x || d.y.abs() > self.half.y {
            return Vector::ZERO;
        }
        let along = vel.dot(self.push) / self.push.length().max(1e-3);
        self.push * (1.0 - along / t::JET_TOP).clamp(0.0, 1.5) * t::DT
    }
}

/// Two drains; what goes into one comes out of the other, a good deal slower.
#[derive(Clone)]
pub struct Portal {
    pub ends: [Vector; 2],
    pub radius: f32,
}

/// What makes an enemy a boss: the King's own move, one per world (see boss.rs).
#[derive(Clone)]
pub struct Boss {
    pub ent: u32,
    pub kind: u8,
    /// Seconds until he can swat or throw again.
    pub cooldown: f32,
    /// Guards called so far.
    pub called: u8,
    /// The terd he last threw a plunger at.
    pub target: u32,
    /// A throw he has committed to: steps until he lets go, and the spot he aims at.
    pub throwing: Option<(u32, Vector)>,
    /// The phase he last reported; 255 before the first report.
    pub phase: u8,
    /// Frame of the last hit his shield reported.
    pub spark: u32,
}

/// A body hung from (or balanced on) a fixed point. A hard enough hit snaps it loose.
#[derive(Clone)]
pub struct Tie {
    pub ent: u32,
    pub joint: ImpulseJointHandle,
    /// Impulse that breaks it; 0 = never.
    pub snap: f32,
}

impl Ent {
    pub fn new(id: u32, class: u8, kind: u8, shape: u8, size: (f32, f32), hp: f32) -> Self {
        Ent {
            id,
            class,
            kind,
            shape,
            body: RigidBodyHandle::invalid(),
            hw: size.0,
            hh: size.1,
            hp,
            max_hp: hp,
            age: 0.0,
            shot: Shot::default(),
            dead: false,
            prev_vel: Vector::ZERO,
            prev_spin: 0.0,
        }
    }

    pub fn is_plunger(&self) -> bool {
        self.class == BLOCK && self.kind as usize == t::PLUNGER && !self.dead
    }
    pub fn is_unspent_shot(&self) -> bool {
        self.class == PROJECTILE && self.shot.spent_for.is_none() && !self.dead
    }
}

pub fn block_hp(mat: usize, area: f32) -> f32 {
    t::BLOCK_HP_BASE[mat] + t::BLOCK_HP_PER_AREA[mat] * area
}

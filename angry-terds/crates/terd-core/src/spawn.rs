//! Construction of statics, blocks, enemies and projectiles.
use crate::entity::*;
use crate::tuning as t;
use crate::world::{Rules, World};
use rapier2d::prelude::*;

/// Sub-projectiles (globs, droplets) do not collide with each other.
const SUB_GROUP: Group = Group::GROUP_2;

pub fn projectile_body(x: f32, y: f32, vx: f32, vy: f32) -> RigidBodyBuilder {
    RigidBodyBuilder::dynamic()
        .translation(Vector::new(x, y))
        .linvel(Vector::new(vx, vy))
        .angular_damping(t::TERD_ANGULAR_DAMPING)
        .ccd_enabled(true)
}

/// Globs and droplets keep their size whatever the rules say.
pub fn projectile_radius(kind: u8, rules: &Rules) -> f32 {
    t::TERD_RADIUS[kind as usize] * if kind < 6 { rules.size } else { 1.0 }
}

pub fn projectile_collider(kind: u8, rules: &Rules) -> ColliderBuilder {
    let k = kind as usize;
    let radius = projectile_radius(kind, rules);
    let groups = if kind >= 6 {
        InteractionGroups::new(SUB_GROUP, Group::ALL.difference(SUB_GROUP), InteractionTestMode::And)
    } else {
        InteractionGroups::new(TERDS, Group::ALL, InteractionTestMode::And)
    };
    // a bigger terd grows heavier with its radius, not with its area, or giants would flatten everything
    ColliderBuilder::ball(radius)
        .density(t::TERD_BASE_DENSITY * t::TERD_REL_DENSITY[k] * t::TERD_RADIUS[k] / radius)
        .friction(t::TERD_FRICTION)
        .restitution((t::TERD_RESTITUTION[k] * rules.bounce).min(0.95))
        .restitution_combine_rule(CoefficientCombineRule::Max)
        .collision_groups(groups)
}

fn block_collider(mat: usize, shape: u8, w: f32, h: f32) -> (ColliderBuilder, (f32, f32), f32) {
    let (collider, half, area) = match shape {
        BALL => (ColliderBuilder::ball(w * 0.5), (w * 0.5, w * 0.5), std::f32::consts::FRAC_PI_4 * w * w),
        TRIANGLE => {
            let a = Vector::new(-w * 0.5, -h / 3.0);
            let b = Vector::new(w * 0.5, -h / 3.0);
            let c = Vector::new(0.0, h * 2.0 / 3.0);
            (ColliderBuilder::triangle(a, b, c), (w * 0.5, h * 0.5), 0.5 * w * h)
        }
        _ => (ColliderBuilder::cuboid(w * 0.5, h * 0.5), (w * 0.5, h * 0.5), w * h),
    };
    let collider = collider
        .density(t::BLOCK_DENSITY[mat])
        .friction(t::BLOCK_FRICTION[mat])
        .restitution(t::BLOCK_RESTITUTION[mat]);
    (collider, half, area)
}

fn enemy_collider(kind: usize) -> (ColliderBuilder, u8, (f32, f32)) {
    let (w, h) = t::ENEMY_SIZE[kind];
    let (collider, shape) = if kind == 1 {
        (ColliderBuilder::ball(w * 0.5), BALL)
    } else {
        (ColliderBuilder::cuboid(w * 0.5, h * 0.5), BOX)
    };
    let collider = collider
        .density(t::ENEMY_DENSITY[kind])
        .friction(t::ENEMY_FRICTION[kind])
        .restitution(t::ENEMY_RESTITUTION[kind]);
    (collider, shape, (w * 0.5, h * 0.5))
}

/// Collision group of what is thrown, before it splits.
const TERDS: Group = Group::GROUP_3;

impl World {
    pub(crate) fn alloc_id(&mut self) -> u32 {
        self.next_id += 1;
        self.next_id
    }

    pub(crate) fn insert(&mut self, mut ent: Ent, body: RigidBodyBuilder, collider: ColliderBuilder) -> u32 {
        let id = ent.id;
        ent.body = self.physics.insert(body.user_data(id as u128), collider).0;
        if ent.class == ENEMY {
            self.enemies_alive += 1;
        }
        self.ents.push(ent);
        id
    }

    pub fn add_static(&mut self, x: f32, y: f32, w: f32, h: f32, angle: f32) -> u32 {
        let ent = Ent::new(self.alloc_id(), STATIC, 0, BOX, (w * 0.5, h * 0.5), 1.0);
        let body = RigidBodyBuilder::fixed().translation(Vector::new(x, y)).rotation(angle);
        let collider = ColliderBuilder::cuboid(w * 0.5, h * 0.5).friction(t::STATIC_FRICTION);
        self.insert(ent, body, collider)
    }

    /// A springy obstacle that never moves: a ring (kind 1, w = diameter) or a pad (kind 2).
    pub fn add_bumper(&mut self, kind: u32, x: f32, y: f32, w: f32, h: f32, angle: f32) -> u32 {
        let ring = kind != PAD as u32;
        let (kind, shape, half) = if ring { (BUMPER, BALL, (w * 0.5, w * 0.5)) } else { (PAD, BOX, (w * 0.5, h * 0.5)) };
        let ent = Ent::new(self.alloc_id(), STATIC, kind, shape, half, 1.0);
        let collider = if ring { ColliderBuilder::ball(w * 0.5) } else { ColliderBuilder::cuboid(w * 0.5, h * 0.5) }
            .friction(0.2)
            .restitution(t::BUMPER_RESTITUTION)
            .restitution_combine_rule(CoefficientCombineRule::Max);
        self.insert(ent, RigidBodyBuilder::fixed().translation(Vector::new(x, y)).rotation(angle), collider)
    }

    /// A platform (kind 3) or an open basket (kind 4) that travels on an ellipse around `centre`.
    pub fn add_mover(&mut self, kind: u32, size: (f32, f32), centre: (f32, f32), reach: (f32, f32), rate: f32, phase: f32) -> u32 {
        let (hw, hh) = (size.0 * 0.5, size.1 * 0.5);
        let kind = if kind == BASKET as u32 { BASKET } else { PLATFORM };
        let ent = Ent::new(self.alloc_id(), STATIC, kind, BOX, (hw, hh), 1.0);
        let mut mover = Mover {
            body: RigidBodyHandle::invalid(),
            centre: Vector::new(centre.0, centre.1),
            reach: Vector::new(reach.0, reach.1),
            rate,
            phase,
        };
        let body = RigidBodyBuilder::kinematic_position_based().translation(mover.at(0.0));
        let (floor, shift) = if kind == BASKET { (0.09, 0.09 - hh) } else { (hh, 0.0) };
        let mut collider = ColliderBuilder::cuboid(hw, floor).translation(Vector::new(0.0, shift)).friction(t::GROUND_FRICTION);
        // Terds fly past the wheel's baskets, as they do past its rim: only the passengers can be hit.
        let past_terds = InteractionGroups::new(Group::ALL, Group::ALL.difference(TERDS.union(SUB_GROUP)), InteractionTestMode::And);
        if kind == BASKET {
            collider = collider.collision_groups(past_terds);
        }
        let id = self.insert(ent, body, collider);
        mover.body = self.ents[self.ents.len() - 1].body;
        if kind == BASKET {
            for side in [-1.0, 1.0] {
                let wall = ColliderBuilder::cuboid(0.07, hh).translation(Vector::new(side * (hw - 0.07), 0.0)).friction(0.3).collision_groups(past_terds);
                self.physics.insert_collider(wall, Some(mover.body));
            }
        }
        self.movers.push(mover);
        id
    }

    /// A bar of w by h that spins about (x, y) at `rate` radians per second.
    pub fn add_rotor(&mut self, size: (f32, f32), at: (f32, f32), rate: f32, phase: f32) -> u32 {
        let (hw, hh) = (size.0 * 0.5, size.1 * 0.5);
        let ent = Ent::new(self.alloc_id(), STATIC, ROTOR, BOX, (hw, hh), 1.0);
        let body = RigidBodyBuilder::kinematic_position_based().translation(Vector::new(at.0, at.1)).rotation(phase);
        let id = self.insert(ent, body, ColliderBuilder::cuboid(hw, hh).friction(t::STATIC_FRICTION));
        self.rotors.push(Rotor { body: self.ents[self.ents.len() - 1].body, rate, phase });
        id
    }

    /// A geyser, fountain or fan: `push` in m/s^2 inside a box; on for `duty` of every `period` seconds (0 = always).
    pub fn add_jet(&mut self, centre: (f32, f32), size: (f32, f32), push: (f32, f32), period: f32, duty: f32) {
        self.jets.push(Jet {
            centre: Vector::new(centre.0, centre.1),
            half: Vector::new(size.0 * 0.5, size.1 * 0.5),
            push: Vector::new(push.0, push.1),
            period,
            duty,
        });
    }

    /// Two drains that lead to each other.
    pub fn add_portal(&mut self, a: (f32, f32), b: (f32, f32), radius: f32) {
        self.portals.push(Portal { ends: [Vector::new(a.0, a.1), Vector::new(b.0, b.1)], radius });
    }

    /// Hangs or balances body `id` on the fixed world point (x, y), at its current distance.
    pub fn add_tie(&mut self, id: u32, x: f32, y: f32, snap: f32) -> bool {
        let Some(i) = self.index_of(id) else { return false };
        let at = Vector::new(x, y);
        let local = self.physics.bodies[self.ents[i].body].position().inverse_transform_point(at);
        let anchor = self.physics.insert_body(RigidBodyBuilder::fixed().translation(at));
        let joint = RevoluteJointBuilder::new().local_anchor1(Vector::ZERO).local_anchor2(local);
        let joint = self.physics.insert_impulse_joint(anchor, self.ents[i].body, joint);
        self.ties.push(Tie { ent: id, joint, snap });
        true
    }

    /// Lets go of body `id` if a hit of `impulse` is enough to snap what holds it.
    pub(crate) fn cut_tie(&mut self, id: u32, impulse: f32) {
        let Some(n) = self.ties.iter().position(|tie| tie.ent == id && tie.snap > 0.0 && impulse >= tie.snap) else { return };
        let tie = self.ties.swap_remove(n);
        self.physics.remove_impulse_joint(tie.joint);
        if let Some(i) = self.index_of(id) {
            let at = self.position(i);
            self.events.push(crate::events::SNAP, (at.x, at.y), [0.0; 4], id);
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn add_block(&mut self, mat: u32, shape: u32, x: f32, y: f32, w: f32, h: f32, angle: f32) -> u32 {
        let mat = mat.min(t::PLUNGER as u32) as usize;
        let shape = shape.min(2) as u8;
        let (collider, half, area) = block_collider(mat, shape, w.max(0.05), h.max(0.05));
        let ent = Ent::new(self.alloc_id(), BLOCK, mat as u8, shape, half, block_hp(mat, area));
        let body = RigidBodyBuilder::dynamic().translation(Vector::new(x, y)).rotation(angle);
        self.insert(ent, body, collider)
    }

    pub fn add_enemy(&mut self, kind: u32, x: f32, y: f32) -> u32 {
        let kind = kind.min(5) as usize;
        let (collider, shape, half) = enemy_collider(kind);
        let ent = Ent::new(self.alloc_id(), ENEMY, kind as u8, shape, half, t::ENEMY_HP[kind]);
        let body = RigidBodyBuilder::dynamic()
            .translation(Vector::new(x, y))
            .angular_damping(t::ENEMY_ANGULAR_DAMPING[kind]);
        self.insert(ent, body, collider)
    }

    pub(crate) fn spawn_shot(&mut self, kind: u8, at: Vector, vel: Vector) -> u32 {
        let r = projectile_radius(kind, &self.rules);
        let mut ent = Ent::new(self.alloc_id(), PROJECTILE, kind, BALL, (r, r), 1.0);
        ent.prev_vel = vel;
        self.insert(ent, projectile_body(at.x, at.y, vel.x, vel.y), projectile_collider(kind, &self.rules))
    }

    /// Launches a new projectile which becomes the active one.
    pub fn launch(&mut self, kind: u32, x: f32, y: f32, vx: f32, vy: f32) -> u32 {
        let id = self.spawn_shot(kind.min(7) as u8, Vector::new(x, y), Vector::new(vx, vy));
        self.active = id;
        self.calm_frames = 0;
        id
    }
}

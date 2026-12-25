//! All feel and balance constants. Units: meters, kg, seconds, N*s.
//! Arrays indexed by terd kind 0..=7, material 0..=3 or enemy kind 0..=5.

pub const DT: f32 = 1.0 / 60.0;
pub const VERSION: u32 = 4;

// ---- Projectiles (terd kinds 0..=7) ----
pub const TERD_RADIUS: [f32; 8] = [0.30, 0.22, 0.28, 0.28, 0.46, 0.36, 0.16, 0.10];
/// Multiplied by TERD_BASE_DENSITY (kg/m^2).
pub const TERD_REL_DENSITY: [f32; 8] = [1.0, 0.7, 0.9, 0.9, 2.6, 1.4, 0.7, 0.9];
pub const TERD_BASE_DENSITY: f32 = 2.4;
pub const TERD_FRICTION: f32 = 0.35;
/// However heavy the terd, a hit that does not smash its target throws it back at this share of the closing speed.
pub const REBOUND: [f32; 8] = [0.42, 0.4, 0.0, 0.25, 0.0, 0.0, 0.35, 0.0];
/// How bouncy each terd is. The bouncier of the two surfaces wins, so a terd ricochets off whatever it cannot break.
pub const TERD_RESTITUTION: [f32; 8] = [0.52, 0.45, 0.3, 0.35, 0.4, 0.55, 0.5, 0.35];
/// Linear damping stays 0 so that trajectory prediction is exact.
pub const TERD_ANGULAR_DAMPING: f32 = 0.6;

// ---- Blocks: wood, glass, stone, TNT crate, and the plunger a King throws ----
pub const PLUNGER: usize = 4;
pub const TNT: usize = 3;
pub const BLOCK_DENSITY: [f32; 5] = [0.7, 0.6, 2.2, 0.8, 2.2];
pub const BLOCK_FRICTION: [f32; 5] = [0.6, 0.3, 0.7, 0.6, 0.6];
pub const BLOCK_RESTITUTION: [f32; 5] = [0.1, 0.05, 0.05, 0.1, 0.45];
/// hp = BASE + PER_AREA * area
pub const BLOCK_HP_BASE: [f32; 5] = [10.0, 4.0, 40.0, 7.0, 400.0];
pub const BLOCK_HP_PER_AREA: [f32; 5] = [16.0, 7.0, 60.0, 5.0, 0.0];
pub const BREAK_SCORE: [u32; 5] = [300, 200, 600, 500, 0];

// ---- Enemies: potty, tp, spray, toilet, cable car, buckethead ----
pub const ENEMY_DENSITY: [f32; 6] = [0.7, 0.7, 0.8, 2.0, 0.55, 0.75];
pub const ENEMY_HP: [f32; 6] = [40.0, 60.0, 30.0, 380.0, 90.0, 105.0];
pub const ENEMY_FRICTION: [f32; 6] = [0.5, 0.6, 0.6, 0.6, 0.5, 0.5];
pub const ENEMY_RESTITUTION: [f32; 6] = [0.1, 0.25, 0.1, 0.05, 0.05, 0.1];
pub const ENEMY_ANGULAR_DAMPING: [f32; 6] = [0.1, 1.0, 0.1, 0.1, 0.4, 0.1];
pub const KILL_SCORE: [u32; 6] = [3000, 4000, 3500, 12000, 8000, 5000];
/// Box sizes (w, h). tp is a ball, w = diameter.
pub const ENEMY_SIZE: [(f32, f32); 6] = [(0.80, 0.90), (0.84, 0.84), (0.50, 0.95), (1.30, 1.50), (2.60, 1.90), (0.80, 1.05)];

pub const GROUND_FRICTION: f32 = 0.8;
pub const STATIC_FRICTION: f32 = 0.7;
/// Bumpers and bounce pads throw things back harder than they arrive.
pub const BUMPER_RESTITUTION: f32 = 1.12;

// ---- Damage: damage = max(0, J - J0) * K * mult(attacker, target) ----
pub const BLOCK_J0: [f32; 5] = [1.0, 0.5, 3.0, 0.9, 2.0];
pub const BLOCK_K: [f32; 5] = [3.65, 8.0, 2.8, 9.0, 1.0];
pub const ENEMY_J0: [f32; 6] = [1.5, 1.2, 0.8, 3.0, 2.5, 1.8];
pub const ENEMY_K: [f32; 6] = [45.0, 30.0, 30.0, 4.0, 7.5, 26.0];
/// Contacts closing slower than this (m/s) never damage, so resting stacks are safe.
pub const MIN_CLOSING_SPEED: f32 = 1.2;
/// Globs and droplets are light: their J0 is scaled down so they still sting.
pub const SUB_J0_SCALE: f32 = 0.3;
pub const POINTS_PER_HP: f32 = 10.0;
/// Fraction of pre-impact velocity a projectile keeps after breaking a block.
pub const PUNCH_KEEP: f32 = 0.55;
pub const PUNCH_KEEP_GLASS: f32 = 0.70;

// ---- Impacts ----
pub const IMPACT_MIN_J: f32 = 0.35;
pub const IMPACT_FULL_J: f32 = 6.0;
pub const MAX_IMPACTS_PER_STEP: usize = 12;

// ---- Projectile lifetime ----
pub const SPENT_LIFETIME: f32 = 3.0;
pub const SLOW_SPEED: f32 = 0.6;
pub const SLOW_LIFETIME: f32 = 0.7;
pub const DROPLET_LIFETIME: f32 = 1.2;
pub const COWPIE_FUSE: f32 = 1.0;

// ---- Abilities ----
pub const BOOST_FACTOR: f32 = 1.35;
pub const BOOST_CAP: f32 = 26.0;
pub const SPLIT_ANGLE_DEG: f32 = 12.0;
pub const SPLIT_SPEED: f32 = 1.1;
pub const SPRAY_COUNT: u32 = 8;
pub const SPRAY_HALF_ANGLE_DEG: f32 = 22.0;
pub const SPRAY_SPEED: f32 = 1.15;
/// Seeded +- speed variation between droplets.
pub const SPRAY_JITTER: f32 = 0.04;
pub const SLAM_VX_FACTOR: f32 = 0.15;
pub const SLAM_VY: f32 = -24.0;

// ---- Acid zone ----
pub const ACID_RADIUS: f32 = 1.5;
pub const ACID_DURATION: f32 = 2.5;
/// Damage per second: wood, glass, stone.
pub const ACID_DPS_BLOCK: [f32; 5] = [28.0, 10.0, 3.0, 20.0, 2.0];
pub const ACID_DPS_ENEMY: f32 = 22.0;

// ---- Explosions ----
pub const BOMB_RADIUS: f32 = 2.8;
pub const BOMB_DAMAGE: f32 = 90.0;
pub const SLAM_RADIUS: f32 = 1.8;
pub const SLAM_DAMAGE: f32 = 45.0;
pub const SLAM_STONE_MULT: f32 = 1.5;
pub const SPRAY_CAN_RADIUS: f32 = 2.0;
pub const SPRAY_CAN_DAMAGE: f32 = 60.0;
/// Frames between a spray can dying and its explosion (readable chain reactions).
pub const CHAIN_DELAY_FRAMES: u32 = 6;
/// Impulse (N*s) at the explosion center; falls off linearly. dv = impulse / mass.
pub const BLAST_IMPULSE: f32 = 10.0;
pub const BLAST_MAX_DV: f32 = 15.0;
/// Blasts throw things up as well as away, and set them spinning (rad/s per m/s of kick).
pub const BLAST_LIFT: f32 = 0.35;
pub const BLAST_SPIN: f32 = 0.55;
pub const TNT_RADIUS: f32 = 2.4;
pub const TNT_DAMAGE: f32 = 75.0;
pub const SOURCE_TNT: u32 = 20;

// ---- Knock-on effects ----
/// The first hit of a terd jolts everything close by: impulse at the point of impact for a full-strength hit.
pub const SHOCK_RADIUS: f32 = 1.3;
pub const SHOCK_IMPULSE: f32 = 1.3;
/// A dying enemy bursts: potty, tp, spray (its own blast instead), toilet, cable car.
pub const BURST_RADIUS: [f32; 6] = [1.2, 1.0, 0.0, 3.2, 2.2, 1.3];
pub const BURST_IMPULSE: [f32; 6] = [2.2, 1.4, 0.0, 9.0, 5.0, 2.6];
pub const BURST_DAMAGE: f32 = 6.0;
/// After its first hit a terd ricochets for this long, then pops. 0 = it does not pop (pies have their own fuse).
pub const POP_AFTER: [f32; 8] = [0.85, 0.55, 0.55, 0.6, 1.0, 0.0, 0.0, 0.0];
pub const POP_RADIUS: [f32; 8] = [1.45, 0.9, 1.0, 1.0, 1.9, 0.0, 0.0, 0.0];
pub const POP_DAMAGE: [f32; 8] = [26.0, 10.0, 12.0, 10.0, 38.0, 0.0, 0.0, 0.0];
pub const POP_IMPULSE: [f32; 8] = [4.5, 1.8, 2.2, 1.8, 6.5, 0.0, 0.0, 0.0];
/// EXPLOSION source code for enemy sources is this plus the enemy kind.
pub const SOURCE_ENEMY_BASE: u32 = 10;

// ---- Gadgets ----
/// Along its direction a jet pushes less the faster a thing already goes, and not at all from this speed on.
pub const JET_TOP: f32 = 10.0;
/// Share of the push that blocks and toilets get: they float down through a jet instead of juggling on it for ever.
pub const JET_ON_THINGS: f32 = 0.33;
/// Only things that already move feel a jet, so stacks beside one stay at rest.
pub const JET_STIR: f32 = 0.5;
/// Share of its speed a terd still has when it comes out of a drain, so it drops on what is below the exit.
pub const WARP_KEEP: f32 = 0.45;
/// A terd that has touched nothing for this long is taken off the stage.
pub const LOST_AFTER: f32 = 8.0;

// ---- The King's moves ----
/// Swat: he bats away one unspent terd that comes down on him within reach, then needs a breather.
pub const SWAT_REACH: f32 = 1.7;
/// He swats what comes down on him: a terd that arrives lower than this above his middle is under his guard.
pub const SWAT_FLOOR: f32 = 0.5;
pub const SWAT_SPEED: f32 = 7.5;
pub const SWAT_KEEP: f32 = 0.85;
pub const SWAT_LIFT: f32 = 0.5;
/// After a swat he needs a breather: the next throw, if it comes soon, gets through.
pub const SWAT_COOLDOWN: f32 = 6.0;
/// Breath: he rests, breathes in, then blows a headwind through a box in front of him. Seconds.
pub const BLOW_REST: f32 = 3.0;
pub const BLOW_WARN: f32 = 1.0;
pub const BLOW_TIME: f32 = 1.2;
pub const BLOW_REACH: f32 = 3.4;
pub const BLOW_HALF_HEIGHT: f32 = 1.5;
pub const BLOW_RISE: f32 = 0.3;
pub const BLOW_PUSH: f32 = 34.0;
/// Throw: one plunger per player throw, at a terd whose path comes within THROW_ALERT of him.
/// He commits to the spot where it will be, winds up, and throws; a terd that changes course in between gets past.
pub const THROW_DELAY: f32 = 0.05;
pub const THROW_ALERT: f32 = 1.5;
/// Steps he looks ahead; steps before the terd is on him that the plunger meets it; steps the plunger flies;
/// the least steps he needs to wind up. A terd that is on him sooner than all that catches him out.
pub const THROW_SEES: usize = 54;
pub const THROW_LEAD: usize = 2;
pub const THROW_FLIGHT: usize = 6;
pub const THROW_WINDUP: usize = 3;
pub const THROW_MAX_SPEED: f32 = 17.0;
/// Seconds before he has another plunger to throw: the next terd, if it comes soon, gets through.
pub const THROW_COOLDOWN: f32 = 5.0;
/// Where the plunger leaves his hand, from his middle: where it is painted, once he has turned to the thrower.
pub const THROW_HAND: (f32, f32) = (-1.05, 1.1);
pub const PLUNGER_SIZE: f32 = 0.56;
/// Seconds a plunger that met nothing lies about.
pub const PLUNGER_LIFE: f32 = 1.6;
/// Dung is too heavy to bat away, and a boosted terd too fast: they break the plunger and keep this share of their speed.
pub const HEAVY: u8 = 4;
pub const PLUNGER_KEEP: f32 = 0.9;
/// Guards: one Buckethead drops in when his health falls to each of these shares.
pub const GUARD_AT: [f32; 2] = [0.7, 0.4];
/// Where a guard may come down, from the King's middle: the first spot with room is taken.
pub const GUARD_SPOTS: [(f32, f32); 5] = [(-1.3, 0.5), (1.3, 0.5), (-2.3, 0.5), (2.3, 0.5), (0.0, 2.4)];
pub const GUARD_ROOM: f32 = 0.66;
/// Shield: up, flickering, down, gathering. Seconds.
pub const SHIELD_UP: f32 = 2.9;
pub const SHIELD_FLICKER: f32 = 0.5;
pub const SHIELD_DOWN: f32 = 2.1;
pub const SHIELD_GATHER: f32 = 0.5;
/// The shield is a ball around a point this far above his middle; what is thrown at it glances off, this lively.
pub const SHIELD_RISE: f32 = 0.28;
pub const SHIELD_RADIUS: f32 = 1.45;
pub const SHIELD_BOUNCE: f32 = 0.6;
/// Frames between two reports of a hit that the shield stopped.
pub const SHIELD_SPARK_FRAMES: u32 = 12;

// ---- What a Twist can change ----
/// With rubber terds, how much longer the bounce lasts before the pop, per unit of extra bounce.
pub const RUBBER_TIME: f32 = 1.2;
pub const BOOM_RADIUS: f32 = 2.3;
pub const BOOM_DAMAGE: f32 = 70.0;
pub const BOOM_GLOB: (f32, f32, f32) = (1.1, 26.0, 0.3);

// ---- World ----
pub const OOB_MARGIN: f32 = 6.0;
pub const OOB_FLOOR: f32 = -4.0;
/// Past the edge of the stage: the surface of the water, ice or lava that swallows whatever falls in.
pub const SINK_Y: f32 = -2.3;
/// A terd is gone as soon as it is under the surface.
pub const SINK_TERD_Y: f32 = -1.8;
pub const SETTLE_SPEED: f32 = 0.15;
pub const SETTLE_ANGVEL: f32 = 0.3;
pub const SETTLE_FRAMES: u32 = 30;

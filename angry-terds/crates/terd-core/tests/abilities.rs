mod common;
use common::*;
use terd_core::world::World;

/// Launches high in the air and returns (world, id) after `frames`.
fn aloft(kind: u32, frames: u32) -> (World, u32) {
    let mut w = world();
    let id = w.launch(kind, -7.0, 5.0, 10.0, 3.0);
    run(&mut w, frames);
    (w, id)
}

fn shots(w: &World, kind: f32) -> Vec<[f32; 16]> {
    w.bodies()
        .chunks_exact(16)
        .filter(|b| b[1] == 3.0 && b[2] == kind)
        .map(|b| b.try_into().unwrap())
        .collect()
}

fn speed(b: &[f32; 16]) -> f32 {
    b[10].hypot(b[11])
}

#[test]
fn boost_speeds_up_and_caps() {
    let (mut w, id) = aloft(0, 10);
    let before = speed(&body(&w, id).unwrap());
    assert!(w.ability());
    w.step();
    let after = body(&w, id).unwrap();
    assert!((speed(&after) / before - 1.35).abs() < 0.03, "{}", speed(&after) / before);
    assert_eq!(after[13] as u32 & 2, 2, "ability-used flag");
    assert_eq!(of(&run(&mut w, 0), ABILITY).len(), 0);

    let mut w = world();
    let id = w.launch(0, -7.0, 5.0, 24.0, 2.0);
    w.step();
    w.ability();
    w.step();
    assert!(speed(&body(&w, id).unwrap()) <= 26.1);
}

#[test]
fn split3_yields_three_globs_with_spread() {
    let (mut w, parent) = aloft(1, 10);
    let v = body(&w, parent).unwrap();
    let heading = v[11].atan2(v[10]);
    assert!(w.ability());
    w.step();
    assert!(body(&w, parent).is_none());
    let globs = shots(&w, 6.0);
    assert_eq!(globs.len(), 3);
    let mut angles: Vec<f32> = globs.iter().map(|b| (b[11].atan2(b[10]) - heading).to_degrees()).collect();
    angles.sort_by(f32::total_cmp);
    for (got, want) in angles.iter().zip([-12.0, 0.0, 12.0]) {
        assert!((got - want).abs() < 2.0, "{angles:?}");
    }
    assert!(globs.iter().any(|b| b[0] as u32 == w.active_projectile()));
    assert!(!w.ability(), "globs have no ability");
}

#[test]
fn spray_yields_eight_droplets_that_expire() {
    let (mut w, _) = aloft(2, 10);
    assert!(w.ability());
    w.step();
    assert_eq!(shots(&w, 7.0).len(), 8);
    assert_eq!(shots(&w, 2.0).len(), 0);
    run(&mut w, 240);
    assert_eq!(shots(&w, 7.0).len(), 0, "droplets vanish after contact");
}

#[test]
fn acid_zone_eats_wood_but_barely_stone() {
    let mut w = world();
    let wood = w.add_block(WOOD, BOX, 3.0, 0.5, 1.0, 1.0, 0.0);
    let stone = w.add_block(STONE, BOX, 4.2, 0.5, 1.0, 1.0, 0.0);
    run(&mut w, 30);
    let id = w.launch(3, 3.6, 1.8, 0.0, 0.0);
    assert!(w.ability());
    w.step();
    assert!(body(&w, id).is_none(), "acid consumes the projectile");
    assert_eq!(of(&w.events().chunks_exact(8).map(|e| e.try_into().unwrap()).collect::<Vec<_>>(), ZONE).len(), 1);
    assert!(!w.settled());
    // Retune 1: 1x1 wood has 26 hp now, so sample before the zone finishes it.
    run(&mut w, 30);
    let early = hp01(&w, wood);
    run(&mut w, 150);
    assert!(hp01(&w, wood) < early && early < 1.0, "damage over time");
    assert!(1.0 - hp01(&w, stone) < 0.1, "stone {}", hp01(&w, stone));
    let late = hp01(&w, wood);
    run(&mut w, 60);
    assert_eq!(hp01(&w, wood), late, "zone expired");
}

#[test]
fn hurl_without_tap_makes_zone_on_contact() {
    let mut w = world();
    w.launch(3, -5.0, 1.0, 6.0, 0.0);
    let events = run(&mut w, 90);
    assert_eq!(of(&events, ZONE).len(), 1);
    assert!(!w.ability(), "spent");
}

#[test]
fn slam_dives_and_shockwaves() {
    let (mut w, id) = aloft(4, 20);
    assert!(w.ability());
    w.step();
    let b = body(&w, id).unwrap();
    assert!(b[11] < -23.0 && b[10].abs() < 2.0, "v {} {}", b[10], b[11]);
    let events = run(&mut w, 60);
    let booms = of(&events, EXPLOSION);
    assert_eq!(booms.len(), 1);
    assert_eq!(booms[0][3], 1.8);
    assert!(booms[0][2] < 1.0, "at the ground, y {}", booms[0][2]);
}

#[test]
fn bomb_kills_potty_nearby() {
    let mut w = world();
    let potty = w.add_enemy(0, 3.0, 0.45);
    run(&mut w, 30);
    w.launch(5, 1.5, 0.5, 0.0, 0.0);
    assert!(w.ability());
    let events = run(&mut w, 2);
    assert_eq!(of(&events, EXPLOSION).len(), 1);
    assert!(body(&w, potty).is_none());
    assert_eq!(of(&events, KILL).len(), 1);
}

#[test]
fn cowpie_explodes_one_second_after_contact() {
    let mut w = world();
    w.launch(5, -5.0, 1.0, 3.0, 0.0);
    let mut contact = None;
    for frame in 0..240 {
        let events = run(&mut w, 1);
        if !of(&events, SPLAT).is_empty() {
            contact = Some(frame);
        }
        if !of(&events, EXPLOSION).is_empty() {
            let fuse = frame - contact.expect("contact first");
            assert!((59..=61).contains(&fuse), "fuse {fuse}");
            return;
        }
    }
    panic!("never exploded");
}

#[test]
fn ability_fires_once_and_not_after_spent() {
    let (mut w, _) = aloft(0, 5);
    assert!(w.ability());
    assert!(!w.ability());

    let mut w = world();
    w.launch(0, -5.0, 1.0, 3.0, 0.0);
    run(&mut w, 60);
    assert!(!w.ability());
    assert!(!world().ability(), "nothing in flight");
}

#[test]
fn spray_enemy_chain_reaction() {
    let mut w = world();
    w.add_enemy(2, 3.0, 0.475);
    w.add_enemy(2, 4.2, 0.475);
    run(&mut w, 30);
    shoot_at(&mut w, 0, 2.75, 0.5, 16.0);
    let events = run(&mut w, 60);
    assert_eq!(of(&events, KILL).len(), 2);
    // The turd itself pops as well, with its own kind as the source.
    let booms = of(&events, EXPLOSION);
    assert_eq!(booms.iter().filter(|e| e[4] == 12.0).count(), 2, "source kind code");
}

#[test]
fn explosions_throw_light_bodies_further() {
    let mut w = world();
    let glass = w.add_block(GLASS, BOX, 1.0, 0.25, 0.5, 0.5, 0.0);
    let stone = w.add_block(STONE, BOX, 5.0, 0.25, 0.5, 0.5, 0.0);
    run(&mut w, 30);
    w.launch(5, 3.0, 0.4, 0.0, 0.0);
    w.ability();
    run(&mut w, 2);
    let stone_v = body(&w, stone).map(|b| b[10].abs()).unwrap();
    let glass_v = body(&w, glass).map(|b| b[10].abs());
    assert!(stone_v > 0.3, "{stone_v}");
    assert!(glass_v.map_or(true, |g| g > stone_v), "{glass_v:?} vs {stone_v}");
}

#[test]
fn sleeping_stack_wakes_when_support_breaks() {
    let mut w = world();
    w.add_block(WOOD, BOX, 3.0, 0.6, 0.2, 1.2, 0.0);
    let top = w.add_block(STONE, BOX, 3.0, 1.45, 0.5, 0.5, 0.0);
    run(&mut w, 400);
    assert_eq!(body(&w, top).unwrap()[13] as u32 & 1, 1, "asleep before the shot");
    w.launch(3, 2.0, 0.3, 0.0, 0.0);
    w.ability();
    run(&mut w, 240);
    assert!(body(&w, top).map_or(true, |b| b[5] < 0.6), "top block fell");
}

#[test]
fn ability_event_is_reported_by_the_next_step() {
    let (mut w, id) = aloft(0, 5);
    w.ability();
    let events = run(&mut w, 1);
    assert_eq!(of(&events, ABILITY).len(), 1);
    assert_eq!(of(&events, ABILITY)[0][7] as u32, id);
    assert!(of(&run(&mut w, 1), ABILITY).is_empty());
}

#[test]
fn glob_breaking_nothing_keeps_stone_nearly_intact() {
    let mut w = world();
    let stone = w.add_block(STONE, BOX, 3.0, 0.5, 1.0, 1.0, 0.0);
    run(&mut w, 30);
    shoot_at(&mut w, 1, 2.5, 0.6, 20.0);
    run(&mut w, 20);
    assert!(hp01(&w, stone) > 0.95, "stone {}", hp01(&w, stone));
}

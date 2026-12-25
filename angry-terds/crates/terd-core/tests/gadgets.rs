//! Jets, drain portals, spinning blades, pads, Bucketheads and the rules a Twist can change.
mod common;
use common::*;
use terd_core::world::Rules;

const WARP: f32 = 12.0;

fn rules(w: &mut terd_core::world::World, f: impl FnOnce(&mut Rules)) {
    let mut r = Rules::default();
    f(&mut r);
    w.set_rules(r);
}

fn highest(w: &mut terd_core::world::World, id: u32, frames: u32) -> f32 {
    (0..frames).fold(-9.0, |top: f32, _| {
        w.step();
        body(w, id).map_or(top, |b| top.max(b[5]))
    })
}

#[test]
fn a_jet_throws_a_terd_upward_and_leaves_resting_things_alone() {
    let mut plain = world();
    let id = plain.launch(0, -2.0, 2.0, 5.0, 0.0);
    let low = highest(&mut plain, id, 90);
    let mut w = world();
    w.add_jet((0.0, 2.0), (1.6, 4.0), (0.0, 40.0), 0.0, 1.0);
    let crate_id = w.add_block(WOOD, BOX, 0.0, 0.4, 0.8, 0.8, 0.0);
    run(&mut w, 60);
    let b = body(&w, crate_id).unwrap();
    assert!((b[5] - 0.4).abs() < 0.02 && b[4].abs() < 0.02, "the crate moved to {} {}", b[4], b[5]);
    let id = w.launch(0, -2.0, 2.0, 5.0, 0.0);
    let high = highest(&mut w, id, 90);
    assert!(high > low + 0.8, "{high} against {low}");
}

#[test]
fn a_pulsing_jet_is_off_part_of_the_time() {
    let mut w = world();
    w.add_jet((0.0, 3.0), (30.0, 6.0), (0.0, 40.0), 2.0, 0.5);
    let id = w.launch(0, 0.0, 3.0, 0.0, 0.0);
    run(&mut w, 30);
    assert!(body(&w, id).unwrap()[11] > 0.0, "on for the first second");
    run(&mut w, 60);
    let v = body(&w, id).unwrap()[11];
    run(&mut w, 10);
    assert!(body(&w, id).map_or(true, |b| b[11] < v - 1.0), "off: it falls freely");
}

#[test]
fn a_drain_swallows_a_terd_and_spits_it_out_of_the_other_one() {
    let mut w = world();
    w.add_portal((0.0, 2.0), (6.0, 5.0), 0.6);
    let id = w.launch(0, -1.5, 2.0, 9.0, 0.0);
    let events = run(&mut w, 14);
    let warps = of(&events, WARP);
    assert_eq!(warps.len(), 1, "once, not back again");
    assert_eq!((warps[0][3], warps[0][4]), (6.0, 5.0));
    let b = body(&w, id).unwrap();
    assert!(b[4] > 5.5 && b[5] > 3.5, "came out at {} {}", b[4], b[5]);
    assert!((b[10] - 9.0 * 0.45).abs() < 0.05, "comes out slower: {}", b[10]);
}

#[test]
fn a_terd_cannot_fall_through_two_drains_for_ever() {
    let mut w = world();
    w.add_portal((0.0, 1.5), (0.0, 7.0), 0.7);
    w.launch(0, 0.0, 6.0, 0.0, 0.0);
    let events = run(&mut w, 900);
    assert_eq!(of(&events, SPENT).len(), 1);
    assert_eq!(w.active_projectile(), 0);
}

#[test]
fn a_blade_turns_and_bats_things_away() {
    let mut w = world();
    let blade = w.add_rotor((2.4, 0.35), (2.0, 3.0), 3.0, 0.0);
    run(&mut w, 30);
    assert!((body(&w, blade).unwrap()[6] - 1.5).abs() < 0.1);
    let (x, y) = { let b = body(&w, blade).unwrap(); (b[4], b[5]) };
    assert!((x - 2.0).abs() < 1e-3 && (y - 3.0).abs() < 1e-3, "stays where it is");
    let id = shoot_at(&mut w, 0, 1.75, 3.0, 11.0);
    run(&mut w, 12);
    assert!(body(&w, id).unwrap()[10] < 0.0, "sent back");
}

#[test]
fn a_pad_is_a_trampoline() {
    let mut w = world();
    w.add_bumper(2, 0.0, 0.2, 1.6, 0.4, 0.0);
    let id = w.launch(0, 0.0, 3.0, 0.0, 0.0);
    run(&mut w, 42);
    assert!(highest(&mut w, id, 40) > 2.6);
}

#[test]
fn a_buckethead_takes_two_hits_where_a_potty_takes_one() {
    for (kind, hits) in [(0, 1), (5, 2)] {
        let mut w = world();
        w.add_enemy(kind, 3.0, if kind == 5 { 0.525 } else { 0.45 });
        run(&mut w, 20);
        let mut n = 0;
        while w.enemies_alive() > 0 && n < 5 {
            let x = w.bodies().chunks_exact(16).find(|b| b[1] == 2.0).map(|b| b[4]).unwrap();
            shoot_at(&mut w, 0, x - 0.42, 0.6, 9.0);
            run(&mut w, 150);
            n += 1;
        }
        assert_eq!(n, hits, "enemy kind {kind}");
    }
}

#[test]
fn wind_bends_the_flight_and_the_preview_agrees() {
    let mut w = world();
    rules(&mut w, |r| r.wind = -5.0);
    let preview: Vec<f32> = w.predict(-4.0, 3.0, 8.0, 5.0, 40, 40).to_vec();
    let id = w.launch(0, -4.0, 3.0, 8.0, 5.0);
    run(&mut w, 40);
    let b = body(&w, id).unwrap();
    assert!((b[10] - (8.0 - 5.0 * 40.0 / 60.0)).abs() < 0.02, "vx {}", b[10]);
    assert!((b[4] - preview[0]).abs() < 0.01 && (b[5] - preview[1]).abs() < 0.01);
}

#[test]
fn the_preview_knows_about_steady_jets() {
    let mut w = world();
    w.add_jet((0.0, 3.0), (2.0, 6.0), (0.0, 30.0), 0.0, 1.0);
    let preview: Vec<f32> = w.predict(-3.0, 3.0, 8.0, 0.0, 40, 40).to_vec();
    let id = w.launch(0, -3.0, 3.0, 8.0, 0.0);
    run(&mut w, 40);
    let b = body(&w, id).unwrap();
    assert!((b[4] - preview[0]).abs() < 0.01 && (b[5] - preview[1]).abs() < 0.01);
}

#[test]
fn rubber_terds_bounce_harder_and_longer() {
    let fall = |bounce: f32| {
        let mut w = world();
        rules(&mut w, |r| r.bounce = bounce);
        let id = w.launch(0, 0.0, 3.0, 0.0, 0.0);
        run(&mut w, 45);
        let top = highest(&mut w, id, 40);
        run(&mut w, 25);
        (top, body(&w, id).is_some())
    };
    let ((plain, gone), (rubber, there)) = (fall(1.0), fall(1.8));
    assert!(rubber > plain + 0.8, "{rubber} against {plain}");
    assert!(!gone && there, "a plain one has popped, a rubber one is still going");
}

#[test]
fn explosive_terds_go_off_like_bombs() {
    let mut w = world();
    rules(&mut w, |r| r.boom = true);
    w.launch(0, 0.0, 1.0, 0.0, -2.0);
    let events = run(&mut w, 90);
    let blast = of(&events, EXPLOSION);
    assert_eq!(blast.len(), 1);
    assert!(blast[0][3] >= 2.0 && blast[0][4] == 5.0);
}

#[test]
fn giant_terds_are_bigger_and_heavier() {
    let mut w = world();
    rules(&mut w, |r| r.size = 1.6);
    let id = w.launch(0, 0.0, 4.0, 3.0, 0.0);
    w.step();
    assert!((body(&w, id).unwrap()[7] - 0.48).abs() < 1e-3);
}

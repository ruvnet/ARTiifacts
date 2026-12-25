//! Ricochet, knock-on effects and the moving set pieces.
mod common;
use common::*;

#[test]
fn a_poop_bounces_back_off_stone() {
    let mut w = world();
    w.add_static(3.0, 1.5, 1.0, 3.0, 0.0);
    let id = shoot_at(&mut w, 0, 2.5, 1.2, 12.0);
    let mut back: f32 = 0.0;
    for _ in 0..20 {
        w.step();
        back = back.min(body(&w, id).map_or(0.0, |b| b[10]));
    }
    assert!(back < -5.5, "came back at {back}");
}

#[test]
fn a_bumper_returns_more_than_it_gets() {
    let mut w = world();
    w.add_bumper(1, 3.0, 1.2, 1.0, 1.0, 0.0);
    let id = shoot_at(&mut w, 0, 2.5, 1.2, 10.0);
    run(&mut w, 8);
    let b = body(&w, id).unwrap();
    assert!(b[10] < -8.5, "vx {}", b[10]);
}

#[test]
fn a_spent_poop_pops_and_shoves_what_is_near() {
    let mut w = world();
    let near = w.add_block(WOOD, BOX, 2.0, 0.4, 0.8, 0.8, 0.0);
    run(&mut w, 30);
    w.launch(0, 1.2, 1.4, 0.0, -3.0);
    let events = run(&mut w, 80);
    let pops = of(&events, EXPLOSION);
    assert_eq!(pops.len(), 1);
    assert_eq!(pops[0][4], 0.0, "source is the poop itself");
    assert!(body(&w, near).is_none_or(|b| b[4] > 2.05), "the crate did not move");
    assert!(of(&events, SPENT).len() == 1);
}

#[test]
fn a_hit_jolts_the_neighbours() {
    let mut w = world();
    w.add_block(STONE, BOX, 3.0, 0.5, 1.0, 1.0, 0.0);
    let on_top = w.add_block(WOOD, BOX, 3.0, 1.3, 0.6, 0.6, 0.0);
    run(&mut w, 30);
    shoot_at(&mut w, 0, 2.5, 0.8, 13.0);
    run(&mut w, 3);
    let b = body(&w, on_top).unwrap();
    assert!(b[10].hypot(b[11]) > 0.4, "speed {}", b[10].hypot(b[11]));
}

#[test]
fn tnt_goes_off_and_sets_off_its_neighbour() {
    let mut w = world();
    w.add_block(TNT, BOX, 3.0, 0.4, 0.8, 0.8, 0.0);
    w.add_block(TNT, BOX, 4.5, 0.4, 0.8, 0.8, 0.0);
    run(&mut w, 30);
    shoot_at(&mut w, 0, 2.6, 0.5, 10.0);
    let events = run(&mut w, 40);
    assert_eq!(of(&events, EXPLOSION).iter().filter(|e| e[4] == 20.0).count(), 2);
}

#[test]
fn tnt_is_safe_at_rest_and_under_a_load() {
    let mut w = world();
    w.add_block(TNT, BOX, 3.0, 0.4, 0.8, 0.8, 0.0);
    w.add_block(STONE, BOX, 3.0, 1.2, 0.8, 0.8, 0.0);
    let events = run(&mut w, 300);
    assert!(of(&events, DAMAGE).is_empty() && of(&events, BREAK).is_empty());
}

#[test]
fn explosions_send_things_up_and_spinning() {
    let mut w = world();
    let id = w.add_block(STONE, BOX, 5.2, 0.4, 0.8, 0.8, 0.0);
    run(&mut w, 30);
    w.launch(5, 3.2, 0.5, 0.0, 0.0);
    w.ability();
    run(&mut w, 3);
    let b = body(&w, id).unwrap();
    assert!(b[10] > 1.0 && b[11] > 0.5 && b[12].abs() > 0.2, "v {} {} spin {}", b[10], b[11], b[12]);
}

#[test]
fn a_basket_carries_its_passenger_round() {
    let mut w = world();
    let basket = w.add_mover(4, (1.05, 0.55), (3.0, 3.0), (2.0, 2.0), 0.4, 0.0);
    let potty = w.add_enemy(0, 5.0, 3.0 - 0.275 + 0.18 + 0.45);
    for _ in 0..1200 {
        w.step();
        assert!(w.events().chunks_exact(8).all(|e| e[0] != DAMAGE && e[0] != KILL), "hurt by the ride");
        let (b, p) = (body(&w, basket).unwrap(), body(&w, potty).expect("fell out"));
        assert!((b[4] - p[4]).abs() < 0.3 && (p[5] - b[5]).abs() < 0.6, "basket {} {} potty {} {}", b[4], b[5], p[4], p[5]);
    }
    assert!(w.settled(), "a quiet ride counts as settled");
}

#[test]
fn a_terd_flies_past_a_basket_and_hits_the_passenger() {
    let mut w = world();
    w.add_mover(4, (1.12, 0.56), (3.0, 3.0), (0.0, 0.0), 0.3, 0.0);
    let id = shoot_at(&mut w, 0, 2.6, 2.95, 10.0);
    run(&mut w, 8);
    assert!(body(&w, id).unwrap()[10] > 8.0, "the empty basket is in the way");
    w.add_enemy(0, 3.0, 2.9 + 0.45);
    shoot_at(&mut w, 0, 2.6, 3.3, 10.0);
    assert_eq!(of(&run(&mut w, 20), KILL).len(), 1);
}

#[test]
fn a_hanging_load_swings_and_a_hard_hit_snaps_it() {
    let mut w = world();
    let id = w.add_block(STONE, BOX, 3.0, 3.0, 0.8, 0.8, 0.0);
    assert!(w.add_tie(id, 3.0, 6.0, 5.0));
    run(&mut w, 120);
    let b = body(&w, id).unwrap();
    assert!((b[5] - 3.0).abs() < 0.05, "hangs at {}", b[5]);
    shoot_at(&mut w, 1, 2.6, 3.0, 6.0);
    assert!(of(&run(&mut w, 30), SNAP).is_empty(), "a light hit only swings it");
    let b = body(&w, id).unwrap();
    shoot_at(&mut w, 4, b[4] - 0.4, b[5], 11.0);
    let events = run(&mut w, 90);
    assert_eq!(of(&events, SNAP).len(), 1);
    assert!(body(&w, id).is_none_or(|b| b[5] < 1.5), "it fell");
}

#[test]
fn a_seesaw_tips_under_a_weight() {
    let mut w = world();
    let plank = w.add_block(WOOD, BOX, 3.0, 1.0, 3.0, 0.4, 0.0);
    w.add_tie(plank, 3.0, 1.0, 0.0);
    w.add_block(STONE, BOX, 4.1, 1.6, 0.6, 0.6, 0.0);
    run(&mut w, 60);
    assert!(body(&w, plank).unwrap()[6] < -0.2);
}

#[test]
fn things_pushed_over_the_edge_splash_and_drown() {
    let mut w = world();
    w.set_edge(4.0);
    let potty = w.add_enemy(0, 4.6, 0.6);
    let safe = w.add_enemy(0, 3.0, 0.45);
    let events = run(&mut w, 120);
    assert_eq!(of(&events, SPLASH).len(), 1);
    assert_eq!(of(&events, KILL).iter().filter(|e| e[7] == potty as f32).count(), 1);
    assert!(body(&w, safe).is_some());
    assert_eq!(w.enemies_alive(), 1);
}

#[test]
fn the_cable_car_survives_on_its_pillar_and_dies_when_it_drops() {
    let mut w = world();
    let pillar = w.add_block(1, BOX, 3.0, 1.2, 0.8, 2.4, 0.0);
    let cabin = w.add_enemy(4, 3.0, 2.4 + 0.95);
    let calm = run(&mut w, 300);
    assert!(of(&calm, DAMAGE).is_empty() && body(&w, cabin).is_some());
    shoot_at(&mut w, 1, 2.6, 1.2, 13.0);
    let events = run(&mut w, 120);
    assert!(body(&w, pillar).is_none(), "the ice held");
    assert_eq!(of(&events, KILL).len(), 1, "hp {}", hp01(&w, cabin));
}

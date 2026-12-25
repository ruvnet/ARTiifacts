//! Retune 1: chunky phone-first pieces and the lead's slower launch speeds.
mod common;
use common::*;
use terd_core::world::World;

/// A block standing on the ground, hit horizontally on its left face.
fn target_block(mat: u32, w_: f32, h: f32) -> (World, u32) {
    let mut w = world();
    let id = w.add_block(mat, BOX, 3.0, h * 0.5, w_, h, 0.0);
    run(&mut w, 30);
    (w, id)
}

fn strike(w: &mut World, kind: u32, width: f32, height: f32, speed: f32) -> Vec<[f32; 8]> {
    shoot_at(w, kind, 3.0 - width * 0.5, height * 0.55, speed);
    run(w, 12)
}

fn dealt(mat: u32, size: (f32, f32), kind: u32, speed: f32) -> (f32, bool) {
    let (mut w, id) = target_block(mat, size.0, size.1);
    let events = strike(&mut w, kind, size.0, size.1, speed);
    (1.0 - hp01(&w, id), !of(&events, BREAK).is_empty())
}

#[test]
fn a_turd_at_11_hurts_a_wood_plank_and_at_13_breaks_it() {
    let (damage, _) = dealt(WOOD, (0.4, 1.8), 0, 11.0);
    assert!((0.6..=1.0).contains(&damage), "damage at 11: {damage}");
    assert!(dealt(WOOD, (0.4, 1.8), 0, 13.0).1, "13 m/s breaks");
}

#[test]
fn b_turd_at_11_hurts_and_shoves_a_wood_block() {
    let (mut w, id) = target_block(WOOD, 1.0, 1.0);
    strike(&mut w, 0, 1.0, 1.0, 11.0);
    let damage = 1.0 - hp01(&w, id);
    assert!((0.55..=0.95).contains(&damage), "damage {damage}");
    run(&mut w, 48);
    let shoved = body(&w, id).unwrap()[4] - 3.0;
    assert!(shoved >= 0.25, "shoved {shoved}");
}

#[test]
fn c_spit_at_13_shatters_a_pane_and_keeps_going() {
    let (mut w, pane) = target_block(GLASS, 0.4, 1.6);
    let spit = shoot_at(&mut w, 1, 2.8, 0.88, 13.0);
    let events = run(&mut w, 6);
    assert_eq!(of(&events, BREAK).len(), 1, "hp {}", hp01(&w, pane));
    let b = body(&w, spit).unwrap();
    assert!(b[10] > 5.0 && b[4] > 2.8, "vx {} x {}", b[10], b[4]);
}

#[test]
fn d_stone_shrugs_off_a_turd_but_not_a_boulder() {
    let (turd, _) = dealt(STONE, (1.0, 1.0), 0, 13.0);
    assert!(turd < 0.3, "turd {turd}");
    let (boulder, broke) = dealt(STONE, (1.0, 1.0), 4, 11.5);
    assert!(broke || boulder >= 0.8, "boulder {boulder}");
}

#[test]
fn e_potty_dies_from_8_up() {
    for speed in [8.0, 11.0, 13.0] {
        let mut w = world();
        w.add_enemy(0, 3.0, 0.45);
        run(&mut w, 30);
        shoot_at(&mut w, 0, 2.6, 0.5, speed);
        let events = run(&mut w, 30);
        assert_eq!(of(&events, KILL).len(), 1, "speed {speed} hp {}", hp01(&w, 1));
    }
}

fn toilet_damage(kind: u32, speed: f32) -> f32 {
    let mut w = world();
    let id = w.add_enemy(3, 3.0, 0.75);
    run(&mut w, 30);
    shoot_at(&mut w, kind, 2.35, 0.9, speed);
    run(&mut w, 30);
    1.0 - hp01(&w, id)
}

#[test]
fn e_toilet_resists_turds_and_yields_to_boulders() {
    let turd = toilet_damage(0, 13.0);
    assert!(turd < 0.25, "turd {turd}");
    let boulder = toilet_damage(4, 11.5);
    assert!(boulder >= 0.3, "boulder {boulder}");
}

#[test]
fn g_bomb_a_metre_away_breaks_a_wood_plank() {
    let (mut w, id) = target_block(WOOD, 0.4, 1.8);
    w.launch(5, 1.8, 0.9, 0.0, 0.0);
    w.ability();
    let events = run(&mut w, 2);
    assert_eq!(of(&events, BREAK).len(), 1, "hp {}", hp01(&w, id));
}

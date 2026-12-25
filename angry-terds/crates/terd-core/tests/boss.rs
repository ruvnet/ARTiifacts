//! The King's moves, one per world, and snapshots of a whole world.
mod common;
use common::*;
use terd_core::world::World;

const BREAK: f32 = 3.0;
/// The second number of a THROW event: he winds up, he lets go.
const LETS_GO: f32 = 2.0;

const BOSS: f32 = 13.0;
const KING: u32 = 3;
const SWAT: u32 = 1;
const BLOW: u32 = 2;
const THROW: u32 = 3;
const SUMMON: u32 = 4;
const SHIELD: u32 = 5;

fn king(w: &mut World, x: f32, mv: u32) -> u32 {
    let id = w.add_enemy(KING, x, 0.75);
    assert!(w.set_boss(id, mv));
    id
}

fn moves(events: &[[f32; 8]], mv: u32) -> Vec<[f32; 8]> {
    of(events, BOSS).into_iter().filter(|e| e[3] == mv as f32).collect()
}

#[test]
fn he_swats_a_terd_that_comes_at_his_face() {
    let mut w = world();
    let id = king(&mut w, 4.0, SWAT);
    run(&mut w, 20);
    let shot = shoot_at(&mut w, 0, 3.3, 1.5, 11.0);
    let events = run(&mut w, 6);
    assert_eq!(moves(&events, SWAT).len(), 1);
    let b = body(&w, shot).unwrap();
    assert!(b[10] < -4.0, "sent back at {}", b[10]);
    assert_eq!(b[13] as u32 & 4, 4, "it counts as spent");
    assert_eq!(hp01(&w, id), 1.0);
}

#[test]
fn a_low_shot_gets_in_under_the_swat() {
    let mut w = world();
    let id = king(&mut w, 4.0, SWAT);
    run(&mut w, 20);
    shoot_at(&mut w, 4, 3.3, 0.3, 11.0);
    let events = run(&mut w, 30);
    assert!(moves(&events, SWAT).is_empty());
    assert!(hp01(&w, id) < 1.0);
}

#[test]
fn he_can_only_swat_one_thing_at_a_time() {
    let mut w = world();
    let id = king(&mut w, 4.0, SWAT);
    run(&mut w, 20);
    shoot_at(&mut w, 0, 3.3, 1.5, 11.0);
    run(&mut w, 8);
    shoot_at(&mut w, 4, 3.3, 1.4, 11.0);
    let events = run(&mut w, 30);
    assert!(moves(&events, SWAT).is_empty(), "the second one arrives while he recovers");
    assert!(hp01(&w, id) < 1.0);
}

#[test]
fn his_breath_blows_a_terd_back_but_only_while_he_blows() {
    let after = |frames: u32| {
        let mut w = world();
        king(&mut w, 5.0, BLOW);
        let events = run(&mut w, frames);
        let shot = w.launch(0, 1.5, 1.4, 6.0, 3.0);
        run(&mut w, 18);
        (body(&w, shot).unwrap()[10], moves(&events, BLOW).len())
    };
    let (resting, none) = after(30);
    assert!(resting > 5.5 && none == 1, "at rest he only reports that he rests: vx {resting}, {none} events");
    let (blown, seen) = after(246);
    assert!(blown < 0.0, "vx {blown}");
    assert_eq!(seen, 3, "rest, breathing in, blowing");
}

fn plunger(w: &World) -> Option<f32> {
    w.bodies().chunks_exact(16).find(|b| b[1] == 1.0 && b[2] == 4.0).map(|b| b[0])
}

/// What happened in a THROW fight: the events, the King's health, and whether a plunger was thrown.
fn thrown_at(kind: u32, from: (f32, f32), vel: (f32, f32), tap_when_he: Option<f32>) -> (Vec<[f32; 8]>, f32, Option<f32>) {
    let mut w = world();
    let id = king(&mut w, 5.0, THROW);
    run(&mut w, 20);
    w.launch(kind, from.0, from.1, vel.0, vel.1);
    let (mut events, mut seen) = (Vec::new(), None);
    for _ in 0..110 {
        let step = run(&mut w, 1);
        if moves(&step, THROW).iter().any(|e| Some(e[4]) == tap_when_he) {
            assert!(w.ability());
        }
        seen = seen.or(plunger(&w));
        events.extend(step);
    }
    (events, hp01(&w, id), seen)
}

#[test]
fn he_throws_a_plunger_at_what_comes_for_him() {
    let (events, health, plunger) = thrown_at(0, (-5.0, 1.5), (11.0, 4.3), None);
    let phases: Vec<f32> = moves(&events, THROW).iter().map(|e| e[4]).collect();
    assert_eq!(phases, [1.0, 2.0], "he winds up, then throws: one plunger per throw");
    let first_hit = of(&events, SPLAT)[0];
    assert!(plunger.is_some() && Some(first_hit[7]) == plunger, "the terd met the plunger first");
    assert!(first_hit[1] < 3.9, "in front of him, at x = {}", first_hit[1]);
    assert_eq!(health, 1.0, "and he was not hurt, not even by his own plunger");
    let broken = of(&events, BREAK);
    assert!(broken.len() == 1 && broken[0][3] == 0.0 && broken[0][4] == 4.0, "the plunger is used up, for no points");
}

#[test]
fn he_has_no_second_plunger_ready_for_a_throw_that_follows_soon() {
    let mut w = world();
    let id = king(&mut w, 5.0, THROW);
    run(&mut w, 20);
    w.launch(0, -5.0, 1.5, 11.0, 4.3);
    let first = run(&mut w, 100);
    assert_eq!(moves(&first, THROW).len(), 2);
    assert_eq!(hp01(&w, id), 1.0);
    w.launch(0, -5.0, 1.5, 11.0, 4.3);
    let second = run(&mut w, 100);
    assert!(moves(&second, THROW).is_empty(), "nothing in his hand yet");
    assert!(hp01(&w, id) < 1.0);
    run(&mut w, 200);
    w.launch(0, -5.0, 1.5, 11.0, 4.3);
    assert_eq!(moves(&run(&mut w, 100), THROW).len(), 2, "after a while he has one again");
}

#[test]
fn a_throw_that_is_not_coming_his_way_is_left_alone() {
    let (events, health, plunger) = thrown_at(0, (-5.0, 1.5), (4.0, 9.0), None);
    assert!(moves(&events, THROW).is_empty() && plunger.is_none());
    assert_eq!(health, 1.0);
}

#[test]
fn a_boosted_terd_goes_through_the_plunger() {
    let (events, health, plunger) = thrown_at(0, (-5.0, 1.5), (11.0, 4.3), Some(LETS_GO));
    assert!(plunger.is_some(), "the tap came as he threw");
    assert_eq!(of(&events, BREAK).len(), 1, "and the plunger broke on it");
    assert!(of(&events, SPLAT).iter().all(|e| Some(e[7]) != plunger), "which did not count as its first hit");
    assert!(health < 1.0, "so the terd hit him");
}

#[test]
fn a_plunger_that_met_nothing_is_soon_gone() {
    let mut w = world();
    let id = king(&mut w, 5.0, THROW);
    run(&mut w, 20);
    w.launch(4, -5.0, 1.5, 11.0, 4.3);
    let mut seen = 0;
    for _ in 0..200 {
        let step = run(&mut w, 1);
        if moves(&step, THROW).iter().any(|e| e[4] == 1.0) {
            assert!(w.ability(), "the dung drops straight down, far from where he aims");
        }
        seen += u32::from(plunger(&w).is_some());
    }
    assert!(seen > 80 && seen < 110, "it was there for {seen} frames");
    assert_eq!(hp01(&w, id), 1.0);
}

#[test]
fn a_shot_from_close_by_catches_him_out() {
    let (events, health, plunger) = thrown_at(0, (2.2, 1.2), (12.0, 1.0), None);
    assert!(moves(&events, THROW).is_empty() && plunger.is_none());
    assert!(health < 1.0);
}

#[test]
fn dung_ploughs_through_the_plunger() {
    let (events, health, plunger) = thrown_at(4, (-5.0, 1.5), (11.0, 4.3), None);
    assert!(plunger.is_some());
    assert_eq!(of(&events, BREAK).len(), 1, "the plunger broke on it");
    assert!(of(&events, SPLAT).iter().all(|e| Some(e[7]) != plunger), "and that did not count as its first hit");
    assert!(health < 0.75, "the King was hit hard all the same: {health}");
}

#[test]
fn he_does_not_throw_with_his_arm_boxed_in() {
    let mut w = world();
    let id = king(&mut w, 5.0, THROW);
    w.add_block(STONE, BOX, 4.0, 0.9, 0.5, 1.8, 0.0);
    w.add_block(STONE, BOX, 4.4, 2.05, 1.6, 0.5, 0.0);
    run(&mut w, 30);
    w.launch(0, -5.0, 3.0, 11.0, 3.6);
    let events = run(&mut w, 110);
    assert!(moves(&events, THROW).iter().all(|e| e[4] != 2.0) && plunger(&w).is_none());
    assert_eq!(hp01(&w, id), 1.0, "his walls took it");
}

#[test]
fn hurt_enough_he_calls_a_guard_and_then_another() {
    let mut w = world();
    let id = king(&mut w, 3.0, SUMMON);
    run(&mut w, 20);
    let mut seen = Vec::new();
    for _ in 0..8 {
        if w.enemies_alive() == 0 || seen.len() == 2 {
            break;
        }
        let x = body(&w, id).map_or(3.0, |b| b[4]);
        shoot_at(&mut w, 4, x - 0.7, 0.8, 11.0);
        seen.extend(moves(&run(&mut w, 140), SUMMON));
        if seen.len() == 1 {
            assert!(hp01(&w, id) <= 0.7 && hp01(&w, id) > 0.0);
        }
    }
    assert_eq!(seen.len(), 2, "one at 70% and one at 40%");
    let guards = w.bodies().chunks_exact(16).filter(|b| b[1] == 2.0 && b[2] == 5.0).count();
    assert!(guards >= 1 && w.enemies_alive() >= 2, "{guards} guards, {} alive", w.enemies_alive());
}

#[test]
fn a_guard_comes_down_where_there_is_room() {
    let mut w = world();
    let id = king(&mut w, 3.0, SUMMON);
    w.add_block(STONE, BOX, 1.6, 0.75, 0.9, 1.5, 0.0);
    run(&mut w, 30);
    let mut called = Vec::new();
    for _ in 0..6 {
        if !called.is_empty() {
            break;
        }
        shoot_at(&mut w, 4, 3.0 - 0.7, 2.6, 2.0);
        called = moves(&run(&mut w, 120), SUMMON);
    }
    assert!(hp01(&w, id) <= 0.7, "health {}", hp01(&w, id));
    assert!(called[0][6] > 1.0, "to his right, since a wall stands on his left: {}", called[0][6]);
}

#[test]
fn a_king_who_drowns_calls_nobody() {
    let mut w = world();
    w.set_edge(2.0);
    king(&mut w, 5.0, SUMMON);
    let events = run(&mut w, 120);
    assert_eq!(of(&events, KILL).len(), 1);
    assert!(moves(&events, SUMMON).is_empty());
    assert_eq!(w.enemies_alive(), 0);
}

#[test]
fn his_shield_stops_all_damage_while_it_is_up() {
    let hit_after = |frames: u32| {
        let mut w = world();
        let id = king(&mut w, 3.0, SHIELD);
        run(&mut w, frames);
        shoot_at(&mut w, 4, 2.3, 0.8, 11.0);
        let events = run(&mut w, 20);
        (hp01(&w, id), moves(&events, SHIELD).iter().filter(|e| e[4] == 4.0).count())
    };
    let (up, sparks) = hit_after(30);
    assert_eq!(up, 1.0);
    assert!(sparks >= 1, "the hit shows on the shield");
    let (down, _) = hit_after(215);
    assert!(down < 1.0);
}

#[test]
fn what_is_thrown_at_his_shield_glances_off() {
    let mut w = world();
    king(&mut w, 3.0, SHIELD);
    run(&mut w, 30);
    let shot = w.launch(0, -1.0, 1.2, 10.0, 0.0);
    let mut nearest = f32::MAX;
    let mut events = Vec::new();
    for _ in 0..24 {
        events.extend(run(&mut w, 1));
        if let Some(b) = body(&w, shot) {
            nearest = nearest.min(((b[4] - 3.0).powi(2) + (b[5] - 1.03).powi(2)).sqrt());
        }
    }
    assert!(nearest > 1.45, "it never got inside the bubble: {nearest}");
    assert!(body(&w, shot).unwrap()[10] < -3.0, "and it came back");
    assert_eq!(of(&events, SPLAT).len(), 1, "that was its first hit");
}

#[test]
fn the_shield_tells_when_it_goes_up_and_down() {
    let mut w = world();
    let id = king(&mut w, 3.0, SHIELD);
    let events = run(&mut w, 370);
    let phases: Vec<f32> = moves(&events, SHIELD).iter().map(|e| e[4]).collect();
    assert_eq!(phases, [1.0, 3.0, 0.0, 2.0, 1.0], "up, up and flickering, down, down and gathering, up");
    assert_eq!(body(&w, id).unwrap()[13] as u32 & 16, 16, "and the body says the same");
}

#[test]
fn a_shielded_king_still_drowns() {
    let mut w = world();
    w.set_edge(2.0);
    king(&mut w, 5.0, SHIELD);
    run(&mut w, 120);
    assert_eq!(w.enemies_alive(), 0);
}

fn busy() -> World {
    let mut w = world();
    w.add_block(WOOD, BOX, 3.0, 0.4, 0.8, 0.8, 0.0);
    w.add_block(GLASS, BOX, 3.0, 1.2, 0.8, 0.8, 0.0);
    w.add_block(TNT, BOX, 4.2, 0.4, 0.8, 0.8, 0.0);
    w.add_enemy(0, 3.0, 2.05);
    king(&mut w, 5.6, THROW);
    w.add_jet((1.0, 2.0), (1.0, 5.0), (0.0, 30.0), 2.0, 0.5);
    w
}

#[test]
fn a_snapshot_goes_on_exactly_as_the_world_it_was_taken_from() {
    let mut straight = busy();
    run(&mut straight, 25);
    straight.launch(0, -2.0, 1.5, 11.0, 3.0);
    run(&mut straight, 160);

    let mut w = busy();
    run(&mut w, 25);
    w.launch(0, -2.0, 1.5, 11.0, 3.0);
    run(&mut w, 10);
    let saved = w.snapshot();
    run(&mut w, 150);
    assert_eq!(w.bodies(), straight.bodies(), "taking a snapshot changes nothing");
    assert_eq!(w.score(), straight.score());

    let mut again = saved.snapshot();
    run(&mut again, 150);
    assert_eq!(again.bodies(), straight.bodies(), "and it plays out the same way twice");
    assert_eq!((again.score(), again.enemies_alive(), again.frame()), (straight.score(), straight.enemies_alive(), straight.frame()));
}

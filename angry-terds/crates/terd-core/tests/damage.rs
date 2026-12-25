mod common;
use common::*;

/// Damage fraction dealt to a lone target by one horizontal shot, plus the events.
fn hit_block(mat: u32, size: (f32, f32), kind: u32, speed: f32) -> (f32, Vec<[f32; 8]>) {
    let mut w = world();
    let id = w.add_block(mat, BOX, 3.0, size.1 * 0.5, size.0, size.1, 0.0);
    run(&mut w, 30);
    shoot_at(&mut w, kind, 3.0 - size.0 * 0.5, size.1 * 0.55, speed);
    let events = run(&mut w, 12);
    (1.0 - hp01(&w, id), events)
}

#[test]
fn turd_damages_wood_pillar() {
    let (damage, events) = hit_block(WOOD, (0.2, 1.6), 0, 15.0);
    assert!((0.4..=1.0).contains(&damage), "damage {damage}");
    assert!(!of(&events, DAMAGE).is_empty() || !of(&events, BREAK).is_empty());
    assert!(!of(&events, IMPACT).is_empty());
}

#[test]
fn spit_shatters_glass_and_punches_through() {
    let mut w = world();
    let pane = w.add_block(GLASS, BOX, 3.0, 0.6, 0.2, 1.2, 0.0);
    run(&mut w, 30);
    let spit = shoot_at(&mut w, 1, 2.9, 0.7, 18.0);
    let events = run(&mut w, 6);
    assert_eq!(of(&events, BREAK).len(), 1);
    assert_eq!(of(&events, BREAK)[0][7] as u32, pane);
    let b = body(&w, spit).unwrap();
    assert!(b[10] > 8.0 && b[4] > 3.0, "vx {} x {}", b[10], b[4]);
}

#[test]
fn stone_shrugs_off_turd() {
    let (damage, _) = hit_block(STONE, (1.0, 1.0), 0, 17.0);
    assert!(damage < 0.4, "damage {damage}");
}

#[test]
fn direct_hit_kills_potty() {
    for speed in [8.0, 13.0, 17.0] {
        let mut w = world();
        w.add_enemy(0, 3.0, 0.45);
        run(&mut w, 30);
        shoot_at(&mut w, 0, 2.6, 0.5, speed);
        let events = run(&mut w, 30);
        assert_eq!(of(&events, KILL).len(), 1, "speed {speed} hp {}", hp01(&w, 1));
        assert_eq!(w.enemies_alive(), 0);
    }
}

fn drop_potty(height: f32) -> f32 {
    let mut w = world();
    let id = w.add_enemy(0, 3.0, 0.45 + height);
    run(&mut w, 120);
    1.0 - hp01(&w, id)
}

#[test]
fn small_drop_does_not_hurt_potty() {
    assert_eq!(drop_potty(0.3), 0.0);
}

#[test]
fn long_fall_hurts_potty() {
    let damage = drop_potty(4.0);
    assert!(damage >= 0.5, "damage {damage}");
}

#[test]
fn toilet_is_tough() {
    let mut w = world();
    let id = w.add_enemy(3, 3.0, 0.75);
    run(&mut w, 30);
    shoot_at(&mut w, 0, 2.35, 0.9, 17.0);
    run(&mut w, 30);
    let damage = 1.0 - hp01(&w, id);
    assert!(damage < 0.25 && damage > 0.02, "damage {damage}");
}

#[test]
fn wood_block_from_2m_crushes_potty() {
    let mut w = world();
    let potty = w.add_enemy(0, 3.0, 0.45);
    // Block bottom starts 2 m above the potty's top (0.9).
    w.add_block(WOOD, BOX, 3.0, 3.4, 1.0, 1.0, 0.0);
    run(&mut w, 90);
    let damage = 1.0 - hp01(&w, potty);
    assert!(damage >= 0.6, "damage {damage}");
}

#[test]
fn potty_sits_stably_on_a_plank() {
    let mut w = world();
    w.add_block(WOOD, BOX, 3.0, 0.2, 2.0, 0.4, 0.0);
    let potty = w.add_enemy(0, 3.0, 0.85);
    let events = run(&mut w, 300);
    let b = body(&w, potty).unwrap();
    assert!((b[4] - 3.0).abs() < 0.02 && (b[5] - 0.85).abs() < 0.02, "at {} {}", b[4], b[5]);
    assert!(of(&events, DAMAGE).is_empty());
    assert!(w.settled());
}

#[test]
fn score_accounting() {
    let mut w = world();
    w.add_enemy(0, 3.0, 0.45);
    run(&mut w, 30);
    assert_eq!(w.score(), 0);
    shoot_at(&mut w, 0, 2.6, 0.5, 15.0);
    let events = run(&mut w, 30);
    // 40 hp * 10 points plus the potty kill bonus.
    assert_eq!(w.score(), 400 + 3000);
    assert_eq!(of(&events, KILL)[0][3], 3000.0);
    let dealt: f32 = of(&events, DAMAGE).iter().map(|e| e[3]).sum();
    assert!((dealt - 40.0).abs() < 0.01, "dealt {dealt}");
}

#[test]
fn impacts_are_capped_and_sorted() {
    let mut w = world();
    for i in 0..30 {
        w.add_block(WOOD, BOX, -8.0 + i as f32 * 0.6, 3.0, 0.5, 0.5, 0.0);
    }
    let mut saw_any = false;
    for _ in 0..90 {
        w.step();
        let strengths: Vec<f32> =
            w.events().chunks_exact(8).filter(|e| e[0] == IMPACT).map(|e| e[3]).collect();
        saw_any |= !strengths.is_empty();
        assert!(strengths.len() <= 12);
        assert!(strengths.windows(2).all(|p| p[0] >= p[1]));
    }
    assert!(saw_any);
}

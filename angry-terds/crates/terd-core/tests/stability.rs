mod common;
use common::*;
use terd_core::world::World;

fn house(w: &mut World) {
    for story in 0..2 {
        let base = story as f32 * 1.4;
        w.add_block(WOOD, BOX, 3.0, base + 0.6, 0.2, 1.2, 0.0);
        w.add_block(WOOD, BOX, 5.0, base + 0.6, 0.2, 1.2, 0.0);
        w.add_block(WOOD, BOX, 4.0, base + 1.3, 2.4, 0.2, 0.0);
    }
    w.add_enemy(0, 4.0, 0.45);
}

fn assert_stable(w: &mut World) {
    let start: Vec<f32> = w.bodies().to_vec();
    assert!(start.is_empty(), "bodies buffer is filled by step");
    w.step();
    let first: Vec<f32> = w.bodies().to_vec();
    let events = run(w, 299);
    let last = w.bodies();
    assert!(!first.is_empty());
    assert_eq!(first.len(), last.len(), "nothing removed");
    for (a, b) in first.chunks_exact(16).zip(last.chunks_exact(16)) {
        let drift = ((a[4] - b[4]).powi(2) + (a[5] - b[5]).powi(2)).sqrt();
        assert!(drift < 0.02, "body {} drifted {drift}", a[0]);
        assert_eq!(b[9], 1.0, "body {} took damage", a[0]);
    }
    for kind in [BREAK, KILL, DAMAGE] {
        assert!(of(&events, kind).is_empty(), "event {kind} at rest");
    }
    assert!(w.settled());
    assert_eq!(w.score(), 0);
}

#[test]
fn house_is_stable_at_rest() {
    let mut w = world();
    house(&mut w);
    assert_stable(&mut w);
}

#[test]
fn pyramid_of_15_wood_blocks_stable() {
    let mut w = world();
    for row in 0..5 {
        for i in 0..(5 - row) {
            let x = 3.0 + row as f32 * 0.52 + i as f32 * 1.04;
            w.add_block(WOOD, BOX, x, 0.5 + row as f32, 1.0, 1.0, 0.0);
        }
    }
    assert_stable(&mut w);
}

#[test]
fn predict_matches_flight() {
    let mut w = world();
    let predicted = w.predict(-7.0, 1.6, 9.0, 11.0, 90, 3).to_vec();
    assert_eq!(predicted.len(), 60);
    let id = w.launch(0, -7.0, 1.6, 9.0, 11.0);
    for frame in 1..=90u32 {
        w.step();
        if frame % 3 == 0 {
            let b = body(&w, id).unwrap();
            let i = (frame / 3 - 1) as usize * 2;
            let err = ((b[4] - predicted[i]).powi(2) + (b[5] - predicted[i + 1]).powi(2)).sqrt();
            assert!(err < 1e-3, "frame {frame} error {err}");
        }
    }
}

fn scripted() -> (Vec<u32>, u32) {
    let mut w = world();
    house(&mut w);
    w.add_enemy(2, 6.0, 0.475);
    w.set_seed(7);
    let mut trace = Vec::new();
    for (shot, kind) in [0u32, 2, 5].into_iter().enumerate() {
        w.launch(kind, -7.0, 1.6, 13.0 + shot as f32 * 0.5, 6.0);
        for f in 0..200 {
            if f == 40 {
                w.ability();
            }
            w.step();
            trace.extend(w.bodies().iter().map(|v| v.to_bits()));
        }
    }
    (trace, w.score())
}

#[test]
fn deterministic_replay() {
    let (a, b) = (scripted(), scripted());
    assert!(!a.0.is_empty());
    assert!(a.1 > 0, "the script must actually hit something");
    assert_eq!(a, b);
}

#[test]
fn no_tunneling() {
    for kind in [0u32, 1, 7] {
        let mut w = world();
        w.add_static(3.0, 2.0, 0.2, 4.0, 0.0);
        let id = w.launch(kind, -2.0, 1.5, 20.0, 2.0);
        for _ in 0..90 {
            w.step();
            if let Some(b) = body(&w, id) {
                assert!(b[4] < 3.0, "kind {kind} got behind the wall at x {}", b[4]);
            }
        }
    }
}

#[test]
fn out_of_bounds_enemy_counts_as_kill() {
    let mut w = world();
    let id = w.add_enemy(1, 60.0, 2.0);
    assert_eq!(w.enemies_alive(), 1);
    let events = run(&mut w, 2);
    assert_eq!(of(&events, KILL).len(), 1);
    assert_eq!(w.enemies_alive(), 0);
    assert!(body(&w, id).is_none());
    assert_eq!(w.score(), 4000);
}

#[test]
fn spent_projectile_vanishes() {
    let mut w = world();
    let id = w.launch(0, -7.0, 1.0, 2.0, 0.0);
    assert_eq!(w.active_projectile(), id);
    let events = run(&mut w, 60);
    assert_eq!(of(&events, SPLAT).len(), 1);
    assert_eq!(w.active_projectile(), 0);
    let events = run(&mut w, 240);
    assert_eq!(of(&events, SPENT).len(), 1);
    assert!(body(&w, id).is_none());
    assert!(w.settled());
}

#[test]
fn perf_smoke_120_bodies() {
    let mut w = world();
    for i in 0..120 {
        w.add_block(WOOD, BOX, -5.0 + (i % 20) as f32 * 0.6, 0.3 + (i / 20) as f32 * 0.55, 0.5, 0.5, 0.0);
    }
    let t = std::time::Instant::now();
    run(&mut w, 300);
    println!("120 bodies: {:.3} ms/step", t.elapsed().as_secs_f64() * 1000.0 / 300.0);
}

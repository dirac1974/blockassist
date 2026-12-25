//! `core/rules/draw-vectors.json`, shared with the SDK.

use ride_core::*;
use serde_json::Value;
use sha2::{Digest, Sha256 as Hasher};

fn vectors() -> Value {
    serde_json::from_str(include_str!("../../../core/rules/draw-vectors.json")).unwrap()
}

fn cases(name: &str) -> Vec<Value> {
    let cases = vectors()[name].as_array().unwrap().clone();
    assert!(!cases.is_empty(), "{name}");
    cases
}

fn sha256(parts: &[&[u8]]) -> [u8; 32] {
    parts.iter().fold(Hasher::new(), |hasher, part| hasher.chain_update(part)).finalize().into()
}

fn hex(v: &Value) -> [u8; 32] {
    let text = v.as_str().unwrap();
    assert_eq!(text.len(), 64);
    std::array::from_fn(|i| u8::from_str_radix(&text[2 * i..2 * i + 2], 16).unwrap())
}

fn numbers(v: &Value) -> Vec<u32> {
    v.as_array().unwrap().iter().map(|n| n.as_u64().unwrap() as u32).collect()
}

fn number(v: &Value) -> u32 {
    v.as_u64().unwrap() as u32
}

#[test]
fn limits() {
    let expected = [
        ("firstDrawAfter", FIRST_DRAW_AFTER),
        ("redrawAfter", REDRAW_AFTER),
        ("invitesPerList", INVITES_PER_LIST as i64),
        ("minList", i64::from(MIN_LIST)),
        ("publicBeforeBooking", PUBLIC_BEFORE_BOOKING),
        ("betweenPostings", BETWEEN_POSTINGS),
    ];
    let limits = vectors()["limits"].as_object().unwrap().clone();
    assert_eq!(limits.len(), expected.len());
    for (name, value) in expected {
        assert_eq!(limits[name].as_i64(), Some(value), "{name}");
    }

    let rules: Value = serde_json::from_str(include_str!("../../../core/rules/ride-rules.json")).unwrap();
    let panel = |name: &str| rules["panel"][name].as_u64().unwrap() as usize;
    assert_eq!(panel("firstDrawAfter") as i64, FIRST_DRAW_AFTER);
    assert_eq!(panel("redrawAfter") as i64, REDRAW_AFTER);
    assert_eq!(panel("minList") as u32, MIN_LIST);
    assert_eq!(panel("invitesPerSeat") * SEATS, INVITES);
    assert_eq!(panel("maxOpenSeats"), MAX_OPEN_SEATS);
    assert_eq!(panel("maxSeatsPer30Days"), MAX_SEATS_PER_30_DAYS);
}

#[test]
fn beacon_numbers() {
    for case in cases("rounds") {
        assert_eq!(beacon_at(case["time"].as_i64().unwrap()), case["round"].as_u64().unwrap(), "{case}");
    }
    let panel = &vectors()["panel"];
    for name in ["first", "redraw", "last"] {
        let beacon = &panel[name];
        assert_eq!(beacon_at(beacon["time"].as_i64().unwrap()).to_string(), beacon["round"].as_str().unwrap());
    }
}

#[test]
fn slow_changes() {
    for case in cases("slowChanges") {
        let [before, after, kept] = ["before", "after", "kept"].map(|name| number(&case[name]));
        assert_eq!(is_slow_change(before, after, kept), case["ok"].as_bool().unwrap(), "{case}");
    }
}

#[test]
fn unfair_numbers_are_skipped() {
    for case in cases("accept") {
        let x = case["x"].as_str().unwrap().parse().unwrap();
        assert_eq!(accept(x, number(&case["n"])), case["ok"].as_bool().unwrap(), "{case}");
    }
}

#[test]
fn draws() {
    for case in cases("draws") {
        let round = number(&case["panelRound"]) as u8;
        let disputed_at = case["disputedAt"].as_i64().unwrap();
        let draw = Draw::new(sha256, &hex(&case["beaconRandomness"]), &hex(&case["ride"]), disputed_at, round);
        assert_eq!(draw.seed, hex(&case["seed"]));
        let (riders, drivers) = (number(&case["riders"]), number(&case["drivers"]));
        let (barred_riders, barred_drivers) = (numbers(&case["barredRiders"]), numbers(&case["barredDrivers"]));
        let picks = |picks: Picks<INVITES_PER_LIST>| picks.into_iter().flatten().collect::<Vec<_>>();
        assert_eq!(picks(draw.riders(riders, |i| barred_riders.contains(&i))), numbers(&case["riderPicks"]));
        assert_eq!(picks(draw.drivers(drivers, |i| barred_drivers.contains(&i))), numbers(&case["driverPicks"]));
        assert_eq!(draw.fifth_is_rider(riders, drivers), case["fifthSide"] == "rider");
    }
}

/// Real hashes never give such a number, so this one does, on the first try only.
#[test]
fn a_draw_skips_unfair_numbers() {
    fn made_up(parts: &[&[u8]]) -> [u8; 32] {
        match parts {
            [_, _, _, [0, 0, 0, 0]] => [255; 32],
            [_, _, _, k] => [k[0]; 32],
            _ => [0; 32],
        }
    }
    let draw = Draw::new(made_up, &[1; 32], &[2; 32], 0, 0);
    let expected = [1u8, 2, 3, 4, 5].map(|k| Some((u64::from_le_bytes([k; 8]) % 20) as u32));
    let fair = |k: u8| accept(u64::from_le_bytes([k; 8]), 20);
    assert!(!fair(255) && (1..=5).all(fair));
    assert_eq!(draw.riders(20, |_| false), expected);
}

#[test]
fn an_empty_list_draws_nobody() {
    let draw = Draw::new(sha256, &[1; 32], &[2; 32], 0, 0);
    assert_eq!(draw.riders(0, |_| false), [None; INVITES_PER_LIST]);
    assert!(!draw.fifth_is_rider(0, 0));
}

#[test]
fn seats() {
    for case in cases("seats") {
        let claimed = numbers(&case["claimed"]);
        let claimed = std::array::from_fn(|i| claimed.contains(&(i as u32)));
        let seats = seat(&claimed, case["fifthSide"] == "rider");
        let taken: Vec<u32> = seats.iter().flatten().map(|i| *i as u32).collect();
        assert_eq!(taken, numbers(&case["seats"]), "{case}");
        assert!(seats[taken.len()..].iter().all(Option::is_none), "empty seats come last");
    }
}

/// Every way ten people can answer: nobody without a claim sits, nobody sits twice, no claim is
/// wasted while a seat is empty, and each side has two seats if two of it came.
#[test]
fn seats_are_fair_for_every_answer() {
    for answers in 0u32..1 << INVITES {
        let claimed: [bool; INVITES] = std::array::from_fn(|i| answers >> i & 1 == 1);
        for fifth_is_rider in [true, false] {
            let taken: Vec<usize> = seat(&claimed, fifth_is_rider).into_iter().flatten().collect();
            let distinct: std::collections::BTreeSet<_> = taken.iter().collect();
            assert_eq!(distinct.len(), taken.len());
            assert!(taken.iter().all(|i| claimed[*i]));
            assert_eq!(taken.len(), claimed.iter().filter(|c| **c).count().min(SEATS));
            let riders = |of: &mut dyn Iterator<Item = usize>| of.filter(|i| *i < INVITES_PER_LIST).count();
            let willing_riders = riders(&mut (0..INVITES).filter(|i| claimed[*i]));
            let willing_drivers = claimed.iter().filter(|c| **c).count() - willing_riders;
            let seated_riders = riders(&mut taken.iter().copied());
            assert!(seated_riders >= willing_riders.min(2));
            assert!(taken.len() - seated_riders >= willing_drivers.min(2));
        }
    }
}

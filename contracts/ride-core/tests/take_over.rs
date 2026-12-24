//! How fast dishonest signers can take over honest lists, and how many disputes they then decide. The
//! source of the table in `docs/architecture/jury.md` §1; change them together.
//!
//! Assumed, not measured: honest people claim a seat in 60% of cases and vote in 90%. Accomplices
//! always do both.

use ride_core::*;
use sha2::{Digest, Sha256 as Hasher};
use std::collections::BTreeSet;

const DISPUTES: u32 = 4_000;
/// Per posting: share of each list, disputes decided with 20 + 20 people, and with 100 + 100. All in %.
const TABLE: [(u32, u32, u32); 8] =
    [(10, 2, 3), (20, 15, 16), (30, 36, 35), (40, 56, 56), (50, 75, 73), (60, 87, 86), (70, 95, 94), (80, 99, 98)];

fn sha256(parts: &[&[u8]]) -> [u8; 32] {
    parts.iter().fold(Hasher::new(), |hasher, part| hasher.chain_update(part)).finalize().into()
}

/// Size of a list and accomplices in it after each posting, if every one brings the largest share the
/// program allows. Tries every number of people who join and leave.
fn fastest(size: u32, postings: usize) -> Vec<(u32, u32)> {
    let mut reachable = BTreeSet::from([(size, 0)]);
    let share = |&(size, crew): &(u32, u32)| (crew * 1_000_000 / size, size);
    (0..postings)
        .map(|_| {
            let mut next = BTreeSet::new();
            for &(size, crew) in &reachable {
                for join in 0..=size {
                    if !is_slow_change(size, size + join, size) {
                        break;
                    }
                    for leave in 0..=size - crew {
                        let after = size + join - leave;
                        if !is_slow_change(size, after, size - leave) {
                            break;
                        }
                        if after >= MIN_LIST {
                            next.insert((after, crew + join));
                        }
                    }
                }
            }
            reachable = next;
            *reachable.iter().max_by_key(|state| share(state)).unwrap()
        })
        .collect()
}

/// The first `crew` people of each list are accomplices. A draw picks positions evenly, so it does
/// not matter which ones they are.
fn crew_decides(size: u32, crew: u32, dispute: u32) -> bool {
    let id = sha256(&[&size.to_le_bytes(), &crew.to_le_bytes(), &dispute.to_le_bytes()]);
    let mut barred = [Vec::new(), Vec::new()];
    for round in 0..2 {
        let draw = Draw::new(sha256, &id, &id, 0, round);
        let riders = draw.riders(size, |i| barred[0].contains(&i));
        let drivers = draw.drivers(size, |i| barred[1].contains(&i));
        let invited: Vec<u32> = riders.iter().chain(&drivers).map(|i| i.unwrap()).collect();
        let chance = |what: u8, place: usize| sha256(&[&id, &[round, what, place as u8]])[0];
        let claimed = std::array::from_fn(|i| invited[i] < crew || chance(0, i) < 154); // 60%
        let seated = seat(&claimed, draw.fifth_is_rider(size, size));
        let (ours, others): (Vec<usize>, Vec<usize>) = seated.iter().flatten().partition(|i| invited[**i] < crew);
        let honest = others.iter().filter(|i| chance(1, **i) < 230).count(); // 90%
        if ours.len() + honest >= 3 {
            return ours.len() > honest;
        }
        barred[0].extend_from_slice(&invited[..5]);
        barred[1].extend_from_slice(&invited[5..]);
    }
    false
}

#[test]
fn a_take_over_goes_as_the_documentation_says() {
    for (size, decides) in [(20, TABLE.map(|row| row.1)), (100, TABLE.map(|row| row.2))] {
        // 100 people: the best path is the one found for the first four postings.
        let path = if size == 20 { fastest(size, 8) } else { fastest(size, 4) };
        for (i, (after, crew)) in path.iter().enumerate() {
            assert_eq!(crew * 100, after * TABLE[i].0, "posting {} from {size}", i + 1);
        }
        for (i, (share, ..)) in TABLE.iter().enumerate() {
            let won = (0..DISPUTES).filter(|n| crew_decides(size, size * share / 100, *n)).count() as f64;
            let percent = 100.0 * won / f64::from(DISPUTES);
            assert!((percent - f64::from(decides[i])).abs() < 3.0, "{size}: {share}% of the lists decide {percent}%");
        }
    }
}

#[test]
fn rounding_makes_some_lists_slower_and_honest_growth_takes_months() {
    assert_eq!(fastest(29, 6), [(29, 2), (30, 5), (30, 8), (30, 11), (30, 14), (30, 17)]);
    let mut size = 20;
    let weeks = std::iter::from_fn(|| {
        size += (0..=size).rfind(|join| is_slow_change(size, size + join, size)).unwrap();
        Some(size)
    });
    assert_eq!(weeks.take_while(|size| *size < 100).count() + 1, 19);
}

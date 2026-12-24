//! How fast dishonest signers can take over honest lists, and how many disputes they then decide,
//! without and with staged disputes that keep honest reviewers busy. The source of the tables in
//! `docs/architecture/jury.md` §1; change them together.
//!
//! Assumed, not measured: honest people claim a seat in 60% of cases and vote in 90%. Accomplices
//! always do both. Staged disputes are the worst case: they are drawn just before the real one, and
//! again before its redraw, and accomplices claim no seat in them.

use ride_core::*;
use sha2::{Digest, Sha256 as Hasher};
use std::collections::BTreeSet;

const DISPUTES: u32 = 4_000;
/// Per posting: share of each list, disputes decided with 20 + 20 people, and with 100 + 100. All in %.
const TABLE: [(u32, u32, u32); 8] =
    [(10, 2, 3), (20, 15, 16), (30, 36, 35), (40, 56, 56), (50, 75, 73), (60, 87, 86), (70, 95, 94), (80, 99, 98)];

/// Size of each list, accomplices in it in %, and for each number of staged disputes the real ones
/// that the accomplices decide and those that end without a verdict, in %. They hold votes back.
type Staged = (u32, u32, [(usize, u32, u32); 5]);
const STAGED: [Staged; 6] = [
    (20, 0, [(0, 0, 0), (16, 0, 0), (24, 0, 1), (40, 0, 34), (60, 0, 98)]),
    (20, 10, [(0, 3, 0), (16, 3, 0), (24, 4, 1), (40, 16, 19), (60, 21, 74)]),
    (20, 20, [(0, 17, 0), (16, 18, 0), (24, 22, 0), (40, 55, 6), (60, 70, 27)]),
    (20, 30, [(0, 40, 0), (16, 41, 0), (24, 48, 0), (40, 80, 1), (60, 95, 5)]),
    (100, 20, [(0, 18, 0), (60, 18, 0), (120, 23, 0), (200, 51, 7), (300, 67, 29)]),
    (100, 30, [(0, 39, 0), (60, 39, 0), (120, 47, 0), (200, 76, 2), (300, 91, 8)]),
];

/// The same with accomplices in 20% of the lists, for other limits than MAX_OPEN_SEATS: size, limit,
/// staged disputes, decided, no verdict. Two was the limit before. For the comparison in
/// `docs/architecture/staged-disputes.md`.
const OTHER_LIMITS: [(u32, usize, usize, u32, u32); 8] = [
    (20, 2, 8, 35, 1),
    (20, 2, 16, 68, 12),
    (20, 2, 24, 71, 26),
    (20, 2, 40, 59, 40),
    (20, 4, 16, 26, 0),
    (20, 4, 40, 71, 23),
    (100, 2, 60, 49, 6),
    (100, 2, 120, 67, 28),
];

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
struct Attack {
    size: u32,
    crew: u32,
    /// Accomplices who are losing the first round open no vote if that forces a redraw.
    hold_back: bool,
    staged: usize,
    /// How many seats one person may claim at once.
    limit: usize,
    /// The ten people of many staged disputes, to choose from.
    panels: Vec<[u32; INVITES]>,
}

#[derive(PartialEq)]
enum End {
    Won,
    Lost,
    NoVerdict,
}

fn invite(size: u32, id: &[u8; 32], round: u8, barred: &[Vec<u32>; 2]) -> ([u32; INVITES], bool) {
    let draw = Draw::new(sha256, id, id, 0, round);
    let riders = draw.riders(size, |i| barred[0].contains(&i));
    let drivers = draw.drivers(size, |i| barred[1].contains(&i));
    let mut invited = riders.into_iter().chain(drivers).map(Option::unwrap);
    (std::array::from_fn(|_| invited.next().unwrap()), draw.fifth_is_rider(size, size))
}

impl Attack {
    fn new(size: u32, crew: u32, staged: usize, hold_back: bool) -> Self {
        let one = |n: u32| invite(size, &sha256(&[b"staged", &size.to_le_bytes(), &n.to_le_bytes()]), 0, &Default::default()).0;
        let panels = (0..if staged > 0 { 5_000 } else { 0 }).map(one).collect();
        Attack { size, crew, hold_back, staged, limit: MAX_OPEN_SEATS, panels }
    }

    /// How many seats everybody has claimed in staged disputes: riders, then drivers.
    fn busy(&self, id: &[u8; 32], round: u8) -> Vec<usize> {
        let mut open = vec![0; 2 * self.size as usize];
        for n in 0..self.staged {
            let dice = sha256(&[b"busy", id, &[round], &n.to_le_bytes()]);
            let panel = u32::from_le_bytes([dice[28], dice[29], dice[30], dice[31]]) as usize % self.panels.len();
            for (place, &i) in self.panels[panel].iter().enumerate() {
                let seats = &mut open[place / INVITES_PER_LIST * self.size as usize + i as usize];
                if i >= self.crew && *seats < self.limit && dice[place] < 154 {
                    *seats += 1;
                }
            }
        }
        open
    }

    fn on(&self, dispute: u32) -> End {
        let id = sha256(&[&self.size.to_le_bytes(), &self.crew.to_le_bytes(), &dispute.to_le_bytes()]);
        let mut barred = [Vec::new(), Vec::new()];
        for round in 0..2 {
            let (invited, fifth_is_rider) = invite(self.size, &id, round, &barred);
            let open = self.busy(&id, round);
            let free = |i: usize| open[i / INVITES_PER_LIST * self.size as usize + invited[i] as usize] < self.limit;
            let chance = |what: u8, place: usize| sha256(&[&id, &[round, what, place as u8]])[0];
            let claimed = std::array::from_fn(|i| invited[i] < self.crew || (free(i) && chance(0, i) < 154)); // 60%
            let seated = seat(&claimed, fifth_is_rider);
            let (ours, others): (Vec<usize>, Vec<usize>) = seated.iter().flatten().partition(|i| invited[**i] < self.crew);
            let honest = others.iter().filter(|i| chance(1, **i) < 230).count(); // 90%
            let held_back = self.hold_back && round == 0 && ours.len() <= honest && honest < QUORUM;
            if ours.len() + honest >= QUORUM && !held_back {
                return if ours.len() > honest { End::Won } else { End::Lost };
            }
            barred[0].extend_from_slice(&invited[..INVITES_PER_LIST]);
            barred[1].extend_from_slice(&invited[INVITES_PER_LIST..]);
        }
        End::NoVerdict
    }

    /// Won, and without a verdict, in %.
    fn result(&self) -> (f64, f64) {
        let ends: Vec<End> = (0..DISPUTES).map(|n| self.on(n)).collect();
        let share = |end: End| 100.0 * ends.iter().filter(|e| **e == end).count() as f64 / f64::from(DISPUTES);
        (share(End::Won), share(End::NoVerdict))
    }
}

fn close(is: f64, said: u32) -> bool {
    (is - f64::from(said)).abs() < 3.0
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
            let (won, _) = Attack::new(size, size * share / 100, 0, false).result();
            assert!(close(won, decides[i]), "{size}: {share}% of the lists decide {won}%");
        }
    }
}

#[test]
fn staged_disputes_help_as_much_as_the_documentation_says() {
    for (size, share, row) in STAGED {
        for (staged, decides, none) in row {
            let (won, open) = Attack::new(size, size * share / 100, staged, true).result();
            let said = format!("{size}, {share}%, {staged} staged: {won}% won, {open}% without a verdict");
            println!("{said}");
            assert!(close(won, decides) && close(open, none), "{said}");
        }
    }
}

#[test]
fn other_limits_on_claims_do_what_the_study_says() {
    for (size, limit, staged, decides, none) in OTHER_LIMITS {
        let (won, open) = Attack { limit, ..Attack::new(size, size / 5, staged, true) }.result();
        assert!(close(won, decides) && close(open, none), "{size}, {limit} claims, {staged}: {won}%, {open}%");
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

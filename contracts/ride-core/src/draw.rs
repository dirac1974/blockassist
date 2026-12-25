//! The random draw of a panel. Nobody chooses here: the ride, the lists and a public beacon decide.
//!
//! An operator who fills the lists still decides. The draw only stops them from picking who sits
//! on one given ride.
//!
//! SHA-256 is passed in, so that this crate stays free of dependencies. All integers are hashed
//! little-endian. `core/rules/draw-vectors.json` holds worked cases for this file and the SDK.

use crate::panel::SEATS;

/// SHA-256 over the parts joined together.
pub type Sha256 = fn(&[&[u8]]) -> [u8; 32];

/// The drand `evmnet` network: its first beacon, and the seconds between two beacons.
pub const DRAND_GENESIS: i64 = 1_727_521_075;
pub const DRAND_PERIOD: i64 = 3;

/// Offers are open for 24 hours and votes until the panel's last deadline, by Solana's clock. That
/// clock can run behind real time, by which the beacons are published. Nobody may see a beacon while
/// offers or votes are still open, so each draw waits this much longer.
const CLOCK_MARGIN: i64 = 60 * 60;
/// The first panel is drawn from the first beacon this long after the dispute was opened.
pub const FIRST_DRAW_AFTER: i64 = crate::clocks::AGREE_WINDOW + CLOCK_MARGIN;
/// The second one from the first beacon this long after the first panel's last deadline.
pub const REDRAW_AFTER: i64 = CLOCK_MARGIN;

/// Invited per list, two for every seat.
pub const INVITES_PER_LIST: usize = 5;
pub const INVITES: usize = 2 * INVITES_PER_LIST;
/// The smallest list a panel may be drawn from.
pub const MIN_LIST: u32 = 20;
/// The lists must have been public this long when the ride was booked.
pub const PUBLIC_BEFORE_BOOKING: i64 = 72 * 60 * 60;
/// New lists may take effect only this long after the ones before did.
pub const BETWEEN_POSTINGS: i64 = 7 * 24 * 60 * 60;
/// At most one in this many may join a list per posting, and as many may leave it.
const ONE_IN: u32 = 10;

/// `ride-rules.json` `panel.maxOpenSeats` and `panel.maxSeatsPer30Days`. Twice as many, because a
/// dispute may be drawn twice: whoever was fully busy at the first draw can claim again at the second.
pub const MAX_OPEN_SEATS: usize = 6;
pub const MAX_SEATS_PER_30_DAYS: usize = 12;

const MAX_TRIES: u32 = 256;

/// The number of the first beacon published at or after `time`.
pub fn beacon_at(time: i64) -> u64 {
    let elapsed = time.saturating_sub(DRAND_GENESIS).max(0) as u64;
    elapsed.div_ceil(DRAND_PERIOD as u64) + 1
}

/// True if `x % n` is fair: the last, incomplete run of `n` numbers below 2^64 is left out.
pub fn accept(x: u64, n: u32) -> bool {
    let n = u64::from(n);
    let left_over = (u64::MAX % n + 1) % n;
    x <= u64::MAX - left_over
}

/// Whether one list changed slowly enough. `kept`: how many keys are in the list before and after.
/// Rounded down, so never above a tenth; `MIN_LIST` still allows two.
pub fn is_slow_change(before: u32, after: u32, kept: u32) -> bool {
    let most = before / ONE_IN;
    after.saturating_sub(kept) <= most && before.saturating_sub(kept) <= most
}

#[derive(Clone, Copy)]
pub struct Draw {
    pub seed: [u8; 32],
    sha256: Sha256,
}

/// Positions in a list, in the order drawn. `None` only if too few people could be drawn.
pub type Picks<const WANT: usize> = [Option<u32>; WANT];

impl Draw {
    /// `randomness` is the SHA-256 of the beacon's signature.
    pub fn new(sha256: Sha256, randomness: &[u8; 32], ride: &[u8; 32], disputed_at: i64, round: u8) -> Self {
        let seed = sha256(&[b"blockassist:draw:1", randomness, ride, &disputed_at.to_le_bytes(), &[round]]);
        Draw { seed, sha256 }
    }

    pub fn riders(&self, count: u32, barred: impl FnMut(u32) -> bool) -> Picks<INVITES_PER_LIST> {
        self.pick(0, count, barred)
    }

    pub fn drivers(&self, count: u32, barred: impl FnMut(u32) -> bool) -> Picks<INVITES_PER_LIST> {
        self.pick(1, count, barred)
    }

    /// Whether the fifth seat goes to a rider first. The chance follows the size of the lists.
    pub fn fifth_is_rider(&self, riders: u32, drivers: u32) -> bool {
        let [index] = self.pick::<1>(2, riders.saturating_add(drivers), |_| false);
        index.is_some_and(|i| i < riders)
    }

    fn pick<const WANT: usize>(&self, stream: u8, count: u32, mut barred: impl FnMut(u32) -> bool) -> Picks<WANT> {
        let mut picked = [None; WANT];
        let mut found = 0;
        for k in 0..MAX_TRIES {
            if found == WANT || count == 0 {
                break;
            }
            let hash = (self.sha256)(&[b"blockassist:pick:1", &self.seed, &[stream], &k.to_le_bytes()]);
            let [a, b, c, d, e, f, g, h, ..] = hash;
            let x = u64::from_le_bytes([a, b, c, d, e, f, g, h]);
            let index = (x % u64::from(count)) as u32;
            if accept(x, count) && !picked.contains(&Some(index)) && !barred(index) {
                picked[found] = Some(index);
                found += 1;
            }
        }
        picked
    }
}

/// Who gets the seats. Invites are numbered 0..5 for riders and 5..10 for drivers, in the order
/// drawn; how fast somebody answered does not count. Two riders and two drivers first, then whoever
/// is left, starting with the side drawn for the fifth seat.
pub fn seat(claimed: &[bool; INVITES], fifth_is_rider: bool) -> [Option<usize>; SEATS] {
    let (riders, drivers) = (0..INVITES_PER_LIST, INVITES_PER_LIST..INVITES);
    let here = |i: &usize| claimed[*i];
    let first_two = |side: core::ops::Range<usize>| side.filter(here).take(2);
    let the_rest = |side: core::ops::Range<usize>| side.filter(here).skip(2);
    let (first, second) = if fifth_is_rider { (riders.clone(), drivers.clone()) } else { (drivers.clone(), riders.clone()) };

    let mut order = first_two(riders).chain(first_two(drivers)).chain(the_rest(first)).chain(the_rest(second));
    core::array::from_fn(|_| order.next())
}

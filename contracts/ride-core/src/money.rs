pub const BPS: u16 = 10_000;
pub const MIN_FARE_CENTS: u64 = 700;
pub const MAX_FARE_CENTS: u64 = 25_000;

/// How a fare is divided, in cents. `rider + driver` always equals the fare.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Split {
    pub rider: u64,
    pub driver: u64,
}

impl Split {
    /// A refund given as an amount, as in an offer. `None` if it is more than the fare.
    pub fn by_amount(fare: u64, refund: u64) -> Option<Split> {
        Some(Split { rider: refund, driver: fare.checked_sub(refund)? })
    }

    /// A refund given as a share: `min(fare, ceil(fare * refund_bps / 10000))`.
    /// `None` if it is more than 100%.
    pub fn by_share(fare: u64, refund_bps: u16) -> Option<Split> {
        if refund_bps > BPS {
            return None;
        }
        // At most `fare`, because refund_bps <= 10000; u64 * 10^4 cannot overflow u128.
        let refund = (u128::from(fare) * u128::from(refund_bps)).div_ceil(u128::from(BPS));
        Split::by_amount(fare, refund as u64)
    }

    /// When the neighbors cannot decide: the highest refund the driver ever signed as an offer,
    /// else nothing; everything if the trip never started.
    pub fn fallback(fare: u64, started: bool, highest_driver_offer: Option<u64>) -> Split {
        let refund = if started { highest_driver_offer.unwrap_or(0).min(fare) } else { fare };
        Split { rider: refund, driver: fare - refund }
    }
}

pub fn valid_fare(cents: u64) -> bool {
    (MIN_FARE_CENTS..=MAX_FARE_CENTS).contains(&cents)
}

pub const SEATS: usize = 5;
pub const QUORUM: usize = 3;
pub const MAX_REDRAWS: u8 = 1;
/// The refund choices on the ballot, besides "I can't tell".
pub const CHOICES_BPS: [u16; 5] = [0, 2_500, 5_000, 7_500, 10_000];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PanelResult {
    /// The median refund.
    Verdict(u16),
    /// Below quorum, and another panel may still be drawn.
    Redraw,
    /// Below quorum with no redraw left: the fallback applies.
    Fails,
}

/// Median of the votes that name a refund. `None` entries ("I can't tell", or a vote never
/// opened) are dropped first and do not count toward the quorum. An even count takes the mean of
/// the two middle values. Returns `None` below the quorum, or if there are more votes than seats.
pub fn median(votes: &[Option<u16>]) -> Option<u16> {
    if votes.len() > SEATS {
        return None;
    }
    let mut sorted = [0u16; SEATS];
    let mut n = 0;
    for vote in votes.iter().flatten() {
        sorted[n] = *vote;
        n += 1;
    }
    if n < QUORUM {
        return None;
    }
    let sorted = &mut sorted[..n];
    sorted.sort_unstable();
    let high = sorted[n / 2];
    if n % 2 == 1 {
        return Some(high);
    }
    let low = sorted[n / 2 - 1];
    Some(low + (high - low) / 2)
}

pub fn panel_result(votes: &[Option<u16>], redraws: u8) -> PanelResult {
    match median(votes) {
        Some(bps) => PanelResult::Verdict(bps),
        None if redraws < MAX_REDRAWS => PanelResult::Redraw,
        None => PanelResult::Fails,
    }
}

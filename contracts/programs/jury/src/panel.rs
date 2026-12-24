// One panel: drawn, seated, voted on. A dispute has at most two, one per round.

use crate::{
    pools::{key_at, Pool},
    JuryConfig, JuryError, CONFIG_SEED, FINALIZE_RESERVE_SECS, NO_COMMITMENT, PANEL_SEED, VOTE_NOT_OPENED,
};
use anchor_lang::{prelude::*, solana_program::hash::hashv};
use ride_core::{
    beacon_at, clocks, median, seat, Draw, CHOICES_BPS, FIRST_DRAW_AFTER, INVITES, MAX_REDRAWS, QUORUM, REDRAW_AFTER, SEATS,
};
use rides::{Ride, RideState};

#[account]
#[derive(InitSpace)]
pub struct Panel {
    pub ride: Pubkey,
    // The dispute this panel belongs to; a ride address can be used again after close_ride.
    pub disputed_at: i64,
    // 0, or 1 for the redraw.
    pub round: u8,
    pub payer: Pubkey,
    // What the draw was made from. With the pool's lists, anyone can repeat it.
    pub pool: u64,
    pub beacon: u64,
    // The only beacon a redraw can use; 0 in the last round.
    pub redraw_beacon: u64,
    // Five riders, then five drivers, in the order drawn. All-zero if too few could be drawn.
    pub invited: [Pubkey; INVITES],
    pub claimed: [bool; INVITES],
    pub fifth_is_rider: bool,
    // All-zero until seat_panel, and in a seat nobody claimed. Empty seats come last.
    pub reviewers: [Pubkey; SEATS],
    // Sealed votes by seat; all zero until cast.
    pub commitments: [[u8; 32]; SEATS],
    // Opened votes by seat: 0..=4 a refund choice, 5 cannot tell, 255 not opened.
    pub votes: [u8; SEATS],
    pub claim_deadline: i64,
    pub commit_deadline: i64,
    pub opening_deadline: i64,
    pub bump: u8,
}

// No signer has a say here: every input but the payer follows from the ride, the lists and drand.
#[event_cpi]
#[derive(Accounts)]
#[instruction(round: u8)]
pub struct DrawPanel<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, JuryConfig>>,
    // Account<Ride> enforces that the rides program owns it.
    #[account(constraint = ride.state == RideState::Panel @ JuryError::RideNotWaiting)]
    pub ride: Box<Account<'info, Ride>>,
    // Account<Pool> is enough: this program creates one account per epoch.
    pub pool: Box<Account<'info, Pool>>,
    // The pool after it, to show that it came too late for this ride. Left out if there is none.
    pub next_pool: Option<Box<Account<'info, Pool>>>,
    // The panel of the round before. Needed for a redraw only.
    pub previous: Option<Box<Account<'info, Panel>>>,
    #[account(
        init,
        payer = payer,
        space = 8 + Panel::INIT_SPACE,
        seeds = [PANEL_SEED, ride.key().as_ref(), &ride.disputed_at.to_le_bytes(), &[round]],
        bump
    )]
    pub panel: Box<Account<'info, Panel>>,
    pub system_program: Program<'info, System>,
}

pub(crate) fn draw_panel(ctx: &mut Context<DrawPanel>, round: u8, signature: [u8; 64]) -> Result<PanelDrawn> {
    let accounts = &mut ctx.accounts;
    let (config, ride, pool) = (&accounts.config, &accounts.ride, &accounts.pool);
    let now = Clock::get()?.unix_timestamp;

    require!(round <= MAX_REDRAWS, JuryError::NoRedrawLeft);
    let (beacon, invited_before) = if round == 0 {
        (beacon_at(ride.disputed_at.saturating_add(FIRST_DRAW_AFTER)), [Pubkey::default(); INVITES])
    } else {
        let previous = accounts.previous.as_ref().ok_or(JuryError::WrongPreviousPanel)?;
        require!(previous.is_for(ride.key(), ride) && previous.round + 1 == round, JuryError::WrongPreviousPanel);
        require!(previous.voting_is_over(now), JuryError::StillVoting);
        require!(previous.verdict().is_none(), JuryError::HasVerdict);
        (previous.redraw_beacon, previous.invited)
    };

    let next_pool = accounts.next_pool.as_ref().map(|next| &***next);
    require!(pool.serves(ride.booked_at, next_pool, config.pools_posted), JuryError::WrongPool);

    let claim_deadline = now.saturating_add(clocks::PANEL_SEATING);
    let commit_deadline = claim_deadline.saturating_add(clocks::PANEL_VOTING);
    let opening_deadline = commit_deadline.saturating_add(clocks::PANEL_OPENING);
    let ride_deadline = ride.disputed_at.saturating_add(clocks::DISPUTE_DEADLINE);
    require!(opening_deadline.saturating_add(FINALIZE_RESERVE_SECS) <= ride_deadline, JuryError::TooLate);

    drand::verify(beacon, &signature).map_err(|_| JuryError::WrongBeacon)?;
    let sha256 = |parts: &[&[u8]]| hashv(parts).to_bytes();
    let draw = Draw::new(sha256, &drand::randomness(&signature), &ride.key().to_bytes(), ride.disputed_at, round);

    let parties = [ride.rider, ride.driver, ride.payer, config.admin, config.operator];
    let pool_info = pool.to_account_info();
    let data = pool_info.try_borrow_data()?;
    let barred = |key: &Pubkey| parties.contains(key) || invited_before.contains(key);
    let rider = |i: u32| key_at(&data, i);
    let driver = |i: u32| key_at(&data, pool.riders + i);
    let riders = draw.riders(pool.riders, |i| barred(&rider(i))).map(|i| i.map(rider));
    // Somebody in both lists is drawn once.
    let drivers = draw
        .drivers(pool.drivers, |i| barred(&driver(i)) || riders.contains(&Some(driver(i))))
        .map(|i| i.map(driver));

    let panel = &mut accounts.panel;
    panel.ride = ride.key();
    panel.disputed_at = ride.disputed_at;
    panel.round = round;
    panel.payer = accounts.payer.key();
    panel.pool = pool.epoch;
    panel.beacon = beacon;
    panel.redraw_beacon =
        if round < MAX_REDRAWS { beacon_at(opening_deadline.saturating_add(REDRAW_AFTER)) } else { 0 };
    for (place, key) in panel.invited.iter_mut().zip(riders.iter().chain(&drivers)) {
        *place = key.unwrap_or_default();
    }
    panel.fifth_is_rider = draw.fifth_is_rider(pool.riders, pool.drivers);
    panel.votes = [VOTE_NOT_OPENED; SEATS];
    panel.claim_deadline = claim_deadline;
    panel.commit_deadline = commit_deadline;
    panel.opening_deadline = opening_deadline;
    panel.bump = ctx.bumps.panel;
    Ok(PanelDrawn {
        ride: panel.ride,
        disputed_at: panel.disputed_at,
        round,
        pool: panel.pool,
        beacon,
        invited: panel.invited,
        fifth_is_rider: panel.fifth_is_rider,
        claim_deadline,
        commit_deadline,
        opening_deadline,
    })
}

impl Panel {
    pub(crate) fn is_for(&self, key: Pubkey, ride: &Ride) -> bool {
        key == self.ride && ride.state == RideState::Panel && ride.disputed_at == self.disputed_at
    }

    pub(crate) fn claim(&mut self, reviewer: &Pubkey, now: i64) -> Result<u8> {
        let invite = self.invited.iter().position(|k| k == reviewer).ok_or(JuryError::Unauthorized)?;
        require!(now < self.claim_deadline, JuryError::TooLate);
        require!(!self.claimed[invite], JuryError::AlreadyClaimed);
        self.claimed[invite] = true;
        Ok(invite as u8)
    }

    fn claims(&self) -> usize {
        self.claimed.iter().filter(|c| **c).count()
    }

    pub(crate) fn is_seated(&self) -> bool {
        self.reviewers[0] != Pubkey::default()
    }

    // The seats follow from the draw and from who claimed, not from who was first or who calls.
    pub(crate) fn seat(&mut self, now: i64) -> Result<()> {
        require!(now >= self.claim_deadline, JuryError::TooEarly);
        require!(!self.is_seated(), JuryError::AlreadySeated);
        require!(self.claims() >= QUORUM, JuryError::BelowQuorum);
        let invited = self.invited;
        self.reviewers =
            seat(&self.claimed, self.fifth_is_rider).map(|i| i.map(|i| invited[i]).unwrap_or_default());
        Ok(())
    }

    // Claimed a seat and did not get one. Known once the panel is seated, or never can be.
    pub(crate) fn passed_over(&self, reviewer: &Pubkey, now: i64) -> bool {
        let too_few = now >= self.claim_deadline && self.claims() < QUORUM;
        too_few || (self.is_seated() && !self.reviewers.contains(reviewer))
    }

    pub(crate) fn all_voted(&self) -> bool {
        let voted = |i: usize| self.reviewers[i] == Pubkey::default() || self.commitments[i] != NO_COMMITMENT;
        self.is_seated() && (0..SEATS).all(voted)
    }

    // No vote can be cast or opened any more, or every seat has done both.
    pub(crate) fn voting_is_over(&self, now: i64) -> bool {
        let every_vote_opened =
            (0..SEATS).all(|i| self.commitments[i] == NO_COMMITMENT || self.votes[i] != VOTE_NOT_OPENED);
        now >= self.opening_deadline || (every_vote_opened && (self.all_voted() || now >= self.commit_deadline))
    }

    // Only meaningful once voting_is_over.
    pub(crate) fn verdict(&self) -> Option<u16> {
        median(&self.votes.map(|vote| CHOICES_BPS.get(usize::from(vote)).copied()))
    }
}

#[event]
pub struct PanelDrawn {
    pub ride: Pubkey,
    pub disputed_at: i64,
    pub round: u8,
    pub pool: u64,
    pub beacon: u64,
    pub invited: [Pubkey; INVITES],
    pub fifth_is_rider: bool,
    pub claim_deadline: i64,
    pub commit_deadline: i64,
    pub opening_deadline: i64,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::VOTE_CANNOT_TELL;

    const EMPTY: Pubkey = Pubkey::new_from_array([0; 32]);

    // Drawn at 0. Invites 0..=9 have the keys [1; 32]..=[10; 32].
    fn drawn() -> Panel {
        Panel {
            ride: Pubkey::new_unique(),
            disputed_at: 0,
            round: 0,
            payer: Pubkey::new_unique(),
            pool: 0,
            beacon: 1,
            redraw_beacon: 2,
            invited: std::array::from_fn(person),
            claimed: [false; INVITES],
            fifth_is_rider: true,
            reviewers: [EMPTY; SEATS],
            commitments: [NO_COMMITMENT; SEATS],
            votes: [VOTE_NOT_OPENED; SEATS],
            claim_deadline: 50,
            commit_deadline: 100,
            opening_deadline: 200,
            bump: 255,
        }
    }

    fn person(invite: usize) -> Pubkey {
        Pubkey::from([invite as u8 + 1; 32])
    }

    fn seated(invites: &[usize]) -> Panel {
        let mut panel = drawn();
        for i in invites {
            panel.claim(&person(*i), 49).unwrap();
        }
        panel.seat(50).unwrap();
        panel
    }

    fn voted(votes: [u8; SEATS]) -> Panel {
        let mut panel = seated(&[0, 1, 2, 5, 6]);
        panel.commitments = votes.map(|v| if v == VOTE_NOT_OPENED { NO_COMMITMENT } else { [1; 32] });
        panel.votes = votes;
        panel
    }

    #[test]
    fn the_account_fits_its_space() {
        assert!(drawn().try_to_vec().unwrap().len() <= Panel::INIT_SPACE);
    }

    #[test]
    fn only_the_invited_claim_once_and_in_time() {
        let mut panel = drawn();
        assert!(panel.claim(&Pubkey::new_unique(), 0).is_err());
        assert!(panel.claim(&person(3), 50).is_err());
        assert_eq!(panel.claim(&person(3), 49).unwrap(), 3);
        assert!(panel.claim(&person(3), 49).is_err());
    }

    #[test]
    fn seats_follow_the_draw_and_wait_for_the_deadline() {
        let mut panel = drawn();
        for i in [9, 8, 7, 4, 3, 2] {
            panel.claim(&person(i), 0).unwrap();
        }
        assert!(panel.seat(49).is_err());
        panel.seat(50).unwrap();
        assert_eq!(panel.reviewers, [2, 3, 7, 8, 4].map(person));
        assert!(panel.seat(50).is_err(), "only once");
        assert!(panel.passed_over(&person(9), 50));
        assert!(!panel.passed_over(&person(4), 50));
    }

    #[test]
    fn fewer_than_three_claims_seat_nobody() {
        let mut panel = drawn();
        panel.claim(&person(0), 0).unwrap();
        panel.claim(&person(5), 0).unwrap();
        assert!(!panel.passed_over(&person(0), 49), "somebody may still come");
        assert!(panel.seat(50).is_err());
        assert!(panel.passed_over(&person(0), 50));
        assert!(!panel.all_voted());
        assert!(!panel.voting_is_over(99));
        assert!(panel.voting_is_over(100));
        assert_eq!(panel.verdict(), None);
    }

    #[test]
    fn an_empty_seat_does_not_hold_up_the_others() {
        let mut panel = seated(&[0, 5, 6]);
        assert_eq!(panel.reviewers, [person(0), person(5), person(6), EMPTY, EMPTY]);
        panel.commitments[..2].fill([1; 32]);
        assert!(!panel.all_voted());
        panel.commitments[2] = [1; 32];
        assert!(panel.all_voted());
        panel.votes[..3].copy_from_slice(&[4, 0, 4]);
        assert!(panel.voting_is_over(51));
        assert_eq!(panel.verdict(), Some(10_000));
    }

    #[test]
    fn verdict_drops_cannot_tell_and_unopened() {
        assert_eq!(voted([0, 1, 2, 3, 4]).verdict(), Some(5_000));
        assert_eq!(voted([4, 4, 0, VOTE_CANNOT_TELL, VOTE_NOT_OPENED]).verdict(), Some(10_000));
        assert_eq!(voted([4, 4, VOTE_CANNOT_TELL, VOTE_CANNOT_TELL, VOTE_NOT_OPENED]).verdict(), None);
        assert_eq!(voted([0, 1, 2, 4, VOTE_NOT_OPENED]).verdict(), Some(3_750));
    }

    #[test]
    fn voting_ends_when_every_cast_vote_is_open_or_the_time_is_up() {
        let complete = voted([0, 1, 2, 3, VOTE_CANNOT_TELL]);
        assert!(complete.voting_is_over(51));
        let one_absent = voted([0, 1, 2, 3, VOTE_NOT_OPENED]);
        assert!(!one_absent.voting_is_over(99), "the fifth may still vote");
        assert!(one_absent.voting_is_over(100));
        let mut one_sealed = complete.clone();
        one_sealed.votes[4] = VOTE_NOT_OPENED;
        assert!(!one_sealed.voting_is_over(199));
        assert!(one_sealed.voting_is_over(200));
    }
}

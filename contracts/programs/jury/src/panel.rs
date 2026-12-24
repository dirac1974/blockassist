// One panel: drawn, seated, voted on. A dispute has at most two, one per round.

use crate::{
    pools::{key_at, Pool},
    JuryConfig, JuryError, CONFIG_SEED, FINALIZE_RESERVE_SECS, NO_COMMITMENT, PANEL_SEED, VOTE_NOT_OPENED,
};
use anchor_lang::{prelude::*, solana_program::hash::hashv};
use ride_core::{
    beacon_at, clocks, median, seat, Draw, CHOICES_BPS, FIRST_DRAW_AFTER, INVITES, INVITES_PER_LIST, MAX_REDRAWS, QUORUM,
    REDRAW_AFTER, SEATS,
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

// Nobody has a say here, whatever role they hold: who is invited follows from the ride, the lists,
// drand and, for a redraw, the people of the first round.
#[event_cpi]
#[derive(Accounts)]
#[instruction(round: u8)]
pub struct DrawPanel<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    // Read only for the number of pools.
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

// In several functions because of the stack: a frame has 4 KB, and a function that nearly fills it
// overwrites its own variables when it passes more than five arguments (contracts/check-frames.py).
#[inline(never)]
pub(crate) fn draw_panel(ctx: &mut Context<DrawPanel>, round: u8, signature: [u8; 64]) -> Result<PanelDrawn> {
    let accounts = &mut ctx.accounts;
    let now = Clock::get()?.unix_timestamp;

    require!(round <= MAX_REDRAWS, JuryError::NoRedrawLeft);
    let beacon = accounts.beacon(round, now)?;
    let next_pool = accounts.next_pool.as_ref().map(|next| &***next);
    let serves = accounts.pool.serves(accounts.ride.booked_at, next_pool, accounts.config.pools_posted);
    require!(serves, JuryError::WrongPool);
    accounts.start(round, beacon, now)?;
    drand::verify(beacon, &signature).map_err(|_| JuryError::WrongBeacon)?;
    accounts.invite(&drand::randomness(&signature))?;

    let panel = &mut accounts.panel;
    panel.bump = ctx.bumps.panel;
    Ok(PanelDrawn {
        ride: panel.ride,
        disputed_at: panel.disputed_at,
        round,
        pool: panel.pool,
        beacon,
        invited: panel.invited,
        fifth_is_rider: panel.fifth_is_rider,
        claim_deadline: panel.claim_deadline,
        commit_deadline: panel.commit_deadline,
        opening_deadline: panel.opening_deadline,
    })
}

impl DrawPanel<'_> {
    // The one beacon that decides this round. No draw before its time by the chain's own clock.
    #[inline(never)]
    fn beacon(&self, round: u8, now: i64) -> Result<u64> {
        let ride = &self.ride;
        if round == 0 {
            let earliest = ride.disputed_at.saturating_add(FIRST_DRAW_AFTER);
            require!(now >= earliest, JuryError::TooEarly);
            return Ok(beacon_at(earliest));
        }
        let previous = self.previous.as_ref().ok_or(JuryError::WrongPreviousPanel)?;
        require!(previous.is_for(ride.key(), ride) && previous.round + 1 == round, JuryError::WrongPreviousPanel);
        // Every vote is in by then.
        require!(now >= previous.opening_deadline.saturating_add(REDRAW_AFTER), JuryError::TooEarly);
        require!(previous.verdict().is_none(), JuryError::HasVerdict);
        Ok(previous.redraw_beacon)
    }

    // Everything but the people.
    #[inline(never)]
    fn start(&mut self, round: u8, beacon: u64, now: i64) -> Result<()> {
        let claim_deadline = now.saturating_add(clocks::PANEL_SEATING);
        let commit_deadline = claim_deadline.saturating_add(clocks::PANEL_VOTING);
        let opening_deadline = commit_deadline.saturating_add(clocks::PANEL_OPENING);
        let ride_deadline = self.ride.disputed_at.saturating_add(clocks::DISPUTE_DEADLINE);
        require!(opening_deadline.saturating_add(FINALIZE_RESERVE_SECS) <= ride_deadline, JuryError::TooLate);

        let panel = &mut self.panel;
        panel.ride = self.ride.key();
        panel.disputed_at = self.ride.disputed_at;
        panel.round = round;
        panel.payer = self.payer.key();
        panel.pool = self.pool.epoch;
        panel.beacon = beacon;
        panel.redraw_beacon =
            if round < MAX_REDRAWS { beacon_at(opening_deadline.saturating_add(REDRAW_AFTER)) } else { 0 };
        panel.votes = [VOTE_NOT_OPENED; SEATS];
        panel.claim_deadline = claim_deadline;
        panel.commit_deadline = commit_deadline;
        panel.opening_deadline = opening_deadline;
        Ok(())
    }

    #[inline(never)]
    fn invite(&mut self, randomness: &[u8; 32]) -> Result<()> {
        let (ride, pool) = (&self.ride, &self.pool);
        let panel = &mut self.panel;
        let sha256 = |parts: &[&[u8]]| hashv(parts).to_bytes();
        let draw = Draw::new(sha256, randomness, &panel.ride.to_bytes(), panel.disputed_at, panel.round);

        // Fixed when the ride was booked. The admin and the operator can be drawn, but not claim:
        // barring them here would let a change of role alter a draw whose beacon is already known.
        let parties = [ride.rider, ride.driver, ride.payer];
        // Only for a redraw: in the first round an account passed here has no say.
        let before = self.previous.as_ref().filter(|_| panel.round > 0);
        let barred = |key: &Pubkey| parties.contains(key) || before.is_some_and(|p| p.invited.contains(key));

        let info = pool.to_account_info();
        let data = info.try_borrow_data()?;
        let (riders, drivers) = panel.invited.split_at_mut(INVITES_PER_LIST);
        for (place, index) in riders.iter_mut().zip(draw.riders(pool.riders, |i| barred(&key_at(&data, i)))) {
            *place = index.map(|i| key_at(&data, i)).unwrap_or_default();
        }
        let driver = |i: u32| key_at(&data, pool.riders + i);
        // Somebody in both lists is drawn once.
        let picked = draw.drivers(pool.drivers, |i| barred(&driver(i)) || riders.contains(&driver(i)));
        for (place, index) in drivers.iter_mut().zip(picked) {
            *place = index.map(driver).unwrap_or_default();
        }
        panel.fifth_is_rider = draw.fifth_is_rider(pool.riders, pool.drivers);
        Ok(())
    }
}

impl Panel {
    pub(crate) fn is_for(&self, key: Pubkey, ride: &Ride) -> bool {
        key == self.ride && ride.state == RideState::Panel && ride.disputed_at == self.disputed_at
    }

    // `ride` must be the account at self.ride. The ride may be settled, already closed, or a new
    // ride booked under the same address.
    pub(crate) fn is_awaited_by(&self, ride: &AccountInfo) -> Result<bool> {
        require_keys_eq!(ride.key(), self.ride, JuryError::RideNotWaiting);
        if *ride.owner != rides::ID {
            return Ok(false);
        }
        let state = Ride::try_deserialize(&mut &ride.try_borrow_data()?[..])?;
        Ok(self.is_for(ride.key(), &state))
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

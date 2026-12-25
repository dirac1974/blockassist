// What a reviewer has claimed lately: at most two seats at once and four in 30 days. The limits
// count keys, so somebody with several keys in the lists gets round them.
//
// Anyone can release a claim as soon as the panel no longer needs that person: they got no seat, or
// the dispute has ended. That includes those who sat on the panel and voted. If a finished dispute
// went on counting, a rider and driver working together could use up everybody's claims with staged
// disputes, and a real one would find nobody free. While staged disputes are open they still can.

use crate::{panel::Panel, JuryConfig, JuryError, CONFIG_SEED, PANEL_SEED};
use anchor_lang::prelude::*;
use ride_core::{MAX_OPEN_SEATS, MAX_SEATS_PER_30_DAYS};

pub const CLAIMS_SEED: &[u8] = b"claims";
const THIRTY_DAYS: i64 = 30 * 24 * 60 * 60;

#[account]
#[derive(InitSpace)]
pub struct Claims {
    pub reviewer: Pubkey,
    pub payer: Pubkey,
    pub latest: [Claim; MAX_SEATS_PER_30_DAYS],
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, InitSpace, Clone, Copy, Default)]
pub struct Claim {
    // Default when this entry is free.
    pub panel: Pubkey,
    pub claimed_at: i64,
    // The panel's last deadline.
    pub busy_until: i64,
}

#[event_cpi]
#[derive(Accounts)]
pub struct ClaimSeat<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    pub reviewer: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, JuryConfig>>,
    #[account(
        mut,
        seeds = [PANEL_SEED, panel.ride.as_ref(), &panel.disputed_at.to_le_bytes(), &[panel.round]],
        bump = panel.bump
    )]
    pub panel: Box<Account<'info, Panel>>,
    // Kept between panels; a second initialization cannot happen, because it is never reset.
    #[account(
        init_if_needed,
        payer = payer,
        space = 8 + Claims::INIT_SPACE,
        seeds = [CLAIMS_SEED, reviewer.key().as_ref()],
        bump
    )]
    pub claims: Box<Account<'info, Claims>>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ReleaseClaim<'info> {
    pub signer: Signer<'info>,
    /// CHECK: the claim in `claims` names it, so it is or was a panel; read in the handler.
    pub panel: UncheckedAccount<'info>,
    /// CHECK: the panel's ride, which may no longer exist; checked and read by Panel::is_awaited_by.
    /// Any account if the panel is gone.
    pub ride: UncheckedAccount<'info>,
    #[account(mut, seeds = [CLAIMS_SEED, claims.reviewer.as_ref()], bump = claims.bump)]
    pub claims: Box<Account<'info, Claims>>,
}

#[derive(Accounts)]
pub struct CloseClaims<'info> {
    pub signer: Signer<'info>,
    #[account(mut, close = payer, seeds = [CLAIMS_SEED, claims.reviewer.as_ref()], bump = claims.bump)]
    pub claims: Box<Account<'info, Claims>>,
    /// CHECK: rent recipient; pinned to whoever paid for the record.
    #[account(mut, address = claims.payer @ JuryError::Unauthorized)]
    pub payer: UncheckedAccount<'info>,
}

impl Claims {
    fn add(&mut self, panel: Pubkey, busy_until: i64, now: i64) -> Result<()> {
        let open = self.latest.iter().filter(|c| c.busy_until > now).count();
        require!(open < MAX_OPEN_SEATS, JuryError::TooManySeats);
        let entry = self.latest.iter_mut().find(|c| c.is_old(now)).ok_or(JuryError::TooManySeats)?;
        *entry = Claim { panel, claimed_at: now, busy_until };
        Ok(())
    }

    fn release(&mut self, panel: Pubkey) -> Result<()> {
        require_keys_neq!(panel, Pubkey::default(), JuryError::NothingToRelease);
        let entry = self.latest.iter_mut().find(|c| c.panel == panel).ok_or(JuryError::NothingToRelease)?;
        *entry = Claim::default();
        Ok(())
    }
}

impl Claim {
    fn is_old(&self, now: i64) -> bool {
        self.claimed_at.saturating_add(THIRTY_DAYS) <= now
    }
}

pub(crate) fn claim_seat(ctx: &mut Context<ClaimSeat>) -> Result<SeatClaimed> {
    let reviewer = ctx.accounts.reviewer.key();
    // Whoever took over a role after the draw could not vote, and would only block a seat.
    let config = &ctx.accounts.config;
    require!(![config.operator, config.admin].contains(&reviewer), JuryError::Unauthorized);
    let now = Clock::get()?.unix_timestamp;
    let panel_key = ctx.accounts.panel.key();
    let panel = &mut ctx.accounts.panel;
    let invite = panel.claim(&reviewer, now)?;

    let claims = &mut ctx.accounts.claims;
    if claims.reviewer == Pubkey::default() {
        claims.reviewer = reviewer;
        claims.payer = ctx.accounts.payer.key();
        claims.bump = ctx.bumps.claims;
    }
    claims.add(panel_key, panel.opening_deadline, now)?;
    Ok(SeatClaimed { ride: panel.ride, disputed_at: panel.disputed_at, round: panel.round, invite })
}

pub(crate) fn release_claim(ctx: Context<ReleaseClaim>) -> Result<()> {
    let claims = &mut ctx.accounts.claims;
    let account = &ctx.accounts.panel;
    // A panel is closed only when its dispute has ended, and its address is never used again: the
    // time of the dispute is part of it.
    if *account.owner == crate::ID {
        let panel = Panel::try_deserialize(&mut &account.try_borrow_data()?[..])?;
        let ended = !panel.is_awaited_by(&ctx.accounts.ride)?;
        let passed_over = panel.passed_over(&claims.reviewer, Clock::get()?.unix_timestamp);
        require!(ended || passed_over, JuryError::NothingToRelease);
    }
    claims.release(account.key())
}

pub(crate) fn close_claims(ctx: Context<CloseClaims>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    require!(ctx.accounts.claims.latest.iter().all(|c| c.is_old(now)), JuryError::TooEarly);
    Ok(())
}

#[event]
pub struct SeatClaimed {
    pub ride: Pubkey,
    pub disputed_at: i64,
    pub round: u8,
    // 0..=4 riders, 5..=9 drivers, in the order drawn.
    pub invite: u8,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_at_once_and_four_in_thirty_days() {
        let (day, start) = (24 * 60 * 60, 1_800_000_000);
        let mut claims =
            Claims { reviewer: Pubkey::new_unique(), payer: Pubkey::new_unique(), latest: Default::default(), bump: 0 };
        let mut claim = |at: i64, days: i64| {
            let panel = Pubkey::new_unique();
            claims.add(panel, at + days * day, at).map(|()| panel)
        };
        claim(start, 3).unwrap();
        claim(start + 1, 3).unwrap();
        assert!(claim(start + 3 * day - 1, 3).is_err(), "a third at once");
        claim(start + 3 * day, 1).unwrap();
        claim(start + 5 * day, 1).unwrap();
        assert!(claim(start + 30 * day - 1, 1).is_err(), "a fifth within 30 days");
        claim(start + 30 * day, 1).unwrap();
        assert!(claim(start + 30 * day, 1).is_err(), "only the first entry was old enough");
    }

    #[test]
    fn a_released_claim_makes_room() {
        let mut claims =
            Claims { reviewer: Pubkey::new_unique(), payer: Pubkey::new_unique(), latest: Default::default(), bump: 0 };
        let [a, b, c] = std::array::from_fn(|_| Pubkey::new_unique());
        let now = 1_800_000_000;
        claims.add(a, now + 10, now).unwrap();
        claims.add(b, now + 10, now).unwrap();
        assert!(claims.release(c).is_err());
        claims.release(a).unwrap();
        assert!(claims.release(a).is_err());
        assert!(claims.release(Pubkey::default()).is_err(), "a free entry is not a claim");
        claims.add(c, now + 10, now).unwrap();
        assert!(claims.add(a, now + 10, now).is_err());
    }
}

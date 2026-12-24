// RIDE-003: jury program. Five neighbors decide how a disputed ride's fare is divided.
//
// WEAKNESS: the operator picks the five reviewers. A dishonest operator seats five accounts of
// their own and thereby decides the refund. Nothing here can see that: the program checks only that
// the five keys differ and are not the rider, the driver, a payer, the operator or the admin.
//   - No random draw (it comes next, in seats.rs) and no published pool to draw from.
//   - No check of who may be a reviewer, nor that both drivers and riders are seated.
//   - No alternates: an absent reviewer leaves an empty seat.
//   - Reviewers are neither paid nor bonded.
// Until the draw and an eligibility check exist, this program and rides run on a local validator
// only (scripts/devnet/cluster-policy.ts). No real money.
//
//   open_panel     the operator seats five reviewers on a ride in the Panel state
//   commit_vote    48 h: each reviewer signs a sealed vote (a salted hash)
//   open_vote      then 6 h (sooner once all five have voted): anyone who knows the salt opens it
//   redraw_panel   once, if fewer than three votes name a refund: five other people, same steps
//   finalize_panel anyone: the median goes to rides::resolve_dispute, signed by the resolver PDA
//   close_panel    anyone, once the dispute is over: rent back to whoever paid it
//
// If no panel decides within 7 days of the dispute, rides::expire_dispute settles the ride without
// this program. Nothing here can hold a fare up any longer than that. Either side can also give up
// (rides::concede) while a panel is at work; the panel then decides nothing.
//
// What this program does guarantee
//   - It can only divide the fare between that ride's rider and driver.
//   - A verdict needs three opened votes, each signed by the key in its seat. The operator cannot
//     change a vote or count one that was not cast, and cannot replace a panel that has a verdict.
//   - Votes stay sealed on-chain until voting has ended.
//   - One panel per dispute. A ride address that is booked again gets a panel of its own.
//
// Other limits
//   - The operator can seat nobody, or too late. The fallback then applies.
//   - Whoever holds the salts (in the app: the reviewer's phone and the operator's server) can
//     read the votes early, or decline to open them once others are open. The phone can open its
//     own vote without the server. Votes and reviewer keys are public after opening.
//   - The admin proposes the operator, who has to accept. An admin who proposes an accomplice
//     decides who sits on every later panel. The upgrade key can replace this code.
//
// declare_id! is a placeholder (ADV-F-014). rides trusts whatever runs at this ID, so both programs
// need real IDs before they run anywhere but a local validator.

use anchor_lang::{prelude::*, solana_program::hash::hashv};
// Imported by alias: Anchor 0.30.1 IDL build resolves Program<'info, T> by T's last path segment.
use crate::program::Jury as ThisProgram;
use ride_core::{clocks, median, CHOICES_BPS, MAX_REDRAWS, SEATS};
use rides::{program::Rides as RidesProgram, Ride, RideState};

mod seats;

declare_id!("kCAUevGzgNKebLVZJHBbFZJHWZAh3r6BqU7HBo9cYcZ");

pub const CONFIG_SEED: &[u8] = b"config";
pub const PANEL_SEED: &[u8] = b"panel";
pub const RESOLVER_SEED: &[u8] = b"resolver";
// First bytes of every sealed vote.
pub const VOTE_DOMAIN: &[u8] = b"blockassist:vote:1";

// Votes 0..=4 pick a refund of 0, 25, 50, 75 or 100% (ride-rules.json choicesBps).
pub const VOTE_CANNOT_TELL: u8 = 5;
pub const VOTE_NOT_OPENED: u8 = 255;
// A panel must end at least this long before the ride's 7-day deadline, to leave time to finalize.
pub const FINALIZE_RESERVE_SECS: i64 = 60 * 60;

const NO_COMMITMENT: [u8; 32] = [0; 32];

#[program]
pub mod jury {
    use super::*;

    pub fn initialize_config(ctx: Context<InitializeConfig>, admin: Pubkey, operator: Pubkey) -> Result<()> {
        require_keys_neq!(admin, Pubkey::default(), JuryError::InvalidKey);
        require_keys_neq!(operator, Pubkey::default(), JuryError::InvalidKey);
        let config = &mut ctx.accounts.config;
        config.admin = admin;
        config.pending_admin = Pubkey::default();
        config.operator = operator;
        config.pending_operator = Pubkey::default();
        config.bump = ctx.bumps.config;
        Ok(())
    }

    // Step 1 of the admin transfer. Pubkey::default() cancels a pending proposal.
    pub fn propose_admin(ctx: Context<AdminOnly>, new_admin: Pubkey) -> Result<()> {
        ctx.accounts.config.pending_admin = new_admin;
        emit_cpi!(AdminProposed { admin: ctx.accounts.admin.key(), proposed: new_admin });
        Ok(())
    }

    // Step 2: the proposed key signs to take over.
    pub fn accept_admin(ctx: Context<AcceptAdmin>) -> Result<()> {
        let config = &mut ctx.accounts.config;
        let previous = config.admin;
        config.admin = config.pending_admin;
        config.pending_admin = Pubkey::default();
        let admin = config.admin;
        emit_cpi!(AdminChanged { previous, admin });
        Ok(())
    }

    // Step 1 of a change of operator; the current one keeps the role until step 2.
    // Pubkey::default() cancels a pending proposal.
    pub fn propose_operator(ctx: Context<AdminOnly>, new_operator: Pubkey) -> Result<()> {
        ctx.accounts.config.pending_operator = new_operator;
        emit_cpi!(OperatorProposed { admin: ctx.accounts.admin.key(), proposed: new_operator });
        Ok(())
    }

    // Step 2: the proposed key signs. The operator cannot vote, so without this signature the admin
    // could silence a seated reviewer by naming them.
    pub fn accept_operator(ctx: Context<AcceptOperator>) -> Result<()> {
        let config = &mut ctx.accounts.config;
        let previous = config.operator;
        config.operator = config.pending_operator;
        config.pending_operator = Pubkey::default();
        let operator = config.operator;
        emit_cpi!(OperatorChanged { previous, operator });
        Ok(())
    }

    pub fn open_panel(ctx: Context<OpenPanel>, reviewers: [Pubkey; SEATS]) -> Result<()> {
        let ride = &ctx.accounts.ride;
        let panel = &mut ctx.accounts.panel;
        panel.ride = ride.key();
        panel.disputed_at = ride.disputed_at;
        panel.payer = ctx.accounts.payer.key();
        panel.bump = ctx.bumps.panel;
        panel.seat(ride, &ctx.accounts.config, reviewers, 0)?;
        let opened = panel.opened_event();
        emit_cpi!(opened);
        Ok(())
    }

    // Only after a round that ended without a verdict, and never with anybody from that round.
    pub fn redraw_panel(ctx: Context<RedrawPanel>, reviewers: [Pubkey; SEATS]) -> Result<()> {
        let panel = &mut ctx.accounts.panel;
        require!(panel.round < MAX_REDRAWS, JuryError::NoRedrawLeft);
        require!(panel.voting_is_over(Clock::get()?.unix_timestamp), JuryError::StillVoting);
        require!(panel.verdict().is_none(), JuryError::HasVerdict);
        require!(reviewers.iter().all(|r| !panel.reviewers.contains(r)), JuryError::InvalidReviewer);
        let round = panel.round + 1;
        panel.seat(&ctx.accounts.ride, &ctx.accounts.config, reviewers, round)?;
        let opened = panel.opened_event();
        emit_cpi!(opened);
        Ok(())
    }

    // commitment = vote_commitment(...). It names the panel, round and reviewer, so copying
    // somebody else's sealed vote yields one that can never be opened. The salt must be 32 random
    // bytes: there are only six votes to try.
    pub fn commit_vote(ctx: Context<CommitVote>, commitment: [u8; 32]) -> Result<()> {
        require!(commitment != NO_COMMITMENT, JuryError::InvalidVote);
        let reviewer = ctx.accounts.reviewer.key();
        // A reviewer who accepted a role after being seated gave up a vote not yet cast. One that
        // was cast still counts.
        let config = &ctx.accounts.config;
        require!(![config.operator, config.admin].contains(&reviewer), JuryError::Unauthorized);
        let panel = &mut ctx.accounts.panel;
        let seat = panel.reviewers.iter().position(|r| *r == reviewer).ok_or(JuryError::Unauthorized)?;
        require!(Clock::get()?.unix_timestamp < panel.commit_deadline, JuryError::TooLate);
        require!(panel.commitments[seat] == NO_COMMITMENT, JuryError::AlreadyVoted);
        panel.commitments[seat] = commitment;
        let sealed = VoteSealed { ride: panel.ride, disputed_at: panel.disputed_at, round: panel.round, seat: seat as u8 };
        emit_cpi!(sealed);
        Ok(())
    }

    // Anyone: knowing the salt is the proof.
    pub fn open_vote(ctx: Context<OpenVote>, seat: u8, vote: u8, salt: [u8; 32]) -> Result<()> {
        let panel_key = ctx.accounts.panel.key();
        let panel = &mut ctx.accounts.panel;
        let now = Clock::get()?.unix_timestamp;
        require!(panel.all_voted() || now >= panel.commit_deadline, JuryError::StillVoting);
        require!(now < panel.opening_deadline, JuryError::TooLate);
        let i = usize::from(seat);
        require!(i < SEATS && vote <= VOTE_CANNOT_TELL, JuryError::InvalidVote);
        require!(panel.votes[i] == VOTE_NOT_OPENED, JuryError::AlreadyVoted);
        let expected = vote_commitment(&panel_key, panel.round, &panel.reviewers[i], vote, &salt);
        require!(panel.commitments[i] == expected, JuryError::InvalidVote);
        panel.votes[i] = vote;
        let opened = VoteOpened { ride: panel.ride, disputed_at: panel.disputed_at, round: panel.round, seat, vote };
        emit_cpi!(opened);
        Ok(())
    }

    pub fn finalize_panel(ctx: Context<FinalizePanel>) -> Result<()> {
        let panel = &ctx.accounts.panel;
        require!(panel.voting_is_over(Clock::get()?.unix_timestamp), JuryError::StillVoting);
        let rider_bps = panel.verdict().ok_or(JuryError::BelowQuorum)?;

        let bump = [ctx.bumps.resolver];
        let seeds: &[&[u8]] = &[RESOLVER_SEED, &bump];
        rides::cpi::resolve_dispute(
            CpiContext::new_with_signer(
                ctx.accounts.rides_program.to_account_info(),
                rides::cpi::accounts::ResolveDispute {
                    resolver: ctx.accounts.resolver.to_account_info(),
                    ride: ctx.accounts.ride.to_account_info(),
                    event_authority: ctx.accounts.rides_event_authority.to_account_info(),
                    program: ctx.accounts.rides_program.to_account_info(),
                },
                &[seeds],
            ),
            rider_bps,
            panel.disputed_at,
        )?;
        let decided = PanelDecided {
            ride: panel.ride,
            disputed_at: panel.disputed_at,
            round: panel.round,
            votes: panel.votes,
            rider_bps,
        };
        emit_cpi!(decided);
        Ok(())
    }

    pub fn close_panel(ctx: Context<ClosePanel>) -> Result<()> {
        let ride = &ctx.accounts.ride;
        let panel = &ctx.accounts.panel;
        // The ride may be settled, already closed, or a new ride booked under the same address.
        if *ride.owner == rides::ID {
            let ride = Ride::try_deserialize(&mut &ride.try_borrow_data()?[..])?;
            require!(!panel.is_for(&ride), JuryError::StillVoting);
        }
        let closed = PanelClosed { ride: panel.ride, disputed_at: panel.disputed_at };
        emit_cpi!(closed);
        Ok(())
    }
}

pub fn vote_commitment(panel: &Pubkey, round: u8, reviewer: &Pubkey, vote: u8, salt: &[u8; 32]) -> [u8; 32] {
    hashv(&[VOTE_DOMAIN, panel.as_ref(), &[round], reviewer.as_ref(), &[vote], salt]).to_bytes()
}

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(
        init,
        payer = authority,
        space = 8 + JuryConfig::INIT_SPACE,
        seeds = [CONFIG_SEED],
        bump
    )]
    pub config: Account<'info, JuryConfig>,
    #[account(
        constraint = program.programdata_address()? == Some(program_data.key())
            @ JuryError::Unauthorized
    )]
    pub program: Program<'info, ThisProgram>,
    #[account(
        constraint = program_data.upgrade_authority_address == Some(authority.key())
            @ JuryError::Unauthorized
    )]
    pub program_data: Account<'info, ProgramData>,
    pub system_program: Program<'info, System>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct AdminOnly<'info> {
    pub admin: Signer<'info>,
    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        has_one = admin @ JuryError::Unauthorized,
    )]
    pub config: Account<'info, JuryConfig>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct AcceptAdmin<'info> {
    pub new_admin: Signer<'info>,
    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        constraint = config.pending_admin == new_admin.key() @ JuryError::Unauthorized,
    )]
    pub config: Account<'info, JuryConfig>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct AcceptOperator<'info> {
    pub new_operator: Signer<'info>,
    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        constraint = config.pending_operator == new_operator.key() @ JuryError::Unauthorized,
    )]
    pub config: Account<'info, JuryConfig>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct OpenPanel<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    pub operator: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = operator @ JuryError::Unauthorized)]
    pub config: Box<Account<'info, JuryConfig>>,
    // Account<Ride> enforces that the rides program owns it.
    #[account(constraint = ride.state == RideState::Panel @ JuryError::RideNotWaiting)]
    pub ride: Box<Account<'info, Ride>>,
    #[account(
        init,
        payer = payer,
        space = 8 + Panel::INIT_SPACE,
        seeds = [PANEL_SEED, ride.key().as_ref(), &ride.disputed_at.to_le_bytes()],
        bump
    )]
    pub panel: Box<Account<'info, Panel>>,
    pub system_program: Program<'info, System>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct RedrawPanel<'info> {
    pub operator: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = operator @ JuryError::Unauthorized)]
    pub config: Box<Account<'info, JuryConfig>>,
    #[account(constraint = panel.is_for(&ride) @ JuryError::RideNotWaiting)]
    pub ride: Box<Account<'info, Ride>>,
    #[account(mut, seeds = [PANEL_SEED, ride.key().as_ref(), &ride.disputed_at.to_le_bytes()], bump = panel.bump)]
    pub panel: Box<Account<'info, Panel>>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct CommitVote<'info> {
    pub reviewer: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, JuryConfig>>,
    #[account(mut, seeds = [PANEL_SEED, panel.ride.as_ref(), &panel.disputed_at.to_le_bytes()], bump = panel.bump)]
    pub panel: Box<Account<'info, Panel>>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct OpenVote<'info> {
    pub signer: Signer<'info>,
    #[account(mut, seeds = [PANEL_SEED, panel.ride.as_ref(), &panel.disputed_at.to_le_bytes()], bump = panel.bump)]
    pub panel: Box<Account<'info, Panel>>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct FinalizePanel<'info> {
    pub signer: Signer<'info>,
    #[account(mut, constraint = panel.is_for(&ride) @ JuryError::RideNotWaiting)]
    pub ride: Box<Account<'info, Ride>>,
    #[account(seeds = [PANEL_SEED, ride.key().as_ref(), &ride.disputed_at.to_le_bytes()], bump = panel.bump)]
    pub panel: Box<Account<'info, Panel>>,
    /// CHECK: this program's resolver PDA; its signature is what the rides program accepts.
    #[account(seeds = [RESOLVER_SEED], bump)]
    pub resolver: UncheckedAccount<'info>,
    /// CHECK: the rides program's event authority PDA.
    #[account(seeds = [b"__event_authority"], bump, seeds::program = rides_program.key())]
    pub rides_event_authority: UncheckedAccount<'info>,
    pub rides_program: Program<'info, RidesProgram>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct ClosePanel<'info> {
    pub signer: Signer<'info>,
    #[account(mut, close = payer, seeds = [PANEL_SEED, panel.ride.as_ref(), &panel.disputed_at.to_le_bytes()], bump = panel.bump)]
    pub panel: Box<Account<'info, Panel>>,
    /// CHECK: the panel's ride, which may no longer exist; read in the handler.
    #[account(address = panel.ride @ JuryError::RideNotWaiting)]
    pub ride: UncheckedAccount<'info>,
    /// CHECK: rent recipient; pinned to whoever paid for the panel.
    #[account(mut, address = panel.payer @ JuryError::Unauthorized)]
    pub payer: UncheckedAccount<'info>,
}

#[account]
#[derive(InitSpace)]
pub struct JuryConfig {
    pub admin: Pubkey,
    // Proposed by propose_admin; default when no transfer is pending.
    pub pending_admin: Pubkey,
    // Seats panels. Cannot vote.
    pub operator: Pubkey,
    // Proposed by propose_operator; default when no change is pending.
    pub pending_operator: Pubkey,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Panel {
    pub ride: Pubkey,
    // The dispute this panel belongs to; a ride address can be used again after close_ride.
    pub disputed_at: i64,
    pub payer: Pubkey,
    // 0, then 1 after the redraw.
    pub round: u8,
    pub reviewers: [Pubkey; SEATS],
    // Sealed votes by seat; all zero until cast.
    pub commitments: [[u8; 32]; SEATS],
    // Opened votes by seat: 0..=4 a refund choice, 5 cannot tell, 255 not opened.
    pub votes: [u8; SEATS],
    pub commit_deadline: i64,
    pub opening_deadline: i64,
    pub bump: u8,
}

impl Panel {
    fn seat(&mut self, ride: &Account<Ride>, config: &JuryConfig, reviewers: [Pubkey; SEATS], round: u8) -> Result<()> {
        let barred = [Pubkey::default(), ride.rider, ride.driver, ride.payer, self.payer, config.operator, config.admin];
        let reviewers = seats::choose(reviewers, &barred)?;
        let commit_deadline = Clock::get()?.unix_timestamp.saturating_add(clocks::PANEL_VOTING);
        let opening_deadline = commit_deadline.saturating_add(clocks::PANEL_OPENING);
        let ride_deadline = ride.disputed_at.saturating_add(clocks::DISPUTE_DEADLINE);
        require!(opening_deadline.saturating_add(FINALIZE_RESERVE_SECS) <= ride_deadline, JuryError::TooLate);
        self.round = round;
        self.reviewers = reviewers;
        self.commitments = [NO_COMMITMENT; SEATS];
        self.votes = [VOTE_NOT_OPENED; SEATS];
        self.commit_deadline = commit_deadline;
        self.opening_deadline = opening_deadline;
        Ok(())
    }

    fn is_for(&self, ride: &Ride) -> bool {
        ride.state == RideState::Panel && ride.disputed_at == self.disputed_at
    }

    fn all_voted(&self) -> bool {
        self.commitments.iter().all(|c| *c != NO_COMMITMENT)
    }

    // No vote can be cast or opened any more, or every seat has done both.
    fn voting_is_over(&self, now: i64) -> bool {
        let every_vote_opened = (0..SEATS).all(|i| self.commitments[i] == NO_COMMITMENT || self.votes[i] != VOTE_NOT_OPENED);
        now >= self.opening_deadline || (every_vote_opened && (self.all_voted() || now >= self.commit_deadline))
    }

    // Only meaningful once voting_is_over.
    fn verdict(&self) -> Option<u16> {
        median(&self.votes.map(|vote| CHOICES_BPS.get(usize::from(vote)).copied()))
    }

    fn opened_event(&self) -> PanelOpened {
        PanelOpened {
            ride: self.ride,
            disputed_at: self.disputed_at,
            round: self.round,
            reviewers: self.reviewers,
            commit_deadline: self.commit_deadline,
            opening_deadline: self.opening_deadline,
        }
    }
}

// Every panel event names the ride and the dispute first: a ride address can be used again.

#[event]
pub struct PanelOpened {
    pub ride: Pubkey,
    pub disputed_at: i64,
    pub round: u8,
    pub reviewers: [Pubkey; SEATS],
    pub commit_deadline: i64,
    pub opening_deadline: i64,
}

#[event]
pub struct VoteSealed {
    pub ride: Pubkey,
    pub disputed_at: i64,
    pub round: u8,
    pub seat: u8,
}

#[event]
pub struct VoteOpened {
    pub ride: Pubkey,
    pub disputed_at: i64,
    pub round: u8,
    pub seat: u8,
    pub vote: u8,
}

#[event]
pub struct PanelDecided {
    pub ride: Pubkey,
    pub disputed_at: i64,
    pub round: u8,
    pub votes: [u8; SEATS],
    pub rider_bps: u16,
}

#[event]
pub struct PanelClosed {
    pub ride: Pubkey,
    pub disputed_at: i64,
}

#[event]
pub struct AdminProposed {
    pub admin: Pubkey,
    // Pubkey::default() when a pending proposal is cancelled.
    pub proposed: Pubkey,
}

#[event]
pub struct AdminChanged {
    pub previous: Pubkey,
    pub admin: Pubkey,
}

#[event]
pub struct OperatorProposed {
    pub admin: Pubkey,
    // Pubkey::default() when a pending proposal is cancelled.
    pub proposed: Pubkey,
}

#[event]
pub struct OperatorChanged {
    pub previous: Pubkey,
    pub operator: Pubkey,
}

// Error codes are stable (6000 + index): append only.
#[error_code]
pub enum JuryError {
    #[msg("Signer not authorized for this action")]
    Unauthorized,
    #[msg("Key must not be the default (all-zero) pubkey")]
    InvalidKey,
    #[msg("The ride is not waiting for this panel")]
    RideNotWaiting,
    #[msg("Reviewers must be five different people with no part in the ride, its panel or its operation")]
    InvalidReviewer,
    #[msg("The time for this action has passed")]
    TooLate,
    #[msg("The panel has not finished")]
    StillVoting,
    #[msg("This vote was already given")]
    AlreadyVoted,
    #[msg("The vote does not match what was sealed")]
    InvalidVote,
    #[msg("Fewer than three reviewers named a refund")]
    BelowQuorum,
    #[msg("The panel reached a verdict")]
    HasVerdict,
    #[msg("The panel was already drawn again once")]
    NoRedrawLeft,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn panel(votes: [u8; SEATS]) -> Panel {
        Panel {
            ride: Pubkey::new_unique(),
            disputed_at: 0,
            payer: Pubkey::new_unique(),
            round: 0,
            reviewers: std::array::from_fn(|_| Pubkey::new_unique()),
            commitments: votes.map(|v| if v == VOTE_NOT_OPENED { NO_COMMITMENT } else { [1; 32] }),
            votes,
            commit_deadline: 100,
            opening_deadline: 200,
            bump: 255,
        }
    }

    #[test]
    fn the_rides_program_trusts_this_program() {
        assert_eq!(rides::JURY_PROGRAM_ID, crate::ID);
        assert_eq!(rides::RESOLVER_SEED, RESOLVER_SEED);
    }

    #[test]
    fn the_account_fits_its_space() {
        assert!(panel([0; SEATS]).try_to_vec().unwrap().len() <= Panel::INIT_SPACE);
    }

    #[test]
    fn verdict_drops_cannot_tell_and_unopened() {
        assert_eq!(panel([0, 1, 2, 3, 4]).verdict(), Some(5_000));
        assert_eq!(panel([4, 4, 0, VOTE_CANNOT_TELL, VOTE_NOT_OPENED]).verdict(), Some(10_000));
        assert_eq!(panel([4, 4, VOTE_CANNOT_TELL, VOTE_CANNOT_TELL, VOTE_NOT_OPENED]).verdict(), None);
        assert_eq!(panel([0, 1, 2, 4, VOTE_NOT_OPENED]).verdict(), Some(3_750));
    }

    #[test]
    fn voting_ends_when_every_cast_vote_is_open_or_the_time_is_up() {
        let complete = panel([0, 1, 2, 3, VOTE_CANNOT_TELL]);
        assert!(complete.voting_is_over(0));
        let one_absent = panel([0, 1, 2, 3, VOTE_NOT_OPENED]);
        assert!(!one_absent.voting_is_over(99), "the fifth may still vote");
        assert!(one_absent.voting_is_over(100));
        let mut one_sealed = complete.clone();
        one_sealed.votes[4] = VOTE_NOT_OPENED;
        assert!(!one_sealed.voting_is_over(199));
        assert!(one_sealed.voting_is_over(200));
    }

    // sdk/test/instructions.spec.ts checks the SDK against the same file.
    #[test]
    fn sealed_votes_match_the_shared_vectors() {
        let vectors: serde_json::Value = serde_json::from_str(include_str!("vote-vectors.json")).unwrap();
        let key = |v: &serde_json::Value| v.as_str().unwrap().parse::<Pubkey>().unwrap();
        let hex = |bytes: [u8; 32]| bytes.iter().map(|b| format!("{b:02x}")).collect::<String>();
        let jury = key(&vectors["juryProgram"]);
        let cases = vectors["cases"].as_array().unwrap();
        assert_eq!(cases.len(), 3);
        for case in cases {
            let ride = key(&case["ride"]);
            let disputed_at = case["disputedAt"].as_i64().unwrap();
            let seeds = [PANEL_SEED, ride.as_ref(), &disputed_at.to_le_bytes()];
            let panel = Pubkey::find_program_address(&seeds, &jury).0;
            assert_eq!(panel, key(&case["panel"]));
            let [round, vote] = ["round", "vote"].map(|name| case[name].as_u64().unwrap() as u8);
            let salt = case["salt"].as_str().unwrap();
            let salt: [u8; 32] = std::array::from_fn(|i| u8::from_str_radix(&salt[2 * i..2 * i + 2], 16).unwrap());
            let sealed = vote_commitment(&panel, round, &key(&case["reviewer"]), vote, &salt);
            assert_eq!(hex(sealed), case["commitment"].as_str().unwrap());
        }
    }
}

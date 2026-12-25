// RIDE-003, RIDE-004: jury program. Neighbors drawn at random decide how a disputed ride's fare is
// divided.
//
// WEAKNESS: whoever fills the lists still decides. The draw stops anyone from picking who sits on one
// given ride. It cannot tell whether the people in the lists are real, different or honest: whoever
// controls half of both lists decides about 74% of disputes.
//   - Lists need two signatures, the operator's and the approver's. If both are dishonest, or one
//     person holds both keys, they take over: at once with the very first lists, and later a tenth
//     per week, in public. The program sees two keys, not two people.
//   - It cannot check who may be a reviewer. Both signers vouch for that.
//   - Reviewers are neither paid nor bonded, and their keys are public for about 66 hours.
//   - The check of the drand signature (contracts/drand) has had no outside review.
// This program and rides run on a local validator only until the owner decides otherwise
// (scripts/devnet/cluster-policy.ts). No real money.
//
//   start_pool, add_to_pool, submit_pool
//                  the operator writes a list of riders and one of drivers, 20 or more in each
//   approve_pool   the approver signs exactly that content, and it takes effect
//   draw_panel     anyone, 25 h after the dispute: five of each are invited, by a public beacon
//   claim_seat     12 h: an invited person says yes
//   seat_panel     anyone, then: five of them get the seats, in the order drawn
//   commit_vote    until 60 h after the draw: each reviewer signs a sealed vote (a salted hash)
//   open_vote      then 6 h (sooner once all have voted): anyone who knows the salt opens it
//   draw_panel     once more, if fewer than three votes name a refund: other people, same steps
//   finalize_panel anyone: the median goes to rides::resolve_dispute, signed by the resolver PDA
//   close_panel, close_pool, release_claim, close_claims
//                  anyone, once they are no longer needed: rent back to whoever paid it
//
// If no panel decides within 7 days of the dispute, rides::expire_dispute settles the ride without
// this program. Nothing here can hold a fare up any longer than that. Either side can also give up
// (rides::concede) while a panel is at work; the panel then decides nothing.
//
// What this program does guarantee
//   - It can only divide the fare between that ride's rider and driver.
//   - Nobody chooses a reviewer. The lists were public 72 h before the ride was booked, and the
//     beacon's number is fixed when the dispute opens, a day before the beacon exists. One draw per
//     dispute and round; the only choice a caller has is whether to submit it.
//   - A verdict needs three opened votes, each signed by the key in its seat. The operator cannot
//     change a vote or count one that was not cast, and cannot replace a panel that has a verdict.
//   - Votes stay sealed on-chain until voting has ended.
//
// Other limits
//   - Without lists, claims or drand there is no panel, or it comes too late (the first draw must
//     land within 101 h of the dispute). The fallback then applies, and it favours the driver.
//   - Whoever holds the salts (in the app: the reviewer's phone and the operator's server) can
//     read the votes early, or decline to open them once others are open. The phone can open its
//     own vote without the server. Votes and reviewer keys are public after opening.
//   - The admin proposes the operator, who has to accept. The upgrade key can replace this code.
//   - Only the approver can hand over the approver's role. If that key is lost, the lists stay as
//     they are for good; panels go on with them. Only an upgrade could change that.
//
// declare_id! is a placeholder (ADV-F-014). rides trusts whatever runs at this ID, so both programs
// need real IDs before they run anywhere but a local validator.

use anchor_lang::{prelude::*, solana_program::hash::hashv};
// Imported by alias: Anchor 0.30.1 IDL build resolves Program<'info, T> by T's last path segment.
use crate::program::Jury as ThisProgram;
use ride_core::SEATS;
use rides::{program::Rides as RidesProgram, Ride};

pub mod claims;
pub mod panel;
pub mod pools;

pub use claims::*;
pub use panel::*;
pub use pools::*;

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

    // The first approver signs too: a mistyped key could never be replaced. Whether that person is
    // independent of the operator is up to whoever holds the upgrade key.
    pub fn initialize_config(ctx: Context<InitializeConfig>, admin: Pubkey, operator: Pubkey) -> Result<()> {
        require_keys_neq!(admin, Pubkey::default(), JuryError::InvalidKey);
        require_keys_neq!(operator, Pubkey::default(), JuryError::InvalidKey);
        let config = &mut ctx.accounts.config;
        config.admin = admin;
        config.pending_admin = Pubkey::default();
        config.operator = operator;
        config.pending_operator = Pubkey::default();
        config.approver = ctx.accounts.approver.key();
        config.pending_approver = Pubkey::default();
        config.bump = ctx.bumps.config;
        config.check_approver_is_separate()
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
        config.check_approver_is_separate()?;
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
    // could silence a reviewer by naming them.
    pub fn accept_operator(ctx: Context<AcceptOperator>) -> Result<()> {
        let config = &mut ctx.accounts.config;
        let previous = config.operator;
        config.operator = config.pending_operator;
        config.pending_operator = Pubkey::default();
        config.check_approver_is_separate()?;
        let operator = config.operator;
        emit_cpi!(OperatorChanged { previous, operator });
        Ok(())
    }

    // Step 1 of a change of approver, by the current one. The admin has no say in it: together with
    // the operator the admin could otherwise get round the second signature.
    // Pubkey::default() cancels a pending proposal.
    pub fn propose_approver(ctx: Context<ProposeApprover>, new_approver: Pubkey) -> Result<()> {
        ctx.accounts.config.pending_approver = new_approver;
        emit_cpi!(ApproverProposed { approver: ctx.accounts.approver.key(), proposed: new_approver });
        Ok(())
    }

    // Step 2: the proposed key signs to take over.
    pub fn accept_approver(ctx: Context<AcceptApprover>) -> Result<()> {
        let config = &mut ctx.accounts.config;
        let previous = config.approver;
        config.approver = config.pending_approver;
        config.pending_approver = Pubkey::default();
        config.check_approver_is_separate()?;
        let approver = config.approver;
        emit_cpi!(ApproverChanged { previous, approver });
        Ok(())
    }

    // A draft for the next pool. There is one at a time.
    pub fn start_pool(ctx: Context<StartPool>) -> Result<()> {
        pools::start_pool(ctx)
    }

    // Keys in ascending order, riders before drivers. As many as fit into a transaction.
    pub fn add_to_pool(ctx: Context<AddToPool>, list: List, keys: Vec<Pubkey>) -> Result<()> {
        pools::add_to_pool(ctx, list, keys)
    }

    // The operator is done. The draft waits for the approver and cannot change any more.
    // eligibility: SHA-256 of the published statement of who may be a reviewer.
    pub fn submit_pool(mut ctx: Context<SubmitPool>, eligibility: [u8; 32]) -> Result<()> {
        let submitted = pools::submit_pool(&mut ctx, eligibility)?;
        emit_cpi!(submitted);
        Ok(())
    }

    // content: the hash of the lists, the statement and their number, worked out by the approver from
    // what they read. The lists take effect here and serve rides booked 72 h later or after that.
    pub fn approve_pool(mut ctx: Context<ApprovePool>, content: [u8; 32]) -> Result<()> {
        let posted = pools::approve_pool(&mut ctx, content)?;
        emit_cpi!(posted);
        Ok(())
    }

    // A draft: the operator. A posted pool: anyone, 30 days after the next one took over.
    pub fn close_pool(mut ctx: Context<ClosePool>) -> Result<()> {
        let closed = pools::close_pool(&mut ctx)?;
        emit_cpi!(closed);
        Ok(())
    }

    // signature: what drand published for the one beacon that decides this round.
    pub fn draw_panel(mut ctx: Context<DrawPanel>, round: u8, signature: [u8; 64]) -> Result<()> {
        let drawn = panel::draw_panel(&mut ctx, round, signature)?;
        emit_cpi!(drawn);
        Ok(())
    }

    pub fn claim_seat(mut ctx: Context<ClaimSeat>) -> Result<()> {
        let claimed = claims::claim_seat(&mut ctx)?;
        emit_cpi!(claimed);
        Ok(())
    }

    pub fn seat_panel(ctx: Context<SeatPanel>) -> Result<()> {
        let panel = &mut ctx.accounts.panel;
        panel.seat(Clock::get()?.unix_timestamp)?;
        let seated = PanelSeated {
            ride: panel.ride,
            disputed_at: panel.disputed_at,
            round: panel.round,
            reviewers: panel.reviewers,
        };
        emit_cpi!(seated);
        Ok(())
    }

    // Frees a claim whose panel no longer needs that person, so that it stops counting towards their
    // limits.
    pub fn release_claim(ctx: Context<ReleaseClaim>) -> Result<()> {
        claims::release_claim(ctx)
    }

    pub fn close_claims(ctx: Context<CloseClaims>) -> Result<()> {
        claims::close_claims(ctx)
    }

    // commitment = vote_commitment(...). It names the panel, round and reviewer, so copying
    // somebody else's sealed vote yields one that can never be opened. The salt must be 32 random
    // bytes: there are only six votes to try.
    pub fn commit_vote(ctx: Context<CommitVote>, commitment: [u8; 32]) -> Result<()> {
        require!(commitment != NO_COMMITMENT, JuryError::InvalidVote);
        let reviewer = ctx.accounts.reviewer.key();
        // A reviewer who accepted a role after the draw gave up a vote not yet cast. One that
        // was cast still counts.
        require!(!ctx.accounts.config.has_role(&reviewer), JuryError::Unauthorized);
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
        let panel = &ctx.accounts.panel;
        require!(!panel.is_awaited_by(&ctx.accounts.ride)?, JuryError::StillVoting);
        let closed = PanelClosed { ride: panel.ride, disputed_at: panel.disputed_at, round: panel.round };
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
    pub approver: Signer<'info>,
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
pub struct ProposeApprover<'info> {
    pub approver: Signer<'info>,
    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        has_one = approver @ JuryError::Unauthorized,
    )]
    pub config: Account<'info, JuryConfig>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct AcceptApprover<'info> {
    pub new_approver: Signer<'info>,
    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        constraint = config.pending_approver == new_approver.key() @ JuryError::Unauthorized,
    )]
    pub config: Account<'info, JuryConfig>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct SeatPanel<'info> {
    pub signer: Signer<'info>,
    #[account(
        mut,
        seeds = [PANEL_SEED, panel.ride.as_ref(), &panel.disputed_at.to_le_bytes(), &[panel.round]],
        bump = panel.bump
    )]
    pub panel: Box<Account<'info, Panel>>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct CommitVote<'info> {
    pub reviewer: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, JuryConfig>>,
    #[account(
        mut,
        seeds = [PANEL_SEED, panel.ride.as_ref(), &panel.disputed_at.to_le_bytes(), &[panel.round]],
        bump = panel.bump
    )]
    pub panel: Box<Account<'info, Panel>>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct OpenVote<'info> {
    pub signer: Signer<'info>,
    #[account(
        mut,
        seeds = [PANEL_SEED, panel.ride.as_ref(), &panel.disputed_at.to_le_bytes(), &[panel.round]],
        bump = panel.bump
    )]
    pub panel: Box<Account<'info, Panel>>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct FinalizePanel<'info> {
    pub signer: Signer<'info>,
    #[account(mut, constraint = panel.is_for(ride.key(), &ride) @ JuryError::RideNotWaiting)]
    pub ride: Box<Account<'info, Ride>>,
    #[account(
        seeds = [PANEL_SEED, panel.ride.as_ref(), &panel.disputed_at.to_le_bytes(), &[panel.round]],
        bump = panel.bump
    )]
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
    #[account(
        mut,
        close = payer,
        seeds = [PANEL_SEED, panel.ride.as_ref(), &panel.disputed_at.to_le_bytes(), &[panel.round]],
        bump = panel.bump
    )]
    pub panel: Box<Account<'info, Panel>>,
    /// CHECK: the panel's ride, which may no longer exist; checked and read by is_awaited_by.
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
    // Writes the lists. Cannot claim a seat or vote, and has no say in a draw.
    pub operator: Pubkey,
    // Proposed by propose_operator; default when no change is pending.
    pub pending_operator: Pubkey,
    // Signs the lists after the operator. Never the operator or the admin.
    pub approver: Pubkey,
    // Proposed by propose_approver; default when no change is pending.
    pub pending_approver: Pubkey,
    // Pools ever posted; also the epoch of the draft.
    pub pools_posted: u64,
    // The oldest pool not closed yet.
    pub oldest_pool: u64,
    pub bump: u8,
}

impl JuryConfig {
    pub(crate) fn has_role(&self, key: &Pubkey) -> bool {
        [self.admin, self.operator, self.approver].contains(key)
    }

    fn check_approver_is_separate(&self) -> Result<()> {
        require!(![self.admin, self.operator].contains(&self.approver), JuryError::ApproverNotSeparate);
        Ok(())
    }
}

// Every panel event names the ride and the dispute first: a ride address can be used again.

#[event]
pub struct PanelSeated {
    pub ride: Pubkey,
    pub disputed_at: i64,
    pub round: u8,
    // All-zero for a seat nobody claimed.
    pub reviewers: [Pubkey; SEATS],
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
    pub round: u8,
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

#[event]
pub struct ApproverProposed {
    pub approver: Pubkey,
    // Pubkey::default() when a pending proposal is cancelled.
    pub proposed: Pubkey,
}

#[event]
pub struct ApproverChanged {
    pub previous: Pubkey,
    pub approver: Pubkey,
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
    #[msg("Keys must be in ascending order without repeats, riders before drivers")]
    InvalidList,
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
    #[msg("Not the drand signature that decides this round")]
    WrongBeacon,
    #[msg("Not the lists that were public when the ride was booked")]
    WrongPool,
    #[msg("Each list needs at least 20 people")]
    PoolTooSmall,
    #[msg("These lists are posted and can no longer change")]
    PoolPosted,
    #[msg("A redraw needs the panel of the round before")]
    WrongPreviousPanel,
    #[msg("Too early for this action")]
    TooEarly,
    #[msg("This seat was already claimed")]
    AlreadyClaimed,
    #[msg("The panel is already seated")]
    AlreadySeated,
    #[msg("At most two seats at once and four in 30 days")]
    TooManySeats,
    #[msg("No claim here to release")]
    NothingToRelease,
    #[msg("The operator has submitted these lists and they can no longer change")]
    PoolSubmitted,
    #[msg("Not the lists posted right before these")]
    WrongPreviousPool,
    #[msg("At most a tenth of each list may join and a tenth leave per posting")]
    TooManyChanges,
    #[msg("Not the content that was submitted")]
    WrongContent,
    #[msg("The approver must not be the operator or the admin")]
    ApproverNotSeparate,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_rides_program_trusts_this_program() {
        assert_eq!(rides::JURY_PROGRAM_ID, crate::ID);
        assert_eq!(rides::RESOLVER_SEED, RESOLVER_SEED);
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
            let [round, vote] = ["round", "vote"].map(|name| case[name].as_u64().unwrap() as u8);
            let seeds = [PANEL_SEED, ride.as_ref(), &disputed_at.to_le_bytes(), &[round]];
            let panel = Pubkey::find_program_address(&seeds, &jury).0;
            assert_eq!(panel, key(&case["panel"]));
            let salt = case["salt"].as_str().unwrap();
            let salt: [u8; 32] = std::array::from_fn(|i| u8::from_str_radix(&salt[2 * i..2 * i + 2], 16).unwrap());
            let sealed = vote_commitment(&panel, round, &key(&case["reviewer"]), vote, &salt);
            assert_eq!(hex(sealed), case["commitment"].as_str().unwrap());
        }
    }
}

// CONTRACT-005: Dispute program — mediator-resolved cases linked to escrow.
//
// CONTRACT-004 redesign (owner rulings 2026-12-13):
//   - The dispute program is the ONLY authority that can settle a disputed
//     escrow. It signs escrow::resolve_dispute with its resolver PDA
//     (seeds [b"resolver"]); escrow verifies that PDA. No per-escrow arbiter.
//   - DisputeConfig {admin, mediator, usdc_mint}: initialize_config is
//     restricted to this program's upgrade authority; set_mediator/set_admin
//     to config.admin. The mediator can never rule on their own case.
//   - Cases are keyed by the escrow account: seeds [b"dispute", escrow]. Only
//     the escrow's customer or assistant can open one, and only while the
//     escrow is Disputed, so a case PDA cannot be squatted.
//
// Flow:
//   open_case          a party opens the case for a Disputed escrow, at the
//                      latest 48 h before the response window ends, and posts a
//                      USDC bond (pinned mint). If the assistant has a
//                      collateral account it is locked (collateral CPI).
//   submit_evidence    each party may attach an evidence hash before the
//                      evidence deadline.
//   rule               the mediator rules (not before the evidence deadline
//                      unless both parties have submitted; not after the
//                      escrow's dispute response window). CPIs
//                      escrow::resolve_dispute, pays the bond to the winner,
//                      unlocks collateral, closes the bond vault and case.
//   close_expired_case after the response window with no ruling (the escrow
//                      then defaults to a customer refund via
//                      escrow::expire_dispute): bond back to the opener,
//                      collateral unlocked, vault and case closed.
//
// CONTRACT-005 hardening:
//   - Two-step admin transfer (propose_admin / accept_admin, SEC-F-002); the
//     single-step set_admin is gone. Events on every admin, mediator and pause
//     change.
//   - admin != mediator at init, on set_mediator and on admin transfer
//     (SEC-F-003).
//   - Pause (SEC-F-001) blocks open_case only. submit_evidence, rule and
//     close_expired_case are never paused, so open cases always settle.
//   - Events go through emit_cpi! and carry the case and escrow accounts.
//
// Jury integration point: the mediator is one ruling source inside this
// program. A jury module replaces `rule`'s authority check (mediator signer)
// with a verdict account, and calls the same settle path. Escrow does not
// change. See PLANNED.md.
//
// declare_id placeholder — see ADV-F-014.

use anchor_lang::prelude::*;
// Imported by alias: Anchor 0.30.1 IDL build resolves Program<'info, T> by T's last path segment.
use crate::program::Dispute as ThisProgram;
use anchor_spl::{
    associated_token::AssociatedToken,
    token::{self, CloseAccount, Mint, Token, TokenAccount, Transfer},
};
use collateral::{program::Collateral as CollateralProgram, Collateral, CollateralLock};
use escrow::{program::Escrow as EscrowProgram, Escrow, EscrowState, DISPUTE_RESPONSE_WINDOW_SECS};

declare_id!("kCLGnAmRLzKuESNXy59dmA5ry3c2ZKwP7RSfv5bj5LZ");

pub const MIN_BOND_USDC_BASE: u64 = 10_000_000; // $10 at 6 decimals
pub const EVIDENCE_WINDOW_SECS: i64 = 48 * 60 * 60;
// A case opened late gets a shorter evidence window, never less than this...
pub const MIN_EVIDENCE_WINDOW_SECS: i64 = 24 * 60 * 60;
// ...so that the mediator always has this long to rule after it, even if one side stays silent.
pub const RULING_RESERVE_SECS: i64 = 24 * 60 * 60;
pub const CONFIG_SEED: &[u8] = b"config";
pub const CASE_SEED: &[u8] = b"dispute";
pub const RESOLVER_SEED: &[u8] = b"resolver";

#[program]
pub mod dispute {
    use super::*;

    pub fn initialize_config(
        ctx: Context<InitializeConfig>,
        admin: Pubkey,
        mediator: Pubkey,
    ) -> Result<()> {
        require_keys_neq!(admin, Pubkey::default(), DisputeError::InvalidKey);
        require_keys_neq!(mediator, Pubkey::default(), DisputeError::InvalidKey);
        require_keys_neq!(admin, mediator, DisputeError::AdminIsMediator);
        let config = &mut ctx.accounts.config;
        config.admin = admin;
        config.pending_admin = Pubkey::default();
        config.mediator = mediator;
        config.usdc_mint = ctx.accounts.usdc_mint.key();
        config.paused = false;
        config.bump = ctx.bumps.config;
        Ok(())
    }

    pub fn set_mediator(ctx: Context<AdminOnly>, mediator: Pubkey) -> Result<()> {
        require_keys_neq!(mediator, Pubkey::default(), DisputeError::InvalidKey);
        let config = &mut ctx.accounts.config;
        require_keys_neq!(mediator, config.admin, DisputeError::AdminIsMediator);
        // A pending admin transfer to the new mediator could never be accepted.
        require_keys_neq!(mediator, config.pending_admin, DisputeError::AdminIsMediator);
        let previous = config.mediator;
        config.mediator = mediator;
        emit_cpi!(MediatorChanged { previous, mediator });
        Ok(())
    }

    // Step 1 of the admin transfer. Pubkey::default() cancels a pending proposal.
    pub fn propose_admin(ctx: Context<AdminOnly>, new_admin: Pubkey) -> Result<()> {
        require_keys_neq!(new_admin, ctx.accounts.config.mediator, DisputeError::AdminIsMediator);
        ctx.accounts.config.pending_admin = new_admin;
        emit_cpi!(AdminProposed { admin: ctx.accounts.admin.key(), proposed: new_admin });
        Ok(())
    }

    // Step 2: the proposed key signs to take over. Re-checks admin != mediator
    // in case the mediator changed after the proposal.
    pub fn accept_admin(ctx: Context<AcceptAdmin>) -> Result<()> {
        let config = &mut ctx.accounts.config;
        require_keys_neq!(config.pending_admin, config.mediator, DisputeError::AdminIsMediator);
        let previous = config.admin;
        config.admin = config.pending_admin;
        config.pending_admin = Pubkey::default();
        let admin = config.admin;
        emit_cpi!(AdminChanged { previous, admin });
        Ok(())
    }

    // SEC-F-001. Pause blocks open_case only.
    pub fn set_paused(ctx: Context<AdminOnly>, paused: bool) -> Result<()> {
        ctx.accounts.config.paused = paused;
        emit_cpi!(PauseChanged { paused, admin: ctx.accounts.admin.key() });
        Ok(())
    }

    pub fn open_case(ctx: Context<OpenCase>, bond_amount: u64) -> Result<()> {
        let escrow = &ctx.accounts.escrow;
        require!(escrow.state == EscrowState::Disputed, DisputeError::EscrowNotDisputed);
        let opener = ctx.accounts.opener.key();
        require!(
            opener == escrow.customer || opener == escrow.assistant,
            DisputeError::Unauthorized
        );
        // The current mediator may be a party: `rule` refuses them, and the admin can appoint
        // another. Refusing the case here would leave only the default refund to the customer.
        require!(bond_amount >= MIN_BOND_USDC_BASE, DisputeError::BondTooLow);

        let now = Clock::get()?.unix_timestamp;
        let ruling_deadline = escrow
            .disputed_at
            .checked_add(DISPUTE_RESPONSE_WINDOW_SECS)
            .ok_or(DisputeError::MathOverflow)?;
        require!(now < ruling_deadline, DisputeError::RulingWindowElapsed);
        let last_evidence = ruling_deadline
            .checked_sub(RULING_RESERVE_SECS)
            .ok_or(DisputeError::MathOverflow)?;
        let after = |window: i64| now.checked_add(window).ok_or(DisputeError::MathOverflow);
        require!(after(MIN_EVIDENCE_WINDOW_SECS)? <= last_evidence, DisputeError::CaseTooLate);
        let evidence_deadline = after(EVIDENCE_WINDOW_SECS)?.min(last_evidence);

        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.opener_usdc.to_account_info(),
                    to: ctx.accounts.bond_vault_usdc.to_account_info(),
                    authority: ctx.accounts.opener.to_account_info(),
                },
            ),
            bond_amount,
        )?;

        // Lock the assistant's collateral if they have a collateral account.
        // The account address is seed-checked, so an opener cannot dodge the
        // lock by passing a different account.
        let collateral_info = ctx.accounts.assistant_collateral.to_account_info();
        let has_collateral =
            *collateral_info.owner == collateral::ID && !collateral_info.data_is_empty();
        if has_collateral {
            let resolver_bump = [ctx.bumps.resolver];
            let seeds: &[&[u8]] = &[RESOLVER_SEED, &resolver_bump];
            collateral::cpi::lock_for_dispute(
                CpiContext::new_with_signer(
                    ctx.accounts.collateral_program.to_account_info(),
                    collateral::cpi::accounts::LockForDispute {
                        resolver: ctx.accounts.resolver.to_account_info(),
                        payer: ctx.accounts.opener.to_account_info(),
                        collateral: collateral_info.clone(),
                        vault_usdc: ctx.accounts.collateral_vault.to_account_info(),
                        lock: ctx.accounts.collateral_lock.to_account_info(),
                        system_program: ctx.accounts.system_program.to_account_info(),
                        event_authority: ctx.accounts.collateral_event_authority.to_account_info(),
                        program: ctx.accounts.collateral_program.to_account_info(),
                    },
                    &[seeds],
                ),
                escrow.amount,
                ctx.accounts.case.key(),
            )?;
        }

        let escrow_key = escrow.key();
        let customer = escrow.customer;
        let assistant = escrow.assistant;
        let case = &mut ctx.accounts.case;
        case.escrow = escrow_key;
        case.customer = customer;
        case.assistant = assistant;
        case.opener = opener;
        case.usdc_mint = ctx.accounts.usdc_mint.key();
        case.bond_amount = bond_amount;
        case.customer_evidence = [0u8; 32];
        case.assistant_evidence = [0u8; 32];
        case.opened_at = now;
        case.evidence_deadline = evidence_deadline;
        case.ruling_deadline = ruling_deadline;
        case.collateral = if has_collateral { collateral_info.key() } else { Pubkey::default() };
        case.bump = ctx.bumps.case;

        let opened = CaseOpened {
            case: case.key(),
            escrow: escrow_key,
            opener,
            bond_amount,
            evidence_deadline,
            ruling_deadline,
            collateral_locked: has_collateral,
        };
        emit_cpi!(opened);
        Ok(())
    }

    pub fn submit_evidence(ctx: Context<SubmitEvidence>, evidence_hash: [u8; 32]) -> Result<()> {
        require!(evidence_hash != [0u8; 32], DisputeError::EmptyEvidence);
        let case = &mut ctx.accounts.case;
        require!(
            Clock::get()?.unix_timestamp < case.evidence_deadline,
            DisputeError::DeadlinePassed
        );
        let submitter = ctx.accounts.submitter.key();
        let party = if submitter == case.customer {
            case.customer_evidence = evidence_hash;
            PARTY_CUSTOMER
        } else if submitter == case.assistant {
            case.assistant_evidence = evidence_hash;
            PARTY_ASSISTANT
        } else {
            return err!(DisputeError::Unauthorized);
        };
        let submitted = EvidenceSubmitted { case: case.key(), escrow: case.escrow, party, evidence_hash };
        emit_cpi!(submitted);
        Ok(())
    }

    // Mediator ruling. refund_customer = true: the customer wins (escrow
    // refunded); false: the assistant wins (escrow released). The bond always
    // follows the ruling: back to the opener if they won, to the other party
    // if they lost — i.e. to the winner.
    pub fn rule(ctx: Context<Rule>, refund_customer: bool) -> Result<()> {
        let case = &ctx.accounts.case;
        let mediator = ctx.accounts.mediator.key();
        require_keys_neq!(mediator, case.customer, DisputeError::MediatorIsParty);
        require_keys_neq!(mediator, case.assistant, DisputeError::MediatorIsParty);

        let now = Clock::get()?.unix_timestamp;
        require!(now < case.ruling_deadline, DisputeError::RulingWindowElapsed);
        let both_submitted =
            case.customer_evidence != [0u8; 32] && case.assistant_evidence != [0u8; 32];
        require!(
            now >= case.evidence_deadline || both_submitted,
            DisputeError::EvidenceWindowOpen
        );

        let resolver_bump = [ctx.bumps.resolver];
        let resolver_seeds: &[&[u8]] = &[RESOLVER_SEED, &resolver_bump];
        escrow::cpi::resolve_dispute(
            CpiContext::new_with_signer(
                ctx.accounts.escrow_program.to_account_info(),
                escrow::cpi::accounts::ResolveDispute {
                    resolver: ctx.accounts.resolver.to_account_info(),
                    escrow: ctx.accounts.escrow.to_account_info(),
                    vault_usdc: ctx.accounts.escrow_vault_usdc.to_account_info(),
                    destination_usdc: ctx.accounts.winner_usdc.to_account_info(),
                    token_program: ctx.accounts.token_program.to_account_info(),
                    event_authority: ctx.accounts.escrow_event_authority.to_account_info(),
                    program: ctx.accounts.escrow_program.to_account_info(),
                },
                &[resolver_seeds],
            ),
            refund_customer,
        )?;

        let winner = winner_of(case, refund_customer);
        let bond = settle_case(
            case,
            &ctx.accounts.bond_vault_usdc,
            &ctx.accounts.winner_usdc.to_account_info(),
            &ctx.accounts.opener.to_account_info(),
            &ctx.accounts.token_program,
            &ctx.accounts.resolver.to_account_info(),
            resolver_seeds,
            ctx.accounts.assistant_collateral.as_ref(),
            ctx.accounts.collateral_lock.as_ref(),
            &ctx.accounts.collateral_program,
            &ctx.accounts.collateral_event_authority,
        )?;

        let ruled = CaseRuled {
            case: case.key(),
            escrow: case.escrow,
            mediator,
            refund_customer,
            winner,
            bond_amount: bond,
        };
        emit_cpi!(ruled);
        Ok(())
    }

    // No ruling within the escrow's dispute response window. The escrow side
    // is settled by escrow::expire_dispute (customer refund); here the bond
    // goes back to the opener (no ruling, no forfeit) and everything closes.
    pub fn close_expired_case(ctx: Context<CloseExpiredCase>) -> Result<()> {
        let case = &ctx.accounts.case;
        require!(
            Clock::get()?.unix_timestamp >= case.ruling_deadline,
            DisputeError::RulingWindowOpen
        );
        let resolver_bump = [ctx.bumps.resolver];
        let resolver_seeds: &[&[u8]] = &[RESOLVER_SEED, &resolver_bump];
        let bond = settle_case(
            case,
            &ctx.accounts.bond_vault_usdc,
            &ctx.accounts.opener_usdc.to_account_info(),
            &ctx.accounts.opener.to_account_info(),
            &ctx.accounts.token_program,
            &ctx.accounts.resolver.to_account_info(),
            resolver_seeds,
            ctx.accounts.assistant_collateral.as_ref(),
            ctx.accounts.collateral_lock.as_ref(),
            &ctx.accounts.collateral_program,
            &ctx.accounts.collateral_event_authority,
        )?;
        let expired = CaseExpired { case: case.key(), escrow: case.escrow, bond_refunded: bond };
        emit_cpi!(expired);
        Ok(())
    }
}

pub const PARTY_CUSTOMER: u8 = 0;
pub const PARTY_ASSISTANT: u8 = 1;

fn winner_of(case: &Case, refund_customer: bool) -> Pubkey {
    if refund_customer {
        case.customer
    } else {
        case.assistant
    }
}

// Sweep the FULL bond vault balance to `bond_to`, close the vault (rent to the
// opener), and release the collateral lock if one was taken. The case account
// itself is closed by the caller's `close = opener` constraint.
#[allow(clippy::too_many_arguments)]
fn settle_case<'info>(
    case: &Account<'info, Case>,
    bond_vault: &Account<'info, TokenAccount>,
    bond_to: &AccountInfo<'info>,
    opener: &AccountInfo<'info>,
    token_program: &Program<'info, Token>,
    resolver: &AccountInfo<'info>,
    resolver_seeds: &[&[u8]],
    assistant_collateral: Option<&Account<'info, Collateral>>,
    collateral_lock: Option<&Account<'info, CollateralLock>>,
    collateral_program: &Program<'info, CollateralProgram>,
    collateral_event_authority: &UncheckedAccount<'info>,
) -> Result<u64> {
    let escrow_key = case.escrow;
    let case_bump = [case.bump];
    let case_seeds: &[&[u8]] = &[CASE_SEED, escrow_key.as_ref(), &case_bump];
    let balance = bond_vault.amount;
    if balance > 0 {
        token::transfer(
            CpiContext::new_with_signer(
                token_program.to_account_info(),
                Transfer {
                    from: bond_vault.to_account_info(),
                    to: bond_to.clone(),
                    authority: case.to_account_info(),
                },
                &[case_seeds],
            ),
            balance,
        )?;
    }
    token::close_account(CpiContext::new_with_signer(
        token_program.to_account_info(),
        CloseAccount {
            account: bond_vault.to_account_info(),
            destination: opener.clone(),
            authority: case.to_account_info(),
        },
        &[case_seeds],
    ))?;

    if case.collateral != Pubkey::default() {
        let collateral = assistant_collateral.ok_or(DisputeError::CollateralAccountsMissing)?;
        let lock = collateral_lock.ok_or(DisputeError::CollateralAccountsMissing)?;
        require_keys_eq!(collateral.key(), case.collateral, DisputeError::CollateralAccountsMissing);
        require_keys_eq!(lock.case, case.key(), DisputeError::CollateralAccountsMissing);
        collateral::cpi::unlock_for_dispute(CpiContext::new_with_signer(
            collateral_program.to_account_info(),
            collateral::cpi::accounts::UnlockForDispute {
                resolver: resolver.clone(),
                collateral: collateral.to_account_info(),
                lock: lock.to_account_info(),
                payer: opener.clone(),
                event_authority: collateral_event_authority.to_account_info(),
                program: collateral_program.to_account_info(),
            },
            &[resolver_seeds],
        ))?;
    }
    Ok(balance)
}

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(
        init,
        payer = authority,
        space = 8 + DisputeConfig::INIT_SPACE,
        seeds = [CONFIG_SEED],
        bump
    )]
    pub config: Account<'info, DisputeConfig>,
    pub usdc_mint: Account<'info, Mint>,
    #[account(
        constraint = program.programdata_address()? == Some(program_data.key())
            @ DisputeError::Unauthorized
    )]
    pub program: Program<'info, ThisProgram>,
    #[account(
        constraint = program_data.upgrade_authority_address == Some(authority.key())
            @ DisputeError::Unauthorized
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
        has_one = admin @ DisputeError::Unauthorized,
    )]
    pub config: Account<'info, DisputeConfig>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct AcceptAdmin<'info> {
    pub new_admin: Signer<'info>,
    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        constraint = config.pending_admin == new_admin.key() @ DisputeError::Unauthorized,
    )]
    pub config: Account<'info, DisputeConfig>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct OpenCase<'info> {
    #[account(mut)]
    pub opener: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, constraint = !config.paused @ DisputeError::Paused)]
    pub config: Box<Account<'info, DisputeConfig>>,
    // Account<Escrow> enforces owner == escrow program + Escrow discriminator.
    pub escrow: Box<Account<'info, Escrow>>,
    #[account(
        init,
        payer = opener,
        space = 8 + Case::INIT_SPACE,
        seeds = [CASE_SEED, escrow.key().as_ref()],
        bump
    )]
    pub case: Box<Account<'info, Case>>,
    #[account(address = config.usdc_mint @ DisputeError::WrongMint)]
    pub usdc_mint: Box<Account<'info, Mint>>,
    #[account(mut, token::mint = usdc_mint, token::authority = opener)]
    pub opener_usdc: Box<Account<'info, TokenAccount>>,
    #[account(
        init_if_needed,
        payer = opener,
        associated_token::mint = usdc_mint,
        associated_token::authority = case
    )]
    pub bond_vault_usdc: Box<Account<'info, TokenAccount>>,
    /// CHECK: this program's resolver PDA; signs the collateral lock CPI.
    #[account(seeds = [RESOLVER_SEED], bump)]
    pub resolver: UncheckedAccount<'info>,
    /// CHECK: the assistant's collateral PDA (seed-checked against the
    /// collateral program). May not exist; locked only if it does.
    #[account(
        mut,
        seeds = [collateral::COLLATERAL_SEED, escrow.assistant.as_ref()],
        bump,
        seeds::program = collateral_program.key(),
    )]
    pub assistant_collateral: UncheckedAccount<'info>,
    /// CHECK: the collateral account's USDC vault; validated by the collateral
    /// program when a lock is taken, unused otherwise.
    pub collateral_vault: UncheckedAccount<'info>,
    /// CHECK: lock record PDA, created by the collateral program when locking.
    #[account(
        mut,
        seeds = [collateral::LOCK_SEED, assistant_collateral.key().as_ref(), case.key().as_ref()],
        bump,
        seeds::program = collateral_program.key(),
    )]
    pub collateral_lock: UncheckedAccount<'info>,
    /// CHECK: the collateral program's event authority PDA.
    #[account(seeds = [b"__event_authority"], bump, seeds::program = collateral_program.key())]
    pub collateral_event_authority: UncheckedAccount<'info>,
    pub collateral_program: Program<'info, CollateralProgram>,
    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct SubmitEvidence<'info> {
    pub submitter: Signer<'info>,
    #[account(
        mut,
        seeds = [CASE_SEED, case.escrow.as_ref()],
        bump = case.bump,
    )]
    pub case: Box<Account<'info, Case>>,
}

#[event_cpi]
#[derive(Accounts)]
#[instruction(refund_customer: bool)]
pub struct Rule<'info> {
    pub mediator: Signer<'info>,
    #[account(
        seeds = [CONFIG_SEED],
        bump = config.bump,
        constraint = config.mediator == mediator.key() @ DisputeError::Unauthorized,
    )]
    pub config: Box<Account<'info, DisputeConfig>>,
    #[account(
        mut,
        close = opener,
        seeds = [CASE_SEED, case.escrow.as_ref()],
        bump = case.bump,
    )]
    pub case: Box<Account<'info, Case>>,
    /// CHECK: rent recipient for the case, bond vault and collateral lock;
    /// pinned to case.opener.
    #[account(mut, address = case.opener @ DisputeError::Unauthorized)]
    pub opener: UncheckedAccount<'info>,
    #[account(mut, address = case.escrow @ DisputeError::Unauthorized)]
    pub escrow: Box<Account<'info, Escrow>>,
    /// CHECK: the escrow vault; validated by the escrow program.
    #[account(mut)]
    pub escrow_vault_usdc: UncheckedAccount<'info>,
    // Receives both the escrow payout and the bond.
    #[account(
        mut,
        token::mint = case.usdc_mint,
        constraint = winner_usdc.owner == winner_of(&case, refund_customer)
            @ DisputeError::Unauthorized,
    )]
    pub winner_usdc: Box<Account<'info, TokenAccount>>,
    #[account(
        mut,
        associated_token::mint = case.usdc_mint,
        associated_token::authority = case
    )]
    pub bond_vault_usdc: Box<Account<'info, TokenAccount>>,
    /// CHECK: this program's resolver PDA; signs the escrow + collateral CPIs.
    #[account(seeds = [RESOLVER_SEED], bump)]
    pub resolver: UncheckedAccount<'info>,
    // Required when case.collateral is set (checked in settle_case).
    #[account(mut)]
    pub assistant_collateral: Option<Account<'info, Collateral>>,
    #[account(mut)]
    pub collateral_lock: Option<Account<'info, CollateralLock>>,
    /// CHECK: the escrow program's event authority PDA.
    #[account(seeds = [b"__event_authority"], bump, seeds::program = escrow_program.key())]
    pub escrow_event_authority: UncheckedAccount<'info>,
    /// CHECK: the collateral program's event authority PDA.
    #[account(seeds = [b"__event_authority"], bump, seeds::program = collateral_program.key())]
    pub collateral_event_authority: UncheckedAccount<'info>,
    pub escrow_program: Program<'info, EscrowProgram>,
    pub collateral_program: Program<'info, CollateralProgram>,
    pub token_program: Program<'info, Token>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct CloseExpiredCase<'info> {
    pub cranker: Signer<'info>,
    #[account(
        mut,
        close = opener,
        seeds = [CASE_SEED, case.escrow.as_ref()],
        bump = case.bump,
    )]
    pub case: Box<Account<'info, Case>>,
    /// CHECK: rent and bond recipient; pinned to case.opener.
    #[account(mut, address = case.opener @ DisputeError::Unauthorized)]
    pub opener: UncheckedAccount<'info>,
    #[account(mut, token::mint = case.usdc_mint, token::authority = case.opener)]
    pub opener_usdc: Account<'info, TokenAccount>,
    #[account(
        mut,
        associated_token::mint = case.usdc_mint,
        associated_token::authority = case
    )]
    pub bond_vault_usdc: Account<'info, TokenAccount>,
    /// CHECK: this program's resolver PDA; signs the collateral unlock CPI.
    #[account(seeds = [RESOLVER_SEED], bump)]
    pub resolver: UncheckedAccount<'info>,
    #[account(mut)]
    pub assistant_collateral: Option<Account<'info, Collateral>>,
    #[account(mut)]
    pub collateral_lock: Option<Account<'info, CollateralLock>>,
    /// CHECK: the collateral program's event authority PDA.
    #[account(seeds = [b"__event_authority"], bump, seeds::program = collateral_program.key())]
    pub collateral_event_authority: UncheckedAccount<'info>,
    pub collateral_program: Program<'info, CollateralProgram>,
    pub token_program: Program<'info, Token>,
}

#[account]
#[derive(InitSpace)]
pub struct DisputeConfig {
    pub admin: Pubkey,
    // Proposed by propose_admin; default when no transfer is pending.
    pub pending_admin: Pubkey,
    // Never equal to admin (SEC-F-003).
    pub mediator: Pubkey,
    pub usdc_mint: Pubkey,
    // Blocks open_case only.
    pub paused: bool,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Case {
    pub escrow: Pubkey,
    pub customer: Pubkey,
    pub assistant: Pubkey,
    pub opener: Pubkey,
    pub usdc_mint: Pubkey,
    pub bond_amount: u64,
    pub customer_evidence: [u8; 32],
    pub assistant_evidence: [u8; 32],
    pub opened_at: i64,
    pub evidence_deadline: i64,
    // escrow.disputed_at + DISPUTE_RESPONSE_WINDOW_SECS (same deadline the
    // escrow enforces on resolve_dispute / expire_dispute).
    pub ruling_deadline: i64,
    // The assistant's collateral PDA if it was locked at open, else default.
    pub collateral: Pubkey,
    pub bump: u8,
}

#[event]
pub struct CaseOpened {
    pub case: Pubkey,
    pub escrow: Pubkey,
    pub opener: Pubkey,
    pub bond_amount: u64,
    pub evidence_deadline: i64,
    pub ruling_deadline: i64,
    pub collateral_locked: bool,
}

#[event]
pub struct EvidenceSubmitted {
    pub case: Pubkey,
    pub escrow: Pubkey,
    pub party: u8,
    pub evidence_hash: [u8; 32],
}

#[event]
pub struct CaseRuled {
    pub case: Pubkey,
    pub escrow: Pubkey,
    pub mediator: Pubkey,
    pub refund_customer: bool,
    pub winner: Pubkey,
    pub bond_amount: u64,
}

#[event]
pub struct CaseExpired {
    pub case: Pubkey,
    pub escrow: Pubkey,
    pub bond_refunded: u64,
}

#[event]
pub struct MediatorChanged {
    pub previous: Pubkey,
    pub mediator: Pubkey,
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
pub struct PauseChanged {
    pub paused: bool,
    pub admin: Pubkey,
}

#[error_code]
pub enum DisputeError {
    #[msg("Evidence submission deadline has passed")]
    DeadlinePassed,
    #[msg("Bond is below the minimum required")]
    BondTooLow,
    #[msg("Signer not authorized for this action")]
    Unauthorized,
    #[msg("Math overflow")]
    MathOverflow,
    #[msg("Escrow is not in the Disputed state")]
    EscrowNotDisputed,
    #[msg("The mediator may not be a party to the case")]
    MediatorIsParty,
    #[msg("Evidence window still open and not both parties have submitted")]
    EvidenceWindowOpen,
    #[msg("The dispute response window has elapsed; no ruling possible")]
    RulingWindowElapsed,
    #[msg("The dispute response window has not elapsed yet")]
    RulingWindowOpen,
    #[msg("Mint is not the configured USDC mint")]
    WrongMint,
    #[msg("Key must not be the default (all-zero) pubkey")]
    InvalidKey,
    #[msg("Evidence hash must not be zero")]
    EmptyEvidence,
    #[msg("Collateral accounts missing or not matching the case")]
    CollateralAccountsMissing,
    #[msg("Dispute intake is paused: no new cases; open cases still settle")]
    Paused,
    #[msg("The admin and the mediator must be different keys")]
    AdminIsMediator,
    #[msg("Too little time is left for evidence and a ruling")]
    CaseTooLate,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hard_coded_ids_match_this_program() {
        assert_eq!(escrow::DISPUTE_PROGRAM_ID, crate::ID);
        assert_eq!(collateral::DISPUTE_PROGRAM_ID, crate::ID);
        assert_eq!(escrow::RESOLVER_SEED, RESOLVER_SEED);
        assert_eq!(collateral::RESOLVER_SEED, RESOLVER_SEED);
    }

    #[test]
    fn resolver_pda_is_off_curve() {
        let (pda, _) = Pubkey::find_program_address(&[RESOLVER_SEED], &crate::ID);
        assert!(!pda.is_on_curve());
    }
}

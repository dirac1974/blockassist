// CONTRACT-002: Escrow program.
//
// State machine: see docs/architecture/escrow-state-machine.md (kept in exact
// step with this file). Closes ADV-F-003 (optimistic-release state machine).
//
// CONTRACT-004 security fixes:
//   - Dispute authority: there is no per-escrow arbiter any more. resolve_dispute
//     may only be signed by the dispute program's resolver PDA
//     (seeds [b"resolver"], program DISPUTE_PROGRAM_ID). The customer can no
//     longer appoint themselves (or a friend) as judge.
//   - Marketplace link: accept_listing takes the real marketplace Listing,
//     checks lister == expected_assistant == signer, listing_id, price == amount
//     and mint, then accepts the listing through a marketplace CPI signed by
//     this escrow PDA. Strangers can no longer accept/close listings.
//   - USDC mint pinned via EscrowConfig (set once by the upgrade authority).
//   - New exits: cancel_pre_progress (Funded → refund), expire_dispute
//     (Disputed past DISPUTE_RESPONSE_WINDOW_SECS → refund), close_settled
//     (rent reclaim on Completed/Refunded). cancel_pre_fund closes the vault.
//   - Timer races closed: mark_delivered only before the work timeout;
//     dispute_delivery only inside the challenge window (below-threshold
//     orders) or before the work timeout (InProgress).
//   - Every payout moves the FULL vault balance, and every token-account close
//     is preceded by a full sweep, so a donation can never brick a close.
//
// CONTRACT-005 hardening:
//   - EscrowConfig gains an admin (SEC-F-006) with a two-step transfer
//     (propose_admin / accept_admin, SEC-F-002) and a pause flag (SEC-F-001).
//     Pause blocks only the entry actions init_escrow, fund_escrow and
//     accept_listing. It never blocks an exit, refund, delivery, dispute or
//     settlement: every order already funded can always finish or unwind.
//   - The never-set `frozen` field is removed. A USDC freeze on the vault makes
//     the SPL token transfer fail, so the whole instruction reverts with no
//     state change; once unfrozen every path works again (§3 of the doc).
//   - Events are emitted with emit_cpi! (self-CPI, survives log truncation) and
//     every event carries the escrow account.
//
// NOTE: declare_id! is a placeholder program ID (see Anchor.toml
// [programs.localnet]). Replace with a keypair-derived ID via `anchor keys
// sync` before any devnet/mainnet deployment (ADV-F-014). DISPUTE_PROGRAM_ID
// below must be updated with it.

use anchor_lang::prelude::*;
// Imported by alias: Anchor 0.30.1 IDL build resolves Program<'info, T> by T's last path segment.
use crate::program::Escrow as ThisProgram;
use anchor_spl::{
    associated_token::AssociatedToken,
    token::{self, CloseAccount, Mint, Token, TokenAccount, Transfer},
};
use marketplace::{program::Marketplace, Listing, ListingState};

declare_id!("kC8zxFFhBG6ZegXFhciNVvcxoxSmdKjm1Dgpox9u1Q6");

pub const WORK_TIMEOUT_SECS: i64 = 7 * 24 * 60 * 60;
pub const CHALLENGE_WINDOW_SECS: i64 = 72 * 60 * 60;
pub const DISPUTE_RESPONSE_WINDOW_SECS: i64 = 14 * 24 * 60 * 60;
// Placeholder. ADV-D-002 — confirm with Tokenomics + Security.
// At or above this, finalize_optimistic is disabled and explicit accept is required.
pub const AFFIRMATIVE_ACCEPT_THRESHOLD_USDC_BASE: u64 = 50_000_000; // $50 at 6 decimals

pub const CONFIG_SEED: &[u8] = b"config";
pub const ESCROW_SEED: &[u8] = b"escrow";
pub const RESOLVER_SEED: &[u8] = b"resolver";

// The dispute program. Hard-coded (not a crate dependency) because the dispute
// crate depends on this one; dispute's unit tests assert it equals dispute::ID
// (kCLGnAmRLzKuESNXy59dmA5ry3c2ZKwP7RSfv5bj5LZ).
pub const DISPUTE_PROGRAM_ID: Pubkey = Pubkey::new_from_array([
    11, 16, 201, 201, 219, 14, 70, 191, 104, 102, 37, 5, 193, 107, 156, 128, 136, 140, 136, 42,
    148, 94, 109, 12, 211, 205, 255, 87, 111, 236, 225, 110,
]);

#[program]
pub mod escrow {
    use super::*;

    pub fn initialize_config(ctx: Context<InitializeConfig>, admin: Pubkey) -> Result<()> {
        require_keys_neq!(admin, Pubkey::default(), EscrowError::InvalidKey);
        let config = &mut ctx.accounts.config;
        config.admin = admin;
        config.pending_admin = Pubkey::default();
        config.usdc_mint = ctx.accounts.usdc_mint.key();
        config.paused = false;
        config.bump = ctx.bumps.config;
        Ok(())
    }

    // Step 1 of the admin transfer. Pubkey::default() cancels a pending proposal.
    pub fn propose_admin(ctx: Context<AdminOnly>, new_admin: Pubkey) -> Result<()> {
        ctx.accounts.config.pending_admin = new_admin;
        emit_cpi!(AdminProposed { admin: ctx.accounts.admin.key(), proposed: new_admin });
        Ok(())
    }

    // Step 2: the proposed key signs to take over. A mistyped proposal can
    // never take effect, so the admin role cannot be lost by a typo.
    pub fn accept_admin(ctx: Context<AcceptAdmin>) -> Result<()> {
        let config = &mut ctx.accounts.config;
        let previous = config.admin;
        config.admin = config.pending_admin;
        config.pending_admin = Pubkey::default();
        let admin = config.admin;
        emit_cpi!(AdminChanged { previous, admin });
        Ok(())
    }

    // SEC-F-001. Pause blocks only init_escrow, fund_escrow and accept_listing.
    pub fn set_paused(ctx: Context<AdminOnly>, paused: bool) -> Result<()> {
        ctx.accounts.config.paused = paused;
        emit_cpi!(PauseChanged { paused, admin: ctx.accounts.admin.key() });
        Ok(())
    }

    pub fn init_escrow(
        ctx: Context<InitEscrow>,
        order_id: [u8; 32],
        listing_id: [u8; 32],
        order_hash: [u8; 32],
        terms_hash: [u8; 32],
        amount: u64,
        // The lister of the marketplace listing the customer chose.
        // accept_listing binds only this key, and only against its listing.
        expected_assistant: Pubkey,
    ) -> Result<()> {
        require!(amount > 0, EscrowError::AmountMismatch);
        require_keys_neq!(expected_assistant, Pubkey::default(), EscrowError::InvalidKey);
        require_keys_neq!(
            expected_assistant,
            ctx.accounts.customer.key(),
            EscrowError::Unauthorized
        );

        let clock = Clock::get()?;
        let escrow = &mut ctx.accounts.escrow;
        escrow.customer = ctx.accounts.customer.key();
        escrow.assistant = Pubkey::default();
        escrow.expected_assistant = expected_assistant;
        escrow.order_id = order_id;
        escrow.listing_id = listing_id;
        escrow.order_hash = order_hash;
        escrow.terms_hash = terms_hash;
        escrow.deliverable_hash = [0u8; 32];
        escrow.usdc_mint = ctx.accounts.usdc_mint.key();
        escrow.amount = amount;
        escrow.state = EscrowState::Initialized;
        escrow.created_at = clock.unix_timestamp;
        escrow.funded_at = 0;
        escrow.accepted_at = 0;
        escrow.delivered_at = 0;
        escrow.disputed_at = 0;
        escrow.resolved_at = 0;
        escrow.bump = ctx.bumps.escrow;

        let event = EscrowEvent {
            escrow: escrow.key(),
            order_id,
            from: EscrowState::Initialized,
            to: EscrowState::Initialized,
            actor: ctx.accounts.customer.key(),
            slot: clock.slot,
        };
        emit_cpi!(event);
        Ok(())
    }

    pub fn fund_escrow(ctx: Context<FundEscrow>) -> Result<()> {
        let escrow = &mut ctx.accounts.escrow;
        require!(escrow.state == EscrowState::Initialized, EscrowError::InvalidStateTransition);
        require!(ctx.accounts.customer_usdc.amount >= escrow.amount, EscrowError::AmountMismatch);

        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.customer_usdc.to_account_info(),
                    to: ctx.accounts.vault_usdc.to_account_info(),
                    authority: ctx.accounts.customer.to_account_info(),
                },
            ),
            escrow.amount,
        )?;

        let prev = escrow.state;
        escrow.state = EscrowState::Funded;
        escrow.funded_at = Clock::get()?.unix_timestamp;

        let transition = transition(escrow, prev, ctx.accounts.customer.key())?;
        let funded = EscrowFunded { escrow: escrow.key(), amount: escrow.amount };
        emit_cpi!(transition);
        emit_cpi!(funded);
        Ok(())
    }

    // The assistant binds to a funded escrow against the real marketplace
    // listing. All listing checks are in the AcceptListing constraints; the
    // listing is then accepted (and closed) by a marketplace CPI signed by this
    // escrow PDA, which is the only way a listing can be accepted.
    pub fn accept_listing(ctx: Context<AcceptListing>) -> Result<()> {
        let (order_id, customer, bump, prev) = {
            let escrow = &ctx.accounts.escrow;
            require!(escrow.state == EscrowState::Funded, EscrowError::InvalidStateTransition);
            require_keys_eq!(escrow.assistant, Pubkey::default(), EscrowError::Unauthorized);
            (escrow.order_id, escrow.customer, escrow.bump, escrow.state)
        };

        let seeds: &[&[u8]] = &[ESCROW_SEED, order_id.as_ref(), customer.as_ref(), &[bump]];
        let signer = &[seeds];
        marketplace::cpi::accept_listing(CpiContext::new_with_signer(
            ctx.accounts.marketplace_program.to_account_info(),
            marketplace::cpi::accounts::AcceptListing {
                taker: ctx.accounts.escrow.to_account_info(),
                config: ctx.accounts.marketplace_config.to_account_info(),
                listing: ctx.accounts.listing.to_account_info(),
                lister: ctx.accounts.assistant.to_account_info(),
                fee_vault_usdc: ctx.accounts.listing_fee_vault.to_account_info(),
                lister_usdc: ctx.accounts.assistant_usdc.to_account_info(),
                token_program: ctx.accounts.token_program.to_account_info(),
                event_authority: ctx.accounts.marketplace_event_authority.to_account_info(),
                program: ctx.accounts.marketplace_program.to_account_info(),
            },
            signer,
        ))?;

        let escrow = &mut ctx.accounts.escrow;
        escrow.assistant = ctx.accounts.assistant.key();
        escrow.state = EscrowState::InProgress;
        escrow.accepted_at = Clock::get()?.unix_timestamp;

        let transition = transition(escrow, prev, ctx.accounts.assistant.key())?;
        emit_cpi!(transition);
        Ok(())
    }

    // Not paused: a delivery protects the assistant from reclaim_expired.
    pub fn mark_delivered(ctx: Context<MarkDelivered>, deliverable_hash: [u8; 32]) -> Result<()> {
        let escrow = &mut ctx.accounts.escrow;
        require!(escrow.state == EscrowState::InProgress, EscrowError::InvalidStateTransition);
        require!(deliverable_hash != [0u8; 32], EscrowError::BadOrderHash);

        // Timer race: after the work timeout the customer may reclaim_expired;
        // a late delivery must not be able to front-run that.
        let now = Clock::get()?.unix_timestamp;
        let deadline = escrow
            .accepted_at
            .checked_add(WORK_TIMEOUT_SECS)
            .ok_or(EscrowError::MathOverflow)?;
        require!(now < deadline, EscrowError::WindowElapsed);

        let prev = escrow.state;
        escrow.state = EscrowState::AwaitingAcceptance;
        escrow.delivered_at = now;
        escrow.deliverable_hash = deliverable_hash;

        let transition = transition(escrow, prev, ctx.accounts.assistant.key())?;
        let delivered = EscrowDelivered {
            escrow: escrow.key(),
            delivered_at: now,
            finalize_eligible_at: now
                .checked_add(CHALLENGE_WINDOW_SECS)
                .ok_or(EscrowError::MathOverflow)?,
            deliverable_hash,
        };
        emit_cpi!(transition);
        emit_cpi!(delivered);
        Ok(())
    }

    pub fn accept_delivery(ctx: Context<AcceptDelivery>) -> Result<()> {
        require!(
            ctx.accounts.escrow.state == EscrowState::AwaitingAcceptance,
            EscrowError::InvalidStateTransition
        );
        let actor = ctx.accounts.customer.key();
        let (transition, finalized) = release_to_assistant(
            &mut ctx.accounts.escrow,
            &ctx.accounts.vault_usdc,
            &ctx.accounts.assistant_usdc,
            &ctx.accounts.token_program,
            FinalizeMode::Manual,
            actor,
        )?;
        emit_cpi!(transition);
        emit_cpi!(finalized);
        Ok(())
    }

    pub fn finalize_optimistic(ctx: Context<FinalizeOptimistic>) -> Result<()> {
        {
            let escrow = &ctx.accounts.escrow;
            require!(
                escrow.state == EscrowState::AwaitingAcceptance,
                EscrowError::InvalidStateTransition
            );
            require!(
                escrow.amount < AFFIRMATIVE_ACCEPT_THRESHOLD_USDC_BASE,
                EscrowError::OverThreshold
            );
            let eligible_at = escrow
                .delivered_at
                .checked_add(CHALLENGE_WINDOW_SECS)
                .ok_or(EscrowError::MathOverflow)?;
            require!(Clock::get()?.unix_timestamp >= eligible_at, EscrowError::WindowNotElapsed);
        }

        let actor = ctx.accounts.cranker.key();
        let (transition, finalized) = release_to_assistant(
            &mut ctx.accounts.escrow,
            &ctx.accounts.vault_usdc,
            &ctx.accounts.assistant_usdc,
            &ctx.accounts.token_program,
            FinalizeMode::Optimistic,
            actor,
        )?;
        emit_cpi!(transition);
        emit_cpi!(finalized);
        Ok(())
    }

    // Not paused: a dispute stops finalize_optimistic from paying out a
    // contested delivery and is a party's protection, not an inflow.
    pub fn dispute_delivery(ctx: Context<DisputeDelivery>) -> Result<()> {
        let escrow = &mut ctx.accounts.escrow;
        let disputer = ctx.accounts.disputer.key();
        require!(
            disputer == escrow.customer || disputer == escrow.assistant,
            EscrowError::Unauthorized
        );

        let now = Clock::get()?.unix_timestamp;
        match escrow.state {
            // Before the work timeout only; after it the customer reclaims.
            EscrowState::InProgress => {
                let deadline = escrow
                    .accepted_at
                    .checked_add(WORK_TIMEOUT_SECS)
                    .ok_or(EscrowError::MathOverflow)?;
                require!(now < deadline, EscrowError::WindowElapsed);
            }
            // Below the threshold the challenge window is final: once it has
            // elapsed only finalize_optimistic applies. At or above the
            // threshold there is no optimistic release, so a dispute (by the
            // customer, or by the assistant as the ghosting-customer fallback)
            // stays available until the customer accepts.
            EscrowState::AwaitingAcceptance => {
                if escrow.amount < AFFIRMATIVE_ACCEPT_THRESHOLD_USDC_BASE {
                    let window_end = escrow
                        .delivered_at
                        .checked_add(CHALLENGE_WINDOW_SECS)
                        .ok_or(EscrowError::MathOverflow)?;
                    require!(now < window_end, EscrowError::WindowElapsed);
                }
            }
            _ => return err!(EscrowError::InvalidStateTransition),
        }

        let prev = escrow.state;
        escrow.state = EscrowState::Disputed;
        escrow.disputed_at = now;

        let transition = transition(escrow, prev, disputer)?;
        let disputed = EscrowDisputed {
            escrow: escrow.key(),
            disputer,
            resolve_deadline: now
                .checked_add(DISPUTE_RESPONSE_WINDOW_SECS)
                .ok_or(EscrowError::MathOverflow)?,
        };
        emit_cpi!(transition);
        emit_cpi!(disputed);
        Ok(())
    }

    // Initialized → Cancelled. Closes the vault (sweeping any donated balance
    // to the customer first) and the escrow PDA; all rent to the customer.
    pub fn cancel_pre_fund(ctx: Context<CancelPreFund>) -> Result<()> {
        let escrow = &mut ctx.accounts.escrow;
        require!(escrow.state == EscrowState::Initialized, EscrowError::InvalidStateTransition);

        let prev = escrow.state;
        sweep_and_close_vault(
            escrow,
            &ctx.accounts.vault_usdc,
            &ctx.accounts.customer_usdc.to_account_info(),
            &ctx.accounts.customer.to_account_info(),
            &ctx.accounts.token_program,
        )?;
        escrow.state = EscrowState::Cancelled;
        escrow.resolved_at = Clock::get()?.unix_timestamp;

        let transition = transition(escrow, prev, ctx.accounts.customer.key())?;
        emit_cpi!(transition);
        Ok(())
    }

    // Funded → Cancelled. The customer may exit before any assistant accepts:
    // full vault balance refunded, vault and escrow PDA closed, rent back.
    pub fn cancel_pre_progress(ctx: Context<CancelPreProgress>) -> Result<()> {
        let escrow = &mut ctx.accounts.escrow;
        require!(escrow.state == EscrowState::Funded, EscrowError::InvalidStateTransition);

        let prev = escrow.state;
        let refunded = ctx.accounts.vault_usdc.amount;
        sweep_and_close_vault(
            escrow,
            &ctx.accounts.vault_usdc,
            &ctx.accounts.customer_usdc.to_account_info(),
            &ctx.accounts.customer.to_account_info(),
            &ctx.accounts.token_program,
        )?;
        escrow.state = EscrowState::Cancelled;
        escrow.resolved_at = Clock::get()?.unix_timestamp;

        let transition = transition(escrow, prev, ctx.accounts.customer.key())?;
        let refund = EscrowRefunded { escrow: escrow.key(), amount: refunded };
        emit_cpi!(transition);
        emit_cpi!(refund);
        Ok(())
    }

    // Disputed → Refunded | Completed. Only the dispute program's resolver PDA
    // can sign this (see ResolveDispute), so the ruling always comes from the
    // dispute program (mediator today, jury later) and never from a party.
    pub fn resolve_dispute(ctx: Context<ResolveDispute>, refund_customer: bool) -> Result<()> {
        let escrow = &mut ctx.accounts.escrow;
        require!(escrow.state == EscrowState::Disputed, EscrowError::InvalidStateTransition);
        let now = Clock::get()?.unix_timestamp;
        let deadline = escrow
            .disputed_at
            .checked_add(DISPUTE_RESPONSE_WINDOW_SECS)
            .ok_or(EscrowError::MathOverflow)?;
        // After the window only expire_dispute applies; no race with it.
        require!(now < deadline, EscrowError::WindowElapsed);

        let prev = escrow.state;
        let amount = ctx.accounts.vault_usdc.amount;
        pay_from_vault(
            escrow,
            &ctx.accounts.vault_usdc,
            &ctx.accounts.destination_usdc.to_account_info(),
            &ctx.accounts.token_program,
            amount,
        )?;

        escrow.state = if refund_customer {
            EscrowState::Refunded
        } else {
            EscrowState::Completed
        };
        escrow.resolved_at = now;

        let transition = transition(escrow, prev, ctx.accounts.resolver.key())?;
        let resolved = EscrowResolved { escrow: escrow.key(), refund_customer, amount };
        emit_cpi!(transition);
        emit_cpi!(resolved);
        Ok(())
    }

    // Disputed → Refunded once DISPUTE_RESPONSE_WINDOW_SECS has elapsed with no
    // ruling (doc §5: the dispute program has this window before defaulting to
    // refund). Permissionless; the payout is pinned to the customer.
    pub fn expire_dispute(ctx: Context<ExpireDispute>) -> Result<()> {
        let escrow = &mut ctx.accounts.escrow;
        require!(escrow.state == EscrowState::Disputed, EscrowError::InvalidStateTransition);
        let now = Clock::get()?.unix_timestamp;
        let deadline = escrow
            .disputed_at
            .checked_add(DISPUTE_RESPONSE_WINDOW_SECS)
            .ok_or(EscrowError::MathOverflow)?;
        require!(now >= deadline, EscrowError::WindowNotElapsed);

        let prev = escrow.state;
        let amount = ctx.accounts.vault_usdc.amount;
        pay_from_vault(
            escrow,
            &ctx.accounts.vault_usdc,
            &ctx.accounts.customer_usdc.to_account_info(),
            &ctx.accounts.token_program,
            amount,
        )?;
        escrow.state = EscrowState::Refunded;
        escrow.resolved_at = now;

        let transition = transition(escrow, prev, ctx.accounts.cranker.key())?;
        let refund = EscrowRefunded { escrow: escrow.key(), amount };
        emit_cpi!(transition);
        emit_cpi!(refund);
        Ok(())
    }

    // InProgress → Refunded once the assistant has missed WORK_TIMEOUT_SECS.
    pub fn reclaim_expired(ctx: Context<ReclaimExpired>) -> Result<()> {
        let escrow = &mut ctx.accounts.escrow;
        require!(escrow.state == EscrowState::InProgress, EscrowError::InvalidStateTransition);

        let now = Clock::get()?.unix_timestamp;
        let deadline = escrow
            .accepted_at
            .checked_add(WORK_TIMEOUT_SECS)
            .ok_or(EscrowError::MathOverflow)?;
        require!(now >= deadline, EscrowError::WindowNotElapsed);

        let prev = escrow.state;
        let amount = ctx.accounts.vault_usdc.amount;
        pay_from_vault(
            escrow,
            &ctx.accounts.vault_usdc,
            &ctx.accounts.customer_usdc.to_account_info(),
            &ctx.accounts.token_program,
            amount,
        )?;
        escrow.state = EscrowState::Refunded;
        escrow.resolved_at = now;

        let transition = transition(escrow, prev, ctx.accounts.customer.key())?;
        let reclaimed = EscrowReclaimed { escrow: escrow.key(), amount, deadline };
        emit_cpi!(transition);
        emit_cpi!(reclaimed);
        Ok(())
    }

    // Permissionless crank for the terminal states that leave accounts open
    // (Completed, Refunded): sweeps any residual vault balance to the party
    // that was paid, closes the vault, and closes the escrow PDA. All rent goes
    // to the customer, who paid it at init.
    pub fn close_settled(ctx: Context<CloseSettled>) -> Result<()> {
        let escrow = &mut ctx.accounts.escrow;
        require!(
            escrow.state == EscrowState::Completed || escrow.state == EscrowState::Refunded,
            EscrowError::InvalidStateTransition
        );
        sweep_and_close_vault(
            escrow,
            &ctx.accounts.vault_usdc,
            &ctx.accounts.recipient_usdc.to_account_info(),
            &ctx.accounts.customer.to_account_info(),
            &ctx.accounts.token_program,
        )?;
        let closed = EscrowClosed {
            escrow: escrow.key(),
            order_id: escrow.order_id,
            actor: ctx.accounts.cranker.key(),
        };
        emit_cpi!(closed);
        Ok(())
    }
}

fn transition(escrow: &Account<Escrow>, from: EscrowState, actor: Pubkey) -> Result<EscrowEvent> {
    Ok(EscrowEvent {
        escrow: escrow.key(),
        order_id: escrow.order_id,
        from,
        to: escrow.state,
        actor,
        slot: Clock::get()?.slot,
    })
}

fn escrow_seeds(escrow: &Escrow) -> ([u8; 32], Pubkey, [u8; 1]) {
    (escrow.order_id, escrow.customer, [escrow.bump])
}

fn pay_from_vault<'info>(
    escrow: &Account<'info, Escrow>,
    vault_usdc: &Account<'info, TokenAccount>,
    destination: &AccountInfo<'info>,
    token_program: &Program<'info, Token>,
    amount: u64,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    let (order_id, customer, bump) = escrow_seeds(escrow);
    let seeds: &[&[u8]] = &[ESCROW_SEED, order_id.as_ref(), customer.as_ref(), &bump];
    token::transfer(
        CpiContext::new_with_signer(
            token_program.to_account_info(),
            Transfer {
                from: vault_usdc.to_account_info(),
                to: destination.clone(),
                authority: escrow.to_account_info(),
            },
            &[seeds],
        ),
        amount,
    )
}

// Sweep the FULL vault balance to `sweep_to`, then close the vault with its
// rent to `rent_to`.
fn sweep_and_close_vault<'info>(
    escrow: &Account<'info, Escrow>,
    vault_usdc: &Account<'info, TokenAccount>,
    sweep_to: &AccountInfo<'info>,
    rent_to: &AccountInfo<'info>,
    token_program: &Program<'info, Token>,
) -> Result<()> {
    pay_from_vault(escrow, vault_usdc, sweep_to, token_program, vault_usdc.amount)?;
    let (order_id, customer, bump) = escrow_seeds(escrow);
    let seeds: &[&[u8]] = &[ESCROW_SEED, order_id.as_ref(), customer.as_ref(), &bump];
    token::close_account(CpiContext::new_with_signer(
        token_program.to_account_info(),
        CloseAccount {
            account: vault_usdc.to_account_info(),
            destination: rent_to.clone(),
            authority: escrow.to_account_info(),
        },
        &[seeds],
    ))
}

// Pays the full vault to the assistant and returns the events to emit.
fn release_to_assistant<'info>(
    escrow: &mut Account<'info, Escrow>,
    vault_usdc: &Account<'info, TokenAccount>,
    assistant_usdc: &Account<'info, TokenAccount>,
    token_program: &Program<'info, Token>,
    mode: FinalizeMode,
    actor: Pubkey,
) -> Result<(EscrowEvent, EscrowFinalized)> {
    let prev = escrow.state;
    let amount = vault_usdc.amount;
    pay_from_vault(escrow, vault_usdc, &assistant_usdc.to_account_info(), token_program, amount)?;

    escrow.state = EscrowState::Completed;
    escrow.resolved_at = Clock::get()?.unix_timestamp;

    Ok((transition(escrow, prev, actor)?, EscrowFinalized { escrow: escrow.key(), amount, mode }))
}

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(
        init,
        payer = authority,
        space = 8 + EscrowConfig::INIT_SPACE,
        seeds = [CONFIG_SEED],
        bump
    )]
    pub config: Account<'info, EscrowConfig>,
    pub usdc_mint: Account<'info, Mint>,
    #[account(
        constraint = program.programdata_address()? == Some(program_data.key())
            @ EscrowError::Unauthorized
    )]
    pub program: Program<'info, ThisProgram>,
    #[account(
        constraint = program_data.upgrade_authority_address == Some(authority.key())
            @ EscrowError::Unauthorized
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
        has_one = admin @ EscrowError::Unauthorized,
    )]
    pub config: Account<'info, EscrowConfig>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct AcceptAdmin<'info> {
    pub new_admin: Signer<'info>,
    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        constraint = config.pending_admin == new_admin.key() @ EscrowError::Unauthorized,
    )]
    pub config: Account<'info, EscrowConfig>,
}

#[event_cpi]
#[derive(Accounts)]
#[instruction(order_id: [u8; 32])]
pub struct InitEscrow<'info> {
    #[account(mut)]
    pub customer: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, constraint = !config.paused @ EscrowError::Paused)]
    pub config: Account<'info, EscrowConfig>,
    #[account(
        init,
        payer = customer,
        space = 8 + Escrow::INIT_SPACE,
        seeds = [ESCROW_SEED, order_id.as_ref(), customer.key().as_ref()],
        bump
    )]
    pub escrow: Account<'info, Escrow>,
    #[account(address = config.usdc_mint @ EscrowError::WrongMint)]
    pub usdc_mint: Account<'info, Mint>,
    // init_if_needed: the vault ATA address is predictable and anyone can
    // create an ATA, so a plain `init` could be front-run into failure. Mint
    // and authority are still enforced on an existing account.
    #[account(
        init_if_needed,
        payer = customer,
        associated_token::mint = usdc_mint,
        associated_token::authority = escrow
    )]
    pub vault_usdc: Account<'info, TokenAccount>,
    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct FundEscrow<'info> {
    #[account(mut)]
    pub customer: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, constraint = !config.paused @ EscrowError::Paused)]
    pub config: Account<'info, EscrowConfig>,
    #[account(
        mut,
        seeds = [ESCROW_SEED, escrow.order_id.as_ref(), customer.key().as_ref()],
        bump = escrow.bump,
        has_one = customer @ EscrowError::Unauthorized,
    )]
    pub escrow: Account<'info, Escrow>,
    #[account(mut, token::mint = escrow.usdc_mint, token::authority = customer)]
    pub customer_usdc: Account<'info, TokenAccount>,
    #[account(
        mut,
        associated_token::mint = escrow.usdc_mint,
        associated_token::authority = escrow
    )]
    pub vault_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct AcceptListing<'info> {
    // The lister; receives the refunded listing fee and the listing rent.
    #[account(mut)]
    pub assistant: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, constraint = !config.paused @ EscrowError::Paused)]
    pub config: Box<Account<'info, EscrowConfig>>,
    #[account(
        mut,
        seeds = [ESCROW_SEED, escrow.order_id.as_ref(), escrow.customer.as_ref()],
        bump = escrow.bump,
        constraint = escrow.expected_assistant == assistant.key() @ EscrowError::Unauthorized,
    )]
    pub escrow: Box<Account<'info, Escrow>>,
    // Account<Listing> enforces owner == marketplace program + discriminator.
    // The PDA seeds (listing_id, lister) plus these checks pin the exact
    // listing the customer selected: same id, same lister, same price, same
    // mint, still open.
    #[account(
        mut,
        constraint = listing.lister == assistant.key() @ EscrowError::ListingMismatch,
        constraint = listing.listing_id == escrow.listing_id @ EscrowError::ListingMismatch,
        constraint = listing.price_usdc_base == escrow.amount @ EscrowError::AmountMismatch,
        constraint = listing.usdc_mint == escrow.usdc_mint @ EscrowError::WrongMint,
        constraint = listing.state == ListingState::Open @ EscrowError::ListingMismatch,
    )]
    pub listing: Box<Account<'info, Listing>>,
    /// CHECK: the marketplace config; validated by the marketplace program
    /// (seeds, and its own pause flag).
    pub marketplace_config: UncheckedAccount<'info>,
    /// CHECK: the listing's fee vault; validated by the marketplace program
    /// (token::mint = listing.usdc_mint, token::authority = listing).
    #[account(mut)]
    pub listing_fee_vault: UncheckedAccount<'info>,
    /// CHECK: the assistant's USDC account for the fee refund; validated by the
    /// marketplace program (token::authority = listing.lister).
    #[account(mut)]
    pub assistant_usdc: UncheckedAccount<'info>,
    /// CHECK: the marketplace program's event authority PDA; validated by the
    /// marketplace program.
    #[account(seeds = [b"__event_authority"], bump, seeds::program = marketplace_program.key())]
    pub marketplace_event_authority: UncheckedAccount<'info>,
    pub marketplace_program: Program<'info, Marketplace>,
    pub token_program: Program<'info, Token>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct MarkDelivered<'info> {
    pub assistant: Signer<'info>,
    #[account(
        mut,
        seeds = [ESCROW_SEED, escrow.order_id.as_ref(), escrow.customer.as_ref()],
        bump = escrow.bump,
        has_one = assistant @ EscrowError::Unauthorized,
    )]
    pub escrow: Account<'info, Escrow>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct AcceptDelivery<'info> {
    pub customer: Signer<'info>,
    #[account(
        mut,
        seeds = [ESCROW_SEED, escrow.order_id.as_ref(), escrow.customer.as_ref()],
        bump = escrow.bump,
        has_one = customer @ EscrowError::Unauthorized,
    )]
    pub escrow: Account<'info, Escrow>,
    #[account(
        mut,
        associated_token::mint = escrow.usdc_mint,
        associated_token::authority = escrow
    )]
    pub vault_usdc: Account<'info, TokenAccount>,
    // AUDIT-001 C-1: payout destination pinned to the recorded assistant.
    #[account(mut, token::mint = escrow.usdc_mint, token::authority = escrow.assistant)]
    pub assistant_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct FinalizeOptimistic<'info> {
    /// Cranker — any signer. No identity check beyond paying fees.
    pub cranker: Signer<'info>,
    #[account(
        mut,
        seeds = [ESCROW_SEED, escrow.order_id.as_ref(), escrow.customer.as_ref()],
        bump = escrow.bump,
    )]
    pub escrow: Account<'info, Escrow>,
    #[account(
        mut,
        associated_token::mint = escrow.usdc_mint,
        associated_token::authority = escrow
    )]
    pub vault_usdc: Account<'info, TokenAccount>,
    // AUDIT-001 C-1: a permissionless cranker cannot redirect the payout.
    #[account(mut, token::mint = escrow.usdc_mint, token::authority = escrow.assistant)]
    pub assistant_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct DisputeDelivery<'info> {
    pub disputer: Signer<'info>,
    #[account(
        mut,
        seeds = [ESCROW_SEED, escrow.order_id.as_ref(), escrow.customer.as_ref()],
        bump = escrow.bump,
    )]
    pub escrow: Account<'info, Escrow>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct CancelPreFund<'info> {
    #[account(mut)]
    pub customer: Signer<'info>,
    #[account(
        mut,
        close = customer,
        seeds = [ESCROW_SEED, escrow.order_id.as_ref(), customer.key().as_ref()],
        bump = escrow.bump,
        has_one = customer @ EscrowError::Unauthorized,
    )]
    pub escrow: Account<'info, Escrow>,
    #[account(
        mut,
        associated_token::mint = escrow.usdc_mint,
        associated_token::authority = escrow
    )]
    pub vault_usdc: Account<'info, TokenAccount>,
    #[account(mut, token::mint = escrow.usdc_mint, token::authority = customer)]
    pub customer_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct CancelPreProgress<'info> {
    #[account(mut)]
    pub customer: Signer<'info>,
    #[account(
        mut,
        close = customer,
        seeds = [ESCROW_SEED, escrow.order_id.as_ref(), customer.key().as_ref()],
        bump = escrow.bump,
        has_one = customer @ EscrowError::Unauthorized,
    )]
    pub escrow: Account<'info, Escrow>,
    #[account(
        mut,
        associated_token::mint = escrow.usdc_mint,
        associated_token::authority = escrow
    )]
    pub vault_usdc: Account<'info, TokenAccount>,
    #[account(mut, token::mint = escrow.usdc_mint, token::authority = customer)]
    pub customer_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[event_cpi]
#[derive(Accounts)]
#[instruction(refund_customer: bool)]
pub struct ResolveDispute<'info> {
    // Only the dispute program can produce this signature (invoke_signed with
    // seeds [b"resolver"] under DISPUTE_PROGRAM_ID).
    #[account(seeds = [RESOLVER_SEED], bump, seeds::program = DISPUTE_PROGRAM_ID)]
    pub resolver: Signer<'info>,
    #[account(
        mut,
        seeds = [ESCROW_SEED, escrow.order_id.as_ref(), escrow.customer.as_ref()],
        bump = escrow.bump,
    )]
    pub escrow: Account<'info, Escrow>,
    #[account(
        mut,
        associated_token::mint = escrow.usdc_mint,
        associated_token::authority = escrow
    )]
    pub vault_usdc: Account<'info, TokenAccount>,
    // F4: only the receiving party's account is needed, pinned by the ruling.
    #[account(
        mut,
        token::mint = escrow.usdc_mint,
        constraint = destination_usdc.owner == escrow.payee(refund_customer)
            @ EscrowError::Unauthorized,
    )]
    pub destination_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct ExpireDispute<'info> {
    pub cranker: Signer<'info>,
    #[account(
        mut,
        seeds = [ESCROW_SEED, escrow.order_id.as_ref(), escrow.customer.as_ref()],
        bump = escrow.bump,
    )]
    pub escrow: Account<'info, Escrow>,
    #[account(
        mut,
        associated_token::mint = escrow.usdc_mint,
        associated_token::authority = escrow
    )]
    pub vault_usdc: Account<'info, TokenAccount>,
    #[account(mut, token::mint = escrow.usdc_mint, token::authority = escrow.customer)]
    pub customer_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct ReclaimExpired<'info> {
    pub customer: Signer<'info>,
    #[account(
        mut,
        seeds = [ESCROW_SEED, escrow.order_id.as_ref(), customer.key().as_ref()],
        bump = escrow.bump,
        has_one = customer @ EscrowError::Unauthorized,
    )]
    pub escrow: Account<'info, Escrow>,
    #[account(
        mut,
        associated_token::mint = escrow.usdc_mint,
        associated_token::authority = escrow
    )]
    pub vault_usdc: Account<'info, TokenAccount>,
    #[account(mut, token::mint = escrow.usdc_mint, token::authority = escrow.customer)]
    pub customer_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct CloseSettled<'info> {
    pub cranker: Signer<'info>,
    #[account(
        mut,
        close = customer,
        seeds = [ESCROW_SEED, escrow.order_id.as_ref(), escrow.customer.as_ref()],
        bump = escrow.bump,
    )]
    pub escrow: Account<'info, Escrow>,
    /// CHECK: rent recipient; pinned to the escrow's customer.
    #[account(mut, address = escrow.customer @ EscrowError::Unauthorized)]
    pub customer: UncheckedAccount<'info>,
    #[account(
        mut,
        associated_token::mint = escrow.usdc_mint,
        associated_token::authority = escrow
    )]
    pub vault_usdc: Account<'info, TokenAccount>,
    // Residual-balance destination: the party that was paid out.
    #[account(
        mut,
        token::mint = escrow.usdc_mint,
        constraint = recipient_usdc.owner == escrow.payee(escrow.state == EscrowState::Refunded)
            @ EscrowError::Unauthorized,
    )]
    pub recipient_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[account]
#[derive(InitSpace)]
pub struct EscrowConfig {
    pub admin: Pubkey,
    // Proposed by propose_admin; default when no transfer is pending.
    pub pending_admin: Pubkey,
    pub usdc_mint: Pubkey,
    // Blocks init_escrow, fund_escrow and accept_listing only.
    pub paused: bool,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Escrow {
    pub customer: Pubkey,
    // Zero until accept_listing.
    pub assistant: Pubkey,
    // The lister of the selected marketplace listing; the only key that can
    // accept, and only against that listing.
    pub expected_assistant: Pubkey,
    pub order_id: [u8; 32],
    // The marketplace listing this order is bound to.
    pub listing_id: [u8; 32],
    pub order_hash: [u8; 32],
    pub terms_hash: [u8; 32],
    // Set by mark_delivered: hash of the off-chain deliverable / proof.
    pub deliverable_hash: [u8; 32],
    pub usdc_mint: Pubkey,
    pub amount: u64,
    pub state: EscrowState,
    pub created_at: i64,
    pub funded_at: i64,
    pub accepted_at: i64,
    pub delivered_at: i64,
    pub disputed_at: i64,
    pub resolved_at: i64,
    pub bump: u8,
}

impl Escrow {
    // The party a payout goes to: the customer on refund, else the assistant.
    pub fn payee(&self, refund_customer: bool) -> Pubkey {
        if refund_customer {
            self.customer
        } else {
            self.assistant
        }
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum EscrowState {
    Initialized,
    Funded,
    InProgress,
    AwaitingAcceptance,
    Completed,
    Disputed,
    Refunded,
    Cancelled,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub enum FinalizeMode {
    Manual,
    Optimistic,
}

// Every escrow event names the escrow account first, so an indexer never has
// to infer it from order_id (which a customer may reuse after close_settled).

#[event]
pub struct EscrowEvent {
    pub escrow: Pubkey,
    pub order_id: [u8; 32],
    pub from: EscrowState,
    pub to: EscrowState,
    pub actor: Pubkey,
    pub slot: u64,
}

#[event]
pub struct EscrowFunded {
    pub escrow: Pubkey,
    pub amount: u64,
}

#[event]
pub struct EscrowDelivered {
    pub escrow: Pubkey,
    pub delivered_at: i64,
    pub finalize_eligible_at: i64,
    pub deliverable_hash: [u8; 32],
}

#[event]
pub struct EscrowFinalized {
    pub escrow: Pubkey,
    pub amount: u64,
    pub mode: FinalizeMode,
}

#[event]
pub struct EscrowDisputed {
    pub escrow: Pubkey,
    pub disputer: Pubkey,
    pub resolve_deadline: i64,
}

#[event]
pub struct EscrowResolved {
    pub escrow: Pubkey,
    pub refund_customer: bool,
    pub amount: u64,
}

#[event]
pub struct EscrowRefunded {
    pub escrow: Pubkey,
    pub amount: u64,
}

#[event]
pub struct EscrowReclaimed {
    pub escrow: Pubkey,
    pub amount: u64,
    pub deadline: i64,
}

#[event]
pub struct EscrowClosed {
    pub escrow: Pubkey,
    pub order_id: [u8; 32],
    pub actor: Pubkey,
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

// Error codes are stable (6000 + index). 6004 was EscrowFrozen (never raised:
// the frozen flag was never set) and is reused for Paused.
#[error_code]
pub enum EscrowError {
    #[msg("State transition not allowed for the current escrow state")]
    InvalidStateTransition,
    #[msg("Signer not authorized for this action")]
    Unauthorized,
    #[msg("Amount mismatch or zero")]
    AmountMismatch,
    #[msg("Time window has not elapsed yet")]
    WindowNotElapsed,
    #[msg("The escrow program is paused for new orders; exits and settlement stay open")]
    Paused,
    #[msg("Order amount is at or above the affirmative-acceptance threshold; explicit accept required")]
    OverThreshold,
    #[msg("Hash is zero or mismatched")]
    BadOrderHash,
    #[msg("Math overflow")]
    MathOverflow,
    #[msg("Time window for this action has elapsed")]
    WindowElapsed,
    #[msg("Mint is not the configured USDC mint")]
    WrongMint,
    #[msg("Listing does not match this escrow (lister, listing_id or state)")]
    ListingMismatch,
    #[msg("Key must not be the default (all-zero) pubkey")]
    InvalidKey,
}

#[cfg(test)]
mod tests {
    use super::*;
    use anchor_lang::Discriminator;

    #[test]
    fn marketplace_pins_this_program() {
        assert_eq!(marketplace::ESCROW_PROGRAM_ID, crate::ID);
        assert_eq!(marketplace::escrow_account_discriminator(), Escrow::DISCRIMINATOR);
    }

    #[test]
    fn payee_follows_ruling() {
        let mut e = Escrow {
            customer: Pubkey::new_unique(),
            assistant: Pubkey::new_unique(),
            expected_assistant: Pubkey::default(),
            order_id: [0; 32],
            listing_id: [0; 32],
            order_hash: [0; 32],
            terms_hash: [0; 32],
            deliverable_hash: [0; 32],
            usdc_mint: Pubkey::default(),
            amount: 1,
            state: EscrowState::Disputed,
            created_at: 0,
            funded_at: 0,
            accepted_at: 0,
            delivered_at: 0,
            disputed_at: 0,
            resolved_at: 0,
            bump: 0,
        };
        assert_eq!(e.payee(true), e.customer);
        assert_eq!(e.payee(false), e.assistant);
        e.assistant = e.customer;
        assert_eq!(e.payee(false), e.customer);
    }
}

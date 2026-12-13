// CONTRACT-003: Collateral program.
//
// Scope: deposit, withdraw, and dispute locks. `slash` returns SlashHalted
// unconditionally:
//
//   - ADV-F-005 explicitly halts slashing logic until the slashing spec
//     is written *and* Legal-reviewed.
//   - LEGAL-001 is currently deferred (DEFER-LEGAL-001), so the
//     Legal-review prerequisite cannot be cleared.
//
// Draft spec: docs/architecture/slashing-spec.md.
//
// CONTRACT-004:
//   - USDC mint pinned via CollateralConfig (set once by the upgrade
//     authority); a wrong-mint init can no longer brick the collateral PDA.
//   - total_withdrawn tracked, so the accounting reflects withdrawals.
//   - lock_for_dispute / unlock_for_dispute, callable only by the dispute
//     program's resolver PDA. Each lock is a CollateralLock PDA keyed by
//     (collateral, case); withdraw is refused while any lock is open. Locking
//     does not move funds and does not slash.
//
// CONTRACT-005:
//   - CollateralConfig gains an admin (SEC-F-006, two-step transfer SEC-F-002)
//     and a pause flag (SEC-F-001) that blocks deposit only. withdraw (down to
//     the locked amount), lock and unlock are never paused.
//   - SEC-F-004: a lock records the escrow amount capped at the vault balance
//     at lock time. withdraw is allowed while locks are open, down to the sum
//     of open locks (locked_amount); unlock subtracts the recorded amount.
//   - SEC-F-008: slash checks the caller is the dispute resolver PDA, then
//     still returns SlashHalted.
//   - Events go through emit_cpi!.
//
// declare_id placeholder — see ADV-F-014.

use anchor_lang::prelude::*;
// Imported by alias: Anchor 0.30.1 IDL build resolves Program<'info, T> by T's last path segment.
use crate::program::Collateral as ThisProgram;
use anchor_spl::{
    associated_token::AssociatedToken,
    token::{self, Mint, Token, TokenAccount, Transfer},
};

declare_id!("kCTNgAZvUwQ86jPqbo3sxf7xLrTB6ryZSthF2m4jgcH");

pub const CONFIG_SEED: &[u8] = b"config";
pub const COLLATERAL_SEED: &[u8] = b"collateral";
pub const LOCK_SEED: &[u8] = b"lock";
pub const RESOLVER_SEED: &[u8] = b"resolver";

// The dispute program. Hard-coded (not a crate dependency) because the dispute
// crate depends on this one; dispute's unit tests assert it equals dispute::ID
// (kCLGnAmRLzKuESNXy59dmA5ry3c2ZKwP7RSfv5bj5LZ).
pub const DISPUTE_PROGRAM_ID: Pubkey = Pubkey::new_from_array([
    11, 16, 201, 201, 219, 14, 70, 191, 104, 102, 37, 5, 193, 107, 156, 128, 136, 140, 136, 42,
    148, 94, 109, 12, 211, 205, 255, 87, 111, 236, 225, 110,
]);

#[program]
pub mod collateral {
    use super::*;

    pub fn initialize_config(ctx: Context<InitializeConfig>, admin: Pubkey) -> Result<()> {
        require_keys_neq!(admin, Pubkey::default(), CollateralError::InvalidKey);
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

    // SEC-F-001. Pause blocks deposit only.
    pub fn set_paused(ctx: Context<AdminOnly>, paused: bool) -> Result<()> {
        ctx.accounts.config.paused = paused;
        emit_cpi!(PauseChanged { paused, admin: ctx.accounts.admin.key() });
        Ok(())
    }

    pub fn init_collateral(ctx: Context<InitCollateral>) -> Result<()> {
        let collateral = &mut ctx.accounts.collateral;
        collateral.assistant = ctx.accounts.assistant.key();
        collateral.usdc_mint = ctx.accounts.usdc_mint.key();
        collateral.total_deposited = 0;
        collateral.total_withdrawn = 0;
        collateral.total_slashed = 0;
        collateral.locked_amount = 0;
        collateral.lock_count = 0;
        collateral.pending_slash_amount = 0;
        collateral.pending_slash_started_at = 0;
        collateral.pending_slash_dispute_id = [0u8; 32];
        collateral.bump = ctx.bumps.collateral;
        Ok(())
    }

    pub fn deposit(ctx: Context<Deposit>, amount: u64) -> Result<()> {
        require!(amount > 0, CollateralError::AmountMismatch);
        require!(
            ctx.accounts.collateral.pending_slash_amount == 0,
            CollateralError::SlashPending
        );

        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.assistant_usdc.to_account_info(),
                    to: ctx.accounts.vault_usdc.to_account_info(),
                    authority: ctx.accounts.assistant.to_account_info(),
                },
            ),
            amount,
        )?;

        let collateral = &mut ctx.accounts.collateral;
        collateral.total_deposited = collateral
            .total_deposited
            .checked_add(amount)
            .ok_or(CollateralError::MathOverflow)?;

        let deposited = CollateralDeposited {
            assistant: collateral.assistant,
            amount,
            new_balance: ctx
                .accounts
                .vault_usdc
                .amount
                .checked_add(amount)
                .ok_or(CollateralError::MathOverflow)?,
        };
        emit_cpi!(deposited);
        Ok(())
    }

    pub fn withdraw(ctx: Context<Withdraw>, amount: u64) -> Result<()> {
        require!(amount > 0, CollateralError::AmountMismatch);
        let collateral = &mut ctx.accounts.collateral;
        require!(collateral.pending_slash_amount == 0, CollateralError::SlashPending);
        let balance = ctx.accounts.vault_usdc.amount;
        require!(balance >= amount, CollateralError::InsufficientBalance);
        // SEC-F-004: collateral backing open disputes stays; the rest may leave.
        let remaining = balance - amount;
        require!(remaining >= collateral.locked_amount, CollateralError::Locked);

        // Per-active-order minimum balance is not implemented; an assistant
        // can always withdraw what open disputes do not lock (pre-slash posture).

        let assistant = collateral.assistant;
        let bump = collateral.bump;
        let seeds: &[&[u8]] = &[COLLATERAL_SEED, assistant.as_ref(), &[bump]];
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.vault_usdc.to_account_info(),
                    to: ctx.accounts.assistant_usdc.to_account_info(),
                    authority: collateral.to_account_info(),
                },
                &[seeds],
            ),
            amount,
        )?;

        collateral.total_withdrawn = collateral
            .total_withdrawn
            .checked_add(amount)
            .ok_or(CollateralError::MathOverflow)?;

        let withdrawn = CollateralWithdrawn { assistant, amount, new_balance: remaining };
        emit_cpi!(withdrawn);
        Ok(())
    }

    // Called by the dispute program (resolver PDA) when a case is opened
    // against this assistant. `case` is the dispute case PDA; one lock per case.
    // `amount` is the escrow amount; the lock records it capped at the vault
    // balance, so one lock never claims more than the account holds.
    pub fn lock_for_dispute(ctx: Context<LockForDispute>, amount: u64, case: Pubkey) -> Result<()> {
        let amount = amount.min(ctx.accounts.vault_usdc.amount);
        let collateral = &mut ctx.accounts.collateral;
        collateral.locked_amount = collateral
            .locked_amount
            .checked_add(amount)
            .ok_or(CollateralError::MathOverflow)?;
        collateral.lock_count = collateral
            .lock_count
            .checked_add(1)
            .ok_or(CollateralError::MathOverflow)?;

        let lock = &mut ctx.accounts.lock;
        lock.collateral = collateral.key();
        lock.case = case;
        lock.amount = amount;
        lock.payer = ctx.accounts.payer.key();
        lock.locked_at = Clock::get()?.unix_timestamp;
        lock.bump = ctx.bumps.lock;

        let locked = CollateralLocked {
            assistant: collateral.assistant,
            case,
            amount,
            locked_amount: collateral.locked_amount,
            lock_count: collateral.lock_count,
        };
        emit_cpi!(locked);
        Ok(())
    }

    // Called by the dispute program (resolver PDA) when the case settles or
    // times out. Closes the lock PDA (rent to whoever paid for it).
    pub fn unlock_for_dispute(ctx: Context<UnlockForDispute>) -> Result<()> {
        let amount = ctx.accounts.lock.amount;
        let case = ctx.accounts.lock.case;
        let collateral = &mut ctx.accounts.collateral;
        collateral.locked_amount = collateral
            .locked_amount
            .checked_sub(amount)
            .ok_or(CollateralError::MathOverflow)?;
        collateral.lock_count = collateral
            .lock_count
            .checked_sub(1)
            .ok_or(CollateralError::MathOverflow)?;

        let unlocked = CollateralUnlocked {
            assistant: collateral.assistant,
            case,
            amount,
            locked_amount: collateral.locked_amount,
            lock_count: collateral.lock_count,
        };
        emit_cpi!(unlocked);
        Ok(())
    }

    // ------------------------------------------------------------------
    // SLASH — halted under ADV-F-005. Only the dispute resolver PDA passes
    // the account checks (SEC-F-008); even then it returns SlashHalted until
    // the slashing spec is finalized and Legal-reviewed. The signature is kept
    // so dispute program developers can see the intended interface.
    // ------------------------------------------------------------------
    pub fn slash(_ctx: Context<Slash>, _amount: u64, _dispute_id: [u8; 32]) -> Result<()> {
        Err(CollateralError::SlashHalted.into())
    }
}

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(
        init,
        payer = authority,
        space = 8 + CollateralConfig::INIT_SPACE,
        seeds = [CONFIG_SEED],
        bump
    )]
    pub config: Account<'info, CollateralConfig>,
    pub usdc_mint: Account<'info, Mint>,
    #[account(
        constraint = program.programdata_address()? == Some(program_data.key())
            @ CollateralError::Unauthorized
    )]
    pub program: Program<'info, ThisProgram>,
    #[account(
        constraint = program_data.upgrade_authority_address == Some(authority.key())
            @ CollateralError::Unauthorized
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
        has_one = admin @ CollateralError::Unauthorized,
    )]
    pub config: Account<'info, CollateralConfig>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct AcceptAdmin<'info> {
    pub new_admin: Signer<'info>,
    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        constraint = config.pending_admin == new_admin.key() @ CollateralError::Unauthorized,
    )]
    pub config: Account<'info, CollateralConfig>,
}

#[derive(Accounts)]
pub struct InitCollateral<'info> {
    #[account(mut)]
    pub assistant: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, CollateralConfig>,
    #[account(
        init,
        payer = assistant,
        space = 8 + Collateral::INIT_SPACE,
        seeds = [COLLATERAL_SEED, assistant.key().as_ref()],
        bump
    )]
    pub collateral: Account<'info, Collateral>,
    #[account(address = config.usdc_mint @ CollateralError::WrongMint)]
    pub usdc_mint: Account<'info, Mint>,
    // init_if_needed: the vault ATA can be pre-created by anyone.
    #[account(
        init_if_needed,
        payer = assistant,
        associated_token::mint = usdc_mint,
        associated_token::authority = collateral
    )]
    pub vault_usdc: Account<'info, TokenAccount>,
    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct Deposit<'info> {
    pub assistant: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, constraint = !config.paused @ CollateralError::Paused)]
    pub config: Account<'info, CollateralConfig>,
    #[account(
        mut,
        seeds = [COLLATERAL_SEED, assistant.key().as_ref()],
        bump = collateral.bump,
        has_one = assistant @ CollateralError::Unauthorized,
    )]
    pub collateral: Account<'info, Collateral>,
    #[account(mut, token::mint = collateral.usdc_mint, token::authority = assistant)]
    pub assistant_usdc: Account<'info, TokenAccount>,
    #[account(
        mut,
        associated_token::mint = collateral.usdc_mint,
        associated_token::authority = collateral
    )]
    pub vault_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct Withdraw<'info> {
    pub assistant: Signer<'info>,
    // A non-owner signer derives a different PDA, so the seeds constraint
    // rejects them (ConstraintSeeds) before has_one is evaluated.
    #[account(
        mut,
        seeds = [COLLATERAL_SEED, assistant.key().as_ref()],
        bump = collateral.bump,
        has_one = assistant @ CollateralError::Unauthorized,
    )]
    pub collateral: Account<'info, Collateral>,
    #[account(
        mut,
        associated_token::mint = collateral.usdc_mint,
        associated_token::authority = collateral
    )]
    pub vault_usdc: Account<'info, TokenAccount>,
    #[account(mut, token::mint = collateral.usdc_mint, token::authority = assistant)]
    pub assistant_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[event_cpi]
#[derive(Accounts)]
#[instruction(amount: u64, case: Pubkey)]
pub struct LockForDispute<'info> {
    // Only the dispute program can produce this signature.
    #[account(seeds = [RESOLVER_SEED], bump, seeds::program = DISPUTE_PROGRAM_ID)]
    pub resolver: Signer<'info>,
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(
        mut,
        seeds = [COLLATERAL_SEED, collateral.assistant.as_ref()],
        bump = collateral.bump,
    )]
    pub collateral: Account<'info, Collateral>,
    // Read only: the lock is capped at this balance.
    #[account(
        associated_token::mint = collateral.usdc_mint,
        associated_token::authority = collateral
    )]
    pub vault_usdc: Account<'info, TokenAccount>,
    #[account(
        init,
        payer = payer,
        space = 8 + CollateralLock::INIT_SPACE,
        seeds = [LOCK_SEED, collateral.key().as_ref(), case.as_ref()],
        bump
    )]
    pub lock: Account<'info, CollateralLock>,
    pub system_program: Program<'info, System>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct UnlockForDispute<'info> {
    #[account(seeds = [RESOLVER_SEED], bump, seeds::program = DISPUTE_PROGRAM_ID)]
    pub resolver: Signer<'info>,
    #[account(
        mut,
        seeds = [COLLATERAL_SEED, collateral.assistant.as_ref()],
        bump = collateral.bump,
    )]
    pub collateral: Account<'info, Collateral>,
    #[account(
        mut,
        close = payer,
        seeds = [LOCK_SEED, collateral.key().as_ref(), lock.case.as_ref()],
        bump = lock.bump,
        has_one = collateral @ CollateralError::Unauthorized,
        has_one = payer @ CollateralError::Unauthorized,
    )]
    pub lock: Account<'info, CollateralLock>,
    /// CHECK: rent recipient for the closed lock; pinned to lock.payer.
    #[account(mut)]
    pub payer: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct Slash<'info> {
    // SEC-F-008: only the dispute program's resolver PDA, as for locks.
    #[account(seeds = [RESOLVER_SEED], bump, seeds::program = DISPUTE_PROGRAM_ID)]
    pub resolver: Signer<'info>,
    #[account(
        mut,
        seeds = [COLLATERAL_SEED, collateral.assistant.as_ref()],
        bump = collateral.bump,
    )]
    pub collateral: Account<'info, Collateral>,
}

#[account]
#[derive(InitSpace)]
pub struct CollateralConfig {
    pub admin: Pubkey,
    // Proposed by propose_admin; default when no transfer is pending.
    pub pending_admin: Pubkey,
    pub usdc_mint: Pubkey,
    // Blocks deposit only.
    pub paused: bool,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Collateral {
    pub assistant: Pubkey,
    pub usdc_mint: Pubkey,
    pub total_deposited: u64,
    pub total_withdrawn: u64,
    pub total_slashed: u64,
    // Sum of open dispute locks; withdraw keeps at least this much in the vault.
    pub locked_amount: u64,
    pub lock_count: u32,
    pub pending_slash_amount: u64,
    pub pending_slash_started_at: i64,
    pub pending_slash_dispute_id: [u8; 32],
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct CollateralLock {
    pub collateral: Pubkey,
    pub case: Pubkey,
    // Escrow amount capped at the vault balance when the lock was taken.
    pub amount: u64,
    pub payer: Pubkey,
    pub locked_at: i64,
    pub bump: u8,
}

#[event]
pub struct CollateralDeposited {
    pub assistant: Pubkey,
    pub amount: u64,
    pub new_balance: u64,
}

#[event]
pub struct CollateralWithdrawn {
    pub assistant: Pubkey,
    pub amount: u64,
    pub new_balance: u64,
}

#[event]
pub struct CollateralLocked {
    pub assistant: Pubkey,
    pub case: Pubkey,
    pub amount: u64,
    // Sum of open locks after this one.
    pub locked_amount: u64,
    pub lock_count: u32,
}

#[event]
pub struct CollateralUnlocked {
    pub assistant: Pubkey,
    pub case: Pubkey,
    pub amount: u64,
    // Sum of open locks after this one is released.
    pub locked_amount: u64,
    pub lock_count: u32,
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
pub enum CollateralError {
    #[msg("Amount mismatch or zero")]
    AmountMismatch,
    #[msg("Signer not authorized for this action")]
    Unauthorized,
    #[msg("A slash is currently pending; deposits and withdrawals are locked")]
    SlashPending,
    #[msg("Insufficient collateral balance")]
    InsufficientBalance,
    #[msg(
        "Slashing is halted under ADV-F-005 until the slashing spec is finalized and Legal-reviewed. \
         See docs/architecture/slashing-spec.md."
    )]
    SlashHalted,
    #[msg("Math overflow")]
    MathOverflow,
    #[msg("Withdrawal would leave less than the amount locked by open disputes")]
    Locked,
    #[msg("Mint is not the configured USDC mint")]
    WrongMint,
    #[msg("Collateral deposits are paused; withdrawals and dispute locks stay open")]
    Paused,
    #[msg("Key must not be the default (all-zero) pubkey")]
    InvalidKey,
}

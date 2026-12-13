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

    pub fn initialize_config(ctx: Context<InitializeConfig>) -> Result<()> {
        let config = &mut ctx.accounts.config;
        config.usdc_mint = ctx.accounts.usdc_mint.key();
        config.bump = ctx.bumps.config;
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

        emit!(CollateralDeposited {
            assistant: collateral.assistant,
            amount,
            new_balance: ctx
                .accounts
                .vault_usdc
                .amount
                .checked_add(amount)
                .ok_or(CollateralError::MathOverflow)?,
        });
        Ok(())
    }

    pub fn withdraw(ctx: Context<Withdraw>, amount: u64) -> Result<()> {
        require!(amount > 0, CollateralError::AmountMismatch);
        let collateral = &mut ctx.accounts.collateral;
        require!(collateral.pending_slash_amount == 0, CollateralError::SlashPending);
        // Collateral backing an open dispute cannot leave the vault.
        require!(collateral.lock_count == 0, CollateralError::Locked);
        let balance = ctx.accounts.vault_usdc.amount;
        require!(balance >= amount, CollateralError::InsufficientBalance);

        // Per-active-order minimum balance is not implemented; an assistant
        // with no open dispute can always exit (pre-slash posture).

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

        emit!(CollateralWithdrawn { assistant, amount, new_balance: balance - amount });
        Ok(())
    }

    // Called by the dispute program (resolver PDA) when a case is opened
    // against this assistant. `case` is the dispute case PDA; one lock per case.
    pub fn lock_for_dispute(ctx: Context<LockForDispute>, amount: u64, case: Pubkey) -> Result<()> {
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

        emit!(CollateralLocked {
            assistant: collateral.assistant,
            case,
            amount,
            lock_count: collateral.lock_count,
        });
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

        emit!(CollateralUnlocked {
            assistant: collateral.assistant,
            case,
            amount,
            lock_count: collateral.lock_count,
        });
        Ok(())
    }

    // ------------------------------------------------------------------
    // SLASH — halted under ADV-F-005. Returns SlashHalted unconditionally
    // until the slashing spec is finalized and Legal-reviewed. The signature
    // is kept so dispute program developers can see the intended interface.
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

#[derive(Accounts)]
pub struct Deposit<'info> {
    pub assistant: Signer<'info>,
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
    /// Must be the dispute program in production. Identity check is
    /// implemented when the halt lifts; until then, every call fails.
    pub caller: Signer<'info>,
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
    pub usdc_mint: Pubkey,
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
    // Sum of open dispute locks (informational; withdraw is refused while
    // lock_count > 0).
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
    pub lock_count: u32,
}

#[event]
pub struct CollateralUnlocked {
    pub assistant: Pubkey,
    pub case: Pubkey,
    pub amount: u64,
    pub lock_count: u32,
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
    #[msg("Collateral is locked by an open dispute")]
    Locked,
    #[msg("Mint is not the configured USDC mint")]
    WrongMint,
}

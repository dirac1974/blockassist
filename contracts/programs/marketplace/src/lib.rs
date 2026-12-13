// CONTRACT-003: Marketplace program.
//
// Listing lifecycle (off-chain UI; on-chain commit):
//   Open ── accept ──► Accepted (only via the escrow program, see below)
//        ── cancel ──► Cancelled (lister only)
//        ── expire ──► Expired (anyone can crank after expires_at)
//
// Every terminal transition closes the listing PDA and its fee vault, rent to
// the lister. The fee vault is always swept of its FULL balance before it is
// closed, so a donation into the vault cannot brick the listing (CONTRACT-004).
//
// CONTRACT-004:
//   - accept_listing is no longer callable by arbitrary takers. The taker must
//     be an escrow-program account signing via invoke_signed (an escrow PDA),
//     i.e. the escrow program's accept_listing, which first checks that the
//     listing's lister, listing_id, price and mint match the escrow. See
//     docs/architecture/escrow-state-machine.md §6.
//   - USDC mint pinned through MarketplaceConfig (set once by the upgrade
//     authority). The forfeited-fee treasury lives in the config (admin-set)
//     instead of a placeholder constant.
//
// CONTRACT-005:
//   - Two-step admin transfer (propose_admin / accept_admin, SEC-F-002) and
//     events on every admin, treasury and pause change.
//   - Pause (SEC-F-001) blocks create_listing and accept_listing only.
//     cancel_listing and expire_listing (fee refund / forfeit, rent back to the
//     lister) are never paused.
//   - Events go through emit_cpi! and carry the listing account.
//
// declare_id placeholder — see ADV-F-014.

use anchor_lang::prelude::*;
// Imported by alias: Anchor 0.30.1 IDL build resolves Program<'info, T> by T's last path segment.
use crate::program::Marketplace as ThisProgram;
use anchor_lang::solana_program::hash::hash;
use anchor_spl::{
    associated_token::AssociatedToken,
    token::{self, CloseAccount, Mint, Token, TokenAccount, Transfer},
};

declare_id!("kCGgWSvectmkSHQbVSFT3bMY85b4kW2LREe8J1Tan5v");

pub const LISTING_FEE_USDC_BASE: u64 = 50_000; // $0.05 placeholder. ADV-D-007.
pub const DEFAULT_LISTING_DURATION_SECS: i64 = 7 * 24 * 60 * 60;
pub const MAX_LISTING_DURATION_SECS: i64 = 30 * 24 * 60 * 60;
pub const MAX_TITLE_LEN: usize = 80;
pub const CONFIG_SEED: &[u8] = b"config";
pub const LISTING_SEED: &[u8] = b"listing";

// The escrow program. Hard-coded (not a crate dependency) because the escrow
// crate depends on this one to read Listing; escrow's unit tests assert this
// constant equals escrow::ID (kC8zxFFhBG6ZegXFhciNVvcxoxSmdKjm1Dgpox9u1Q6).
pub const ESCROW_PROGRAM_ID: Pubkey = Pubkey::new_from_array([
    11, 16, 145, 135, 114, 232, 40, 3, 130, 185, 174, 161, 239, 13, 157, 74, 213, 62, 151, 95, 18,
    211, 136, 202, 114, 248, 52, 232, 195, 41, 239, 59,
]);

// Anchor account discriminator of escrow::Escrow (sha256("account:Escrow")[..8]).
pub fn escrow_account_discriminator() -> [u8; 8] {
    let mut out = [0u8; 8];
    out.copy_from_slice(&hash(b"account:Escrow").to_bytes()[..8]);
    out
}

#[program]
pub mod marketplace {
    use super::*;

    pub fn initialize_config(
        ctx: Context<InitializeConfig>,
        admin: Pubkey,
        fee_treasury: Pubkey,
    ) -> Result<()> {
        require_keys_neq!(admin, Pubkey::default(), MarketplaceError::InvalidKey);
        require_keys_neq!(fee_treasury, Pubkey::default(), MarketplaceError::InvalidKey);
        let config = &mut ctx.accounts.config;
        config.admin = admin;
        config.pending_admin = Pubkey::default();
        config.usdc_mint = ctx.accounts.usdc_mint.key();
        config.fee_treasury = fee_treasury;
        config.paused = false;
        config.bump = ctx.bumps.config;
        Ok(())
    }

    pub fn set_fee_treasury(ctx: Context<AdminOnly>, fee_treasury: Pubkey) -> Result<()> {
        require_keys_neq!(fee_treasury, Pubkey::default(), MarketplaceError::InvalidKey);
        let previous = ctx.accounts.config.fee_treasury;
        ctx.accounts.config.fee_treasury = fee_treasury;
        emit_cpi!(FeeTreasuryChanged { previous, fee_treasury });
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

    // SEC-F-001. Pause blocks create_listing and accept_listing only.
    pub fn set_paused(ctx: Context<AdminOnly>, paused: bool) -> Result<()> {
        ctx.accounts.config.paused = paused;
        emit_cpi!(PauseChanged { paused, admin: ctx.accounts.admin.key() });
        Ok(())
    }

    pub fn create_listing(
        ctx: Context<CreateListing>,
        listing_id: [u8; 32],
        title: String,
        terms_hash: [u8; 32],
        price_usdc_base: u64,
        duration_secs: i64,
    ) -> Result<()> {
        require!(price_usdc_base > 0, MarketplaceError::AmountMismatch);
        require!(title.as_bytes().len() <= MAX_TITLE_LEN, MarketplaceError::TitleTooLong);
        require!(
            duration_secs > 0 && duration_secs <= MAX_LISTING_DURATION_SECS,
            MarketplaceError::InvalidDuration
        );

        let now = Clock::get()?.unix_timestamp;
        let listing = &mut ctx.accounts.listing;
        listing.lister = ctx.accounts.lister.key();
        listing.taker = Pubkey::default();
        listing.listing_id = listing_id;
        listing.terms_hash = terms_hash;
        listing.usdc_mint = ctx.accounts.usdc_mint.key();
        listing.price_usdc_base = price_usdc_base;
        listing.title = title;
        listing.state = ListingState::Open;
        listing.created_at = now;
        listing.expires_at = now.checked_add(duration_secs).ok_or(MarketplaceError::MathOverflow)?;
        listing.accepted_at = 0;
        listing.fee_amount = LISTING_FEE_USDC_BASE;
        listing.bump = ctx.bumps.listing;

        let cpi_accounts = Transfer {
            from: ctx.accounts.lister_usdc.to_account_info(),
            to: ctx.accounts.fee_vault_usdc.to_account_info(),
            authority: ctx.accounts.lister.to_account_info(),
        };
        let cpi_ctx = CpiContext::new(ctx.accounts.token_program.to_account_info(), cpi_accounts);
        token::transfer(cpi_ctx, LISTING_FEE_USDC_BASE)?;

        let event = ListingEvent {
            listing: ctx.accounts.listing.key(),
            listing_id,
            from: ListingState::Open,
            to: ListingState::Open,
            actor: ctx.accounts.lister.key(),
            slot: Clock::get()?.slot,
        };
        emit_cpi!(event);
        Ok(())
    }

    // Callable only through the escrow program's accept_listing CPI: the taker
    // must be a signing account owned by the escrow program that carries the
    // Escrow discriminator. Only the escrow program can make one of its PDAs
    // sign, and an account created with a keypair and assigned to the escrow
    // program has zeroed data (no discriminator), so neither a stranger nor a
    // spoofed account can pass.
    pub fn accept_listing(ctx: Context<AcceptListing>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        {
            let taker = ctx.accounts.taker.to_account_info();
            require_keys_eq!(*taker.owner, ESCROW_PROGRAM_ID, MarketplaceError::Unauthorized);
            let data = taker.try_borrow_data()?;
            require!(
                data.len() >= 8 && data[..8] == escrow_account_discriminator(),
                MarketplaceError::Unauthorized
            );
        }

        let (listing_id, lister, bump, prev, price) = {
            let listing = &mut ctx.accounts.listing;
            require!(listing.state == ListingState::Open, MarketplaceError::InvalidStateTransition);
            require_keys_eq!(listing.taker, Pubkey::default(), MarketplaceError::AlreadyTaken);
            require!(now < listing.expires_at, MarketplaceError::Expired);

            let snapshot = (
                listing.listing_id,
                listing.lister,
                listing.bump,
                listing.state,
                listing.price_usdc_base,
            );
            listing.taker = ctx.accounts.taker.key();
            listing.state = ListingState::Accepted;
            listing.accepted_at = now;
            snapshot
        };

        // Refund the full vault balance (fee plus any donation) to the lister,
        // then close the vault. The listing PDA is closed by `close = lister`.
        sweep_and_close_fee_vault(
            &ctx.accounts.listing,
            &ctx.accounts.fee_vault_usdc,
            &ctx.accounts.lister_usdc.to_account_info(),
            &ctx.accounts.lister.to_account_info(),
            &ctx.accounts.token_program,
            listing_id,
            lister,
            bump,
        )?;

        let listing = ctx.accounts.listing.key();
        let taker = ctx.accounts.taker.key();
        let event = ListingEvent {
            listing,
            listing_id,
            from: prev,
            to: ListingState::Accepted,
            actor: taker,
            slot: Clock::get()?.slot,
        };
        let accepted = ListingAccepted { listing, taker, price_usdc_base: price };
        emit_cpi!(event);
        emit_cpi!(accepted);
        Ok(())
    }

    pub fn cancel_listing(ctx: Context<CancelListing>) -> Result<()> {
        let (listing_id, lister, bump, prev) = {
            let listing = &mut ctx.accounts.listing;
            require!(listing.state == ListingState::Open, MarketplaceError::InvalidStateTransition);
            require_keys_eq!(listing.lister, ctx.accounts.lister.key(), MarketplaceError::Unauthorized);
            let snapshot = (listing.listing_id, listing.lister, listing.bump, listing.state);
            listing.state = ListingState::Cancelled;
            snapshot
        };

        // Cancel-by-creator is not spam: full vault balance back to the lister.
        sweep_and_close_fee_vault(
            &ctx.accounts.listing,
            &ctx.accounts.fee_vault_usdc,
            &ctx.accounts.lister_usdc.to_account_info(),
            &ctx.accounts.lister.to_account_info(),
            &ctx.accounts.token_program,
            listing_id,
            lister,
            bump,
        )?;

        let event = ListingEvent {
            listing: ctx.accounts.listing.key(),
            listing_id,
            from: prev,
            to: ListingState::Cancelled,
            actor: ctx.accounts.lister.key(),
            slot: Clock::get()?.slot,
        };
        emit_cpi!(event);
        Ok(())
    }

    pub fn expire_listing(ctx: Context<ExpireListing>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;

        let (listing_id, lister, bump, prev) = {
            let listing = &mut ctx.accounts.listing;
            require!(listing.state == ListingState::Open, MarketplaceError::InvalidStateTransition);
            require!(now >= listing.expires_at, MarketplaceError::NotYetExpired);
            let snapshot = (listing.listing_id, listing.lister, listing.bump, listing.state);
            listing.state = ListingState::Expired;
            snapshot
        };

        // The fee is forfeited (anti-spam): the full vault balance goes to the
        // configured fee treasury, then the vault is closed (rent → lister).
        let forfeited = ctx.accounts.fee_vault_usdc.amount;
        sweep_and_close_fee_vault(
            &ctx.accounts.listing,
            &ctx.accounts.fee_vault_usdc,
            &ctx.accounts.fee_treasury_usdc.to_account_info(),
            &ctx.accounts.lister.to_account_info(),
            &ctx.accounts.token_program,
            listing_id,
            lister,
            bump,
        )?;

        let listing = ctx.accounts.listing.key();
        let event = ListingEvent {
            listing,
            listing_id,
            from: prev,
            to: ListingState::Expired,
            actor: ctx.accounts.cranker.key(),
            slot: Clock::get()?.slot,
        };
        let forfeit = FeeForfeited { listing, listing_id, amount: forfeited };
        emit_cpi!(event);
        emit_cpi!(forfeit);
        Ok(())
    }
}

// Move the FULL balance of the fee vault to `sweep_to`, then close the vault
// with its rent going to `rent_to`. Sweeping the whole balance (not just the
// recorded fee) means a donation can never leave a non-zero balance that makes
// close_account fail.
#[allow(clippy::too_many_arguments)]
fn sweep_and_close_fee_vault<'info>(
    listing: &Account<'info, Listing>,
    fee_vault: &Account<'info, TokenAccount>,
    sweep_to: &AccountInfo<'info>,
    rent_to: &AccountInfo<'info>,
    token_program: &Program<'info, Token>,
    listing_id: [u8; 32],
    lister: Pubkey,
    bump: u8,
) -> Result<()> {
    let seeds: &[&[u8]] = &[LISTING_SEED, listing_id.as_ref(), lister.as_ref(), &[bump]];
    let signer = &[seeds];
    let balance = fee_vault.amount;
    if balance > 0 {
        token::transfer(
            CpiContext::new_with_signer(
                token_program.to_account_info(),
                Transfer {
                    from: fee_vault.to_account_info(),
                    to: sweep_to.clone(),
                    authority: listing.to_account_info(),
                },
                signer,
            ),
            balance,
        )?;
    }
    token::close_account(CpiContext::new_with_signer(
        token_program.to_account_info(),
        CloseAccount {
            account: fee_vault.to_account_info(),
            destination: rent_to.clone(),
            authority: listing.to_account_info(),
        },
        signer,
    ))
}

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(
        init,
        payer = authority,
        space = 8 + MarketplaceConfig::INIT_SPACE,
        seeds = [CONFIG_SEED],
        bump
    )]
    pub config: Account<'info, MarketplaceConfig>,
    pub usdc_mint: Account<'info, Mint>,
    #[account(
        constraint = program.programdata_address()? == Some(program_data.key())
            @ MarketplaceError::Unauthorized
    )]
    pub program: Program<'info, ThisProgram>,
    #[account(
        constraint = program_data.upgrade_authority_address == Some(authority.key())
            @ MarketplaceError::Unauthorized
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
        has_one = admin @ MarketplaceError::Unauthorized,
    )]
    pub config: Account<'info, MarketplaceConfig>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct AcceptAdmin<'info> {
    pub new_admin: Signer<'info>,
    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        constraint = config.pending_admin == new_admin.key() @ MarketplaceError::Unauthorized,
    )]
    pub config: Account<'info, MarketplaceConfig>,
}

#[event_cpi]
#[derive(Accounts)]
#[instruction(listing_id: [u8; 32])]
pub struct CreateListing<'info> {
    #[account(mut)]
    pub lister: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, constraint = !config.paused @ MarketplaceError::Paused)]
    pub config: Account<'info, MarketplaceConfig>,
    #[account(
        init,
        payer = lister,
        space = 8 + Listing::INIT_SPACE,
        seeds = [LISTING_SEED, listing_id.as_ref(), lister.key().as_ref()],
        bump
    )]
    pub listing: Account<'info, Listing>,
    #[account(address = config.usdc_mint @ MarketplaceError::WrongMint)]
    pub usdc_mint: Account<'info, Mint>,
    #[account(mut, token::mint = usdc_mint, token::authority = lister)]
    pub lister_usdc: Account<'info, TokenAccount>,
    // init_if_needed: the ATA address is predictable, so anyone could create
    // it first and make a plain `init` fail. Mint + authority are still
    // enforced on an existing account.
    #[account(
        init_if_needed,
        payer = lister,
        associated_token::mint = usdc_mint,
        associated_token::authority = listing
    )]
    pub fee_vault_usdc: Account<'info, TokenAccount>,
    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct AcceptListing<'info> {
    // Must be an escrow-program account signing via CPI; checked in the
    // handler (owner + Escrow discriminator).
    pub taker: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, constraint = !config.paused @ MarketplaceError::Paused)]
    pub config: Account<'info, MarketplaceConfig>,
    #[account(
        mut,
        close = lister,
        seeds = [LISTING_SEED, listing.listing_id.as_ref(), listing.lister.as_ref()],
        bump = listing.bump,
    )]
    pub listing: Account<'info, Listing>,
    /// CHECK: rent recipient for the closed listing PDA and fee vault; pinned to
    /// the listing's lister.
    #[account(mut, address = listing.lister @ MarketplaceError::Unauthorized)]
    pub lister: UncheckedAccount<'info>,
    #[account(mut, token::mint = listing.usdc_mint, token::authority = listing)]
    pub fee_vault_usdc: Account<'info, TokenAccount>,
    // AUDIT-001 M-4: fee refund destination pinned to the lister.
    #[account(mut, token::mint = listing.usdc_mint, token::authority = listing.lister)]
    pub lister_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct CancelListing<'info> {
    #[account(mut)]
    pub lister: Signer<'info>,
    #[account(
        mut,
        close = lister,
        seeds = [LISTING_SEED, listing.listing_id.as_ref(), lister.key().as_ref()],
        bump = listing.bump,
        has_one = lister @ MarketplaceError::Unauthorized,
    )]
    pub listing: Account<'info, Listing>,
    #[account(mut, token::mint = listing.usdc_mint, token::authority = listing)]
    pub fee_vault_usdc: Account<'info, TokenAccount>,
    #[account(mut, token::mint = listing.usdc_mint, token::authority = lister)]
    pub lister_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct ExpireListing<'info> {
    pub cranker: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, MarketplaceConfig>,
    #[account(
        mut,
        close = lister,
        seeds = [LISTING_SEED, listing.listing_id.as_ref(), listing.lister.as_ref()],
        bump = listing.bump,
    )]
    pub listing: Account<'info, Listing>,
    /// CHECK: rent recipient for the closed listing PDA and fee vault; pinned to
    /// the listing's lister.
    #[account(mut, address = listing.lister @ MarketplaceError::Unauthorized)]
    pub lister: UncheckedAccount<'info>,
    #[account(mut, token::mint = listing.usdc_mint, token::authority = listing)]
    pub fee_vault_usdc: Account<'info, TokenAccount>,
    // Forfeited-fee destination: a USDC account owned by the configured treasury.
    #[account(
        mut,
        token::mint = config.usdc_mint,
        token::authority = config.fee_treasury,
    )]
    pub fee_treasury_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[account]
#[derive(InitSpace)]
pub struct MarketplaceConfig {
    pub admin: Pubkey,
    // Proposed by propose_admin; default when no transfer is pending.
    pub pending_admin: Pubkey,
    pub usdc_mint: Pubkey,
    pub fee_treasury: Pubkey,
    // Blocks create_listing and accept_listing only.
    pub paused: bool,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Listing {
    pub lister: Pubkey,
    // The escrow PDA that accepted this listing (set just before the listing
    // is closed; visible in the ListingAccepted event).
    pub taker: Pubkey,
    pub listing_id: [u8; 32],
    pub terms_hash: [u8; 32],
    pub usdc_mint: Pubkey,
    pub price_usdc_base: u64,
    #[max_len(MAX_TITLE_LEN)]
    pub title: String,
    pub state: ListingState,
    pub created_at: i64,
    pub expires_at: i64,
    pub accepted_at: i64,
    pub fee_amount: u64,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum ListingState {
    Open,
    Accepted,
    Cancelled,
    Expired,
}

#[event]
pub struct ListingEvent {
    pub listing: Pubkey,
    pub listing_id: [u8; 32],
    pub from: ListingState,
    pub to: ListingState,
    pub actor: Pubkey,
    pub slot: u64,
}

#[event]
pub struct ListingAccepted {
    pub listing: Pubkey,
    // The escrow account that accepted the listing.
    pub taker: Pubkey,
    pub price_usdc_base: u64,
}

#[event]
pub struct FeeForfeited {
    pub listing: Pubkey,
    pub listing_id: [u8; 32],
    pub amount: u64,
}

#[event]
pub struct FeeTreasuryChanged {
    pub previous: Pubkey,
    pub fee_treasury: Pubkey,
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
pub enum MarketplaceError {
    #[msg("State transition not allowed for the current listing state")]
    InvalidStateTransition,
    #[msg("Listing has already been taken")]
    AlreadyTaken,
    #[msg("Listing has expired")]
    Expired,
    #[msg("Listing has not yet expired")]
    NotYetExpired,
    #[msg("Signer not authorized for this action")]
    Unauthorized,
    #[msg("Amount mismatch or zero")]
    AmountMismatch,
    #[msg("Title exceeds maximum length")]
    TitleTooLong,
    #[msg("Duration is zero or exceeds maximum")]
    InvalidDuration,
    #[msg("Math overflow")]
    MathOverflow,
    #[msg("Mint is not the configured USDC mint")]
    WrongMint,
    #[msg("Key must not be the default (all-zero) pubkey")]
    InvalidKey,
    #[msg("The marketplace is paused for new listings and acceptances; cancel and expire stay open")]
    Paused,
}

// CONTRACT-003: Marketplace program.
//
// Listing lifecycle (off-chain UI; on-chain commit):
//   Open ── accept ──► Accepted (links to an escrow PDA)
//        ── cancel ──► Cancelled
//        ── expire ──► Expired (anyone can crank after expires_at)
//
// Listing fee is a small refundable lockup that funds anti-spam (closes
// ADV-F-013 ADV-D-007). Refund on Accept/Cancel-by-creator; forfeit on
// Expire.
//
// AUDIT-002 rent-leak fix: on every terminal transition (Accepted, Cancelled,
// Expired) the fee vault ATA and the listing PDA are now closed, returning
// their rent lamports to the lister who paid for them at create time. On
// Expire the forfeited fee is first swept to the fee treasury (anti-spam
// intent) before the empty vault is closed.
//
// declare_id placeholder — see ADV-F-014.

use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::AssociatedToken,
    token::{self, CloseAccount, Mint, Token, TokenAccount, Transfer},
};

declare_id!("kCGgWSvectmkSHQbVSFT3bMY85b4kW2LREe8J1Tan5v");

pub const LISTING_FEE_USDC_BASE: u64 = 50_000; // $0.05 placeholder. ADV-D-007.
pub const DEFAULT_LISTING_DURATION_SECS: i64 = 7 * 24 * 60 * 60;
pub const MAX_LISTING_DURATION_SECS: i64 = 30 * 24 * 60 * 60;
pub const MAX_TITLE_LEN: usize = 80;

// Destination authority for forfeited listing fees swept on Expire. Placeholder
// treasury (base58 BhojbMZGehkkaMJ2BLMtNdQkEgfxRdHE28kxJSFAJ4jM); replace with
// the real ops/insurance authority before deployment. Tracked alongside
// ADV-D-007. The sweep destination token account must be a USDC token account
// whose authority is this key. Built with new_from_array (const-safe) so it
// does not depend on the pubkey! macro being in scope.
pub const FEE_TREASURY: Pubkey = Pubkey::new_from_array([
    159, 8, 241, 191, 70, 118, 112, 56, 32, 21, 112, 185, 155, 190, 169, 206, 177, 169, 55, 149,
    35, 111, 78, 113, 59, 244, 107, 225, 8, 110, 105, 188,
]);

#[program]
pub mod marketplace {
    use super::*;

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

        // Pay listing fee into the listing-fee vault.
        let cpi_accounts = Transfer {
            from: ctx.accounts.lister_usdc.to_account_info(),
            to: ctx.accounts.fee_vault_usdc.to_account_info(),
            authority: ctx.accounts.lister.to_account_info(),
        };
        let cpi_ctx = CpiContext::new(ctx.accounts.token_program.to_account_info(), cpi_accounts);
        token::transfer(cpi_ctx, LISTING_FEE_USDC_BASE)?;

        emit!(ListingEvent {
            listing_id,
            from: ListingState::Open,
            to: ListingState::Open,
            actor: ctx.accounts.lister.key(),
            slot: Clock::get()?.slot,
        });
        Ok(())
    }

    pub fn accept_listing(ctx: Context<AcceptListing>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;

        // Snapshot + mutate within a scoped borrow so the account is free for
        // the CPIs (fee refund + vault close) below.
        let (listing_id, lister, bump, fee, prev, price) = {
            let listing = &mut ctx.accounts.listing;
            require!(listing.state == ListingState::Open, MarketplaceError::InvalidStateTransition);
            require_keys_eq!(listing.taker, Pubkey::default(), MarketplaceError::AlreadyTaken);
            require!(now < listing.expires_at, MarketplaceError::Expired);

            let snapshot = (
                listing.listing_id,
                listing.lister,
                listing.bump,
                listing.fee_amount,
                listing.state,
                listing.price_usdc_base,
            );
            listing.taker = ctx.accounts.taker.key();
            listing.state = ListingState::Accepted;
            listing.accepted_at = now;
            snapshot
        };

        // Refund the listing fee to the lister.
        if fee > 0 {
            let seeds: &[&[u8]] = &[b"listing", listing_id.as_ref(), lister.as_ref(), &[bump]];
            let signer = &[seeds];
            let cpi_accounts = Transfer {
                from: ctx.accounts.fee_vault_usdc.to_account_info(),
                to: ctx.accounts.lister_usdc.to_account_info(),
                authority: ctx.accounts.listing.to_account_info(),
            };
            let cpi_ctx = CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                cpi_accounts,
                signer,
            );
            token::transfer(cpi_ctx, fee)?;
        }

        // Rent-leak fix: close the emptied fee vault (rent → lister). The
        // listing PDA itself is closed by the `close = lister` constraint.
        close_fee_vault(
            &ctx.accounts.listing,
            &ctx.accounts.fee_vault_usdc,
            &ctx.accounts.lister.to_account_info(),
            &ctx.accounts.token_program,
            listing_id,
            lister,
            bump,
        )?;

        emit!(ListingEvent {
            listing_id,
            from: prev,
            to: ListingState::Accepted,
            actor: ctx.accounts.taker.key(),
            slot: Clock::get()?.slot,
        });
        emit!(ListingAccepted { taker: ctx.accounts.taker.key(), price_usdc_base: price });
        Ok(())
    }

    pub fn cancel_listing(ctx: Context<CancelListing>) -> Result<()> {
        let (listing_id, lister, bump, fee, prev) = {
            let listing = &mut ctx.accounts.listing;
            require!(listing.state == ListingState::Open, MarketplaceError::InvalidStateTransition);
            require_keys_eq!(listing.lister, ctx.accounts.lister.key(), MarketplaceError::Unauthorized);

            let snapshot = (
                listing.listing_id,
                listing.lister,
                listing.bump,
                listing.fee_amount,
                listing.state,
            );
            listing.state = ListingState::Cancelled;
            snapshot
        };

        // Refund the listing fee to the lister (cancel-by-creator is not spam).
        if fee > 0 {
            let seeds: &[&[u8]] = &[b"listing", listing_id.as_ref(), lister.as_ref(), &[bump]];
            let signer = &[seeds];
            let cpi_accounts = Transfer {
                from: ctx.accounts.fee_vault_usdc.to_account_info(),
                to: ctx.accounts.lister_usdc.to_account_info(),
                authority: ctx.accounts.listing.to_account_info(),
            };
            let cpi_ctx = CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                cpi_accounts,
                signer,
            );
            token::transfer(cpi_ctx, fee)?;
        }

        // Rent-leak fix: close the emptied fee vault (rent → lister). The
        // listing PDA itself is closed by the `close = lister` constraint.
        close_fee_vault(
            &ctx.accounts.listing,
            &ctx.accounts.fee_vault_usdc,
            &ctx.accounts.lister.to_account_info(),
            &ctx.accounts.token_program,
            listing_id,
            lister,
            bump,
        )?;

        emit!(ListingEvent {
            listing_id,
            from: prev,
            to: ListingState::Cancelled,
            actor: ctx.accounts.lister.key(),
            slot: Clock::get()?.slot,
        });
        Ok(())
    }

    pub fn expire_listing(ctx: Context<ExpireListing>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;

        let (listing_id, lister, bump, fee, prev) = {
            let listing = &mut ctx.accounts.listing;
            require!(listing.state == ListingState::Open, MarketplaceError::InvalidStateTransition);
            require!(now >= listing.expires_at, MarketplaceError::NotYetExpired);

            let snapshot = (
                listing.listing_id,
                listing.lister,
                listing.bump,
                listing.fee_amount,
                listing.state,
            );
            listing.state = ListingState::Expired;
            snapshot
        };

        // Rent-leak + forfeiture fix: the fee is forfeited (anti-spam), so
        // sweep it to the fee treasury rather than stranding it in the vault,
        // then close the emptied vault (rent → lister) and the listing PDA
        // (rent → lister, via the `close = lister` constraint).
        let seeds: &[&[u8]] = &[b"listing", listing_id.as_ref(), lister.as_ref(), &[bump]];
        let signer = &[seeds];
        if fee > 0 {
            let cpi_accounts = Transfer {
                from: ctx.accounts.fee_vault_usdc.to_account_info(),
                to: ctx.accounts.fee_treasury_usdc.to_account_info(),
                authority: ctx.accounts.listing.to_account_info(),
            };
            let cpi_ctx = CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                cpi_accounts,
                signer,
            );
            token::transfer(cpi_ctx, fee)?;
        }

        close_fee_vault(
            &ctx.accounts.listing,
            &ctx.accounts.fee_vault_usdc,
            &ctx.accounts.lister.to_account_info(),
            &ctx.accounts.token_program,
            listing_id,
            lister,
            bump,
        )?;

        emit!(ListingEvent {
            listing_id,
            from: prev,
            to: ListingState::Expired,
            actor: ctx.accounts.cranker.key(),
            slot: Clock::get()?.slot,
        });
        emit!(FeeForfeited { listing_id, amount: fee });
        Ok(())
    }
}

// Close an emptied fee-vault ATA, returning its rent lamports to `destination`.
// The vault authority is the listing PDA, so we sign with its seeds. The caller
// must have already moved the fee out (balance 0) before calling this.
fn close_fee_vault<'info>(
    listing: &Account<'info, Listing>,
    fee_vault: &Account<'info, TokenAccount>,
    destination: &AccountInfo<'info>,
    token_program: &Program<'info, Token>,
    listing_id: [u8; 32],
    lister: Pubkey,
    bump: u8,
) -> Result<()> {
    let seeds: &[&[u8]] = &[b"listing", listing_id.as_ref(), lister.as_ref(), &[bump]];
    let signer = &[seeds];
    let cpi_accounts = CloseAccount {
        account: fee_vault.to_account_info(),
        destination: destination.clone(),
        authority: listing.to_account_info(),
    };
    token::close_account(CpiContext::new_with_signer(
        token_program.to_account_info(),
        cpi_accounts,
        signer,
    ))
}

#[derive(Accounts)]
#[instruction(listing_id: [u8; 32])]
pub struct CreateListing<'info> {
    #[account(mut)]
    pub lister: Signer<'info>,
    #[account(
        init,
        payer = lister,
        space = 8 + Listing::INIT_SPACE,
        seeds = [b"listing", listing_id.as_ref(), lister.key().as_ref()],
        bump
    )]
    pub listing: Account<'info, Listing>,
    pub usdc_mint: Account<'info, Mint>,
    #[account(mut, token::mint = usdc_mint, token::authority = lister)]
    pub lister_usdc: Account<'info, TokenAccount>,
    #[account(
        init,
        payer = lister,
        associated_token::mint = usdc_mint,
        associated_token::authority = listing
    )]
    pub fee_vault_usdc: Account<'info, TokenAccount>,
    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub rent: Sysvar<'info, Rent>,
}

#[derive(Accounts)]
pub struct AcceptListing<'info> {
    pub taker: Signer<'info>,
    #[account(
        mut,
        // Rent-leak fix: close the listing PDA on this terminal transition,
        // returning its rent to the lister who paid for it.
        close = lister,
        seeds = [b"listing", listing.listing_id.as_ref(), listing.lister.as_ref()],
        bump = listing.bump,
    )]
    pub listing: Account<'info, Listing>,
    /// CHECK: rent recipient for the closed listing PDA and fee vault; pinned to
    /// the listing's lister. The lister need not sign to be accepted.
    #[account(mut, address = listing.lister @ MarketplaceError::Unauthorized)]
    pub lister: UncheckedAccount<'info>,
    #[account(mut, token::mint = listing.usdc_mint, token::authority = listing)]
    pub fee_vault_usdc: Account<'info, TokenAccount>,
    // SECURITY (AUDIT-001 M-4): pin the fee-refund destination to the lister,
    // matching CancelListing below. Without it, the taker could pass their own
    // ATA and pocket the lister's refunded listing fee.
    #[account(mut, token::mint = listing.usdc_mint, token::authority = listing.lister)]
    pub lister_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct CancelListing<'info> {
    #[account(mut)]
    pub lister: Signer<'info>,
    #[account(
        mut,
        // Rent-leak fix: close the listing PDA on cancel, rent → lister.
        close = lister,
        seeds = [b"listing", listing.listing_id.as_ref(), lister.key().as_ref()],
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

#[derive(Accounts)]
pub struct ExpireListing<'info> {
    pub cranker: Signer<'info>,
    #[account(
        mut,
        // Rent-leak fix: close the listing PDA on expire, rent → lister.
        close = lister,
        seeds = [b"listing", listing.listing_id.as_ref(), listing.lister.as_ref()],
        bump = listing.bump,
    )]
    pub listing: Account<'info, Listing>,
    /// CHECK: rent recipient for the closed listing PDA and fee vault; pinned to
    /// the listing's lister.
    #[account(mut, address = listing.lister @ MarketplaceError::Unauthorized)]
    pub lister: UncheckedAccount<'info>,
    #[account(mut, token::mint = listing.usdc_mint, token::authority = listing)]
    pub fee_vault_usdc: Account<'info, TokenAccount>,
    // Forfeited-fee sweep destination. Any USDC token account whose authority is
    // the FEE_TREASURY key; the forfeited listing fee is routed here on expiry.
    #[account(
        mut,
        token::mint = listing.usdc_mint,
        token::authority = FEE_TREASURY,
    )]
    pub fee_treasury_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[account]
#[derive(InitSpace)]
pub struct Listing {
    pub lister: Pubkey,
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
    pub listing_id: [u8; 32],
    pub from: ListingState,
    pub to: ListingState,
    pub actor: Pubkey,
    pub slot: u64,
}

#[event]
pub struct ListingAccepted {
    pub taker: Pubkey,
    pub price_usdc_base: u64,
}

#[event]
pub struct FeeForfeited {
    pub listing_id: [u8; 32],
    pub amount: u64,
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
}

// CONTRACT-005: Dispute program.
//
// AUDIT-002 C-4: this program was previously a non-compiling sketch (no
// declare_id!, an empty `Dispute {}` account, unbounded vote counters, no bond
// custody). It is rewritten here as a complete, compiling, ARBITER-RESOLVED
// bond-escrow dispute:
//
//   raise_dispute      customer opens a dispute for an order and posts a USDC
//                      bond into a program-owned vault; the arbiter is recorded.
//   submit_evidence    either party attaches an evidence hash before the
//                      evidence deadline.
//   resolve_dispute    the recorded arbiter (and only the arbiter) rules. The
//                      bond is paid to the winner: returned to the customer if
//                      the customer prevails, or awarded to the assistant if the
//                      dispute is judged frivolous.
//
// The decentralised-jury design (public voting, appeals, gamified outcome
// votes) from the original sketch is intentionally NOT shipped: it touches
// funds, has no finalized spec, and depends on the slashing halt (ADV-F-005).
// It is documented as planned work in programs/dispute/PLANNED.md. The
// arbiter-resolution path here is the pilot mechanism and mirrors the escrow
// program's own arbiter-gated resolve_dispute (M-2).
//
// declare_id placeholder — see ADV-F-014.

use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::AssociatedToken,
    token::{self, Mint, Token, TokenAccount, Transfer},
};

declare_id!("kCLGnAmRLzKuESNXy59dmA5ry3c2ZKwP7RSfv5bj5LZ");

pub const MIN_BOND_USDC_BASE: u64 = 10_000_000; // $10 at 6 decimals
pub const EVIDENCE_WINDOW_SECS: i64 = 48 * 60 * 60;
pub const PARTY_CUSTOMER: u8 = 0;
pub const PARTY_ASSISTANT: u8 = 1;

#[program]
pub mod dispute {
    use super::*;

    pub fn raise_dispute(
        ctx: Context<RaiseDispute>,
        order_id: [u8; 32],
        bond_amount: u64,
    ) -> Result<()> {
        require!(bond_amount >= MIN_BOND_USDC_BASE, DisputeError::BondTooLow);

        // Custody the customer's bond in the program vault.
        let cpi_accounts = Transfer {
            from: ctx.accounts.customer_usdc.to_account_info(),
            to: ctx.accounts.bond_vault_usdc.to_account_info(),
            authority: ctx.accounts.customer.to_account_info(),
        };
        let cpi_ctx = CpiContext::new(ctx.accounts.token_program.to_account_info(), cpi_accounts);
        token::transfer(cpi_ctx, bond_amount)?;

        let now = Clock::get()?.unix_timestamp;
        let dispute = &mut ctx.accounts.dispute;
        dispute.order_id = order_id;
        dispute.customer = ctx.accounts.customer.key();
        dispute.assistant = ctx.accounts.assistant.key();
        dispute.arbiter = ctx.accounts.arbiter.key();
        dispute.usdc_mint = ctx.accounts.usdc_mint.key();
        dispute.bond_amount = bond_amount;
        dispute.customer_evidence = [0u8; 32];
        dispute.assistant_evidence = [0u8; 32];
        dispute.status = DisputeStatus::EvidenceSubmission;
        dispute.winner = Pubkey::default();
        dispute.created_at = now;
        dispute.deadline = now.checked_add(EVIDENCE_WINDOW_SECS).ok_or(DisputeError::MathOverflow)?;
        dispute.resolved_at = 0;
        dispute.bump = ctx.bumps.dispute;

        emit!(DisputeRaised {
            order_id,
            customer: dispute.customer,
            assistant: dispute.assistant,
            bond_amount,
        });
        Ok(())
    }

    pub fn submit_evidence(
        ctx: Context<SubmitEvidence>,
        evidence_hash: [u8; 32],
        party: u8,
    ) -> Result<()> {
        let dispute = &mut ctx.accounts.dispute;
        require!(
            dispute.status == DisputeStatus::EvidenceSubmission,
            DisputeError::InvalidStatus
        );
        require!(
            Clock::get()?.unix_timestamp < dispute.deadline,
            DisputeError::DeadlinePassed
        );

        let submitter = ctx.accounts.submitter.key();
        match party {
            PARTY_CUSTOMER => {
                require_keys_eq!(submitter, dispute.customer, DisputeError::Unauthorized);
                dispute.customer_evidence = evidence_hash;
            }
            PARTY_ASSISTANT => {
                require_keys_eq!(submitter, dispute.assistant, DisputeError::Unauthorized);
                dispute.assistant_evidence = evidence_hash;
            }
            _ => return Err(DisputeError::InvalidParty.into()),
        }

        emit!(EvidenceSubmitted { order_id: dispute.order_id, party });
        Ok(())
    }

    // Arbiter-only resolution. Pays the bond to the winner and closes the
    // dispute. refund_customer = true means the customer prevailed (bond back to
    // customer); false means the dispute is dismissed and the bond is awarded to
    // the assistant.
    pub fn resolve_dispute(ctx: Context<ResolveDispute>, refund_customer: bool) -> Result<()> {
        let dispute = &mut ctx.accounts.dispute;
        require!(
            dispute.status == DisputeStatus::EvidenceSubmission,
            DisputeError::InvalidStatus
        );
        require_keys_eq!(
            ctx.accounts.arbiter.key(),
            dispute.arbiter,
            DisputeError::Unauthorized
        );

        let order_id = dispute.order_id;
        let bump = dispute.bump;
        let bond = dispute.bond_amount;

        let seeds: &[&[u8]] = &[b"dispute", order_id.as_ref(), &[bump]];
        let signer = &[seeds];

        let dest = if refund_customer {
            ctx.accounts.customer_usdc.to_account_info()
        } else {
            ctx.accounts.assistant_usdc.to_account_info()
        };
        let cpi_accounts = Transfer {
            from: ctx.accounts.bond_vault_usdc.to_account_info(),
            to: dest,
            authority: dispute.to_account_info(),
        };
        let cpi_ctx = CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            cpi_accounts,
            signer,
        );
        token::transfer(cpi_ctx, bond)?;

        dispute.winner = if refund_customer { dispute.customer } else { dispute.assistant };
        dispute.status = DisputeStatus::Resolved;
        dispute.resolved_at = Clock::get()?.unix_timestamp;

        emit!(DisputeResolved {
            order_id,
            winner: dispute.winner,
            refund_customer,
            bond_amount: bond,
        });
        Ok(())
    }
}

#[derive(Accounts)]
#[instruction(order_id: [u8; 32])]
pub struct RaiseDispute<'info> {
    #[account(mut)]
    pub customer: Signer<'info>,
    /// CHECK: recorded as the assistant party; identity is enforced when this
    /// party submits evidence or receives the bond. Not a signer at raise time.
    pub assistant: UncheckedAccount<'info>,
    /// CHECK: recorded as the resolving arbiter; checked to sign at resolve time.
    pub arbiter: UncheckedAccount<'info>,
    #[account(
        init,
        payer = customer,
        space = 8 + Dispute::INIT_SPACE,
        seeds = [b"dispute", order_id.as_ref()],
        bump
    )]
    pub dispute: Account<'info, Dispute>,
    pub usdc_mint: Account<'info, Mint>,
    #[account(mut, token::mint = usdc_mint, token::authority = customer)]
    pub customer_usdc: Account<'info, TokenAccount>,
    #[account(
        init,
        payer = customer,
        associated_token::mint = usdc_mint,
        associated_token::authority = dispute
    )]
    pub bond_vault_usdc: Account<'info, TokenAccount>,
    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub rent: Sysvar<'info, Rent>,
}

#[derive(Accounts)]
pub struct SubmitEvidence<'info> {
    pub submitter: Signer<'info>,
    #[account(
        mut,
        seeds = [b"dispute", dispute.order_id.as_ref()],
        bump = dispute.bump,
    )]
    pub dispute: Account<'info, Dispute>,
}

#[derive(Accounts)]
pub struct ResolveDispute<'info> {
    pub arbiter: Signer<'info>,
    #[account(
        mut,
        seeds = [b"dispute", dispute.order_id.as_ref()],
        bump = dispute.bump,
        constraint = dispute.arbiter == arbiter.key() @ DisputeError::Unauthorized,
    )]
    pub dispute: Account<'info, Dispute>,
    #[account(mut, token::mint = dispute.usdc_mint, token::authority = dispute)]
    pub bond_vault_usdc: Account<'info, TokenAccount>,
    // Both payout destinations are pinned to the recorded parties; only one is
    // paid, per refund_customer.
    #[account(mut, token::mint = dispute.usdc_mint, token::authority = dispute.customer)]
    pub customer_usdc: Account<'info, TokenAccount>,
    #[account(mut, token::mint = dispute.usdc_mint, token::authority = dispute.assistant)]
    pub assistant_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[account]
#[derive(InitSpace)]
pub struct Dispute {
    pub order_id: [u8; 32],
    pub customer: Pubkey,
    pub assistant: Pubkey,
    pub arbiter: Pubkey,
    pub usdc_mint: Pubkey,
    pub bond_amount: u64,
    pub customer_evidence: [u8; 32],
    pub assistant_evidence: [u8; 32],
    pub status: DisputeStatus,
    pub winner: Pubkey,
    pub created_at: i64,
    pub deadline: i64,
    pub resolved_at: i64,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum DisputeStatus {
    EvidenceSubmission,
    Resolved,
}

#[event]
pub struct DisputeRaised {
    pub order_id: [u8; 32],
    pub customer: Pubkey,
    pub assistant: Pubkey,
    pub bond_amount: u64,
}

#[event]
pub struct EvidenceSubmitted {
    pub order_id: [u8; 32],
    pub party: u8,
}

#[event]
pub struct DisputeResolved {
    pub order_id: [u8; 32],
    pub winner: Pubkey,
    pub refund_customer: bool,
    pub bond_amount: u64,
}

#[error_code]
pub enum DisputeError {
    #[msg("Dispute is not in a valid status for this action")]
    InvalidStatus,
    #[msg("Evidence submission deadline has passed")]
    DeadlinePassed,
    #[msg("Bond is below the minimum required")]
    BondTooLow,
    #[msg("Signer not authorized for this action")]
    Unauthorized,
    #[msg("Unknown party index (expected 0=customer, 1=assistant)")]
    InvalidParty,
    #[msg("Math overflow")]
    MathOverflow,
}

// CONTRACT-006: Registry program.
//
// AUDIT-002 cleanup: previously a no-op placeholder with no declare_id! (it
// could not compile, blocking the workspace build). Fleshed into a minimal but
// real assistant registry: an assistant creates a profile PDA holding a
// metadata hash (off-chain profile document) and an active flag. This gives the
// marketplace/escrow flow a canonical on-chain assistant record and replaces
// the empty stub. Reputation, staking linkage, and KYC attestations are future
// work.
//
// CONTRACT-005: events go through emit_cpi! like the other programs. The
// registry holds no funds and has no admin, so it has no pause flag.
//
// declare_id placeholder — see ADV-F-014.

use anchor_lang::prelude::*;

declare_id!("kC9z6fbEeRvdHpJQMGngBkBfrdYFbR3wqpkmKyx8RbR");

#[program]
pub mod registry {
    use super::*;

    pub fn register_assistant(ctx: Context<RegisterAssistant>, metadata_hash: [u8; 32]) -> Result<()> {
        let profile = &mut ctx.accounts.profile;
        profile.assistant = ctx.accounts.assistant.key();
        profile.metadata_hash = metadata_hash;
        profile.active = true;
        profile.registered_at = Clock::get()?.unix_timestamp;
        profile.bump = ctx.bumps.profile;

        let registered = AssistantRegistered { assistant: profile.assistant };
        emit_cpi!(registered);
        Ok(())
    }

    pub fn update_profile(ctx: Context<UpdateProfile>, metadata_hash: [u8; 32], active: bool) -> Result<()> {
        let profile = &mut ctx.accounts.profile;
        profile.metadata_hash = metadata_hash;
        profile.active = active;

        let updated = AssistantUpdated { assistant: profile.assistant, active };
        emit_cpi!(updated);
        Ok(())
    }
}

#[event_cpi]
#[derive(Accounts)]
pub struct RegisterAssistant<'info> {
    #[account(mut)]
    pub assistant: Signer<'info>,
    #[account(
        init,
        payer = assistant,
        space = 8 + AssistantProfile::INIT_SPACE,
        seeds = [b"assistant", assistant.key().as_ref()],
        bump
    )]
    pub profile: Account<'info, AssistantProfile>,
    pub system_program: Program<'info, System>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct UpdateProfile<'info> {
    pub assistant: Signer<'info>,
    #[account(
        mut,
        seeds = [b"assistant", assistant.key().as_ref()],
        bump = profile.bump,
        has_one = assistant @ RegistryError::Unauthorized,
    )]
    pub profile: Account<'info, AssistantProfile>,
}

#[account]
#[derive(InitSpace)]
pub struct AssistantProfile {
    pub assistant: Pubkey,
    pub metadata_hash: [u8; 32],
    pub active: bool,
    pub registered_at: i64,
    pub bump: u8,
}

#[event]
pub struct AssistantRegistered {
    pub assistant: Pubkey,
}

#[event]
pub struct AssistantUpdated {
    pub assistant: Pubkey,
    pub active: bool,
}

#[error_code]
pub enum RegistryError {
    #[msg("Signer not authorized for this action")]
    Unauthorized,
}

// RIDE-002: rides program. Holds one fixed fare per ride and divides it by the rules of
// core/rules/ride-rules.json, which live in the ride-core crate.
//
//   Booked -> OnTheWay -> Arrived -> InTrip -> Ended -> Settled
//   Booked | OnTheWay | Arrived -> Cancelled            (cancel_ride, expire_ride: full refund)
//   Ended -> Agreeing -> Panel -> Settled               (an offer, a concession, a verdict, the fallback)
//
// The jury program gives the verdict (resolve_dispute). WEAKNESS: its operator fills the
// lists that the reviewers are drawn from, so a dishonest operator still decides the refund. Until
// there is a check of who may be a reviewer, both programs run on a local validator only.
//
// Money
//   - book_ride moves the whole fare from the rider to the vault, the USDC ATA of the Ride PDA.
//     There is no fee.
//   - Settling only writes down what each side is owed (rider_due + driver_due == fare). It needs
//     no token account, so a rider who closes their account, or whose account the USDC issuer
//     froze, cannot stop the driver from being paid, nor the other way round.
//   - pay_out pays one side. Anyone may push a side's money to that side's own ATA; the side
//     itself may name any token account it owns. 30 days after settling anyone may name such an
//     account, because a side can lose its ATA for good (by signing it over to somebody else) and
//     the ride, with the payer's rent, could then never be closed.
//   - close_ride returns the rent to `payer` (who need not be the rider) once nothing is owed.
//
// Authority
//   - The admin can stop new bookings (pause) and hand over the admin role. It has no instruction
//     that touches a booked ride. Whoever holds the upgrade key can replace this code: until that
//     key is frozen or behind a timelock, "nobody can move the fare" is a promise, not a fact.
//   - A disputed fare is divided by an offer both sides signed, goes to one side if the other gives
//     up, or is divided by the verdict of the jury program, or after 7 days by the fallback. No
//     other key or program can divide it; the jury itself is only as honest as its operator.
//   - Every state has a deadline after which anyone can move the ride on. If the USDC issuer
//     freezes the vault or the mint, payouts fail until it is thawed; nothing is lost meanwhile.
//   - Not covered when no panel decides (there may be no lists, or nobody free to claim): after the rider has
//     signed the start, a driver who ends the trip at once and offers nothing back is owed the
//     whole fare on day 7. A rider's dispute only delays that. Do not put real money in.
//
// Privacy: accounts and events hold keys, amounts, times and one salted terms hash. Never put an
// address, name, plate, start code or message on-chain; an unsalted hash of any of them can be
// guessed.
//
// A closed ride's address can be booked again by the same rider with the same ride_id. Off-chain
// records are keyed by (ride, booked_at), never by the address alone.
//
// declare_id! is a placeholder (ADV-F-014), and so is JURY_PROGRAM_ID.

use anchor_lang::prelude::*;
// Imported by alias: Anchor 0.30.1 IDL build resolves Program<'info, T> by T's last path segment.
use crate::program::Rides as ThisProgram;
use anchor_spl::{
    associated_token::{get_associated_token_address, AssociatedToken},
    token::{self, CloseAccount, Mint, Token, TokenAccount, Transfer},
};
use ride_core::{self as rules, Actor, Event as Rule};

declare_id!("kCG8Utmwj5MosjYfAB4BdDM8LkgxTz2PAWtmm1c5bQq");

pub const CONFIG_SEED: &[u8] = b"config";
pub const RIDE_SEED: &[u8] = b"ride";
pub const RESOLVER_SEED: &[u8] = b"resolver";
// ride-core counts cents; USDC has 6 decimals. Every amount in this program is whole cents.
pub const USDC_DECIMALS: u8 = 6;
pub const BASE_UNITS_PER_CENT: u64 = 10_000;
pub const RIDE_VERSION: u8 = 1;
// How long after settling only the side itself may choose a token account other than its ATA.
pub const ANY_ACCOUNT_AFTER: i64 = 30 * 24 * 60 * 60;

// The jury program (programs/jury, kCAUevGzgNKebLVZJHBbFZJHWZAh3r6BqU7HBo9cYcZ), whose resolver PDA
// gives the verdict. Hard-coded, so that no admin can appoint another resolver. Whatever program
// runs at this ID decides disputed fares: it is a placeholder until both programs get real IDs,
// which must happen before any deployment.
pub const JURY_PROGRAM_ID: Pubkey = Pubkey::new_from_array([
    11, 16, 152, 231, 68, 17, 253, 65, 166, 120, 230, 243, 109, 186, 98, 35, 95, 124, 113, 51, 224,
    196, 159, 136, 127, 36, 152, 255, 70, 150, 104, 162,
]);

#[program]
pub mod rides {
    use super::*;

    pub fn initialize_config(ctx: Context<InitializeConfig>, admin: Pubkey) -> Result<()> {
        require_keys_neq!(admin, Pubkey::default(), RidesError::InvalidKey);
        require!(ctx.accounts.usdc_mint.decimals == USDC_DECIMALS, RidesError::WrongDecimals);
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

    // Blocks book_ride only. A booked ride always runs to its end.
    pub fn set_paused(ctx: Context<AdminOnly>, paused: bool) -> Result<()> {
        ctx.accounts.config.paused = paused;
        emit_cpi!(PauseChanged { paused, admin: ctx.accounts.admin.key() });
        Ok(())
    }

    // The rider books one driver, who already said yes off-chain, at a fixed fare.
    // terms_hash = sha256(32 random bytes || the agreed terms); the app keeps both parts.
    pub fn book_ride(
        ctx: Context<BookRide>,
        ride_id: [u8; 32],
        driver: Pubkey,
        fare: u64,
        terms_hash: [u8; 32],
    ) -> Result<()> {
        let fare_cents = cents(fare)?;
        require!(rules::valid_fare(fare_cents), RidesError::InvalidFare);
        require!(terms_hash != [0u8; 32], RidesError::InvalidTerms);
        require_keys_neq!(driver, Pubkey::default(), RidesError::InvalidKey);
        require_keys_neq!(driver, ctx.accounts.rider.key(), RidesError::InvalidKey);

        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.rider_usdc.to_account_info(),
                    to: ctx.accounts.vault_usdc.to_account_info(),
                    authority: ctx.accounts.rider.to_account_info(),
                },
            ),
            fare,
        )?;

        let now = Clock::get()?.unix_timestamp;
        let ride = &mut ctx.accounts.ride;
        ride.version = RIDE_VERSION;
        ride.rider = ctx.accounts.rider.key();
        ride.driver = driver;
        ride.payer = ctx.accounts.payer.key();
        ride.ride_id = ride_id;
        ride.terms_hash = terms_hash;
        ride.usdc_mint = ctx.accounts.usdc_mint.key();
        ride.fare = fare;
        ride.bump = ctx.bumps.ride;
        ride.store(&rules::Ride::booked(rules::Booking::NamedDriver, fare_cents, now));

        let booked = RideBooked {
            ride: ride.key(),
            rider: ride.rider,
            driver,
            payer: ride.payer,
            fare,
            terms_hash,
            booked_at: now,
        };
        emit_cpi!(booked);
        Ok(())
    }

    // The driver names the fare and terms they saw. Otherwise a rider could cancel and book the
    // same ride_id for less while the driver's signature is on its way.
    pub fn accept_ride(ctx: Context<RideAction>, fare: u64, terms_hash: [u8; 32]) -> Result<()> {
        let actor = ctx.accounts.driver()?;
        let ride = &mut ctx.accounts.ride;
        require!(ride.fare == fare && ride.terms_hash == terms_hash, RidesError::TermsMismatch);
        let (moved, _) = ride.step(Rule::DriverAccepts, actor, ctx.accounts.signer.key())?;
        emit_cpi!(moved);
        Ok(())
    }

    // Before the trip starts: full refund, no fee. Until the driver accepts only the rider can
    // cancel (a driver who does not want the ride lets the 3 minutes pass), then either side. A
    // driver who has arrived must wait 10 minutes first.
    pub fn cancel_ride(ctx: Context<RideAction>) -> Result<()> {
        let actor = ctx.accounts.party()?;
        let (moved, settled) = ctx.accounts.ride.finish(Rule::Cancel, actor, ctx.accounts.signer.key(), SettledBy::Cancel)?;
        emit_cpi!(moved);
        emit_cpi!(settled);
        Ok(())
    }

    // The clock's way out of Booked, OnTheWay and Arrived: full refund.
    pub fn expire_ride(ctx: Context<RideAction>) -> Result<()> {
        require!(
            matches!(ctx.accounts.ride.state, RideState::Booked | RideState::OnTheWay | RideState::Arrived),
            RidesError::InvalidState
        );
        let (moved, settled) = ctx.accounts.ride.finish(Rule::Timeout, Actor::Clock, ctx.accounts.signer.key(), SettledBy::Cancel)?;
        emit_cpi!(moved);
        emit_cpi!(settled);
        Ok(())
    }

    // The driver's claim, not proof: no money depends on it.
    pub fn mark_arrived(ctx: Context<RideAction>) -> Result<()> {
        let actor = ctx.accounts.driver()?;
        let (moved, _) = ctx.accounts.ride.step(Rule::DriverArrives, actor, ctx.accounts.signer.key())?;
        emit_cpi!(moved);
        Ok(())
    }

    // Signed by the rider only: this signature is the evidence that both were there. The
    // four-digit code stays on the phones, where it cannot be brute-forced.
    pub fn start_trip(ctx: Context<RideAction>) -> Result<()> {
        let actor = ctx.accounts.party()?;
        let (moved, _) = ctx.accounts.ride.step(Rule::Start, actor, ctx.accounts.signer.key())?;
        emit_cpi!(moved);
        Ok(())
    }

    // Either side; from 12 hours after the start, anyone. The trip then counts as ended at that
    // deadline, whoever reports it and however late, and leaves 72 instead of 24 hours to object.
    // To object to a trip nobody ended, send end_trip and open_dispute in one transaction.
    pub fn end_trip(ctx: Context<RideAction>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let ride = &ctx.accounts.ride;
        let (event, actor) = if ride.state == RideState::InTrip && ride.rules().timed_out(now) {
            (Rule::Timeout, Actor::Clock)
        } else {
            (Rule::End, ctx.accounts.party()?)
        };
        let (moved, _) = ctx.accounts.ride.step(event, actor, ctx.accounts.signer.key())?;
        emit_cpi!(moved);
        Ok(())
    }

    // "All good": the driver gets the whole fare now.
    pub fn confirm(ctx: Context<RideAction>) -> Result<()> {
        let actor = ctx.accounts.party()?;
        let (moved, settled) = ctx.accounts.ride.finish(Rule::AllGood, actor, ctx.accounts.signer.key(), SettledBy::Rider)?;
        emit_cpi!(moved);
        emit_cpi!(settled);
        Ok(())
    }

    // Nobody objected in time: anyone can settle the fare to the driver.
    pub fn finalize(ctx: Context<RideAction>) -> Result<()> {
        require!(ctx.accounts.ride.state == RideState::Ended, RidesError::InvalidState);
        let (moved, settled) = ctx.accounts.ride.finish(Rule::Timeout, Actor::Clock, ctx.accounts.signer.key(), SettledBy::Clock)?;
        emit_cpi!(moved);
        emit_cpi!(settled);
        Ok(())
    }

    // Stops the automatic payment. `asked` is how much the signer wants the rider to get back; it
    // is a claim, not an offer the other side can accept. A report that asks for nothing is a note
    // that stays in the app: here it is refused, and the payout clock keeps running.
    pub fn open_dispute(ctx: Context<RideAction>, asked: u64) -> Result<()> {
        let actor = ctx.accounts.party()?;
        let by = ctx.accounts.signer.key();
        let ride = &mut ctx.accounts.ride;
        let (moved, _) = ride.step(Rule::Report { asked: cents(asked)? }, actor, by)?;
        let opened = DisputeOpened { ride: ride.key(), by, asked };
        emit_cpi!(moved);
        emit_cpi!(opened);
        Ok(())
    }

    // A signed offer: "this much goes back to the rider". The highest one the driver ever signs is
    // also what the rider gets if the panel fails.
    pub fn make_offer(ctx: Context<RideAction>, refund: u64) -> Result<()> {
        let actor = ctx.accounts.party()?;
        let by = ctx.accounts.signer.key();
        let ride = &mut ctx.accounts.ride;
        ride.step(Rule::Offer { refund: cents(refund)? }, actor, by)?;
        let made = OfferMade { ride: ride.key(), by, refund };
        emit_cpi!(made);
        Ok(())
    }

    // Names the offer being accepted, so an offer changed in the meantime is refused.
    pub fn accept_offer(ctx: Context<RideAction>, refund: u64) -> Result<()> {
        let actor = ctx.accounts.party()?;
        let accept = Rule::AcceptOffer { refund: cents(refund)? };
        let (moved, settled) = ctx.accounts.ride.finish(accept, actor, ctx.accounts.signer.key(), SettledBy::Agreement)?;
        emit_cpi!(moved);
        emit_cpi!(settled);
        Ok(())
    }

    // The signer gives up everything: a rider pays the whole fare, a driver returns it. Possible
    // while the dispute is open, also when nobody reported the end of the 24 hours to agree, but
    // refused from 7 days after the dispute on: then only expire_dispute settles the ride.
    pub fn concede(ctx: Context<RideAction>) -> Result<()> {
        let actor = ctx.accounts.party()?;
        let by = ctx.accounts.signer.key();
        let (moved, settled) = ctx.accounts.ride.finish_dispute(Rule::Concede, actor, by, SettledBy::Concession)?;
        emit_cpi!(moved);
        emit_cpi!(settled);
        Ok(())
    }

    // Either side at any time; anyone once the 24 hours to agree are over. Closes the offers, so
    // nobody can take one after seeing which way the opened votes lean.
    pub fn ask_panel(ctx: Context<RideAction>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let ride = &ctx.accounts.ride;
        let (event, actor) = if ride.state == RideState::Agreeing && ride.rules().timed_out(now) {
            (Rule::Timeout, Actor::Clock)
        } else {
            (Rule::AskPanel, ctx.accounts.party()?)
        };
        let (moved, _) = ctx.accounts.ride.step(event, actor, ctx.accounts.signer.key())?;
        emit_cpi!(moved);
        Ok(())
    }

    // Only the jury program can call this, see JURY_PROGRAM_ID. disputed_at names the dispute that
    // was judged: the same address can hold a later ride once this one is closed.
    pub fn resolve_dispute(ctx: Context<ResolveDispute>, rider_bps: u16, disputed_at: i64) -> Result<()> {
        let by = ctx.accounts.resolver.key();
        require!(ctx.accounts.ride.disputed_at == disputed_at, RidesError::WrongDispute);
        let verdict = Rule::Verdict { refund_bps: rider_bps };
        let (moved, settled) = ctx.accounts.ride.finish(verdict, Actor::Panel, by, SettledBy::Panel)?;
        emit_cpi!(moved);
        emit_cpi!(settled);
        Ok(())
    }

    // No verdict within 7 days of the report: the fallback of ride-rules.json.
    pub fn expire_dispute(ctx: Context<RideAction>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let by = ctx.accounts.signer.key();
        let ride = &mut ctx.accounts.ride;
        require!(matches!(ride.state, RideState::Agreeing | RideState::Panel), RidesError::InvalidState);
        let deadline = ride.disputed_at.saturating_add(rules::clocks::DISPUTE_DEADLINE);
        require!(now >= deadline, RidesError::TooEarly);
        let (moved, settled) = ride.finish_dispute(Rule::Timeout, Actor::Clock, by, SettledBy::Fallback)?;
        emit_cpi!(moved);
        emit_cpi!(settled);
        Ok(())
    }

    // Pays one side what it is owed; see PayOut for where the money may go.
    pub fn pay_out(ctx: Context<PayOut>, to: Party) -> Result<()> {
        let ride = &mut ctx.accounts.ride;
        let payee = ride.key_of(to);
        let destination = &ctx.accounts.destination;
        require_keys_eq!(destination.owner, payee, RidesError::InvalidDestination);
        let own_choice = ctx.accounts.signer.key() == payee;
        let now = Clock::get()?.unix_timestamp;
        if !own_choice && now < ride.settled_at.saturating_add(ANY_ACCOUNT_AFTER) {
            let ata = get_associated_token_address(&payee, &ride.usdc_mint);
            require_keys_eq!(destination.key(), ata, RidesError::InvalidDestination);
        }

        let due = match to {
            Party::Rider => &mut ride.rider_due,
            Party::Driver => &mut ride.driver_due,
        };
        let amount = std::mem::take(due);
        require!(amount > 0, RidesError::NothingDue);
        ride.pay(&ctx.accounts.vault_usdc, &destination.to_account_info(), &ctx.accounts.token_program, amount)?;

        let paid = RidePaid { ride: ride.key(), to, amount, destination: destination.key() };
        emit_cpi!(paid);
        Ok(())
    }

    // Anyone, once both sides are paid. Tokens somebody sent to the vault by hand go to the payer
    // together with the rent; without that they would keep the vault from closing.
    pub fn close_ride(ctx: Context<CloseRide>) -> Result<()> {
        let ride = &ctx.accounts.ride;
        require!(
            matches!(ride.state, RideState::Settled | RideState::Cancelled),
            RidesError::InvalidState
        );
        require!(ride.rider_due == 0 && ride.driver_due == 0, RidesError::StillOwed);

        let left = ctx.accounts.vault_usdc.amount;
        if left > 0 {
            let to = ctx.accounts.payer_usdc.as_ref().ok_or(RidesError::PayerAccountMissing)?;
            ride.pay(&ctx.accounts.vault_usdc, &to.to_account_info(), &ctx.accounts.token_program, left)?;
        }
        let bump = [ride.bump];
        token::close_account(CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            CloseAccount {
                account: ctx.accounts.vault_usdc.to_account_info(),
                destination: ctx.accounts.payer.to_account_info(),
                authority: ride.to_account_info(),
            },
            &[&ride.seeds(&bump)],
        ))?;
        let closed = RideClosed { ride: ride.key() };
        emit_cpi!(closed);
        Ok(())
    }
}

fn cents(amount: u64) -> Result<u64> {
    require!(amount % BASE_UNITS_PER_CENT == 0, RidesError::InvalidAmount);
    Ok(amount / BASE_UNITS_PER_CENT)
}

trait RideExt<'info> {
    fn step(&mut self, event: Rule, actor: Actor, signer: Pubkey) -> Result<(RideMoved, Option<rules::Split>)>;
    fn finish(&mut self, event: Rule, actor: Actor, signer: Pubkey, by: SettledBy) -> Result<(RideMoved, RideSettled)>;
    fn finish_dispute(&mut self, event: Rule, actor: Actor, signer: Pubkey, by: SettledBy) -> Result<(RideMoved, RideSettled)>;
    fn pay(
        &self,
        vault: &Account<'info, TokenAccount>,
        to: &AccountInfo<'info>,
        token_program: &Program<'info, Token>,
        amount: u64,
    ) -> Result<()>;
}

impl<'info> RideExt<'info> for Account<'info, Ride> {
    fn step(&mut self, event: Rule, actor: Actor, signer: Pubkey) -> Result<(RideMoved, Option<rules::Split>)> {
        let now = Clock::get()?.unix_timestamp;
        let from = self.state;
        let step = self.rules().apply(event, actor, now).map_err(RidesError::from)?;
        self.store(&step.ride);
        let moved = RideMoved { ride: self.key(), from, to: self.state, by: signer, at: now };
        Ok((moved, step.split))
    }

    // A step that ends the ride. The only place that writes rider_due and driver_due.
    fn finish(&mut self, event: Rule, actor: Actor, signer: Pubkey, by: SettledBy) -> Result<(RideMoved, RideSettled)> {
        let (moved, split) = self.step(event, actor, signer)?;
        let split = split.ok_or(RidesError::InvalidState)?;
        self.rider_due = split.rider * BASE_UNITS_PER_CENT;
        self.driver_due = self.fare - self.rider_due;
        self.settled_at = moved.at;
        let settled = RideSettled {
            ride: self.key(),
            by,
            rider_amount: self.rider_due,
            driver_amount: self.driver_due,
        };
        Ok((moved, settled))
    }

    // Closes the agreeing window first if it is over and nobody has reported that.
    fn finish_dispute(&mut self, event: Rule, actor: Actor, signer: Pubkey, by: SettledBy) -> Result<(RideMoved, RideSettled)> {
        let from = self.state;
        if from == RideState::Agreeing && self.rules().timed_out(Clock::get()?.unix_timestamp) {
            self.step(Rule::Timeout, Actor::Clock, signer)?;
        }
        let (mut moved, settled) = self.finish(event, actor, signer, by)?;
        moved.from = from;
        Ok((moved, settled))
    }

    fn pay(
        &self,
        vault: &Account<'info, TokenAccount>,
        to: &AccountInfo<'info>,
        token_program: &Program<'info, Token>,
        amount: u64,
    ) -> Result<()> {
        let bump = [self.bump];
        token::transfer(
            CpiContext::new_with_signer(
                token_program.to_account_info(),
                Transfer { from: vault.to_account_info(), to: to.clone(), authority: self.to_account_info() },
                &[&self.seeds(&bump)],
            ),
            amount,
        )
    }
}

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(
        init,
        payer = authority,
        space = 8 + RidesConfig::INIT_SPACE,
        seeds = [CONFIG_SEED],
        bump
    )]
    pub config: Account<'info, RidesConfig>,
    pub usdc_mint: Account<'info, Mint>,
    #[account(
        constraint = program.programdata_address()? == Some(program_data.key())
            @ RidesError::Unauthorized
    )]
    pub program: Program<'info, ThisProgram>,
    #[account(
        constraint = program_data.upgrade_authority_address == Some(authority.key())
            @ RidesError::Unauthorized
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
        has_one = admin @ RidesError::Unauthorized,
    )]
    pub config: Account<'info, RidesConfig>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct AcceptAdmin<'info> {
    pub new_admin: Signer<'info>,
    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        constraint = config.pending_admin == new_admin.key() @ RidesError::Unauthorized,
    )]
    pub config: Account<'info, RidesConfig>,
}

#[event_cpi]
#[derive(Accounts)]
#[instruction(ride_id: [u8; 32])]
pub struct BookRide<'info> {
    // Pays the rent and gets it back from close_ride. The rider needs no SOL.
    #[account(mut)]
    pub payer: Signer<'info>,
    pub rider: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, constraint = !config.paused @ RidesError::Paused)]
    pub config: Box<Account<'info, RidesConfig>>,
    #[account(
        init,
        payer = payer,
        space = 8 + Ride::INIT_SPACE,
        seeds = [RIDE_SEED, rider.key().as_ref(), ride_id.as_ref()],
        bump
    )]
    pub ride: Box<Account<'info, Ride>>,
    #[account(address = config.usdc_mint @ RidesError::WrongMint)]
    pub usdc_mint: Box<Account<'info, Mint>>,
    #[account(mut, token::mint = usdc_mint, token::authority = rider)]
    pub rider_usdc: Box<Account<'info, TokenAccount>>,
    // init_if_needed: anyone can create this ATA first, and a plain `init` would then fail. Mint
    // and authority are still enforced on an existing account.
    #[account(
        init_if_needed,
        payer = payer,
        associated_token::mint = usdc_mint,
        associated_token::authority = ride
    )]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,
    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
}

// Every step that moves no money. The handler decides who may sign.
#[event_cpi]
#[derive(Accounts)]
pub struct RideAction<'info> {
    pub signer: Signer<'info>,
    #[account(
        mut,
        seeds = [RIDE_SEED, ride.rider.as_ref(), ride.ride_id.as_ref()],
        bump = ride.bump,
    )]
    pub ride: Box<Account<'info, Ride>>,
}

impl RideAction<'_> {
    fn party(&self) -> Result<Actor> {
        let signer = self.signer.key();
        if signer == self.ride.rider {
            Ok(Actor::Rider)
        } else if signer == self.ride.driver {
            Ok(Actor::Driver)
        } else {
            err!(RidesError::Unauthorized)
        }
    }

    fn driver(&self) -> Result<Actor> {
        require_keys_eq!(self.signer.key(), self.ride.driver, RidesError::Unauthorized);
        Ok(Actor::Driver)
    }
}

#[event_cpi]
#[derive(Accounts)]
pub struct ResolveDispute<'info> {
    #[account(seeds = [RESOLVER_SEED], bump, seeds::program = JURY_PROGRAM_ID)]
    pub resolver: Signer<'info>,
    #[account(
        mut,
        seeds = [RIDE_SEED, ride.rider.as_ref(), ride.ride_id.as_ref()],
        bump = ride.bump,
    )]
    pub ride: Box<Account<'info, Ride>>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct PayOut<'info> {
    pub signer: Signer<'info>,
    #[account(
        mut,
        seeds = [RIDE_SEED, ride.rider.as_ref(), ride.ride_id.as_ref()],
        bump = ride.bump,
    )]
    pub ride: Box<Account<'info, Ride>>,
    #[account(
        mut,
        associated_token::mint = ride.usdc_mint,
        associated_token::authority = ride
    )]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,
    // Owned by the side being paid; its ATA unless that side signs or 30 days have passed (checked in
    // the handler).
    #[account(mut, token::mint = ride.usdc_mint)]
    pub destination: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct CloseRide<'info> {
    pub signer: Signer<'info>,
    #[account(
        mut,
        close = payer,
        seeds = [RIDE_SEED, ride.rider.as_ref(), ride.ride_id.as_ref()],
        bump = ride.bump,
    )]
    pub ride: Box<Account<'info, Ride>>,
    /// CHECK: rent recipient; pinned to the ride's payer.
    #[account(mut, address = ride.payer @ RidesError::Unauthorized)]
    pub payer: UncheckedAccount<'info>,
    #[account(
        mut,
        associated_token::mint = ride.usdc_mint,
        associated_token::authority = ride
    )]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,
    // Only needed when somebody sent tokens to the vault.
    #[account(mut, token::mint = ride.usdc_mint, token::authority = ride.payer)]
    pub payer_usdc: Option<Box<Account<'info, TokenAccount>>>,
    pub token_program: Program<'info, Token>,
}

#[account]
#[derive(InitSpace)]
pub struct RidesConfig {
    pub admin: Pubkey,
    // Proposed by propose_admin; default when no transfer is pending.
    pub pending_admin: Pubkey,
    pub usdc_mint: Pubkey,
    // Blocks book_ride only.
    pub paused: bool,
    pub bump: u8,
}

// Times are unix seconds, 0 until that step happened.
#[account]
#[derive(InitSpace)]
pub struct Ride {
    // Layout of this account. A release that changes it must still read the rides already booked.
    pub version: u8,
    pub rider: Pubkey,
    pub driver: Pubkey,
    // Paid the rent of this account and the vault, and gets it back.
    pub payer: Pubkey,
    pub ride_id: [u8; 32],
    pub terms_hash: [u8; 32],
    pub usdc_mint: Pubkey,
    pub fare: u64,
    pub state: RideState,
    pub booked_at: i64,
    pub accepted_at: i64,
    pub arrived_at: i64,
    pub started_at: i64,
    pub ended_at: i64,
    // True if the 12-hour limit ended the trip, not a person.
    pub ended_by_timeout: bool,
    pub disputed_at: i64,
    pub settled_at: i64,
    // Standing offers: how much of the fare goes back to the rider.
    pub rider_offer: Option<u64>,
    pub driver_offer: Option<u64>,
    // The highest refund the driver ever offered: what the rider gets if the panel fails.
    pub highest_driver_offer: Option<u64>,
    // Set once by settling, zeroed by pay_out. Sum == fare at settlement.
    pub rider_due: u64,
    pub driver_due: u64,
    pub bump: u8,
    // Zero. Later fields take their bytes from here, so that booked rides keep their size.
    pub reserved: [u8; 64],
}

impl Ride {
    fn seeds<'a>(&'a self, bump: &'a [u8; 1]) -> [&'a [u8]; 4] {
        [RIDE_SEED, self.rider.as_ref(), self.ride_id.as_ref(), bump]
    }

    fn key_of(&self, party: Party) -> Pubkey {
        match party {
            Party::Rider => self.rider,
            Party::Driver => self.driver,
        }
    }

    fn rules(&self) -> rules::Ride {
        rules::Ride {
            state: self.state.into(),
            fare: self.fare / BASE_UNITS_PER_CENT,
            booking: rules::Booking::NamedDriver,
            booked_at: self.booked_at,
            accepted_at: self.accepted_at,
            arrived_at: self.arrived_at,
            started_at: (self.started_at != 0).then_some(self.started_at),
            ended_at: self.ended_at,
            ended_by: if self.ended_by_timeout { rules::EndedBy::Timeout } else { rules::EndedBy::Person },
            reported_at: self.disputed_at,
            rider_offer: self.rider_offer.map(|amount| amount / BASE_UNITS_PER_CENT),
            driver_offer: self.driver_offer.map(|amount| amount / BASE_UNITS_PER_CENT),
            highest_driver_offer: self.highest_driver_offer.map(|amount| amount / BASE_UNITS_PER_CENT),
            // Redraws would be the jury program's business.
            redraws: 0,
        }
    }

    fn store(&mut self, from: &rules::Ride) {
        self.state = from.state.into();
        self.booked_at = from.booked_at;
        self.accepted_at = from.accepted_at;
        self.arrived_at = from.arrived_at;
        self.started_at = from.started_at.unwrap_or(0);
        self.ended_at = from.ended_at;
        self.ended_by_timeout = from.ended_by == rules::EndedBy::Timeout;
        self.disputed_at = from.reported_at;
        self.rider_offer = from.rider_offer.map(|cents| cents * BASE_UNITS_PER_CENT);
        self.driver_offer = from.driver_offer.map(|cents| cents * BASE_UNITS_PER_CENT);
        self.highest_driver_offer = from.highest_driver_offer.map(|cents| cents * BASE_UNITS_PER_CENT);
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum RideState {
    // Paid for; the named driver has 3 minutes to accept.
    Booked,
    OnTheWay,
    Arrived,
    InTrip,
    Ended,
    Agreeing,
    Panel,
    Settled,
    Cancelled,
}

impl From<RideState> for rules::State {
    fn from(state: RideState) -> Self {
        match state {
            RideState::Booked => rules::State::Searching,
            RideState::OnTheWay => rules::State::OnTheWay,
            RideState::Arrived => rules::State::Arrived,
            RideState::InTrip => rules::State::InTrip,
            RideState::Ended => rules::State::Ended,
            RideState::Agreeing => rules::State::Agreeing,
            RideState::Panel => rules::State::Panel,
            RideState::Settled => rules::State::Settled,
            RideState::Cancelled => rules::State::Cancelled,
        }
    }
}

impl From<rules::State> for RideState {
    fn from(state: rules::State) -> Self {
        match state {
            rules::State::Searching => RideState::Booked,
            rules::State::OnTheWay => RideState::OnTheWay,
            rules::State::Arrived => RideState::Arrived,
            rules::State::InTrip => RideState::InTrip,
            rules::State::Ended => RideState::Ended,
            rules::State::Agreeing => RideState::Agreeing,
            // No instruction sends SafetyReport, so SafetyHold cannot occur here; if it ever did,
            // Panel is the state with a deadline.
            rules::State::Panel | rules::State::SafetyHold => RideState::Panel,
            rules::State::Settled => RideState::Settled,
            rules::State::Cancelled => RideState::Cancelled,
        }
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub enum Party {
    Rider,
    Driver,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub enum SettledBy {
    // Cancelled by a person or by a deadline before the start.
    Cancel,
    Rider,
    Clock,
    Agreement,
    Panel,
    Fallback,
    // One side gave up everything.
    Concession,
}

// Every ride event names the ride account first.

#[event]
pub struct RideBooked {
    pub ride: Pubkey,
    pub rider: Pubkey,
    pub driver: Pubkey,
    pub payer: Pubkey,
    pub fare: u64,
    pub terms_hash: [u8; 32],
    pub booked_at: i64,
}

#[event]
pub struct RideMoved {
    pub ride: Pubkey,
    pub from: RideState,
    pub to: RideState,
    // Whoever signed; for a deadline, whoever reported it.
    pub by: Pubkey,
    pub at: i64,
}

#[event]
pub struct DisputeOpened {
    pub ride: Pubkey,
    pub by: Pubkey,
    pub asked: u64,
}

#[event]
pub struct OfferMade {
    pub ride: Pubkey,
    pub by: Pubkey,
    pub refund: u64,
}

#[event]
pub struct RideSettled {
    pub ride: Pubkey,
    pub by: SettledBy,
    pub rider_amount: u64,
    pub driver_amount: u64,
}

#[event]
pub struct RidePaid {
    pub ride: Pubkey,
    pub to: Party,
    pub amount: u64,
    pub destination: Pubkey,
}

#[event]
pub struct RideClosed {
    pub ride: Pubkey,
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

// Error codes are stable (6000 + index): append only.
#[error_code]
pub enum RidesError {
    #[msg("The ride is not in a state that allows this")]
    InvalidState,
    #[msg("Signer not authorized for this action")]
    Unauthorized,
    #[msg("New bookings are paused; booked rides are not affected")]
    Paused,
    #[msg("Too early for this action")]
    TooEarly,
    #[msg("The time for this action has passed")]
    TooLate,
    #[msg("Fare is below the minimum or above the maximum")]
    InvalidFare,
    #[msg("Amount must be whole cents and no more than the fare; a dispute asks for more than nothing")]
    InvalidAmount,
    #[msg("The other side's latest offer is a different amount")]
    OfferChanged,
    #[msg("Fare or terms differ from what the driver agreed to")]
    TermsMismatch,
    #[msg("The terms hash is empty")]
    InvalidTerms,
    #[msg("Mint is not the configured USDC mint")]
    WrongMint,
    #[msg("Key is empty or not allowed in this role")]
    InvalidKey,
    #[msg("Nothing is owed to this side")]
    NothingDue,
    #[msg("A side has not been paid yet")]
    StillOwed,
    #[msg("The token account may not receive this payout")]
    InvalidDestination,
    #[msg("The vault holds extra tokens; pass the payer's token account")]
    PayerAccountMissing,
    #[msg("The mint does not have the 6 decimals of USDC")]
    WrongDecimals,
    #[msg("The verdict is for another dispute")]
    WrongDispute,
}

impl From<rules::Error> for RidesError {
    fn from(error: rules::Error) -> Self {
        match error {
            rules::Error::NotAllowedNow => RidesError::InvalidState,
            rules::Error::WrongActor => RidesError::Unauthorized,
            rules::Error::TooEarly => RidesError::TooEarly,
            rules::Error::TooLate => RidesError::TooLate,
            rules::Error::InvalidRefund => RidesError::InvalidAmount,
            rules::Error::OfferChanged => RidesError::OfferChanged,
        }
    }
}

#[cfg(test)]
mod verdict_tests;

#[cfg(test)]
mod tests {
    use super::*;

    const T0: i64 = 1_800_000_000;

    fn ride(state: RideState) -> Ride {
        Ride {
            version: RIDE_VERSION,
            rider: Pubkey::new_unique(),
            driver: Pubkey::new_unique(),
            payer: Pubkey::new_unique(),
            ride_id: [1; 32],
            terms_hash: [2; 32],
            usdc_mint: Pubkey::new_unique(),
            fare: 14_200_000,
            state,
            booked_at: T0,
            accepted_at: T0 + 1,
            arrived_at: T0 + 2,
            started_at: T0 + 3,
            ended_at: T0 + 4,
            ended_by_timeout: true,
            disputed_at: T0 + 5,
            settled_at: 0,
            rider_offer: Some(14_200_000),
            driver_offer: Some(3_550_000),
            highest_driver_offer: Some(4_000_000),
            rider_due: 0,
            driver_due: 0,
            bump: 255,
            reserved: [0; 64],
        }
    }

    const STATES: [RideState; 9] = [
        RideState::Booked,
        RideState::OnTheWay,
        RideState::Arrived,
        RideState::InTrip,
        RideState::Ended,
        RideState::Agreeing,
        RideState::Panel,
        RideState::Settled,
        RideState::Cancelled,
    ];

    #[test]
    fn nothing_is_lost_between_the_account_and_the_rules() {
        for state in STATES {
            for no_offers in [false, true] {
                let mut before = ride(state);
                if no_offers {
                    (before.rider_offer, before.driver_offer, before.highest_driver_offer) = (None, None, None);
                    (before.started_at, before.ended_by_timeout) = (0, false);
                }
                let mut after = before.clone();
                after.store(&before.rules());
                assert_eq!(before.try_to_vec().unwrap(), after.try_to_vec().unwrap(), "{state:?}");
            }
        }
    }

    #[test]
    fn every_unfinished_state_has_a_deadline() {
        for state in STATES {
            let finished = matches!(state, RideState::Settled | RideState::Cancelled);
            assert_eq!(ride(state).rules().deadline().is_none(), finished, "{state:?}");
        }
    }

    #[test]
    fn the_account_fits_its_space() {
        let len = ride(RideState::Panel).try_to_vec().unwrap().len();
        assert!(len <= Ride::INIT_SPACE, "{len} > {}", Ride::INIT_SPACE);
    }

    #[test]
    fn only_whole_cents() {
        assert_eq!(cents(14_200_000).unwrap(), 1_420);
        assert_eq!(cents(14_200_001).unwrap_err(), RidesError::InvalidAmount.into());
    }
}

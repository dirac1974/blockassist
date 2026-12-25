//! The jury seat, called through the program's real entry point with signatures that no transaction
//! could carry: a PDA's signature exists only inside a call from its own program, and the seat
//! belongs to the system program, which never makes one. The runtime is replaced by a fixed clock.
//!
//! Not in tests/: with a second test binary `anchor build` writes an IDL without address and errors.

use anchor_lang::{
    prelude::*,
    solana_program::{instruction::Instruction, program_error::ProgramError, program_stubs, system_program},
    AccountSerialize, InstructionData, ToAccountMetas,
};
use crate::{Ride, RideState, RidesError, BASE_UNITS_PER_CENT, JURY_PROGRAM_ID, RESOLVER_SEED, RIDE_SEED};
use std::sync::Once;

const NOW: i64 = 1_800_000_000;
const DISPUTED_AT: i64 = NOW - 1_000;
const FARE: u64 = 1_420 * BASE_UNITS_PER_CENT;

struct Runtime;
impl program_stubs::SyscallStubs for Runtime {
    fn sol_log(&self, _message: &str) {}
    fn sol_get_clock_sysvar(&self, clock: *mut u8) -> u64 {
        // SAFETY: the caller, `Clock::get`, passes a pointer to a `Clock`.
        unsafe { clock.cast::<Clock>().write(Clock { unix_timestamp: NOW, ..Clock::default() }) };
        0
    }
    // The only call made here is the program's own event.
    fn sol_invoke_signed(&self, ix: &Instruction, _: &[AccountInfo], _: &[&[&[u8]]]) -> anchor_lang::solana_program::entrypoint::ProgramResult {
        assert_eq!(ix.program_id, crate::ID);
        Ok(())
    }
}

fn account(key: Pubkey, signer: bool, data: Vec<u8>) -> AccountInfo<'static> {
    let key = Box::leak(Box::new(key));
    let lamports = Box::leak(Box::new(1_000_000_000));
    AccountInfo::new(key, signer, !data.is_empty(), lamports, Vec::leak(data), &crate::ID, false, 0)
}

fn resolver_of(program: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[RESOLVER_SEED], program).0
}

fn disputed_ride() -> (Pubkey, Ride) {
    let (rider, ride_id) = (Pubkey::new_unique(), [7; 32]);
    let (key, bump) = Pubkey::find_program_address(&[RIDE_SEED, rider.as_ref(), &ride_id], &crate::ID);
    let ride = Ride {
        version: crate::RIDE_VERSION,
        rider,
        driver: Pubkey::new_unique(),
        payer: rider,
        ride_id,
        terms_hash: [1; 32],
        usdc_mint: Pubkey::new_unique(),
        fare: FARE,
        state: RideState::Panel,
        booked_at: NOW - 6_000,
        accepted_at: NOW - 5_000,
        arrived_at: NOW - 4_000,
        started_at: NOW - 3_000,
        ended_at: NOW - 2_000,
        ended_by_timeout: false,
        disputed_at: DISPUTED_AT,
        settled_at: 0,
        rider_offer: None,
        driver_offer: None,
        highest_driver_offer: None,
        rider_due: 0,
        driver_due: 0,
        bump,
        reserved: [0; 64],
    };
    (key, ride)
}

/// The verdict signed by `resolver`: the ride afterwards, or the error code.
fn verdict(resolver: Pubkey, rider_bps: u16, disputed_at: i64) -> std::result::Result<Ride, u32> {
    static RUNTIME: Once = Once::new();
    RUNTIME.call_once(|| {
        program_stubs::set_syscall_stubs(Box::new(Runtime));
    });
    let (key, ride) = disputed_ride();
    let mut data = Vec::new();
    ride.try_serialize(&mut data).unwrap();
    let event_authority = Pubkey::find_program_address(&[b"__event_authority"], &crate::ID).0;
    let metas = crate::accounts::ResolveDispute { resolver, ride: key, event_authority, program: crate::ID }.to_account_metas(None);
    let infos: Vec<AccountInfo> =
        metas.iter().map(|meta| account(meta.pubkey, meta.is_signer, if meta.pubkey == key { data.clone() } else { vec![] })).collect();
    let infos: &'static [AccountInfo<'static>] = Vec::leak(infos);
    assert!(infos[0].is_signer);

    match crate::entry(&crate::ID, infos, &crate::instruction::ResolveDispute { rider_bps, disputed_at }.data()) {
        Ok(()) => Ok(Ride::try_deserialize(&mut &infos[1].data.borrow()[..]).unwrap()),
        Err(ProgramError::Custom(code)) => Err(code),
        Err(other) => panic!("{other:?}"),
    }
}

#[test]
fn the_seat_belongs_to_the_system_program() {
    assert_eq!(JURY_PROGRAM_ID, system_program::ID);
}

#[test]
fn the_signed_resolver_of_any_other_program_is_refused() {
    let wrong_seeds = u32::from(ErrorCode::ConstraintSeeds);
    // The last one is the placeholder used before: an ordinary key that somebody might have held.
    let placeholder = "kCAUevGzgNKebLVZJHBbFZJHWZAh3r6BqU7HBo9cYcZ".parse().unwrap();
    let programs = [crate::ID, Pubkey::new_unique(), placeholder];
    for program in programs {
        assert_eq!(verdict(resolver_of(&program), 5_000, DISPUTED_AT).err(), Some(wrong_seeds), "{program}");
    }
    assert_eq!(verdict(Pubkey::new_unique(), 5_000, DISPUTED_AT).err(), Some(wrong_seeds));
}

/// What a verdict would do if the seat could sign. It also shows that the refusals above are due
/// to the signer and nothing else.
#[test]
fn a_verdict_divides_the_fare_of_the_dispute_it_names() {
    let seat = resolver_of(&JURY_PROGRAM_ID);
    let ride = verdict(seat, 3_333, DISPUTED_AT).unwrap();
    assert_eq!((ride.state, ride.settled_at), (RideState::Settled, NOW));
    assert_eq!((ride.rider_due, ride.driver_due), (474 * BASE_UNITS_PER_CENT, 946 * BASE_UNITS_PER_CENT));

    for other in [DISPUTED_AT - 1, DISPUTED_AT + 1, 0] {
        assert_eq!(verdict(seat, 3_333, other).err(), Some(RidesError::WrongDispute.into()), "{other}");
    }
    assert_eq!(verdict(seat, 10_001, DISPUTED_AT).err(), Some(RidesError::InvalidAmount.into()));
}

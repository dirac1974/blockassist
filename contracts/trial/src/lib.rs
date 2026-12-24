//! Temporary: measures contracts/drand under bankrun. drand.rs is a copy CI makes of its lib.rs
//! with every function public.
use solana_program::{
    account_info::AccountInfo, entrypoint, entrypoint::ProgramResult, log::*, program::set_return_data,
    program_error::ProgramError, pubkey::Pubkey,
};

#[path = "drand.rs"]
mod drand;

entrypoint!(run);

fn run(_: &Pubkey, _: &[AccountInfo], data: &[u8]) -> ProgramResult {
    let (op, data) = data.split_first().unwrap();
    let fail = |e: drand::Rejected| ProgramError::Custom(e as u32);
    match op {
        0 => {
            let round = u64::from_le_bytes(data[..8].try_into().unwrap());
            let signature: [u8; 64] = data[8..].try_into().unwrap();
            let before = heap_left();
            sol_log_compute_units();
            let result = drand::verify(round, &signature);
            sol_log_compute_units();
            sol_log_64(before - heap_left(), 0, 0, 0, 0);
            result.map_err(fail)
        }
        1 => {
            let round = u64::from_le_bytes(data.try_into().unwrap());
            set_return_data(&drand::hash_round(round).map_err(fail)?);
            Ok(())
        }
        _ => {
            let u = drand::read(data).unwrap();
            set_return_data(&drand::map_to_curve(&u).map_err(fail)?);
            Ok(())
        }
    }
}

/// The default allocator keeps its position in the first word of the heap and moves down.
fn heap_left() -> u64 {
    let position = unsafe { *(entrypoint::HEAP_START_ADDRESS as *const u64) };
    if position == 0 { entrypoint::HEAP_START_ADDRESS + entrypoint::HEAP_LENGTH as u64 } else { position }
}

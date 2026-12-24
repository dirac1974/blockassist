//! Who sits on a panel. This file is the only place that decides it, and today it only checks what
//! the operator asks for. A random draw replaces `choose`; nothing else has to change for it.

use crate::JuryError;
use anchor_lang::prelude::*;
use ride_core::SEATS;

/// Five different people, none of them in `barred`. It cannot tell whether they are independent.
pub(crate) fn choose(named: [Pubkey; SEATS], barred: &[Pubkey]) -> Result<[Pubkey; SEATS]> {
    for (i, reviewer) in named.iter().enumerate() {
        require!(!barred.contains(reviewer) && !named[..i].contains(reviewer), JuryError::InvalidReviewer);
    }
    Ok(named)
}

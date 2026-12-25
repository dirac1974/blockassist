//! The ride rules of `core/rules/ride-rules.json`, with no I/O, clock or allocation.
//!
//! `core/` (TypeScript) implements the same table for the app. The tests of this crate read the
//! table and `core/rules/vectors.json`, so the two cannot drift apart unnoticed. The on-chain
//! `rides` program only maps accounts and signers onto [`Ride::apply`].
//!
//! Every state has one deadline ([`Ride::deadline`]). Before it only people (or the panel) can move
//! the ride; from that second on only [`Event::Timeout`] can. No instant allows both, so there is
//! no race between, say, a late dispute and an automatic payment.
//!
//! All money in this crate is in whole cents.

#![no_std]
#![forbid(unsafe_code)]

mod draw;
mod machine;
mod money;
mod panel;

pub use draw::*;
pub use machine::*;
pub use money::*;
pub use panel::*;

/// `ride-rules.json` `version`.
pub const RULES_VERSION: u32 = 1;

/// `clocks`, in seconds.
pub mod clocks {
    pub const OFFER_TIMEOUT: i64 = 300;
    pub const ACCEPT_TIMEOUT: i64 = 180;
    pub const DRIVER_MAY_LEAVE_AFTER: i64 = 600;
    pub const NO_PROGRESS_TIMEOUT: i64 = 7_200;
    pub const TRIP_TIMEOUT: i64 = 43_200;
    pub const PAYOUT_AFTER_ENDED_BY_PERSON: i64 = 259_200;
    pub const PAYOUT_AFTER_ENDED_BY_TIMEOUT: i64 = 259_200;
    pub const AGREE_WINDOW: i64 = 86_400;
    pub const PANEL_SEATING: i64 = 43_200;
    pub const PANEL_VOTING: i64 = 172_800;
    pub const PANEL_OPENING: i64 = 21_600;
    pub const DISPUTE_DEADLINE: i64 = 604_800;
}

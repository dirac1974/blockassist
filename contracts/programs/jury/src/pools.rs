// The lists people are drawn from. One Pool account holds both: first every rider, then every
// driver, each part sorted. The operator writes a draft and posts it; from then on nobody can
// change it, and anyone can read it.
//
// Whoever fills the lists decides who can be drawn. The program checks the form of a list, not
// whether its keys belong to real, different or suitable people.

use crate::{JuryConfig, JuryError, CONFIG_SEED};
use anchor_lang::prelude::*;
use ride_core::{MIN_LIST, PUBLIC_BEFORE_BOOKING};

pub const POOL_SEED: &[u8] = b"pool";
// A pool is kept this long after the next one took over: a ride booked under it can still be in a
// dispute. Far longer than the clocks of a ride and its dispute add up to (about 11 days).
pub const POOL_KEPT_SECS: i64 = 30 * 24 * 60 * 60;

const KEYS_START: usize = 8 + Pool::INIT_SPACE;
const KEY_LEN: usize = 32;

#[account]
#[derive(InitSpace)]
pub struct Pool {
    // 0, 1, 2, ... in the order posted.
    pub epoch: u64,
    pub payer: Pubkey,
    pub riders: u32,
    pub drivers: u32,
    // 0 while the operator is still writing the lists.
    pub posted_at: i64,
    pub bump: u8,
    // The keys follow in the account's data, 32 bytes each: riders, then drivers.
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq)]
pub enum List {
    Riders,
    Drivers,
}

#[derive(Accounts)]
pub struct StartPool<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    pub operator: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = operator @ JuryError::Unauthorized)]
    pub config: Account<'info, JuryConfig>,
    #[account(
        init,
        payer = payer,
        space = KEYS_START,
        seeds = [POOL_SEED, &config.pools_posted.to_le_bytes()],
        bump
    )]
    pub pool: Account<'info, Pool>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(list: List, keys: Vec<Pubkey>)]
pub struct AddToPool<'info> {
    #[account(mut, address = pool.payer @ JuryError::Unauthorized)]
    pub payer: Signer<'info>,
    pub operator: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = operator @ JuryError::Unauthorized)]
    pub config: Account<'info, JuryConfig>,
    #[account(
        mut,
        seeds = [POOL_SEED, &pool.epoch.to_le_bytes()],
        bump = pool.bump,
        constraint = pool.posted_at == 0 @ JuryError::PoolPosted,
        realloc = KEYS_START + KEY_LEN * (pool.len() as usize + keys.len()),
        realloc::payer = payer,
        realloc::zero = false,
    )]
    pub pool: Account<'info, Pool>,
    pub system_program: Program<'info, System>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct PostPool<'info> {
    pub operator: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump, has_one = operator @ JuryError::Unauthorized)]
    pub config: Account<'info, JuryConfig>,
    #[account(
        mut,
        seeds = [POOL_SEED, &pool.epoch.to_le_bytes()],
        bump = pool.bump,
        constraint = pool.posted_at == 0 @ JuryError::PoolPosted,
    )]
    pub pool: Account<'info, Pool>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct ClosePool<'info> {
    pub signer: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, JuryConfig>,
    #[account(mut, close = payer, seeds = [POOL_SEED, &pool.epoch.to_le_bytes()], bump = pool.bump)]
    pub pool: Account<'info, Pool>,
    // The pool that took over from this one. Not needed for a draft.
    pub next_pool: Option<Account<'info, Pool>>,
    /// CHECK: rent recipient; pinned to whoever paid for the pool.
    #[account(mut, address = pool.payer @ JuryError::Unauthorized)]
    pub payer: UncheckedAccount<'info>,
}

impl Pool {
    pub fn len(&self) -> u32 {
        self.riders.saturating_add(self.drivers)
    }

    // The one pool a ride booked at `booked_at` can use: posted long enough before, while the next
    // one was not. `next` can be left out only if there is none.
    pub(crate) fn serves(&self, booked_at: i64, next: Option<&Pool>, pools_posted: u64) -> bool {
        let was_public = |pool: &Pool| pool.posted_at.saturating_add(PUBLIC_BEFORE_BOOKING) <= booked_at;
        let next_came_too_late = match next {
            Some(next) => next.epoch == self.epoch + 1 && next.posted_at != 0 && !was_public(next),
            None => false,
        };
        let is_newest = self.epoch + 1 == pools_posted;
        self.posted_at != 0 && was_public(self) && (is_newest || next_came_too_late)
    }

    pub(crate) fn replaced_long_ago(&self, next: &Pool, now: i64) -> bool {
        let took_over = next.posted_at.saturating_add(PUBLIC_BEFORE_BOOKING);
        next.epoch == self.epoch + 1 && next.posted_at != 0 && now >= took_over.saturating_add(POOL_KEPT_SECS)
    }
}

// Strictly ascending, so nobody is in a list twice and the all-zero key is in neither.
fn append(pool: &mut Pool, data: &mut [u8], list: List, keys: &[Pubkey]) -> Result<()> {
    // The drivers follow the riders without a gap.
    require!(list == List::Drivers || pool.drivers == 0, JuryError::InvalidList);
    let start = pool.len();
    let count = match list {
        List::Riders => &mut pool.riders,
        List::Drivers => &mut pool.drivers,
    };
    let mut last = if *count == 0 { Pubkey::default() } else { key_at(data, start - 1) };
    for (key, index) in keys.iter().zip(start..) {
        require!(*key > last, JuryError::InvalidList);
        data[key_range(index)].copy_from_slice(key.as_ref());
        *count += 1;
        last = *key;
    }
    Ok(())
}

fn key_range(index: u32) -> std::ops::Range<usize> {
    let start = KEYS_START + KEY_LEN * index as usize;
    start..start + KEY_LEN
}

pub(crate) fn key_at(data: &[u8], index: u32) -> Pubkey {
    let mut key = [0; KEY_LEN];
    key.copy_from_slice(&data[key_range(index)]);
    Pubkey::from(key)
}

pub(crate) fn start_pool(ctx: Context<StartPool>) -> Result<()> {
    let pool = &mut ctx.accounts.pool;
    pool.epoch = ctx.accounts.config.pools_posted;
    pool.payer = ctx.accounts.payer.key();
    pool.bump = ctx.bumps.pool;
    Ok(())
}

pub(crate) fn add_to_pool(ctx: Context<AddToPool>, list: List, keys: Vec<Pubkey>) -> Result<()> {
    let info = ctx.accounts.pool.to_account_info();
    let mut data = info.try_borrow_mut_data()?;
    append(&mut ctx.accounts.pool, &mut data, list, &keys)
}

pub(crate) fn post_pool(ctx: &mut Context<PostPool>) -> Result<PoolPosted> {
    let pool = &mut ctx.accounts.pool;
    require!(pool.riders >= MIN_LIST && pool.drivers >= MIN_LIST, JuryError::PoolTooSmall);
    pool.posted_at = Clock::get()?.unix_timestamp;
    ctx.accounts.config.pools_posted += 1;
    Ok(PoolPosted { epoch: pool.epoch, riders: pool.riders, drivers: pool.drivers, posted_at: pool.posted_at })
}

pub(crate) fn close_pool(ctx: &mut Context<ClosePool>) -> Result<PoolClosed> {
    let pool = &ctx.accounts.pool;
    let config = &mut ctx.accounts.config;
    if pool.posted_at == 0 {
        require_keys_eq!(ctx.accounts.signer.key(), config.operator, JuryError::Unauthorized);
    } else {
        // Oldest first. Otherwise a missing pool could hide that a newer one applies.
        require!(pool.epoch == config.oldest_pool, JuryError::TooEarly);
        let next = ctx.accounts.next_pool.as_ref().ok_or(JuryError::TooEarly)?;
        require!(pool.replaced_long_ago(next, Clock::get()?.unix_timestamp), JuryError::TooEarly);
        config.oldest_pool += 1;
    }
    Ok(PoolClosed { epoch: pool.epoch })
}

#[event]
pub struct PoolPosted {
    pub epoch: u64,
    pub riders: u32,
    pub drivers: u32,
    pub posted_at: i64,
}

#[event]
pub struct PoolClosed {
    pub epoch: u64,
}

#[cfg(test)]
mod tests {
    use super::*;

    const HOUR: i64 = 3_600;

    fn pool(epoch: u64, posted_at: i64) -> Pool {
        Pool { epoch, payer: Pubkey::default(), riders: 0, drivers: 0, posted_at, bump: 0 }
    }

    fn keys(bytes: &[u8]) -> Vec<Pubkey> {
        bytes.iter().map(|b| Pubkey::from([*b; 32])).collect()
    }

    #[test]
    fn lists_are_sorted_without_repeats_and_drivers_follow_riders() {
        let mut draft = pool(0, 0);
        let mut data = vec![0; KEYS_START + 10 * KEY_LEN];
        for bad in [&[0][..], &[2, 1], &[1, 1]] {
            assert!(append(&mut draft.clone(), &mut data, List::Riders, &keys(bad)).is_err(), "{bad:?}");
        }
        append(&mut draft, &mut data, List::Riders, &keys(&[1, 5])).unwrap();
        assert!(append(&mut draft.clone(), &mut data, List::Riders, &keys(&[5])).is_err(), "across two calls");
        append(&mut draft, &mut data, List::Riders, &keys(&[6])).unwrap();
        append(&mut draft, &mut data, List::Drivers, &keys(&[2, 9])).unwrap();
        assert!(append(&mut draft.clone(), &mut data, List::Drivers, &keys(&[9])).is_err());
        // Above every key so far, so that only its list is wrong.
        assert!(append(&mut draft.clone(), &mut data, List::Riders, &keys(&[10])).is_err(), "riders are complete");
        assert_eq!((draft.riders, draft.drivers), (3, 2));
        let stored: Vec<_> = (0..5).map(|i| key_at(&data, i)).collect();
        assert_eq!(stored, keys(&[1, 5, 6, 2, 9]));
    }

    #[test]
    fn exactly_one_pool_serves_a_ride() {
        let day = 24 * HOUR;
        let pools = [pool(0, day), pool(1, 2 * day), pool(2, 2 * day + 1), pool(3, 9 * day)];
        let posted = pools.len() as u64;
        let serving = |booked_at: i64| -> Vec<u64> {
            let serves = |i: &usize| pools[*i].serves(booked_at, pools.get(i + 1), posted);
            (0..pools.len()).filter(serves).map(|i| i as u64).collect()
        };
        assert_eq!(serving(4 * day - 1), [0; 0]);
        assert_eq!(serving(4 * day), [0]);
        assert_eq!(serving(5 * day), [1]);
        assert_eq!(serving(5 * day + 1), [2]);
        assert_eq!(serving(12 * day - 1), [2]);
        assert_eq!(serving(90 * day), [3]);
    }

    #[test]
    fn a_pool_cannot_hide_that_a_newer_one_applies() {
        let (old, newer, draft) = (pool(0, 1), pool(1, 2), pool(2, 0));
        let long_after = 1_000 * HOUR;
        assert!(!old.serves(long_after, None, 2));
        assert!(!old.serves(long_after, Some(&newer), 2));
        assert!(!old.serves(long_after, Some(&draft), 2), "not the next one");
        assert!(!old.serves(long_after, Some(&pool(2, long_after)), 3), "skips the one that applies");
        assert!(newer.serves(long_after, None, 2));
        assert!(newer.serves(long_after, Some(&draft), 2));
        assert!(!draft.serves(long_after, None, 2));
        assert!(!pool(2, 0).serves(long_after, None, 3), "never posted");
    }

    #[test]
    fn a_pool_outlives_every_ride_booked_under_it() {
        let (old, next) = (pool(0, 1), pool(1, 1_000));
        let took_over = 1_000 + PUBLIC_BEFORE_BOOKING;
        assert!(!old.replaced_long_ago(&next, took_over + POOL_KEPT_SECS - 1));
        assert!(old.replaced_long_ago(&next, took_over + POOL_KEPT_SECS));
        assert!(!old.replaced_long_ago(&pool(1, 0), i64::MAX));
        assert!(!old.replaced_long_ago(&pool(2, 1), i64::MAX));
    }
}

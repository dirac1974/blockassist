// The lists people are drawn from. One Pool account holds both: first every rider, then every
// driver, each part sorted.
//
//   1. The operator writes a draft and submits it. It cannot change after that, only be thrown away.
//   2. The approver signs the hash of exactly that content, and in the same instruction it takes
//      effect. The program stores no approval. Outside it one can wait: a multisig keeps its members'
//      approvals, and a transaction with a durable nonce stays valid, until somebody sends it.
//
// Each posting is compared with the one before: at most a tenth of either list may join and a tenth
// leave, and a week must lie between them. Somebody who moves from one list to the other leaves one
// and joins the other. The very first posting has nothing to be compared with.
//
// Whoever fills the lists decides who can be drawn. The program cannot check whether the keys belong
// to real, different or suitable people. Operator and approver vouch for that with their signatures,
// and `eligibility` records the statement they signed for.

use crate::{JuryConfig, JuryError, CONFIG_SEED};
use std::cmp::Ordering;
use anchor_lang::{prelude::*, solana_program::hash::hashv};
use ride_core::{is_slow_change, BETWEEN_POSTINGS, MIN_LIST, PUBLIC_BEFORE_BOOKING};

pub const POOL_SEED: &[u8] = b"pool";
// First bytes of what the approver signs for.
pub const POOL_DOMAIN: &[u8] = b"blockassist:pool:1";
// A pool is kept this long after the next one took over: a ride booked under it can still be in a
// dispute. Far longer than the clocks of a ride and its dispute add up to (about 11 days).
pub const POOL_KEPT_SECS: i64 = 30 * 24 * 60 * 60;

const KEYS_START: usize = 8 + Pool::INIT_SPACE;
const KEY_LEN: usize = 32;
const NOT_SUBMITTED: [u8; 32] = [0; 32];

#[account]
#[derive(InitSpace)]
pub struct Pool {
    // 0, 1, 2, ... in the order posted.
    pub epoch: u64,
    pub payer: Pubkey,
    pub riders: u32,
    pub drivers: u32,
    // How many of them are also in the same list of the pool before.
    pub kept_riders: u32,
    pub kept_drivers: u32,
    // Who submitted the lists. All-zero, like the two hashes, while they are still being written.
    pub operator: Pubkey,
    // SHA-256 of the published statement of who may be a reviewer. Not checked by the program.
    pub eligibility: [u8; 32],
    // What the approver signs for: see content_hash.
    pub content: [u8; 32],
    // When the approver signed and the lists took effect; 0 before that.
    pub posted_at: i64,
    pub bump: u8,
    // The keys follow in the account's data, 32 bytes each: riders, then drivers.
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug)]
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
        constraint = pool.content == NOT_SUBMITTED @ JuryError::PoolSubmitted,
        realloc = KEYS_START + KEY_LEN * (pool.len() as usize + keys.len()),
        realloc::payer = payer,
        realloc::zero = false,
    )]
    pub pool: Account<'info, Pool>,
    // The pool posted before this one. Left out only for the very first.
    pub previous: Option<Account<'info, Pool>>,
    pub system_program: Program<'info, System>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct SubmitPool<'info> {
    pub operator: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = operator @ JuryError::Unauthorized)]
    pub config: Account<'info, JuryConfig>,
    #[account(
        mut,
        seeds = [POOL_SEED, &pool.epoch.to_le_bytes()],
        bump = pool.bump,
        constraint = pool.content == NOT_SUBMITTED @ JuryError::PoolSubmitted,
    )]
    pub pool: Account<'info, Pool>,
    // The pool posted before this one. Left out only for the very first.
    pub previous: Option<Account<'info, Pool>>,
}

#[event_cpi]
#[derive(Accounts)]
pub struct ApprovePool<'info> {
    pub approver: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump, has_one = approver @ JuryError::Unauthorized)]
    pub config: Account<'info, JuryConfig>,
    #[account(
        mut,
        seeds = [POOL_SEED, &pool.epoch.to_le_bytes()],
        bump = pool.bump,
        constraint = pool.posted_at == 0 @ JuryError::PoolPosted,
        // Whoever lost the role must not get lists through with the approver's help.
        constraint = pool.content == NOT_SUBMITTED || pool.operator == config.operator @ JuryError::Unauthorized,
    )]
    pub pool: Account<'info, Pool>,
    // The pool posted before this one. Left out only for the very first.
    pub previous: Option<Account<'info, Pool>>,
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

    // Every posted pool has the next number, so the one before a draft is always the latest posted.
    // It cannot be closed while it is, and there is only one draft.
    fn follows(&self, previous: Option<&Pool>) -> Result<()> {
        require!(previous.map(|p| p.epoch) == self.epoch.checked_sub(1), JuryError::WrongPreviousPool);
        Ok(())
    }

    fn changed_slowly(&self, previous: &Pool) -> bool {
        is_slow_change(previous.riders, self.riders, self.kept_riders)
            && is_slow_change(previous.drivers, self.drivers, self.kept_drivers)
    }

    fn may_replace(&self, previous: &Pool, now: i64) -> bool {
        now >= previous.posted_at.saturating_add(BETWEEN_POSTINGS)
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

// `data` is the account of `pool`.
fn is_listed(pool: &Pool, data: &[u8], list: List, key: &Pubkey) -> bool {
    let (mut low, mut high) = match list {
        List::Riders => (0, pool.riders),
        List::Drivers => (pool.riders, pool.len()),
    };
    while low < high {
        let middle = low + (high - low) / 2;
        match key_at(data, middle).cmp(key) {
            Ordering::Equal => return true,
            Ordering::Less => low = middle + 1,
            Ordering::Greater => high = middle,
        }
    }
    false
}

fn count_listed(pool: &Pool, data: &[u8], list: List, keys: &[Pubkey]) -> u32 {
    keys.iter().filter(|key| is_listed(pool, data, list, key)).count() as u32
}

// Everything that takes effect, in a fixed order. `data` is the account of `pool`.
fn content_hash(pool: &Pool, data: &[u8]) -> [u8; 32] {
    let keys = &data[KEYS_START..KEYS_START + KEY_LEN * pool.len() as usize];
    let (epoch, riders, drivers) = (pool.epoch.to_le_bytes(), pool.riders.to_le_bytes(), pool.drivers.to_le_bytes());
    hashv(&[POOL_DOMAIN, &epoch, &riders, &drivers, &pool.eligibility, keys]).to_bytes()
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
    let previous = ctx.accounts.previous.as_ref();
    let pool = &mut ctx.accounts.pool;
    pool.follows(previous.map(|p| &**p))?;
    let info = pool.to_account_info();
    append(pool, &mut info.try_borrow_mut_data()?, list, &keys)?;

    if let Some(previous) = previous {
        let info = previous.to_account_info();
        let data = info.try_borrow_data()?;
        let kept = count_listed(previous, &data, list, &keys);
        match list {
            List::Riders => pool.kept_riders += kept,
            List::Drivers => pool.kept_drivers += kept,
        }
    }
    Ok(())
}

pub(crate) fn submit_pool(ctx: &mut Context<SubmitPool>, eligibility: [u8; 32]) -> Result<PoolSubmitted> {
    let previous = ctx.accounts.previous.as_ref();
    let pool = &mut ctx.accounts.pool;
    pool.follows(previous.map(|p| &**p))?;
    require!(pool.riders >= MIN_LIST && pool.drivers >= MIN_LIST, JuryError::PoolTooSmall);
    require!(previous.map_or(true, |p| pool.changed_slowly(p)), JuryError::TooManyChanges);
    pool.operator = ctx.accounts.operator.key();
    pool.eligibility = eligibility;
    let info = pool.to_account_info();
    pool.content = content_hash(pool, &info.try_borrow_data()?);
    Ok(PoolSubmitted {
        epoch: pool.epoch,
        riders: pool.riders,
        drivers: pool.drivers,
        operator: pool.operator,
        content: pool.content,
    })
}

pub(crate) fn approve_pool(ctx: &mut Context<ApprovePool>, content: [u8; 32]) -> Result<PoolPosted> {
    let previous = ctx.accounts.previous.as_ref();
    let pool = &mut ctx.accounts.pool;
    pool.follows(previous.map(|p| &**p))?;
    require!(pool.content != NOT_SUBMITTED && pool.content == content, JuryError::WrongContent);
    let now = Clock::get()?.unix_timestamp;
    require!(previous.map_or(true, |p| pool.may_replace(p, now)), JuryError::TooEarly);
    pool.posted_at = now;
    ctx.accounts.config.pools_posted += 1;
    Ok(PoolPosted {
        epoch: pool.epoch,
        riders: pool.riders,
        drivers: pool.drivers,
        posted_at: now,
        operator: pool.operator,
        approver: ctx.accounts.approver.key(),
        eligibility: pool.eligibility,
        content,
    })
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

// Lists that wait for the approver. Not in use yet.
#[event]
pub struct PoolSubmitted {
    pub epoch: u64,
    pub riders: u32,
    pub drivers: u32,
    pub operator: Pubkey,
    pub content: [u8; 32],
}

#[event]
pub struct PoolPosted {
    pub epoch: u64,
    pub riders: u32,
    pub drivers: u32,
    pub posted_at: i64,
    pub operator: Pubkey,
    pub approver: Pubkey,
    pub eligibility: [u8; 32],
    pub content: [u8; 32],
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
        Pool {
            epoch,
            payer: Pubkey::default(),
            riders: 0,
            drivers: 0,
            kept_riders: 0,
            kept_drivers: 0,
            operator: Pubkey::default(),
            eligibility: [0; 32],
            content: NOT_SUBMITTED,
            posted_at,
            bump: 0,
        }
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
    fn a_draft_is_compared_with_the_latest_lists_only() {
        let draft = pool(2, 0);
        assert!(draft.follows(Some(&pool(1, 1))).is_ok());
        for other in [None, Some(pool(0, 1)), Some(pool(2, 0)), Some(pool(3, 1))] {
            assert!(draft.follows(other.as_ref()).is_err());
        }
        assert!(pool(0, 0).follows(None).is_ok(), "the very first");
        assert!(pool(0, 0).follows(Some(&pool(1, 1))).is_err());
    }

    #[test]
    fn a_key_is_found_in_its_own_list_only() {
        let mut lists = pool(0, 0);
        let mut data = vec![0; KEYS_START + 7 * KEY_LEN];
        append(&mut lists, &mut data, List::Riders, &keys(&[2, 4, 6, 8])).unwrap();
        append(&mut lists, &mut data, List::Drivers, &keys(&[1, 4, 9])).unwrap();
        let found = |list| -> Vec<u8> {
            (0..=10).filter(|b| is_listed(&lists, &data, list, &Pubkey::from([*b; 32]))).collect()
        };
        assert_eq!(found(List::Riders), [2, 4, 6, 8]);
        assert_eq!(found(List::Drivers), [1, 4, 9]);
        assert!(!is_listed(&pool(0, 0), &data, List::Riders, &Pubkey::from([2; 32])), "an empty list");
    }

    // Every list of up to eight people compared with every other one, so in every order of old and new
    // keys. Some keys differ in their first byte, some in the last only.
    #[test]
    fn whoever_stays_is_counted_in_every_order_of_keys() {
        let mut everybody = keys(&[1, 2, 128, 255]);
        everybody.extend([0, 1, 127, 254].map(|last| {
            let mut key = [128; 32];
            key[31] = last;
            Pubkey::from(key)
        }));
        everybody.sort();
        let people = |set: usize| -> Vec<Pubkey> {
            (0..everybody.len()).filter(|i| set >> i & 1 == 1).map(|i| everybody[i]).collect()
        };
        let sets = 1 << everybody.len();
        for before in 0..sets {
            // The other list holds exactly the people this one does not.
            let (riders, drivers) = (people(before), people(sets - 1 - before));
            let mut posted = pool(0, 1);
            let mut data = vec![0; KEYS_START + everybody.len() * KEY_LEN];
            append(&mut posted, &mut data, List::Riders, &riders).unwrap();
            append(&mut posted, &mut data, List::Drivers, &drivers).unwrap();
            for after in 0..sets {
                let new = people(after);
                assert_eq!(count_listed(&posted, &data, List::Riders, &new), (before & after).count_ones());
                assert_eq!(count_listed(&posted, &data, List::Drivers, &new), (!before & after).count_ones());
            }
        }
    }

    #[test]
    fn both_lists_must_change_slowly() {
        let lists = |riders, drivers, kept_riders, kept_drivers| Pool { riders, drivers, kept_riders, kept_drivers, ..pool(1, 0) };
        let before = lists(20, 30, 0, 0);
        assert!(lists(20, 30, 18, 27).changed_slowly(&before));
        assert!(!lists(20, 30, 17, 27).changed_slowly(&before), "riders");
        assert!(!lists(20, 30, 18, 26).changed_slowly(&before), "drivers");
    }

    #[test]
    fn a_week_lies_between_two_postings() {
        let (previous, draft) = (pool(0, HOUR), pool(1, 0));
        assert!(!draft.may_replace(&previous, HOUR + 7 * 24 * HOUR - 1));
        assert!(draft.may_replace(&previous, HOUR + 7 * 24 * HOUR));
    }

    // sdk/test/instructions.spec.ts checks the SDK against the same file.
    #[test]
    fn the_approver_signs_for_everything_that_takes_effect() {
        let vector: serde_json::Value = serde_json::from_str(include_str!("pool-vector.json")).unwrap();
        let bytes = |name: &str| -> Vec<u8> { vector[name].as_array().unwrap().iter().map(|b| b.as_u64().unwrap() as u8).collect() };
        let mut lists = pool(vector["epoch"].as_u64().unwrap(), 0);
        lists.eligibility = [vector["eligibility"].as_u64().unwrap() as u8; 32];
        let mut data = vec![0; KEYS_START + 6 * KEY_LEN];
        append(&mut lists, &mut data, List::Riders, &keys(&bytes("riders"))).unwrap();
        append(&mut lists, &mut data, List::Drivers, &keys(&bytes("drivers"))).unwrap();
        let content = content_hash(&lists, &data);
        assert_eq!(content.map(|b| format!("{b:02x}")).concat(), vector["content"].as_str().unwrap());

        let split = Pool { riders: lists.riders + 1, drivers: lists.drivers - 1, ..lists.clone() };
        let mut other_key = data.clone();
        other_key[KEYS_START + 6 * KEY_LEN - 1] ^= 1;
        let others = [
            content_hash(&Pool { epoch: lists.epoch + 1, ..lists.clone() }, &data),
            content_hash(&Pool { eligibility: [0; 32], ..lists.clone() }, &data),
            content_hash(&split, &data),
            content_hash(&lists, &other_key),
        ];
        assert!(!others.contains(&content));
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

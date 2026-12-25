// Protocol constants mirrored from the Rust programs (contracts/programs/*/src/lib.rs).
// Seeds are checked against the IDL PDA definitions in test/pda.spec.ts.

export const SEEDS = {
  config: 'config',
  escrow: 'escrow',
  listing: 'listing',
  dispute: 'dispute',
  resolver: 'resolver',
  collateral: 'collateral',
  lock: 'lock',
  assistant: 'assistant',
  ride: 'ride',
  panel: 'panel',
  pool: 'pool',
  claims: 'claims',
} as const;

// Anchor's emit_cpi! event authority seed (anchor-lang, not a program constant); one PDA per program.
export const EVENT_AUTHORITY_SEED = '__event_authority';

// escrow
export const WORK_TIMEOUT_SECS = 7 * 24 * 60 * 60;
export const CHALLENGE_WINDOW_SECS = 72 * 60 * 60;
export const DISPUTE_RESPONSE_WINDOW_SECS = 14 * 24 * 60 * 60;
export const AFFIRMATIVE_ACCEPT_THRESHOLD_USDC_BASE = 50_000_000n;
// marketplace
export const LISTING_FEE_USDC_BASE = 50_000n;
export const DEFAULT_LISTING_DURATION_SECS = 7 * 24 * 60 * 60;
export const MAX_LISTING_DURATION_SECS = 30 * 24 * 60 * 60;
export const MAX_TITLE_LEN = 80;
// dispute
export const MIN_BOND_USDC_BASE = 10_000_000n;
export const EVIDENCE_WINDOW_SECS = 48 * 60 * 60;
export const MIN_EVIDENCE_WINDOW_SECS = 24 * 60 * 60;
export const RULING_RESERVE_SECS = 24 * 60 * 60;
// rides: every amount is a whole number of cents. Clocks and fares are in core/rules/ride-rules.json.
export const BASE_UNITS_PER_CENT = 10_000n;
// jury: votes 0..4 are a refund of 0, 25, 50, 75 or 100%.
export const VOTE_DOMAIN = 'blockassist:vote:1';
export const VOTE_CANNOT_TELL = 5;
// jury: a panel needs this many claims, and a verdict this many opened votes.
export const QUORUM = 3;
export const VOTE_NOT_OPENED = 255;
// jury: the draw (contracts/ride-core/src/draw.rs). The beacons are those of drand's evmnet network.
export const DRAND_GENESIS = 1_727_521_075n;
export const DRAND_PERIOD = 3n;
export const FIRST_DRAW_AFTER_SECS = 25n * 60n * 60n;
export const REDRAW_AFTER_SECS = 60n * 60n;
export const INVITES_PER_LIST = 5;
export const MIN_LIST = 20;
export const PUBLIC_BEFORE_BOOKING_SECS = 72n * 60n * 60n;
export const BETWEEN_POSTINGS_SECS = 7n * 24n * 60n * 60n;
export const POOL_DOMAIN = 'blockassist:pool:1';
// The signature check takes about 260,000 units, more than a transaction gets by default.
export const DRAW_COMPUTE_UNITS = 600_000;

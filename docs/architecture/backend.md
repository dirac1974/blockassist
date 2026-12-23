# Off-chain backend (Supabase)

**Owner**: Backend engineer. **Status**: design proposed for acceptance in DECISIONS (ROADMAP phase 5); first build in `backend/` (BACKEND-001).
**Ruling it implements**: off-chain stack = Supabase (Postgres + auth + edge functions); evidence files in Supabase Storage, only hashes on-chain. This resolves the IPFS vs Supabase contradiction noted in `v2-architecture.md` §1 and review D6.
**Cross-refs**: `escrow-state-machine.md` (states, events), `docs/security/threat-model.md` (A6, CC-2, CC-6), `docs/legal/COMPLIANCE_GATE.md` (§4 worker classification, privacy items), `mobile/services/assistant-matching.ts` (client-side surge).

## 1. Principles

1. **The chain is the source of truth for money.** The database mirrors escrow, listing and dispute state; it never decides a payout. Every mirror row can be rebuilt from chain events.
2. **No PII on-chain.** The chain holds pubkeys, amounts, timestamps and 32-byte hashes. Names, notes, chat, evidence files and location live only in Postgres / Storage, behind RLS.
3. **The service-role key exists only in edge functions.** The app holds the anon key and a user JWT; every client read goes through RLS.
4. **The platform does not set prices or assign work.** Server-side matching is discovery only (section 8).

## 2. What lives where

| Data | On-chain | Off-chain (Supabase) |
|---|---|---|
| Escrow amount, parties' wallets, state, timestamps | `Escrow` account + events | `orders` mirror (indexer-written) |
| Order content (items, drop-off notes) | `order_hash` = sha256 of canonical JSON | `order_details` (customer-written, PII) |
| Listing title, price, terms | `Listing` account (title is public; keep it generic) | `listings` mirror |
| Delivery proof | `deliverable_hash` = evidence manifest hash | Storage bucket `evidence` + `evidence_objects` |
| Dispute case, evidence hashes, ruling | `Case` account + events | `disputes` mirror; evidence files in Storage |
| Identity (Privy DID, display name) | none | `profiles` |
| Wallet to person link | none (wallets are pseudonymous) | `wallets` (proven by signature) |
| Assistant location | none | `assistant_availability` (geohash-5, TTL 15 min) |
| Chat | none | `order_messages` |
| Push tokens | none | `push_tokens` |
| SOS contacts | none | stays on device (SecureStore); not in this backend |

## 3. Data model

Migrations: `backend/supabase/migrations/`. Enums match the programs exactly: `escrow_state` = the 8 `EscrowState` values in Rust order (`initialized, funded, in_progress, awaiting_acceptance, completed, disputed, refunded, cancelled`); `listing_state` = `open, accepted, cancelled, expired`.

| Table | Written by | Holds PII | Notes |
|---|---|---|---|
| `profiles` | owner (insert/update own) | display name | `id` = JWT `sub`. `privy_did` set from the JWT claim by trigger, never from the body. |
| `staff_roles` | ops (service role / SQL) | no | `mediator`, `support`. |
| `wallets` | `link-wallet` function | link only | One wallet belongs to one profile; a profile may link several. |
| `wallet_link_challenges` | `link-wallet` | no | Single-use nonce, 5-min TTL. |
| `assistant_availability` | assistant (own row) | coarse location | geohash precision 5 (about 4.9 km cell); `expires_at` at most 1 h ahead, default 15 min; purged at expiry. |
| `listings` | indexer | no | Mirror of `Listing`. |
| `orders` | indexer | no | Mirror of `Escrow`; `state` = finalized, `state_hint` = confirmed (UI only). Profile ids resolved from linked wallets. |
| `order_details` | customer | yes | Keyed by `order_id`; readable by the assistant from acceptance until the order ends. |
| `order_messages` | parties | yes | Insert only; no edit/delete by clients. Closes 24 h after the order settles. |
| `user_blocks` | blocker (own rows) | link only | Stops chat between the two, both ways. The blocked person cannot see the row. |
| `evidence_objects` | parties | yes (files) | Path `<order uuid>/<uploader uuid>/<sha256>`; size 20 MiB; jpeg/png/heic/pdf. |
| `disputes` | indexer | no | Mirror of `Case` (keyed by escrow, like the case PDA). |
| `push_tokens` | owner | device token | Pruned on `DeviceNotRegistered`. |
| `notification_outbox` | triggers | no | Drained by `notify`. |
| `chain_events` | indexer | no | Raw decoded events; primary key `(signature, event_index)` = idempotency ledger. |
| `indexer_cursors` | indexer | no | Last finalized signature per program. |
| `audit_log` | triggers | no | Append-only; records column names changed, never values. |
| `rate_limits` | functions/triggers | no | Fixed-window counters. |
| `deletion_requests` | owner (insert), hourly job | no | Section 10. |

The mobile `OrderStatus` type (`mobile/types/index.ts`) has `open` and `expired`, which are not escrow states. When mobile switches to this backend it should use `escrow_state` for orders and `listing_state` for listings (mobile owns that change).

## 4. Auth

**Sign-in is Privy** (passkeys / embedded wallet). Supabase only verifies JWTs.

- **Session**: an edge function `auth-exchange` (follow-up, not in BACKEND-001) verifies the Privy access token against Privy's JWKS (`PRIVY_JWKS_URL`, audience `PRIVY_APP_ID`) and returns a short-lived (1 h) Supabase JWT signed with the project JWT secret: `sub` = profile uuid (uuid v5 of the Privy DID, stable), `role = authenticated`, claim `privy_did`. If Supabase third-party auth adds Privy as a supported issuer, use that instead and drop the exchange; RLS does not change because it only reads `auth.uid()`.
- **Wallet ownership**: `link-wallet` issues a challenge (domain, profile id, wallet, nonce, issued/expiry), the wallet signs it with `signMessage`, the function verifies the ed25519 signature (`@noble/curves`), marks the nonce used (even on failure), and inserts `wallets`. A wallet already linked to another profile is refused (409). Off-curve addresses (PDAs) are refused. The signature binds profile + wallet + nonce + expiry, so it cannot be replayed for another account.
- Profile ids on mirror rows come only from `wallets`, so a user sees an order only after proving they hold the customer or assistant wallet. Linking later back-fills existing mirror rows (trigger).

## 5. Row level security

All tables have RLS on. `anon` has no grants. Clients use `authenticated`; mirrors and ledgers are writable only by `service_role` (table privileges revoked from clients as a second layer under RLS).

| Table | Select | Insert | Update / delete |
|---|---|---|---|
| `profiles` | public card columns (`id, display_name, is_assistant`) of non-deleted profiles; column grants hide `privy_did` | own `id` only | own row, `display_name` only. `is_assistant` is a service-role approval; official-looking names (`is_reserved_name`) are refused |
| `staff_roles` | own | none | none |
| `wallets` | own | none (function) | none |
| `assistant_availability` | own; matching is server-side (`match_assistants`, service role) | own, and only if `is_assistant` | own (update only if `is_assistant`) |
| `listings` | all signed-in users (public chain data) | none | none |
| `orders` | customer, expected assistant, accepted assistant, mediators* | none | none |
| `order_details` | customer; the accepted assistant while the order is `in_progress`/`awaiting_acceptance`/`disputed`; mediators* | customer as self | none |
| `order_messages` | parties, mediators* | party as self (`can_message`): order active or settled less than 24 h ago, no block between them, 30/min | none |
| `user_blocks` | own (as blocker) | own | own (delete only) |
| `evidence_objects` | parties, mediators* | party as self, order `in_progress`/`awaiting_acceptance`/`disputed`, 20/h | none |
| `storage.objects` (bucket `evidence`) | parties of the order in the path, mediators* | `can_upload_evidence`: path is exactly `<order>/<caller>/<sha256>`, order active as for `evidence_objects`, at most 30 files per uploader and order | none (immutable: the hash is on-chain) |
| `disputes` | parties, mediators | none | none |
| `push_tokens` | own | own | own |
| `deletion_requests` | own | own, `pending` | none |
| `chain_events`, `indexer_cursors`, `notification_outbox`, `audit_log`, `rate_limits`, `wallet_link_challenges` | none | none | none |

\* Only while the order has an open dispute case (`is_case_mediator`). Cases are not assigned to individual mediators yet: every mediator sees every open case.

`ingest_chain_event`, `set_state_hint`, `purge_expired`, `process_deletion_request`, `process_pending_deletions`, `orphan_evidence`, `match_assistants` and `invoke_retention` are executable by `service_role` only. Supabase grants EXECUTE on new functions to clients by default; `backend/tests/sql.test.ts` fails when a migration forgets to revoke it.

## 6. Indexer

Edge function `indexer`, called every 15 s by Supabase Cron (pg_cron + pg_net) with header `x-cron-secret`.

1. **Source**: `getSignaturesForAddress(programId, {until: cursor, commitment: "finalized"})` for marketplace, escrow and dispute, walked back to the cursor, then processed oldest first (at most 200 transactions per run; the rest next run). An incomplete walk back to the cursor is refused rather than leaving a gap. A webhook source (Helius) can be added later as a latency optimisation feeding the same `ingest_chain_event`; polling stays as the backstop.
2. **Parsing**: `getTransaction` (finalized); a failed transaction has no events. The programs emit with `emit_cpi!`, so events are inner instructions: a self-CPI addressed to the program, data = event tag + `sha256("event:<Name>")[0..8]` + borsh fields. An instruction counts only if its first account is that program's event authority PDA, which only the program can sign for (same rule as `sdk/src/events.ts`). Logs are not read. Layouts live in `EVENT_LAYOUTS` (`_shared/events.ts`); `backend/tests/idl-parity.test.ts` fails when they differ from `contracts/idl/*.json`. An event the build cannot decode, a response without inner instructions, or a listed transaction the node cannot return aborts the run with the cursor unmoved, instead of silently missing events.
3. **Keys**: every escrow event carries `escrow`, every listing event `listing`, every dispute event `case` and `escrow`; the projection keys on those. Admin, pause, treasury and mediator-change events go to the ledger only. On creation the indexer also reads the `Escrow` / `Listing` account once for the immutable fields events do not carry (expected assistant, listing id, hashes, title, price); if that account is already closed those columns stay null.
4. **Idempotency**: `chain_events` primary key `(signature, event_index)`, where `event_index` is the instruction's position among all inner instructions of the transaction; a duplicate is a no-op and projection runs only for newly inserted events. Losing the cursor and replaying from genesis changes nothing (tested).
5. **Ordering**: a transition applies only when its `from` equals the mirrored state; otherwise it waits (`applied = false`) and is retried when the missing event lands. Events seen before their order's init wait the same way. A dispute case seen before its order is linked, and its parties notified, when the order arrives.
6. **Finality / reorgs**: state changes only from `finalized` (no rollback logic needed). A separate `confirmed` pass writes `state_hint` (+ slot) for UI responsiveness only; finalized state at or past the hint slot clears it. A confirmed tx that is later dropped leaves a stale hint that the UI ignores after 2 min.
7. **Second provider**: before writing, the batch's finality is cross-checked with `getSignatureStatuses` on a different provider; disagreement aborts the run (threat model CC-2). RPC calls fail over across providers on transport errors, 429 and 5xx.
8. **Latency target**: finalized state in the mirror within 60 s of the transaction (about 13 s finality + up to 15 s poll + processing); confirmed hint within 20 s.

## 7. Notifications

Triggers on `orders` (state change), `disputes` (opened / ruled) and `order_messages` write one `notification_outbox` row per recipient. `notify` (called by the indexer after each run, and by cron) sends Expo push in batches of 100, marks rows sent, retries up to 5 times, and deletes tokens Expo reports as `DeviceNotRegistered`. Push text carries no names, amounts or addresses (lock-screen safe). SOS delivery is not routed through this backend yet (MOBILE-007 owns SOS; an SMS provider is a separate decision).

## 8. Matching

| Server-side (authoritative) | Client-side (hints only) |
|---|---|
| Who is available in a coarse cell (opt-in, TTL'd) | Surge / event / night multipliers (`assistant-matching.ts`) shown as suggestions |
| Open listings and their on-chain price | Ranking and sorting |
| Order and dispute state | Distance estimates |

The server never assigns an order, never sets or adjusts a price, and never penalises declining. Assistants publish their own listing and price on-chain; customers pick a listing. Any multiplier shown to an assistant is a suggestion they can ignore, with the inputs shown. This keeps the platform away from the "control" indicators flagged in `COMPLIANCE_GATE.md` §4 (pricing, scheduling, mandatory acceptance); counsel still reviews it (phase 8). If server-side surge is ever wanted, it must recompute from authoritative inputs, publish the formula, and stay opt-in.

## 9. Evidence storage

- Private bucket `evidence`; clients get signed URLs (5 min). No public URLs.
- Object path `<order uuid>/<uploader uuid>/<sha256>`; RLS checks the path. Objects are immutable for clients.
- On-chain hash = **manifest hash**: `sha256("blockassist-evidence-v1\n" + sorted, de-duplicated lowercase sha256 of each file joined by "\n")`. Used for `mark_delivered(deliverable_hash)` and dispute `submit_evidence`. The mediator console recomputes it from the stored files and compares it with the chain.
- `order_details` uses the same idea: `order_hash` = sha256 of the canonical details JSON.

## 10. Retention and deletion

Proposed defaults (owner + counsel to confirm): availability deleted at expiry; chat and order details 180 days after settlement unless a dispute is open; outbox 30 days; chain mirrors and `audit_log` kept (financial record; the chain is public and immutable anyway). `purge_expired()` runs every 15 min via pg_cron.

Deletion requests (Nevada SB 370 / CCPA-style): the user files `deletion_requests`; pg_cron runs `process_pending_deletions()` hourly. A request is deferred while an escrow of the user is disputed or a case is open; otherwise chat, order details, listing descriptions, evidence rows, tokens, availability, blocks and wallet links are deleted, the profile is unlinked from mirror rows and blanked. Files can only be removed through the Storage API: the `retention` edge function deletes every evidence file no row refers to (files of deleted accounts at once, other unrecorded uploads after a day). pg_cron calls it hourly through `invoke_retention()`, which needs two Vault secrets per environment: `project_url` and `cron_secret` (same value as `CRON_SECRET`). **Without them files are not removed.** Target: completed within 45 days. On-chain history cannot be deleted; the privacy policy must say so (CC-6).

## 11. Rate limiting

Postgres fixed-window counters (`hit_rate_limit`): chat 30/min per sender, evidence 20/h per uploader (and 30 files per order), wallet linking 10/h per profile. PostgREST requests are additionally limited at the Supabase gateway / a WAF in front of the project; push abuse is bounded because only triggers write the outbox.

## 12. RPC providers

`SOLANA_RPC_URLS` must list at least two providers (the indexer refuses fewer), for example Helius + Triton or QuickNode. Primary serves reads; the second confirms finality before writes and takes over on failure.

## 13. Secrets

- `SUPABASE_SERVICE_ROLE_KEY`: edge functions only (injected by Supabase). Never in the app, never in `EXPO_PUBLIC_*`, never in CI.
- `CRON_SECRET`, `SOLANA_RPC_URLS` (contain API keys), `EXPO_ACCESS_TOKEN`, Privy settings: `supabase secrets set`. Names in `backend/.env.example`.
- The app ships only `EXPO_PUBLIC_SUPABASE_URL` and the anon key.

## 14. Environments

| Env | Database | Chain | How |
|---|---|---|---|
| local | `supabase start` (Docker) | localnet / devnet | `backend/supabase`, fake seed |
| dev | hosted Supabase project `blockassist-dev` | devnet | migrations via `supabase db push`; no seed |
| prod | separate hosted project | mainnet (phase 9) | after phases 7 and 8; PITR on; separate keys |

## 15. Order lifecycle

```mermaid
sequenceDiagram
  autonumber
  actor C as Customer app
  actor A as Assistant app
  participant SB as Supabase (RLS)
  participant Chain as Solana (escrow / marketplace)
  participant IX as indexer fn
  participant N as notify fn
  A->>Chain: create_listing(price, terms_hash)
  IX->>Chain: poll finalized signatures + inner instructions
  IX->>SB: ingest ListingEvent -> listings
  C->>SB: select open listings
  C->>SB: insert order_details (order_hash = sha256(details))
  C->>Chain: init_escrow + fund_escrow(order_id, order_hash, amount)
  IX->>SB: ingest EscrowEvent(init, funded) -> orders
  SB-->>N: outbox order.funded (assistant)
  N-->>A: push "New order"
  A->>Chain: accept_listing
  IX->>SB: orders.state = in_progress
  A->>SB: upload evidence files (Storage) + evidence_objects
  A->>Chain: mark_delivered(manifest hash)
  IX->>SB: orders.state = awaiting_acceptance, deliverable_hash
  N-->>C: push "Delivery marked"
  alt customer accepts
    C->>Chain: accept_delivery
  else below $50 and 72 h pass
    Chain->>Chain: anyone calls finalize_optimistic
  end
  IX->>SB: orders.state = completed
  N-->>C: push "Order complete"
  N-->>A: push "Order complete"
```

## 16. Dispute

```mermaid
sequenceDiagram
  autonumber
  actor P as Party (customer or assistant)
  actor M as Mediator console
  participant SB as Supabase (RLS)
  participant E as escrow program
  participant D as dispute program
  participant IX as indexer fn
  P->>E: dispute_delivery
  IX->>SB: orders.state = disputed, resolve_deadline
  P->>D: open_case(bond)
  IX->>SB: disputes row (opened), outbox to both parties
  P->>SB: upload evidence (Storage, path checked by RLS)
  P->>D: submit_evidence(manifest hash)
  IX->>SB: disputes.customer/assistant_evidence_hash
  M->>SB: read order, chat, evidence via signed URLs (mediator role)
  M->>M: recompute manifest hash, compare with chain
  M->>D: rule(refund_customer)
  D->>E: CPI resolve_dispute (resolver PDA)
  IX->>SB: disputes.status = ruled, orders.state = refunded or completed
  Note over E,D: no ruling by the 14-day deadline: anyone calls expire_dispute (refund) + close_expired_case
```

## 17. Testing

- `backend/supabase/tests/*.test.sql` (pgTAP): RLS (strangers cannot read orders, chat, details or evidence rows/files; assistants see only their orders; clients cannot write mirrors or call the indexer; anon reads nothing) and indexer projection (idempotent replay, out-of-order events, hints, disputes, orphans, rate limit, deletion). CI runs them on the real local stack (`supabase start`, `supabase db reset`, `supabase test db`).
- The same files run under PGlite with Supabase stand-ins (`backend/tests/`), plus vitest unit tests for event parsing, account decoding, PDA derivation (checked against `@solana/web3.js`), wallet-link signatures, RPC failover / finality cross-check, push batching, and an end-to-end indexer run against a fake RPC into PGlite.

## 18. Open questions

1. Privy as a Supabase third-party auth issuer vs the `auth-exchange` function (section 4).
2. Retention periods and the deletion SLA (section 10) need counsel sign-off; does a deleted user's evidence stay while the other party's dispute window is open?
3. Mediator identity and console hosting (phase 6) decide who gets `staff_roles.mediator`.
4. The expected assistant sees no order notes before accepting. If they need more to decide (for example a coarse area), the customer app must write it as a separate field.
5. Listing titles are on-chain and public: confirm the app keeps them generic (no addresses or names).

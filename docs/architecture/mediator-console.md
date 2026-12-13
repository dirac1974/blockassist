# Mediator console

**Status**: CONSOLE-001, draft. Code in `console/`; CI `.github/workflows/ci-console.yml`.

## Purpose

A browser console for the dispute mediator: see open cases ordered by deadline, read each case
(escrow, parties, timeline, evidence, chat), check the evidence files against the hashes committed
on-chain, and issue the ruling through the dispute program's `rule` instruction. Escrow funds in
dispute move only through the dispute program; the console builds that one instruction and nothing
else. A jury later replaces the mediator seat (PR #40 spec, not approved); the console does not
implement it.

## Trust model

- **The chain is the authority.** Case deadlines, evidence hashes, parties, amount and escrow status
  are read from the `Case` and `Escrow` accounts. The Supabase mirror is used for the queue (faster,
  joins the order) and for the off-chain records; when the console has the chain account, it wins.
- **No privileged keys in the browser.** Only `VITE_SUPABASE_ANON_KEY`. The mediator signs in with a
  Supabase magic link (`shouldCreateUser: false`, so ops pre-provisions the account and grants
  `staff_roles.mediator`); RLS then lets that account read orders, profiles' display names, chat,
  evidence rows and the private evidence bucket. Never the service-role key.
- **Instructions come from the SDK.** `BlockAssistClient.rule` builds the winner's ATA creation plus
  `ruleIx`; tests assert the console's output equals `ruleIx` byte for byte.
- **Guardrails mirror the program** so the mediator gets a sentence, not an error code: refused if
  the connected wallet or `config.mediator` is a party (`MediatorIsParty`), before the evidence
  deadline unless both sides submitted (`EvidenceWindowOpen`), at or after the ruling deadline
  (`RulingWindowElapsed`), or if the escrow is not `Disputed`. The program still enforces all of
  these; the console only explains them first. Program errors that do come back are translated.
- **Evidence verification.** Each file is downloaded and hashed (sha256) against its recorded hash
  and storage path; each side's manifest (`backend.md` §9) is recomputed and compared with the
  on-chain `customer_evidence` / `assistant_evidence` (and the escrow `deliverable_hash`). Any
  mismatch, failed download or unverified file is shown in red and blocks the ruling until the
  mediator ticks an acknowledgement.
- **Written reason first.** A reason (20+ characters) is stored in `mediator_rulings` before the
  console signs or exports. The table does not exist yet: the proposed migration is
  `console/supabase/proposed/mediator_rulings.sql`. Until a backend PR applies it the console
  refuses to rule.

## Running locally

```
cd sdk && npm ci && npm run build
cd ../console && npm ci
cp .env.example .env.local   # fill in VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VITE_SOLANA_RPC_URL, VITE_CLUSTER (localnet | devnet)
npm run dev
```

Without Supabase settings the console runs on-chain only: the queue comes from a scan of `Case`
accounts (`getProgramAccounts` with the account discriminator), and evidence, names, chat and ruling
records are unavailable. Checks: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.

## How a ruling flows

1. The mediator picks refund customer or release to assistant and writes the reason.
2. A confirmation dialog repeats the amount, the recipient's role and wallet, the bond, and the route.
3. The decision and reason are inserted into `mediator_rulings` (with the evidence check summary).
4. Then one of:
   - **Direct**: the connected wallet (Phantom, Solflare or Ledger via wallet-adapter) must equal
     `config.mediator`. The console builds the SDK transaction, the wallet signs and sends, and the
     signature is written back to the record. Fits a single interim mediator key.
   - **Export for Squads**: when `config.mediator` is a Squads vault (off-curve; the console defaults
     to this route then). The SDK instructions are built with the vault as mediator and fee payer and
     exported, unsigned, as a base58 legacy transaction message (and an unsigned transaction, plus the
     instruction list with account metas and data). Members create a vault transaction from it in
     Squads, check it against the listed instruction (same review as `scripts/ops/build-admin-ix.ts`
     in `docs/ops/multisig-runbook.md`), and approve. The console never signs on this route.

## SLA

- **Evidence deadline** = `opened_at + EVIDENCE_WINDOW_SECS` (48 h), capped at the ruling deadline.
  Ruling is locked until then unless both sides have submitted.
- **Ruling deadline** = escrow `disputed_at + DISPUTE_RESPONSE_WINDOW_SECS` (14 days), stored on the
  case. The console recomputes it from the escrow and flags a difference.
- The queue sorts by ruling deadline (earliest first) and shows each case's phase: evidence open,
  ready, urgent (last 24 h), elapsed. Every case shows "auto-refund to customer if not ruled by …":
  after the deadline no ruling is possible and anyone can crank `expire_dispute`, which refunds the
  customer; `close_expired_case` returns the bond to the opener.

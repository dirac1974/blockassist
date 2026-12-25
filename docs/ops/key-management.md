# Key management

**Owner**: Security Lead (drafted by Claude acting as Security Lead, SEC-002). **Date**: 2026-12-13.
**Roadmap**: phase 7. **Procedures**: `docs/ops/multisig-runbook.md`. **Verifier**: `scripts/ops/verify-authorities.ts`.
**Owner decisions needed**: signers and thresholds (ROADMAP "Mediator and multisig signers"), interim mediator model (§4), time-lock lengths (§3).

> This document contains no keys and never will. Every address below is a placeholder in `<ANGLE_BRACKETS>`. Real addresses are recorded only after the devnet rehearsal, in the deployment record (§8), and are public on-chain anyway; private keys and seed phrases never enter the repository, chat, tickets or cloud notes.

---

## 1. Authority inventory (revised 2026-12-23: CONTRACT-005, RIDE-002)

| # | Authority | Stored in | Powers | Changed by |
|---|---|---|---|---|
| 1–5 | Upgrade authority of escrow, marketplace, collateral, dispute, registry | Each program's ProgramData account | Replace the program code (total control of everything the program holds); sign `initialize_config` once | `solana program set-upgrade-authority` (current authority signs) |
| 6 | Escrow admin | `EscrowConfig.admin` | Pause new escrows; hand over the role | `propose_admin`, then `accept_admin` |
| 7 | Collateral admin | `CollateralConfig.admin` | Pause deposits; hand over the role | Same |
| 8 | Dispute admin | `DisputeConfig.admin` | `set_mediator` (instant); pause new cases; hand over the role | Same |
| 9 | Dispute mediator | `DisputeConfig.mediator` | `rule` on every open case (winner gets the full escrow and the bond) | `set_mediator` (admin) |
| 10 | Marketplace admin | `MarketplaceConfig.admin` | `set_fee_treasury`; pause listings; hand over the role | Same |
| 11 | Fee treasury | `MarketplaceConfig.fee_treasury` (owner of a USDC token account) | Receives forfeited listing fees | `set_fee_treasury` (admin) |
| — | Resolver PDA | Derived `[b"resolver"]` under the dispute program | Settles disputed escrows, locks collateral | Nobody: no private key exists; changes only with dispute program code |
| — | Deployer key | Temporary hot key | Pays for and writes the first deployment | Discarded after the authority transfer |
| — | Program address keypairs (`target/deploy/*-keypair.json`) | Build machine | Needed only to create the program at that address on first deploy | Kept offline after deploy; never committed (`target/` is gitignored) |

The USDC mint in every config is pinned at initialisation; only a program upgrade can change it. The registry has no config and no admin.

The rides and jury programs run on localnet only. Each has an upgrade authority and an admin (`RidesConfig.admin`: pause bookings; `JuryConfig.admin`: propose the operator, who has to accept; both hand over the role in two steps). None of the jury's roles has a place in the multisig layout below, because neither program may leave localnet yet.

**The two keys of the reviewer lists** (`docs/architecture/jury.md` §1, §5). Whoever holds both can fill the lists with their own accounts: at once with the first lists, later by a tenth a week. That is enough to decide most refunds of rides booked from day 24 on, and with staged disputes from day 10 (`jury.md` §1).

| Key | Does | If stolen | If lost |
|---|---|---|---|
| `JuryConfig.operator` | Writes and submits the lists | Nothing takes effect without the approver. The admin proposes a new operator, who signs | The same |
| `JuryConfig.approver` | Signs exactly the lists that take effect | The thief can hand the role to themself and stop all lists; with the operator, they take over | **Nobody can name another one. The lists stay as they are for good**; panels go on with them. Only an upgrade of the program changes that |

- **Different people hold them, and neither holds the admin or upgrade key.** The program only compares keys: it refuses an approver that is also operator or admin, but cannot see that one person holds two keys.
- **The approver should be several people behind one shared address** (for example a 2-of-3 multisig, with members chosen by riders and drivers), because a lost key cannot be replaced. This is not tested yet. Test it on a local validator, and that all members can still sign, before the first lists are posted.
- **An approval by a multisig waits until somebody executes it**, and so does a transaction signed with a durable nonce. Whoever executes it chooses the moment. Execute at once; cancel every proposal that nobody wants any more; do not sign `approve_pool` with a durable nonce. A leftover one works only while exactly these lists wait. It ends when other lists are posted, or when the approver's role goes to another key.
- The first approver signs `initialize_config` together with the upgrade authority. After that only the approver hands over the role: `propose_approver`, then `accept_approver` by the new key.
- **The approver works on a device of their own** and computes the hash from the keys they have read (`reviewSubmittedPool` in the SDK). They check each person who joined against the published rule. A signature without that check protects nothing.
- Only test keys exist. The owner names the approver.

---

## 2. Multisig layout (Squads v4)

Separate multisigs by blast radius and by how fast each must be able to act. All are **autonomous** (no config authority): members and thresholds change only by a member vote. The verifier fails a multisig that has a config authority.

| Multisig | Vault (index 0) holds | Threshold devnet | Threshold mainnet / pilot | Time lock devnet | Time lock mainnet / pilot | Why |
|---|---|---|---|---|---|---|
| **MS-UPGRADE** | Upgrade authority of all 5 deployed programs | 2-of-3 | **3-of-5** | 0–10 min (rehearsal) | **48 h** (24 h minimum for the pilot) | Total control; the time lock gives users and monitors time to react to a hostile or mistaken upgrade. |
| **MS-ADMIN** | Escrow, collateral, dispute and marketplace admin | 2-of-3 | **3-of-5** | 0 | **0–1 h** | Must be able to replace a compromised mediator fast; a long time lock here would leave a hostile mediator ruling. |
| **MS-TREASURY** | Fee treasury (owner of the USDC account); bug-bounty pool; future fee recipient | 2-of-3 | **2-of-3** | 0 | 0 | Small balances in the pilot (listing-fee forfeits); spending needs two people. |
| **MS-MEDIATOR** (option B, §4) | Dispute mediator | 2-of-3 | **2-of-3** | 0 | 0 | Rulings must happen within the 14-day window; two people agree on each ruling. |

Notes:

- The same people can sit on MS-UPGRADE and MS-ADMIN, but **mediator signers should not hold a majority of MS-ADMIN** (SEC-F-003: whoever controls the admin controls the mediator).
- Admin ≠ mediator: never set the same address for both.
- Time lock (`time_lock`, seconds) in Squads v4 applies to every transaction of that multisig, including config changes. Pick it per multisig as above; it cannot be different for different actions inside one multisig.
- Squads v4 program ID used by the verifier: `SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf` (verify against Squads documentation before mainnet).
- Vault address = PDA `["multisig", <MULTISIG>, "vault", <index u8>]` under the Squads program. Authorities are always set to the **vault**, never to the multisig account itself. `verify-authorities.ts --squads <MULTISIG>:0` derives and checks it.

### Why 3-of-5 on mainnet

- Any two people (or two stolen devices) cannot act alone.
- Two signers can be unavailable (travel, device loss) and the multisig still works (N − threshold = 2).
- 2-of-3 on devnet keeps rehearsals quick while exercising the same flows.

If the owner cannot name five independent signers for the pilot, the minimum acceptable is **2-of-3 with three different people**, MS-UPGRADE time lock ≥ 48 h, and a written plan to move to 3-of-5 before mainnet. One person must never control a threshold of devices.

---

## 3. Signers and devices

| Rule | Detail |
|---|---|
| Hardware wallets only | Every mainnet signer key lives on a hardware wallet with Solana support (e.g. Ledger Nano S Plus / X / Flex; verify current Squads compatibility for any other model). No browser-extension hot keys as members. |
| One device per signer per multisig membership | A signer can use one device for MS-UPGRADE and MS-ADMIN, but two signers never share a device or a seed. |
| Independent people | Signers are distinct humans; where possible from different organisations (threat model 3.9 E). |
| Seed backups | Each seed written on metal or paper, sealed, stored in a different physical location from the device; never photographed, typed or stored in a password manager or cloud. |
| Firmware and apps | Install only from the vendor's official tool; verify the device's genuineness check; keep firmware current. |
| Blind signing | Squads transactions may require "blind signing" enabled in the Solana app. Because the device cannot show the instruction, each signer compares the transaction/message hash in the Squads app with the hash produced independently by a second signer (runbook §3) before approving. |
| Signer workstation | Dedicated browser profile, no extensions other than the wallet bridge; bookmark the Squads app URL; never follow links in email or chat to sign. |
| Signer list | Kept in the deployment record (public keys + role + contact), not secret (threat model 3.9 I). |
| Devnet | Devnet signers may use devnet-only keypairs created by each signer on their own machine. They are never reused on mainnet and never shared. |

---

## 4. Mediator key: interim options (owner decision)

| Option | Setup | Pros | Cons |
|---|---|---|---|
| A. Interim human key | One named mediator holds a hardware-wallet key set as `DisputeConfig.mediator`; MS-ADMIN can replace it instantly | Fast rulings; simple console | Single point of failure for every open dispute (SEC-F-003 theft with a colluding party; SEC-F-005 liveness: no ruling in 14 days refunds the customer) |
| B. MS-MEDIATOR 2-of-3 | Mediator = vault of a 2-of-3 Squads multisig (mediator + two backups) | No single person rules; backup covers absence | Each ruling is a Squads proposal (slower, needs the console to build the `rule` instruction) |

Recommendation: **B for the real-funds pilot**; A is acceptable on devnet and for a pilot only with per-order caps, a named backup who can be swapped in by MS-ADMIN within a day, and daily monitoring of case age. The verifier accepts A only with `--allow-wallet mediator`.

---

## 5. Key rotation

| What | When | How |
|---|---|---|
| Multisig member | Signer leaves, device lost or suspected compromised, and at least yearly | Squads config transaction: add new member, remove old member, keep threshold (runbook §7). Never lower the threshold to rotate. |
| Mediator | Mediator change, suspected compromise, or yearly | MS-ADMIN proposes `set_mediator` (runbook §6.3). |
| Admin | Moving to a new multisig | Prove the new vault is controlled (a tiny SOL transfer out of it), then MS-ADMIN executes `propose_admin` for each program and the new vault executes `accept_admin`. Until it accepts, the old admin stays in charge and can propose again. |
| Fee treasury | Moving to a new multisig | MS-ADMIN proposes `set_fee_treasury`; the new vault's USDC token account must exist first. |
| Upgrade authority | Moving to a new multisig | MS-UPGRADE proposes the `SetAuthority` loader instruction for each program (Squads program-upgrade UI or CLI). |
| Deployer key | After every deployment | Sweep remaining SOL to MS-TREASURY, then discard. |

After every rotation run `scripts/ops/verify-authorities.ts` and file its output with the deployment record.

---

## 6. Compromise and loss: summary

Detailed playbooks are in `docs/ops/multisig-runbook.md` §9.

| Event | Impact | First action |
|---|---|---|
| One signer device lost, not compromised | None while threshold reachable | Restore from seed or rotate the member out |
| One signer compromised (below threshold) | None yet | Rotate the member out now; review pending proposals |
| Threshold of MS-UPGRADE compromised | Total: attacker can upgrade any program after the time lock | Off-chain kill switch, public warning, cancel the hostile proposal if enough honest members remain, prepare user exit |
| MS-ADMIN compromised | Attacker can install a hostile mediator and win disputes for colluding parties | Off-chain kill switch for disputes; fix requires a program upgrade (MS-UPGRADE) to reset the config |
| Mediator key compromised | Hostile rulings on open cases | MS-ADMIN `set_mediator` to a clean key immediately |
| Mediator key lost | Every open case refunds the customer at 14 days (SEC-F-005) | MS-ADMIN `set_mediator` to the backup |
| Fee treasury compromised | Forfeited listing fees only | MS-ADMIN `set_fee_treasury` |
| MS-UPGRADE threshold permanently lost | No fixes possible; programs keep running as deployed | Plan migration to new program deployments |

---

## 7. Monitoring (what must alert)

- Any change to a program's ProgramData (new deployment slot) or upgrade authority.
- Any `MediatorChanged` event; any `AdminProposed`, `AdminChanged`, `FeeTreasuryChanged` or `PauseChanged` event; any write to a config PDA.
- Any account at the rides ID on a public cluster (`scripts/devnet/verify-deploy.ts`).
- Any new proposal, approval or execution on MS-UPGRADE and MS-ADMIN.
- Dispute cases older than 7 days without a ruling (SEC-F-005).
- `scripts/ops/verify-authorities.ts` run daily against mainnet with the expected values; any non-zero exit pages the Security Lead.

---

## 8. Deployment record (to be filled at deployment; public data only)

| Field | Devnet | Mainnet |
|---|---|---|
| Program IDs (5) | `<ESCROW_ID>` ... | `<ESCROW_ID>` ... |
| Freeze / deployed commit | `<SHA>` | `<SHA>` |
| Verifiable build hashes (5) | `<HASH>` | `<HASH>` |
| MS-UPGRADE multisig / vault / threshold / time lock | `<MS>` / `<VAULT>` / 2-of-3 / `<SECS>` | `<MS>` / `<VAULT>` / 3-of-5 / `<SECS>` |
| MS-ADMIN | | |
| MS-TREASURY | | |
| Mediator (vault or key) | | |
| USDC mint | `<DEVNET_USDC_MINT>` | `<MAINNET_USDC_MINT>` (verify Circle's published address) |
| Signer public keys and roles | | |
| Verifier output (date, PASS) | | |

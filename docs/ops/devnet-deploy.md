# Devnet deploy (DEVNET-001)

**Owner**: release engineering (drafted by Claude, DEVNET-001). **Date**: 2026-12-13.
**Workflow**: `.github/workflows/deploy-devnet.yml` (manual, `devnet` environment). **Scripts**: `scripts/devnet/`.
**Related**: `docs/ops/key-management.md` and `docs/ops/multisig-runbook.md` (SEC-002) for the authority hand-over after this deploy.

> Keys are created by the owner on the owner's machine, stored outside the repository, and handed to GitHub only as secrets of the `devnet` environment. Claude never creates, sees or handles a private key; Claude only needs the **public** keys (step 6). Nothing in this document or the scripts prints a private key.

> **`rides` and `jury` are not deployed.** The jury operator fills the lists that reviewers are drawn from, so a dishonest operator still decides ride disputes. The workflow and `deploy-programs.sh` refuse both on every cluster but a local validator until there is a check of who may be a reviewer (`docs/architecture/jury.md` §8). `all` means the other five.

---

## 1. How it works

| Piece | What it does |
|---|---|
| `scripts/devnet/set-program-ids.ts` | Rewrites every place a program ID lives, found by the current value (not by line): `declare_id!`, the hard-coded cross-program constants (`escrow::DISPUTE_PROGRAM_ID`, `collateral::DISPUTE_PROGRAM_ID`, `marketplace::ESCROW_PROGRAM_ID`, `rides::JURY_PROGRAM_ID`, in base58 or `Pubkey::new_from_array([..])` byte form), comments, `Anchor.toml` `[programs.localnet]` and `[programs.devnet]`, IDL `address` fields (including nested cross-program accounts) in `contracts/idl/*.json` and `sdk/src/idl/*.ts`. The SDK's `CLUSTERS` / `IDL_PROGRAM_IDS` read the IDL addresses, so the SDK follows. `--check` verifies all of these agree (and match `program-ids.devnet.json` when given), and prints the ride warning. It fails if `rides` or `jury` may leave localnet before both safeguards exist. |
| `scripts/devnet/cluster-policy.ts` | Which programs may only run on localnet, and the two safeguards that must exist before `rides` and `jury` may leave it. Each safeguard names the spec file with a test suite of that name; today the draw has one (`contracts/tests/draw.spec.ts`) and the check of who may be a reviewer has none, so nothing is unlocked. The check cannot judge what the suite proves. |
| `scripts/devnet/program-ids.devnet.json` | The seven public program IDs (rides and jury included, because the repository declares them). Written by `set-program-ids.ts`; the workflow refuses to deploy if the repository disagrees with it. |
| `scripts/devnet/deploy-programs.sh` | `plan`: .so sizes, SHA-256, SOL needed, deployer balance check. `deploy`: `solana program deploy --program-id <keypair> --upgrade-authority <deployer>`, first deploy with `--max-len` = 2 x .so size, buffer resume and retry, buffer closed (rent refunded) on final failure. Both accept exact program names only, print the ride warning and refuse `rides` and `jury` unless the RPC is a local validator. |
| `scripts/devnet/init-configs.ts` | Initialises the escrow, marketplace, collateral and dispute configs with the SDK builders (`escrowInitializeConfigIx` etc.), USDC mint = SDK `DEVNET_USDC_MINT`. Refuses mediator = admin, and the deployer as admin, mediator or treasury. `--admin` becomes the admin of all four. Skips configs that already exist. |
| `scripts/devnet/verify-deploy.ts` | Read-only: loader state, last deploy slot, allocated length, upgrade authority, config contents, explorer links. Fails if anything is deployed at the rides or jury ID, unless the RPC is a local validator (loopback URL and no public genesis hash). |
| `.github/workflows/ci-devnet-scripts.yml` | Runs the tests of these scripts and of `scripts/ops` on every pull request that touches them, the programs, the IDLs or the SDK. |

**Decision: one set of program IDs for localnet and devnet.** The programs hard-code each other's IDs, so one build can only carry one set; separate sets would mean a separate build per cluster, and CI's localnet validator would then run different binaries from the ones deployed. `set-program-ids.ts` writes the same IDs to `[programs.localnet]` and `[programs.devnet]`. Localnet tests are unaffected (any ID works locally). Mainnet gets its own keypairs and its own ID-change PR later (SEC-002 runbook §4.1).

---

## 2. Install the Solana CLI (Windows, PowerShell)

Only `solana` and `solana-keygen` are needed on your machine (no build tools). Open PowerShell:

```powershell
cmd /c "curl https://release.anza.xyz/v1.18.26/solana-install-init-x86_64-pc-windows-msvc.exe --output C:\solana-install-tmp\solana-install-init.exe --create-dirs"
C:\solana-install-tmp\solana-install-init.exe v1.18.26
```

Close and reopen PowerShell, then check: `solana --version` (expect `solana-cli 1.18.26`).

## 3. Create the keys (outside the repository)

```powershell
$keys = "$env:USERPROFILE\blockassist-devnet-keys"
New-Item -ItemType Directory -Force $keys | Out-Null
icacls $keys /inheritance:r /grant:r "$($env:USERNAME):(OI)(CI)F" | Out-Null
foreach ($n in 'deployer','escrow','marketplace','collateral','dispute','registry','rides','jury') {
  solana-keygen new --no-bip39-passphrase --silent --outfile "$keys\$n.json"
}
foreach ($n in 'deployer','escrow','marketplace','collateral','dispute','registry','rides','jury') {
  "{0,-12} {1}" -f $n, (solana-keygen pubkey "$keys\$n.json")
}
```

The `rides` and `jury` keys only give the programs real IDs; they stay on your machine and have no GitHub secret.

The last loop prints **public keys only**; those are what you paste to Claude in step 6. `solana-keygen new` refuses to overwrite an existing file, so re-running is safe. Back the folder up offline (e.g. an encrypted USB stick); the program keypairs are needed again only to recreate a program at the same address. Never commit these files, paste their contents anywhere, or put them in cloud notes.

## 4. Fund the deployer on devnet

```powershell
solana config set --url devnet
solana airdrop 5 (solana-keygen pubkey "$keys\deployer.json")
solana balance (solana-keygen pubkey "$keys\deployer.json")
```

The CLI airdrop is rate-limited (a few SOL per request, a few requests per IP per day; it often fails with "rate limit" or "airdrop request failed"). If it does, use the web faucet at https://faucet.solana.com (paste the deployer public key, choose devnet; signing in with GitHub raises the limit) and repeat until the balance is reached.

**How much: fund 15 SOL** (about 11.5 SOL is needed today; the rest is headroom for program growth, retries and the config transactions). Basis: a CI build of SDK-001 (`761f62b`) with fresh IDs and the live devnet rent (`getMinimumBalanceForRentExemption`, 2026-12-13):

| Program | .so bytes | Allocated (`--max-len` 2x) | Kept as rent (SOL) |
|---|---|---|---|
| escrow | 508,456 | 1,016,912 | 2.62 |
| marketplace | 398,304 | 796,608 | 2.05 |
| collateral | 375,544 | 751,088 | 1.94 |
| dispute | 472,864 | 945,728 | 2.44 |
| registry | 209,592 | 419,184 | 1.08 |
| **Total** | 1,964,760 | 3,929,520 | **10.13** + 1.31 for the largest temporary write buffer (refunded after each deploy) = **11.44** |

Programdata rent is about 2× the .so size because `--max-len` reserves room for upgrades; the buffer holds one more copy while writing. CONTRACT-005 makes the programs somewhat larger, so the figure grows. The workflow's `Plan` step recomputes it from the actual build and the live rent, and stops before sending anything if the deployer is short. (At the older rent rate a local 1.18 validator still uses, the same deploy needs about 31 SOL.)

## 5. GitHub environment and secrets

Create the `devnet` environment with you as required reviewer, limited to `main` (the deploy job waits for your approval on every run), then store the six keypair files as **environment** secrets. From the same PowerShell session (`gh auth login` first if needed):

```powershell
$repo = "dirac1974/blockassist"
$uid = gh api users/dirac1974 --jq .id
'{"reviewers":[{"type":"User","id":' + $uid + '}],"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}' |
  gh api -X PUT "repos/$repo/environments/devnet" --input -
gh api -X POST "repos/$repo/environments/devnet/deployment-branch-policies" -f name=main -f type=branch

Get-Content -Raw "$keys\deployer.json"    | gh secret set DEVNET_DEPLOYER_KEYPAIR            --env devnet --repo $repo
Get-Content -Raw "$keys\escrow.json"      | gh secret set DEVNET_ESCROW_PROGRAM_KEYPAIR      --env devnet --repo $repo
Get-Content -Raw "$keys\marketplace.json" | gh secret set DEVNET_MARKETPLACE_PROGRAM_KEYPAIR --env devnet --repo $repo
Get-Content -Raw "$keys\dispute.json"     | gh secret set DEVNET_DISPUTE_PROGRAM_KEYPAIR     --env devnet --repo $repo
Get-Content -Raw "$keys\collateral.json"  | gh secret set DEVNET_COLLATERAL_PROGRAM_KEYPAIR  --env devnet --repo $repo
Get-Content -Raw "$keys\registry.json"    | gh secret set DEVNET_REGISTRY_PROGRAM_KEYPAIR    --env devnet --repo $repo
gh secret list --env devnet --repo $repo
```

(The bash / cmd form is `gh secret set NAME --env devnet < path`; PowerShell has no `<`, hence the pipe.) Check the result at https://github.com/dirac1974/blockassist/settings/environments. Optional: a private RPC URL (Helius, QuickNode, ...) as environment secret `DEVNET_RPC_URL`; the public `https://api.devnet.solana.com` is used otherwise and is slower and rate-limited for program writes.

## 6. Program-ID PR (Claude can do this from the public keys)

Give Claude the six **public** program keys from step 3 (not the deployer's, not any file). Claude then runs, on a branch:

```bash
cd scripts/devnet && npm ci
npx tsx set-program-ids.ts --escrow <PK> --marketplace <PK> --collateral <PK> --dispute <PK> --registry <PK> --rides <PK>
```

which rewrites the IDs, writes `scripts/devnet/program-ids.devnet.json`, and prints the follow-ups: `anchor build`, copy IDLs and types, `npm run sync-idl` in `sdk/`, `cargo test` (the ID-consistency unit tests), `anchor test`, and `set-program-ids.ts --check --ids program-ids.devnet.json`. CI (`ci-contracts.yml`, IDL drift check) proves the rewritten IDLs equal a fresh build. Merge that PR before deploying.

## 7. Run the deploy

Actions → **Deploy - Devnet** → Run workflow (https://github.com/dirac1974/blockassist/actions/workflows/deploy-devnet.yml), on `main`:

| Input | Value |
|---|---|
| `programs` | `all` (the five deployable programs; or e.g. `escrow,dispute` for an upgrade of two). `rides` is refused |
| `initialize_configs` | `true` on the first run (configs are created once) |
| `admin` | admin public key of all four configs (devnet: a key of yours, or the MS-ADMIN vault) |
| `mediator` | mediator public key, different from `admin` |
| `fee_treasury` | fee treasury public key |

Approve the `devnet` environment when asked. The job: checks the repo's program IDs against `program-ids.devnet.json`, builds with the CI toolchain, writes the secrets to `$RUNNER_TEMP` with `umask 077`, fails unless each built `declare_id!` equals its keypair's public key, plans (balance check), deploys, initialises the configs, deletes the key files (always), then verifies read-only and prints explorer links in the run summary. Re-running is safe: deployed programs are upgraded, existing configs are left alone.

Afterwards follow SEC-002 `multisig-runbook.md` §4.5 to hand the upgrade authority to the MS-UPGRADE vault, sweep the deployer's leftover SOL, and fill the deployment record (`key-management.md` §8).

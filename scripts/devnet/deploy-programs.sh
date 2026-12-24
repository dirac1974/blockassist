#!/usr/bin/env bash
# DEVNET-001: deploy (or upgrade) programs as upgradeable, deployer = payer + upgrade authority.
#
# Usage: deploy-programs.sh <plan|deploy> <so_dir> <keys_dir> <rpc_url> <program>...
#   keys_dir holds deployer.json and <program>.json (solana-keygen files). Their contents are never
#   printed; only public keys are. plan = size table, SOL estimate and balance check, nothing sent.
#   First deploy allocates --max-len = 2 x the .so size (room for upgrades); an upgrade that no
#   longer fits extends the programdata first. Each deploy writes through a fresh buffer keypair and
#   retries up to 3 times on the same buffer (the CLI resumes it); a buffer left after the last
#   failure is closed so its rent returns to the deployer.
#   rides and jury are refused, in plan and in deploy, on every cluster but a local validator (see below).
set -euo pipefail

mode=${1:?plan|deploy}
so_dir=${2:?so_dir}
keys=${3:?keys_dir}
rpc=${4:?rpc_url}
shift 4
[ "$#" -gt 0 ] || { echo "::error::no programs given"; exit 2; }

# Exact names only: "./jury" would find the same files and pass a check that looks for "jury".
known_programs='escrow marketplace collateral dispute registry rides jury'
is_in() { # <name> <list>
  local name
  for name in $2; do [ "$1" != "$name" ] || return 0; done
  return 1
}
for p in "$@"; do
  is_in "$p" "$known_programs" || { echo "::error::unknown program '$p' (known: $known_programs)"; exit 2; }
done

summary() { if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then echo "$1" >> "$GITHUB_STEP_SUMMARY"; fi; }

# Keep equal to LOCALNET_ONLY and PUBLIC_GENESIS in cluster-policy.ts (a test compares them).
localnet_only='rides jury'

warning="The jury operator picks the five reviewers, so a dishonest operator decides every ride dispute."
policy="rides and jury are refused on every cluster but localnet until there is a random draw of the reviewers and a check of who may be one (docs/architecture/jury.md)."
echo "::warning::$warning $policy"
summary "> **WARNING** $warning $policy"
summary ""

# A loopback URL can be a tunnel to a public cluster, so the genesis hash is checked too.
is_localnet() {
  [[ "$rpc" =~ ^http://(127\.0\.0\.1|localhost|\[::1\])(:[0-9]+)?/?$ ]] || return 1
  local genesis
  genesis=$(solana genesis-hash --url "$rpc") || return 1
  case "$genesis" in
    '' | 5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d | EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG | 4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpTk2NsNY) return 1 ;;
  esac
}
for p in "$@"; do
  if is_in "$p" "$localnet_only" && ! is_localnet; then
    echo "::error::$p refused: this is not a local validator. $policy"
    exit 1
  fi
done

deployer="$keys/deployer.json"
deployer_pk=$(solana-keygen pubkey "$deployer")
sol() { awk -v l="$1" 'BEGIN { printf "%.4f", l / 1e9 }'; }
rent() { solana rent "$1" --lamports --url "$rpc" | awk '/Rent-exempt minimum/ { print $3 }'; }
data_len() { solana program show "$1" --url "$rpc" 2>/dev/null | awk -F': *' '/^Data Length/ { print $2 + 0 }'; }

if [ "$mode" = plan ]; then
  program_rent=$(rent 36)
  total=0
  max_buffer=0
  summary "| program | program id | .so bytes | sha256 | action | programdata bytes | rent (SOL) |"
  summary "|---|---|---|---|---|---|---|"
  printf '%-12s %-44s %10s %-8s %12s %10s\n' program id so_bytes action alloc_bytes rent_sol
  for p in "$@"; do
    so="$so_dir/$p.so"
    [ -f "$so" ] || { echo "::error::$so not built"; exit 1; }
    id=$(solana-keygen pubkey "$keys/$p.json")
    size=$(stat -c %s "$so")
    hash=$(sha256sum "$so" | cut -c1-16)
    buffer=$(rent $((37 + size)))
    [ "$buffer" -gt "$max_buffer" ] && max_buffer=$buffer
    existing=$(data_len "$id" || true)
    if [ -n "$existing" ]; then
      action=upgrade
      alloc=$existing
      cost=0
      if [ "$size" -gt "$existing" ]; then
        action=upgrade+extend
        alloc=$size
        cost=$(( $(rent $((45 + size))) - $(rent $((45 + existing))) ))
      fi
    else
      action=deploy
      alloc=$((2 * size))
      cost=$(( $(rent $((45 + alloc))) + program_rent ))
    fi
    # Transaction fees: one write per ~1 KB chunk plus a few setup transactions, 5000 lamports each.
    cost=$(( cost + (size / 1000 + 10) * 5000 ))
    total=$((total + cost))
    printf '%-12s %-44s %10s %-8s %12s %10s\n' "$p" "$id" "$size" "$action" "$alloc" "$(sol "$cost")"
    summary "| $p | \`$id\` | $size | \`$hash…\` | $action | $alloc | $(sol "$cost") |"
  done
  need=$((total + max_buffer))
  balance=$(solana balance "$deployer_pk" --lamports --url "$rpc" | awk '{ print $1 }')
  echo "deployer $deployer_pk balance $(sol "$balance") SOL; needed $(sol "$need") SOL" \
    "(kept: $(sol "$total"), largest buffer held during a deploy and refunded: $(sol "$max_buffer"))"
  summary ""
  summary "Deployer \`$deployer_pk\`: balance $(sol "$balance") SOL, needed $(sol "$need") SOL (largest temporary buffer $(sol "$max_buffer") SOL, refunded)."
  if [ "$balance" -lt "$need" ]; then
    echo "::error::deployer $deployer_pk has $(sol "$balance") SOL, needs $(sol "$need") SOL. Fund it (docs/ops/devnet-deploy.md, step 4) and re-run."
    exit 1
  fi
  exit 0
fi

[ "$mode" = deploy ] || { echo "::error::mode must be plan or deploy"; exit 2; }

for p in "$@"; do
  so="$so_dir/$p.so"
  id=$(solana-keygen pubkey "$keys/$p.json")
  size=$(stat -c %s "$so")
  echo "::group::$p $id"
  existing=$(data_len "$id" || true)
  extra=()
  if [ -z "$existing" ]; then
    extra=(--max-len $((2 * size)))
    echo "first deploy of $p ($size bytes, allocating $((2 * size)))"
  else
    echo "upgrading $p ($size bytes into $existing allocated)"
    if [ "$size" -gt "$existing" ]; then
      solana program extend "$id" $((size - existing)) --url "$rpc" --keypair "$deployer"
    fi
  fi
  buffer="$keys/buffer-$p.json"
  solana-keygen new --no-bip39-passphrase --silent --force --outfile "$buffer" > /dev/null
  done_ok=0
  for attempt in 1 2 3; do
    if solana program deploy "$so" --url "$rpc" --keypair "$deployer" \
      --program-id "$keys/$p.json" --upgrade-authority "$deployer" --buffer "$buffer" "${extra[@]}"; then
      done_ok=1
      break
    fi
    echo "::warning::$p deploy attempt $attempt failed; retrying on the same buffer"
    sleep $((attempt * 10))
  done
  if [ "$done_ok" -ne 1 ]; then
    buffer_pk=$(solana-keygen pubkey "$buffer")
    echo "::error::$p deploy failed 3 times; closing buffer $buffer_pk to refund its rent"
    solana program close "$buffer_pk" --url "$rpc" --keypair "$deployer" --bypass-warning || true
    echo "::endgroup::"
    exit 1
  fi
  solana program show "$id" --url "$rpc"
  echo "::endgroup::"
  summary "- $p: https://explorer.solana.com/address/$id?cluster=devnet"
done

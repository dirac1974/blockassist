# Devnet end-to-end test (two phones)

Roadmap phase 4 check: one real order on Solana devnet, from listing to payout, plus the dispute path.
Phone **A** is the assistant, phone **B** the customer. Each step lists what you should see; note anything different.

## 0. One-time setup

### Privy (dashboard.privy.io)
1. App settings: enable **Email** login and **Solana embedded wallets**.
2. Clients: create a mobile client, allow Android package `com.blockassist.app` (and iOS bundle `com.blockassist.app`). Note the **app id** and **client id**.
3. App settings > Verification key: copy the PEM (for `PRIVY_VERIFICATION_KEY` below).

### Supabase (dev project, devnet)
1. `supabase link --project-ref <ref> --workdir backend` then `supabase db push --workdir backend` (applies all migrations, including `20261213000700` for listing details + realtime).
2. Secrets (`supabase secrets set --workdir backend NAME=value`):
   - `PRIVY_APP_ID`, `PRIVY_VERIFICATION_KEY` (the PEM; literal `\n` is fine)
   - `AUTH_JWT_SECRET` = Project settings > API > JWT secret (legacy HS256 secret)
   - indexer secrets from `backend/.env.example` (`SOLANA_RPC_URLS` with two devnet providers, `CRON_SECRET`, program ids)
3. Deploy: `supabase functions deploy auth-exchange indexer notify link-wallet --workdir backend` (`auth-exchange` deploys with `verify_jwt = false` from `config.toml`).
4. Schedule the indexer (backend.md section 6), or the app still works from chain reads but with no realtime status.

### Chain
The SDK's program ids (IDL `address`) must be deployed on devnet with each program's config initialised
(`initialize_config` for escrow, marketplace, collateral, dispute; dispute mediator set). Check one:
`solana program show <escrow id> --url devnet`.

### App build (both phones)
Privy needs native modules, so Expo Go does not work. Fill `mobile/.env` from `mobile/.env.example`:

| Variable | Value |
|---|---|
| `EXPO_PUBLIC_PRIVY_APP_ID` | Privy app id |
| `EXPO_PUBLIC_PRIVY_CLIENT_ID` | Privy mobile client id |
| `EXPO_PUBLIC_SUPABASE_URL` | `https://<ref>.supabase.co` |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | anon (public) key |
| `EXPO_PUBLIC_SOLANA_RPC_URL` | a devnet RPC (default `https://api.devnet.solana.com` is rate-limited; a Helius/QuickNode devnet URL is better) |

Then either `cd mobile && npx expo run:android --variant release` with each phone plugged in (USB debugging on), or
`eas build --profile preview --platform android` after adding the same five variables as EAS environment variables
(`.env` is gitignored, so EAS does not upload it).

## 1. Sign in and fund (both phones)
1. Profile > **Sign in** > email > code. Expect: Profile shows your email, a wallet `xxxx…yyyy`, Backend `connected, wallet linked` within ~10 s.
2. Copy the wallet address (Profile; or Supabase `wallets` table). Fund it:
   - SOL for fees and rent: https://faucet.solana.com (devnet), 1 SOL each.
   - USDC: https://faucet.circle.com > Solana Devnet > paste the address. B needs at least the order price + 10 USDC (dispute bond); A needs 0.05 USDC (listing fee) + any collateral you want to test.
3. Profile > **Refresh**. Expect the USDC balance to match the faucet amount exactly (e.g. `$20.00 USDC`).

## 2. Happy path
| # | Phone | Action | Expect |
|---|---|---|---|
| 1 | A | Marketplace > **Post a listing**: generic title, description, price `5`, city. **Post listing**. | "Confirmed" link to explorer; listing screen shows Open, `$5.00 USDC`. A's USDC drops by 0.05 (fee). |
| 2 | B | Marketplace (pull to refresh) > open the listing. | Title, price, city and description (description only appears once its hash matches the chain). |
| 3 | B | Add notes > **Order and pay $5.00 USDC**. | Lands on the order: Funded. B's USDC drops by 5.00. |
| 4 | A | Orders > Active > the order (you are the assistant) > **Accept this order**. | In progress. Listing fee refunded to A. |
| 5 | B | Order screen updates by itself (realtime) within ~60 s, or pull Orders. | In progress. |
| 6 | A | **Mark delivered (attach photo)** > pick a photo. | Awaiting acceptance; "Delivery evidence hash" filled. (If it says the order is not in the mirror yet, wait a minute: evidence upload needs the indexer to have the order In progress.) |
| 7 | B | **Accept and release payment**. | Completed. A's USDC +5.00. |

## 3. Dispute path (new order, repeat steps 1-5 above)
| # | Phone | Action | Expect |
|---|---|---|---|
| 1 | A | Mark delivered with a photo. | Awaiting acceptance. |
| 2 | B | **Dispute**. | Disputed. |
| 3 | B | **Open case (bond $10.00 USDC)**. | B's USDC -10. Dispute card says a case is open. |
| 4 | A and B | **Submit evidence (attach photo)** on each phone. | Confirmed tx on each. |
| 5 | Mediator | Rule from the console / script (not in the app). | Refunded (customer wins) or Completed; bond to the winner. |

Also try: B cancels a Funded order before A accepts (**Cancel and refund**: Cancelled, full refund).

## 4. Collateral (phone A)
Profile > amount `2` > **Deposit collateral** (first deposit also creates the account) > balance shows `$2.00 USDC`;
**Withdraw collateral** `1` > `$1.00 USDC`. Withdraw is disabled above the available (unlocked) amount.

## 5. Report back
For each failing step: phone, step number, the red error text, and the explorer link if a tx was sent.
Known gaps: passkey sign-in, reputation, mediator ruling and time-based cranks (optimistic finalize, reclaim, expire) are not in the app yet.

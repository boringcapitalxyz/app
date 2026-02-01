# Mainnet Wallet E2E (Playwright)

This repo’s default Playwright suite (`pnpm test:e2e`) is deterministic and uses mocked wallet providers + a mocked 1Click server.

This folder adds an **opt-in** Playwright config that:

- loads real wallet extensions (MetaMask + Phantom + Meteor),
- connects to real mainnets,
- can perform a small real transfer (use burner wallets only).

## Safety

- Use burner wallets only.
- Fund each chain with the minimum needed (gas + tiny USDC).
- Keep all secrets in `.env.e2e-mainnet.local` (ignored by git).

## Quickstart (recommended)

1. Copy `.env.e2e-mainnet.example` → `.env.e2e-mainnet.local` and set:
   - `E2E_MAINNET_ACK=1`
   - `E2E_WALLET_PASSWORD=...`
   - `E2E_MM_SEED_PHRASE=...`
   - `E2E_PHANTOM_SEED_PHRASE=...`
   - `E2E_EVM_CHAIN_PREFERENCE=base` (recommended)
   - (optional) `E2E_NEAR_*` if you enable Meteor tests
2. Download + unpack extensions locally (gitignored):
   ```bash
   pnpm e2e:mainnet:extensions:download
   ```
   OR generate a fresh burner env file + print the addresses to fund:
   ```bash
   pnpm e2e:mainnet:env:init
   ```
3. Fund the burner wallets (see below).
4. Run:
   ```bash
   pnpm test:e2e:mainnet
   ```

## 1) Install extensions (Chrome/Chromium)

Install the extensions from the Chrome Web Store:

- MetaMask: `nkbihfbeogaeaoehlefnkodbefgpgknn`
- Phantom: `bfnaelmomeimhlpmgjnjophhpkkoljpa`
- Meteor Wallet: `pcndjhkinnkaohffealmlmhaepkpmgkb`

## 2) Copy the unpacked extension folders

After installing, copy each extension’s versioned folder to a stable location and point the env vars at it.

Examples (paths vary):

- **Linux**: `~/.config/google-chrome/Default/Extensions/<id>/<version>/`
- **macOS**: `~/Library/Application Support/Google/Chrome/Default/Extensions/<id>/<version>/`
- **Windows**: `%LOCALAPPDATA%\\Google\\Chrome\\User Data\\Default\\Extensions\\<id>\\<version>\\`

Set:

- `E2E_EXT_METAMASK_DIR=/abs/path/to/.../nkbihf.../<version>`
- `E2E_EXT_PHANTOM_DIR=/abs/path/to/.../bfna.../<version>`
- `E2E_EXT_METEOR_DIR=/abs/path/to/.../pcnd.../<version>`

Each directory must contain `manifest.json`.

## 3) Create `.env.e2e-mainnet.local`

Copy `.env.e2e-mainnet.example` to `.env.e2e-mainnet.local` and fill in:

- `E2E_MAINNET_ACK=1`
- wallet seeds/password
- extension dirs (optional if you ran `pnpm e2e:mainnet:extensions:download`)
- `ONECLICK_BASE_URL` (+ `ONECLICK_API_KEY` if needed)

## 4) Fund burner wallets

The tests send **real onchain transfers** from the connected wallets.

Minimum recommended setup (fast + low-fee):

- **EVM**: fund the MetaMask burner on **Base** with:
  - a small amount of **ETH on Base** for gas (enough for a few ERC-20 transfers), and
  - **USDC on Base** (enough to cover `E2E_DEPOSIT_AMOUNT`, plus a little buffer).
- **Solana**: fund the Phantom burner on **Solana mainnet** with:
  - a small amount of **SOL** for fees, and
  - **USDC or USDT** (SPL) enough to cover `E2E_DEPOSIT_AMOUNT` (set `E2E_SOL_SYMBOL`).

Tips:

- To reduce risk, set `E2E_EVM_CHAIN_PREFERENCE=base` so you only need to fund one EVM network.
- Keep `E2E_MAX_USDC` small (default `2`) and `E2E_DEPOSIT_AMOUNT` small (default `0.5`).
- NEAR/Meteor tests are disabled by default (`E2E_RUN_NEAR=0`) because NEAR mainnet burner setup is more involved.

## 5) Run

```bash
pnpm test:e2e:mainnet
```

By default this starts the app on `http://localhost:6544`. Override with `PW_MAINNET_PORT`.

Troubleshooting:

- If the browser profile gets into a weird state, delete `playwright/.user-data-mainnet/`.
- If MetaMask/Phantom popups don’t appear, ensure you’re running headed and the extensions were loaded.

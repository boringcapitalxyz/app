# [0.40.0](https://github.com/pysrxyz/boring-capital/compare/v0.39.10...v0.40.0) (2026-03-11)

### Bug Fixes

- **api:** return structured app errors for invalid solver relay requests ([093d967](https://github.com/pysrxyz/boring-capital/commit/093d967ecb1cd706ee2efc284e8b461c053a669f))
- **errors:** centralize catalog-backed copy and units error mapping ([0367f05](https://github.com/pysrxyz/boring-capital/commit/0367f0557919a904692461b9514d8f1ceaa0de93))
- improve investment asset performance values ([9a43be3](https://github.com/pysrxyz/boring-capital/commit/9a43be3425233965bd9687afd4ece10b953f2cba))
- make intents withdrawals 1click-only ([52f436b](https://github.com/pysrxyz/boring-capital/commit/52f436be556d5f17488439297ec9d10276c1c70f))
- migrate bucket and wallet error contracts ([c3c906f](https://github.com/pysrxyz/boring-capital/commit/c3c906fcdf585d19be5c624b77ad3985081d5a5c))
- **orders:** sync ledger for terminal mixed-outcome orders ([bf4ce1f](https://github.com/pysrxyz/boring-capital/commit/bf4ce1f27a48f8206d95fd22778ea65503c3ef7f))
- **rebalance:** reuse prepared draft on preview retry ([724f23f](https://github.com/pysrxyz/boring-capital/commit/724f23f65f074e0ac08a35c2d4111e7b1449516d))
- **router:** preserve viewAs query through bucket redirects ([738643d](https://github.com/pysrxyz/boring-capital/commit/738643d4457bb23515dbf7e45777486215295338))
- **rpc:** include request ids on cached solana rpc responses ([cbdb1ce](https://github.com/pysrxyz/boring-capital/commit/cbdb1ce06d9737397d1c5bf092ea4593b5ab6bdd))
- **server:** preserve tRPC request handling without cloning Request ([91f351d](https://github.com/pysrxyz/boring-capital/commit/91f351d5cb427448aa40cfe7b77a9b5f7f8d81c0))
- **ui:** disable read-only investment actions and align wallet fallback state ([957f0ef](https://github.com/pysrxyz/boring-capital/commit/957f0efba7ff540529aae0174bb67032bcba397d))
- **ui:** render structured app error details consistently ([1a4717f](https://github.com/pysrxyz/boring-capital/commit/1a4717f320a0d43812b3c185ab58105f4ed8d80b))
- **withdraw:** preserve machine reasons during submit error handling ([c6aaaa5](https://github.com/pysrxyz/boring-capital/commit/c6aaaa5ed78273aef19272dfa2ed88c9650c0708))

### Features

- add running investment rebalance flow ([ea49719](https://github.com/pysrxyz/boring-capital/commit/ea4971994953197b0fdb048aebebf5d058c5a97b))
- improve rebalance quote preview ([b0c88d5](https://github.com/pysrxyz/boring-capital/commit/b0c88d5d557871612c1d46b5f8a1dcc136b8e759))
- **skills:** add bucket app error-handling skill ([1e645b0](https://github.com/pysrxyz/boring-capital/commit/1e645b0ad0b073308aca555490e65a89603a112c))

## [0.39.10](https://github.com/pysrxyz/boring-capital/compare/v0.39.9...v0.39.10) (2026-03-10)

### Bug Fixes

- **buckets:** simplify bucket card navigation ([79c7e1a](https://github.com/pysrxyz/boring-capital/commit/79c7e1af593ed2391be2069015dc8f9a7d04f25b))

## [0.39.9](https://github.com/pysrxyz/boring-capital/compare/v0.39.8...v0.39.9) (2026-03-10)

### Bug Fixes

- **buckets:** improve responsive bucket cards ([a8fd836](https://github.com/pysrxyz/boring-capital/commit/a8fd836849649e1daf3f321f5cc5845174a3860a))

## [0.39.8](https://github.com/pysrxyz/boring-capital/compare/v0.39.7...v0.39.8) (2026-03-10)

### Bug Fixes

- **buckets:** equalize bucket card heights ([96404b8](https://github.com/pysrxyz/boring-capital/commit/96404b8c60e74e89081263b13a9c2ed2552894b2))

## [0.39.7](https://github.com/pysrxyz/boring-capital/compare/v0.39.6...v0.39.7) (2026-03-09)

### Bug Fixes

- **ci:** dispatch production deploy workflow after release ([c5f3433](https://github.com/pysrxyz/boring-capital/commit/c5f343320a0cf4747cd24d96ab2d34775cd2f3f9))

## [0.39.6](https://github.com/pysrxyz/boring-capital/compare/v0.39.5...v0.39.6) (2026-03-09)

### Bug Fixes

- **ci:** trigger production deploy from release workflow ([9ae4f8f](https://github.com/pysrxyz/boring-capital/commit/9ae4f8f6a6f3a2588d58e3e49ff93114a50b4cbe))

## [0.39.5](https://github.com/pysrxyz/boring-capital/compare/v0.39.4...v0.39.5) (2026-03-09)

### Bug Fixes

- add CoinGecko mapping for DASH ([a5c476a](https://github.com/pysrxyz/boring-capital/commit/a5c476acf16ad99fee732b8377da54d2b0600423))
- normalize NEAR label in bucket og image ([dd57216](https://github.com/pysrxyz/boring-capital/commit/dd572167a08ca579f4483cab85ae1dd70d8912d6))

## [0.39.4](https://github.com/pysrxyz/boring-capital/compare/v0.39.3...v0.39.4) (2026-03-09)

### Bug Fixes

- correct bucket og near icon layout ([92aa5fb](https://github.com/pysrxyz/boring-capital/commit/92aa5fb35821508e6d9ae0de4e1381f067cc7763))
- derive close requirements from settled balances ([b16751b](https://github.com/pysrxyz/boring-capital/commit/b16751b215f15be9bea9ee2eb972b23ae96fb226))

## [0.39.3](https://github.com/pysrxyz/boring-capital/compare/v0.39.2...v0.39.3) (2026-03-07)

### Bug Fixes

- **ci:** align portfolio tests with active order lifecycle ([6877ce8](https://github.com/pysrxyz/boring-capital/commit/6877ce8d7bf171e84f76e773035a4c56cf424c0a))
- **db:** guard active attempt rows in simplify migration ([b095a8c](https://github.com/pysrxyz/boring-capital/commit/b095a8c79fdfe834cfc5a849919e9396bba549fb))

## [0.39.2](https://github.com/pysrxyz/boring-capital/compare/v0.39.1...v0.39.2) (2026-03-06)

### Bug Fixes

- **ci:** auto-deploy published releases to production ([1981a8a](https://github.com/pysrxyz/boring-capital/commit/1981a8aae3fbe28c7b8baa4d166541246140b2b5))

## [0.39.1](https://github.com/pysrxyz/boring-capital/compare/v0.39.0...v0.39.1) (2026-03-05)

### Bug Fixes

- **orders:** keep lock for malformed pending close draft ([7028065](https://github.com/pysrxyz/boring-capital/commit/7028065bb5a0da9a540c76d7b87e6a58e7afd579))
- **orders:** resume close drafts and improve close retry errors ([f8491ca](https://github.com/pysrxyz/boring-capital/commit/f8491cabab83e089ef0b3455a4ddeae233c1fb91))

# [0.39.0](https://github.com/pysrxyz/boring-capital/compare/v0.38.0...v0.39.0) (2026-03-05)

### Bug Fixes

- **router:** ignore test and spec files during route generation ([addac60](https://github.com/pysrxyz/boring-capital/commit/addac603b0b65158d802d7b5e161813243718e18))
- **symbols:** display NEAR instead of wNEAR in app labels ([cba92ac](https://github.com/pysrxyz/boring-capital/commit/cba92ac89be23d0f158e52bc551185b9015da21d))

### Features

- add DASH token icon mapping ([2cfb7aa](https://github.com/pysrxyz/boring-capital/commit/2cfb7aadff24836b2754d4464d114895ba5b514c))

# [0.38.0](https://github.com/pysrxyz/boring-capital/compare/v0.37.0...v0.38.0) (2026-03-05)

### Features

- **leaderboard:** add wallet-aggregated ranking tab ([23068ab](https://github.com/pysrxyz/boring-capital/commit/23068abf6ab6bd8df118502bafb2acec2ccf4c4e))

# [0.37.0](https://github.com/pysrxyz/boring-capital/compare/v0.36.0...v0.37.0) (2026-03-04)

### Bug Fixes

- **portfolio:** harden reset effects and prevent update-depth loops ([f4b495f](https://github.com/pysrxyz/boring-capital/commit/f4b495fc26a58f5546866ca463d600bd07d5a1e3))
- **portfolio:** hide intents withdraw button ([e3b3bd3](https://github.com/pysrxyz/boring-capital/commit/e3b3bd322cb6ca86a4c4506ae11510d8d6f364b8))
- **portfolio:** mirror withdraw chain options with route tokens ([f730455](https://github.com/pysrxyz/boring-capital/commit/f7304551117a903abb2d5b77e75111f31597c0fd))

### Features

- **buckets:** pin front-page bucket order and add system-bucket skill ([6f60879](https://github.com/pysrxyz/boring-capital/commit/6f60879f83bb366572c5676787142e4c7c3ffbcd))
- **orders:** format quote leg rows with centered rate line ([a7cea9d](https://github.com/pysrxyz/boring-capital/commit/a7cea9d2cd3273b7d32d86f15b83fa8b7ef8b853))
- **portfolio:** debounce intents withdraw auto-quote ([4f3547d](https://github.com/pysrxyz/boring-capital/commit/4f3547d2f94db04799a8e062ffed37ec9bd54953))
- **withdraw:** add near-direct XRP withdraw with solver relay proxy ([2a98861](https://github.com/pysrxyz/boring-capital/commit/2a9886184320f9d711e1aef3e03ca44cd45997e9))

# [0.36.0](https://github.com/pysrxyz/boring-capital/compare/v0.35.0...v0.36.0) (2026-03-03)

### Features

- **og:** add investment OG image endpoint and metadata ([4d469e3](https://github.com/pysrxyz/boring-capital/commit/4d469e3f1ee8c586fb3d0a5c82242904b659d0f5))

### Performance Improvements

- **routes:** optimize bucket and investment route loaders ([c984de0](https://github.com/pysrxyz/boring-capital/commit/c984de03bc718e143e208c8f4c82f55cccd2e87a))

# [0.35.0](https://github.com/pysrxyz/boring-capital/compare/v0.34.0...v0.35.0) (2026-03-02)

### Features

- **ui:** add shared token amount formatter and migrate token amount displays ([f6b37a7](https://github.com/pysrxyz/boring-capital/commit/f6b37a794938714388e2658b9a37ee3217dbbad0))

# [0.34.0](https://github.com/pysrxyz/boring-capital/compare/v0.33.1...v0.34.0) (2026-03-02)

### Features

- **ui:** add footer X and Telegram brand icon links ([6ed6591](https://github.com/pysrxyz/boring-capital/commit/6ed65917a3fb4a79b26661178d9059fd505722c7))

## [0.33.1](https://github.com/pysrxyz/boring-capital/compare/v0.33.0...v0.33.1) (2026-02-27)

### Bug Fixes

- **build:** provide require shim for bundled worker esm ([f9e25d2](https://github.com/pysrxyz/boring-capital/commit/f9e25d261b918c70023fe606dcf34e808b36e5dd))

# [0.33.0](https://github.com/pysrxyz/boring-capital/compare/v0.32.1...v0.33.0) (2026-02-27)

### Bug Fixes

- **ci:** deploy orders workers with bundled runtime ([36d0569](https://github.com/pysrxyz/boring-capital/commit/36d0569f1533d9e94c7b03c131ba6b10dd33c6bd))
- **market-data:** prevent sp500 daily source mixing ([5b1e9f0](https://github.com/pysrxyz/boring-capital/commit/5b1e9f0d8317f4f9e57526330fe3357d33241f99))
- **portfolio:** move initial dashboard loading state into pnl dashboard ([e694cad](https://github.com/pysrxyz/boring-capital/commit/e694cadb586befff53daf335856197680e8fa046))
- **portfolio:** restrict close investment dialog to owner ([df726bb](https://github.com/pysrxyz/boring-capital/commit/df726bb4532cf54eea11366cfb4a649d3616d2f1))

### Features

- **leaderboard:** add PAPER mode for draft investments ([50aef77](https://github.com/pysrxyz/boring-capital/commit/50aef772a43e2bad3cc1756a6dec9de8a5252d1c))
- **leaderboard:** show value column only on VALUE tab ([08cd762](https://github.com/pysrxyz/boring-capital/commit/08cd762c19a99f89c63d307e2e3e65e6d429de54))
- make feed page direction aware ([62195ca](https://github.com/pysrxyz/boring-capital/commit/62195cab8b96ae733cfb0dbf0699a41a9ca39756))
- **portfolio:** unify inline invest and close execution status ([5c15ede](https://github.com/pysrxyz/boring-capital/commit/5c15ede3a3781154756840e73cb683f8aa694fa1))
- **ui:** update bucket subtitle and remove feed/leaderboard titles ([d1d764b](https://github.com/pysrxyz/boring-capital/commit/d1d764b78f24ef959b53ed3644654af5510e3cbb))

## [0.32.1](https://github.com/pysrxyz/boring-capital/compare/v0.32.0...v0.32.1) (2026-02-27)

### Bug Fixes

- **orders:** remove intents funding helper copy ([3b571df](https://github.com/pysrxyz/boring-capital/commit/3b571df6ce282bdac0ec108ea0a2e47278641bcf))

# [0.32.0](https://github.com/pysrxyz/boring-capital/compare/v0.31.0...v0.32.0) (2026-02-27)

### Features

- **orders:** add ledger catch-up worker and make portfolio routes read-only ([f482027](https://github.com/pysrxyz/boring-capital/commit/f4820273fc68b8bbcf1be2813fc4741877f9dea2))
- **orders:** add no-liquidity fallback conversion routing ([b5a1cfd](https://github.com/pysrxyz/boring-capital/commit/b5a1cfdf0b268aa9d2bd7a39aef61dfcb026bd87))

# [0.31.0](https://github.com/pysrxyz/boring-capital/compare/v0.30.0...v0.31.0) (2026-02-26)

### Bug Fixes

- **orders:** improve close quote preview and dialog loading UX ([24509f2](https://github.com/pysrxyz/boring-capital/commit/24509f22c5a576fbd0c6332840cb6780c35396f2))

### Features

- **leaderboard:** include open and closed draft investments ([ba64592](https://github.com/pysrxyz/boring-capital/commit/ba645921ef987f8ea28e918c09c7b256200cb3af))
- **portfolio:** add copy button beside exit on investment page ([ca78884](https://github.com/pysrxyz/boring-capital/commit/ca78884a1bf3ea98c1b32164f031900d332dd63a))

# [0.30.0](https://github.com/pysrxyz/boring-capital/compare/v0.29.0...v0.30.0) (2026-02-26)

### Bug Fixes

- **auth:** enforce session-bound ownership for order mutations ([22c75d4](https://github.com/pysrxyz/boring-capital/commit/22c75d46a3a612054a71c7210450bfdd4ad0a8e6))
- **auth:** enforce verification checks before order and exit actions ([557560e](https://github.com/pysrxyz/boring-capital/commit/557560ee4ea55ccd083bc02c2520f57a4daa0e45))
- **ledger:** reconcile stale per-leg token entries on replay ([4c72d00](https://github.com/pysrxyz/boring-capital/commit/4c72d005ee8e67f536a47cfb81f8b41f2c654443))
- **market-data:** backfill component history for full-range charts ([59e0a36](https://github.com/pysrxyz/boring-capital/commit/59e0a360b40db77a627b6abb50de3a1114c30afe))
- **orders:** block deposit send when tx submission is auth-blocked ([bfb5553](https://github.com/pysrxyz/boring-capital/commit/bfb555370675d342fc3e42d9a8d63129954ced29))
- **portfolio:** dedupe investment comparison components ([ee36699](https://github.com/pysrxyz/boring-capital/commit/ee36699865be2bdc48f2844420a32ed50dd14b4c))
- **portfolio:** reconcile stale alias ledger entries for investment pnl ([c984e80](https://github.com/pysrxyz/boring-capital/commit/c984e806e6cc9ed9fe4ca17b27391fa589fb47f1))

### Features

- **portfolio:** add investment exit controls and value-based breakdown ([92edaed](https://github.com/pysrxyz/boring-capital/commit/92edaedb733ed985637188f25663018b80a69afc))
- **portfolio:** add walletless now quote pricing ([49d573c](https://github.com/pysrxyz/boring-capital/commit/49d573cea472cd4d24d7c0d6c60c3c4cbb792de0))
- **server:** make portfolio ledger sync incremental ([4420e1f](https://github.com/pysrxyz/boring-capital/commit/4420e1f101ac301a1b7508ce3e55238feacc6ad4))

# [0.29.0](https://github.com/pysrxyz/boring-capital/compare/v0.28.0...v0.29.0) (2026-02-25)

### Bug Fixes

- **market-data:** use day-based window for hourly benchmarks ([3fdd05f](https://github.com/pysrxyz/boring-capital/commit/3fdd05f7f0e2c2335dbb7c2eca5353c87cc206e6))
- **orders:** release prepared-order locks on signing cancel ([b482877](https://github.com/pysrxyz/boring-capital/commit/b482877cb7f6a4c7397fa18a1a53c4b51cc1e065))
- **orders:** remove bucket funding slider snap-point thumbs ([ed73083](https://github.com/pysrxyz/boring-capital/commit/ed7308306a8d168f66f92f67f3732e0c06eaa847))

### Features

- **accounting:** unify mark-price valuation and return accounting ([98f60a8](https://github.com/pysrxyz/boring-capital/commit/98f60a857e0213c98bac27d2507363638f1be616))
- **buckets:** add auto adjust to create bucket dialog ([99cba35](https://github.com/pysrxyz/boring-capital/commit/99cba35b71abf002a1da30b059f2ebe10bcec4bb))
- **portfolio:** align investments table with shared feed/leaderboard patterns ([166a0a5](https://github.com/pysrxyz/boring-capital/commit/166a0a500c917a12714f84c171213b19fcc1ea75))
- **portfolio:** rebuild pnl dashboard as single investment-first section ([1221232](https://github.com/pysrxyz/boring-capital/commit/122123226215ee05dd9cb672754e29e32928902f))

# [0.28.0](https://github.com/pysrxyz/boring-capital/compare/v0.27.0...v0.28.0) (2026-02-24)

### Bug Fixes

- **account:** prevent viewAs hydration mismatch on SSR ([33ff3af](https://github.com/pysrxyz/boring-capital/commit/33ff3af2d8c2bf3da910b77ab82966b497078118))
- **connect-wallet:** left-align wallet options in sign-in menu ([558b7d7](https://github.com/pysrxyz/boring-capital/commit/558b7d7f320743b8d5e982cef17db49bd1e3f4e8))
- **deposit:** show quote panel only after deposit detection ([68a10af](https://github.com/pysrxyz/boring-capital/commit/68a10af2083bf0a7d898a2ee971539c6c22adfcc))
- **intents:** canonicalize component asset ids app-wide ([3238033](https://github.com/pysrxyz/boring-capital/commit/32380330fda515897b047282464f4ad90644d38b))
- **near:** bundle storage_deposit and ft_transfer in one tx ([a54376e](https://github.com/pysrxyz/boring-capital/commit/a54376eb22cdd0e34d56d502beca4cf48a902c56))
- **near:** pre-register NEP-141 deposit receivers before transfer ([5e59f3c](https://github.com/pysrxyz/boring-capital/commit/5e59f3c242d21dac379d5538594243b66e8c5594))

### Features

- **portfolio:** show token icon and symbol in exit quote preview ([5d6fe9a](https://github.com/pysrxyz/boring-capital/commit/5d6fe9a4a976f4962eeb9e2e54948495b93b7a52))

# [0.27.0](https://github.com/pysrxyz/boring-capital/compare/v0.26.0...v0.27.0) (2026-02-23)

### Features

- **ui:** apply fred-inspired theme and shared link variants ([e8f4e5c](https://github.com/pysrxyz/boring-capital/commit/e8f4e5c68ea470eed9c3228b32850fa849325efd))

### Reverts

- **ui:** restore bracketed header link labels ([051e309](https://github.com/pysrxyz/boring-capital/commit/051e3092239cb917a57a1ad1bb31b8a080c550a8))

# [0.26.0](https://github.com/pysrxyz/boring-capital/compare/v0.25.0...v0.26.0) (2026-02-23)

### Bug Fixes

- **buckets:** dedupe token symbols and hide chain in picker ([01628ad](https://github.com/pysrxyz/boring-capital/commit/01628adfa5fba9431867bbd49435ce9c82323884))
- **orders:** handle oneclick no-liquidity quote errors ([655550d](https://github.com/pysrxyz/boring-capital/commit/655550dbd57013cd835a8e1bfc9a1cd20de4ea76))

### Features

- **buckets:** auto-select preferred chain by token volume in create bucket picker ([845bebf](https://github.com/pysrxyz/boring-capital/commit/845bebf902a9fae8cc6c556e2483da4db1d3becb))
- **deposit:** update wallet send flow and quote visibility ([b42de8f](https://github.com/pysrxyz/boring-capital/commit/b42de8f43898351857cf1562b6ff21f0110dd15b))
- **orders:** unify preview endpoint for invest and exit ([a214747](https://github.com/pysrxyz/boring-capital/commit/a21474775af94979ebe9009ef17972fc23bd3f23))
- **portfolio:** derive breakdown prices and value delta from orders ([57faf11](https://github.com/pysrxyz/boring-capital/commit/57faf11ba5418f007e78e4dbd14ebca7213f3185))
- **server:** use db-first market data with incremental coingecko refresh ([b8afcce](https://github.com/pysrxyz/boring-capital/commit/b8afcce74085ae271b6f2859e543bf2ce97e0868))

# [0.25.0](https://github.com/pysrxyz/boring-capital/compare/v0.24.1...v0.25.0) (2026-02-23)

### Features

- **buckets:** stop auto-rebalancing weight input and add explicit auto-adjust ([a346ac1](https://github.com/pysrxyz/boring-capital/commit/a346ac1cad1cfccc75ffaf13827fd39e50266b12))

## [0.24.1](https://github.com/pysrxyz/boring-capital/compare/v0.24.0...v0.24.1) (2026-02-23)

### Bug Fixes

- **portfolio:** prevent open/close collapse from sparse benchmark points ([e5e494c](https://github.com/pysrxyz/boring-capital/commit/e5e494cebcb5e7862dea6bef9da500e13d6e601a))

# [0.24.0](https://github.com/pysrxyz/boring-capital/compare/v0.23.0...v0.24.0) (2026-02-23)

### Features

- **orders:** add prepared execution flow with legacy aliases ([0f4c38b](https://github.com/pysrxyz/boring-capital/commit/0f4c38b3402b0e11ffd5ff4efb4aba8d3431db75))

# [0.23.0](https://github.com/pysrxyz/boring-capital/compare/v0.22.0...v0.23.0) (2026-02-23)

### Bug Fixes

- **dbdata:** normalize daily bucket timestamps to UT ([2e8bf17](https://github.com/pysrxyz/boring-capital/commit/2e8bf1719db92d4bc362b046048393367a13556c))
- **portfolio:** aggregate multi-funding legs by asset for view and exit ([0614e72](https://github.com/pysrxyz/boring-capital/commit/0614e729f596d00f5d9f16f149a9a846ed58030a))

### Features

- **feed:** refine order toggle and token layout ([9674b92](https://github.com/pysrxyz/boring-capital/commit/9674b92dcff79220b98dba467cb670d6f814e05b))
- improve route prefetch and dashboard loading states ([f3cafc9](https://github.com/pysrxyz/boring-capital/commit/f3cafc98c407c9fdb3c03d1ecd8ab810a0c92306))
- **portfolio:** adapt benchmark interval and centralize comparison math ([e4d8452](https://github.com/pysrxyz/boring-capital/commit/e4d8452bf9fa8105a25d593df77293ad77928e3c))
- **server:** add DB_DATA fallback datasource for CoinGecko 429 ([27a27ca](https://github.com/pysrxyz/boring-capital/commit/27a27caafd4255856b6d58aba9e46bfb3a5af508))
- **ui:** increase root max width and text scale ([1adb5e3](https://github.com/pysrxyz/boring-capital/commit/1adb5e367b2f82d09e7c830051b9af52a6b8ec9e))

# [0.22.0](https://github.com/pysrxyz/boring-capital/compare/v0.21.1...v0.22.0) (2026-02-20)

### Bug Fixes

- **benchmarks:** use stooq daily source for sp500 ([bc35a25](https://github.com/pysrxyz/boring-capital/commit/bc35a25b58dcbe3a8f70bed5ec1ec7744d6d1bbf))
- **leaderboard:** include only funded investments in all mode ([0202f61](https://github.com/pysrxyz/boring-capital/commit/0202f6111ada9b5bb0adc12a3706e318ba62c3af))
- **portfolio:** include closed investments in benchmark comparisons ([f338887](https://github.com/pysrxyz/boring-capital/commit/f33888798f6c9eb01be804d5167b9de9d2d70cd3))

### Features

- **buckets:** move bucket me action into detail dialog ([e239004](https://github.com/pysrxyz/boring-capital/commit/e239004158584162e3cff86a47d98bf6c8eba34a))
- **db:** replace privacy bucket seed with TRINITY ([e9e9179](https://github.com/pysrxyz/boring-capital/commit/e9e91792b1808ea383f9930023e064ef7443f593))
- **feed:** add investment view action ([7cafef1](https://github.com/pysrxyz/boring-capital/commit/7cafef18429f0e7bc5826da890d6473cd9e359b3))
- **feed:** merge type and amount column with separate pnl ([4499270](https://github.com/pysrxyz/boring-capital/commit/4499270290053f459a3f5f82c97711e2b5db7961))
- **feed:** render activity table and join wallet identity ([4f3c0f5](https://github.com/pysrxyz/boring-capital/commit/4f3c0f55b3e0bd646674a878e1b7def75f24806d))
- **feed:** use token icons in feed table ([a22ad64](https://github.com/pysrxyz/boring-capital/commit/a22ad64f6f455ad34857f419b35074f7df393c95))
- **leaderboard:** add global leaderboard page with all/realised/value tabs ([425b749](https://github.com/pysrxyz/boring-capital/commit/425b74963a74aab9c6c4b618904b4b47a26a29a8))
- **wallet:** show verify dialog only on initial connect and route later verify prompts to connect wallet ([4ed4097](https://github.com/pysrxyz/boring-capital/commit/4ed40972c715fbf0d5413fb325d5df6b5756acc7))

## [0.21.1](https://github.com/pysrxyz/boring-capital/compare/v0.21.0...v0.21.1) (2026-02-20)

### Bug Fixes

- **investments:** prevent reopening closed investment on invest order repoll ([7fbc184](https://github.com/pysrxyz/boring-capital/commit/7fbc184cd26917f51a3497980383a70c8ed71774))
- **server:** reject confirm/exit when investment already has pending order ([04e5ced](https://github.com/pysrxyz/boring-capital/commit/04e5cedffb33906721243748c88b327224a936d8))

# [0.21.0](https://github.com/pysrxyz/boring-capital/compare/v0.20.1...v0.21.0) (2026-02-19)

### Bug Fixes

- **orders:** improve invest/exit quote failure handling ([a4bf065](https://github.com/pysrxyz/boring-capital/commit/a4bf065cda3fc171ad54993e08997f53ab9723d3))
- **orders:** use investment snapshot version for OPEN preview ([d0d633a](https://github.com/pysrxyz/boring-capital/commit/d0d633a56129ac6db44ea1e9e890ecee7fd6d9ee))

### Features

- database schema redesign to make investments first class ([ccc6d52](https://github.com/pysrxyz/boring-capital/commit/ccc6d52513d54eb9d8d3959074b428406370e98c))
- **deposit:** refresh order balances immediately after success ([93c7609](https://github.com/pysrxyz/boring-capital/commit/93c7609475a94e6248c979b8aefdc09586554095))
- **orders:** batch multi-leg signing requests in confirm execution ([fb23e02](https://github.com/pysrxyz/boring-capital/commit/fb23e025bf1988d85c07be6e8b466a37412f52ed))
- **portfolio:** allow closing open investments from exit dialog ([c3daa5c](https://github.com/pysrxyz/boring-capital/commit/c3daa5c3589082852fdc1622c82fb292b41b34ee))
- **portfolio:** lock investment allocation snapshots ([bdca764](https://github.com/pysrxyz/boring-capital/commit/bdca7640c1bc4067e960e3bed776f75d906c9263))
- **ui:** add shared identifier truncation for long IDs ([9fb4bed](https://github.com/pysrxyz/boring-capital/commit/9fb4bed54806cb8e9601bb34a9e4561efc2612fb))

## [0.20.1](https://github.com/pysrxyz/boring-capital/compare/v0.20.0...v0.20.1) (2026-02-18)

### Bug Fixes

- **deposit:** requote current amount before wallet send ([3e256c2](https://github.com/pysrxyz/boring-capital/commit/3e256c27d0eed8c3e1bb2e4b21dd0099f44e0653))

# [0.20.0](https://github.com/pysrxyz/boring-capital/compare/v0.19.0...v0.20.0) (2026-02-18)

### Bug Fixes

- **ci:** stabilize test db env cleanup ([ce8461a](https://github.com/pysrxyz/boring-capital/commit/ce8461a34070d27be156ee0c99ad0967efd5dcf9))

### Features

- **account:** add read-only viewAs identity mode ([958cc99](https://github.com/pysrxyz/boring-capital/commit/958cc99999a6bc9fa1c197ea402852db555f9fa6))
- **baskets:** redirect to created bucket after create success ([f1b2b11](https://github.com/pysrxyz/boring-capital/commit/f1b2b11a02d1b2a6d4f75e83f0805a809198a548))
- **orders:** make order details direction-aware for open and close flows ([2b2716d](https://github.com/pysrxyz/boring-capital/commit/2b2716d5e445bc276340e78a0ed27e88277bbe24))
- **portfolio:** add asset amounts and open-to-close pricing ([31b2849](https://github.com/pysrxyz/boring-capital/commit/31b28495ae51ac0a741e9251205ccf9c1ea1135a))

# [0.19.0](https://github.com/pysrxyz/boring-capital/compare/v0.18.0...v0.19.0) (2026-02-18)

### Bug Fixes

- **deposit:** enforce exact-input quote/send behavior ([81f8a27](https://github.com/pysrxyz/boring-capital/commit/81f8a27d1edda44db9a00742fe6b64e0cb7c6c91))
- **portfolio:** anchor benchmark coverage to full exposure ([5fa14fe](https://github.com/pysrxyz/boring-capital/commit/5fa14fe436d260ea3e4da2351742a899460a3810))

### Features

- **db:** add v2 portfolio schema tables ([7011be5](https://github.com/pysrxyz/boring-capital/commit/7011be5947dc2a655661e0a02b42255a09c130e4))
- **portfolio:** add investment lifecycle view and metadata ([0f288d0](https://github.com/pysrxyz/boring-capital/commit/0f288d03090f25b0f1f875fa0e1aa7f4dd28670c))
- **portfolio:** generate v2 ledger from app orders ([e9db90b](https://github.com/pysrxyz/boring-capital/commit/e9db90bc4ff6e68055fb3bef60222655d402bd3f))
- **portfolio:** use hourly chart for sub-day investment windows ([cef3210](https://github.com/pysrxyz/boring-capital/commit/cef3210fc5d04bb7fb7ee7c77bfb8d64f9520087))
- **server:** move token metadata and price fallback to app db ([22996ab](https://github.com/pysrxyz/boring-capital/commit/22996ab45dc56e41a625531bbb0de54f63831693))

# [0.18.0](https://github.com/pysrxyz/boring-capital/compare/v0.17.0...v0.18.0) (2026-02-15)

### Bug Fixes

- **buckets:** filter buckets page by system owner ([81e748f](https://github.com/pysrxyz/boring-capital/commit/81e748f680379dabdec22e117fc4b634ef1ace2a))
- typecheck ([d6dd8e4](https://github.com/pysrxyz/boring-capital/commit/d6dd8e411533df6253f2e5be3314444f32f1f969))

### Features

- **buckets:** add coingecko component stats and responsive bucket card ([2daf5e9](https://github.com/pysrxyz/boring-capital/commit/2daf5e97e0ae01920c0b7be9f6af6fd223434970))
- **buckets:** group create dialog token picker by symbol ([c10ab08](https://github.com/pysrxyz/boring-capital/commit/c10ab082348f72a850feab2ab674e961c30f9525))
- **orders:** align funding slider stops and expand preset button row ([44e31c3](https://github.com/pysrxyz/boring-capital/commit/44e31c3becb4106f45c98d720b13f585f9cb27e3))
- **orders:** enhance deposit shortfall button with icon ([aadb252](https://github.com/pysrxyz/boring-capital/commit/aadb2522027244cb2a63433765b20b2fe1713ce7))
- **orders:** simplify funding panel actions and layout ([3071c49](https://github.com/pysrxyz/boring-capital/commit/3071c49bb767c256e4a145c20cddff6168c2da03))
- **orders:** stop polling on success and remove bucket link ([436b9ab](https://github.com/pysrxyz/boring-capital/commit/436b9ab3cb5b4087b626e5c2b57e65731bd40496))
- **portfolio:** add investment status and closed detection ([4e64da5](https://github.com/pysrxyz/boring-capital/commit/4e64da50d51db080efef5ec0eae061b9507ee861))
- **portfolio:** add investment summary and asset performance breakdown ([2aa808c](https://github.com/pysrxyz/boring-capital/commit/2aa808cfe541a69a6c89bb4139d6302c1a946984))
- **portfolio:** export investments table as shown in UI ([c51e14f](https://github.com/pysrxyz/boring-capital/commit/c51e14f833d3950c3b2c44237070c2fe1c2dd3cd))
- **portfolio:** polish investment summary card actions ([1e796fa](https://github.com/pysrxyz/boring-capital/commit/1e796fa9bc93032c649cce690546414f351a8eba))
- **ui:** use icon button for address copy ([8d3c79d](https://github.com/pysrxyz/boring-capital/commit/8d3c79dd9dc305c9fe4d1a45f432054474fb0028))

# [0.17.0](https://github.com/pysrxyz/boring-capital/compare/v0.16.0...v0.17.0) (2026-02-13)

### Features

- **order-panel:** clarify funding balances with compact intents/wallet/total summary ([9475156](https://github.com/pysrxyz/boring-capital/commit/94751566f3e7a465cd896092c5aa362f427e0f77))

# [0.16.0](https://github.com/pysrxyz/boring-capital/compare/v0.15.1...v0.16.0) (2026-02-13)

### Bug Fixes

- **ci:** tolerate release prune permission errors ([31e548b](https://github.com/pysrxyz/boring-capital/commit/31e548b29dafbd8e6d36ed7a452828a4442d3cdd))

### Features

- **orders:** implement funding preset control ([f554fd6](https://github.com/pysrxyz/boring-capital/commit/f554fd6661b89ab3806caddd21d531fd72d86517))

## [0.15.1](https://github.com/pysrxyz/boring-capital/compare/v0.15.0...v0.15.1) (2026-02-12)

### Bug Fixes

- **build:** pin browser buffer polyfill import ([5a520e4](https://github.com/pysrxyz/boring-capital/commit/5a520e463b82648cd9205bfa92cf63a5259e5470))
- **build:** remove node polyfill plugin from server runtime ([07f8439](https://github.com/pysrxyz/boring-capital/commit/07f8439f897c3ca20fd5596b55133eb1241986a0))

# [0.15.0](https://github.com/pysrxyz/boring-capital/compare/v0.14.0...v0.15.0) (2026-02-12)

### Features

- **orders:** extract bucket order funding rail component ([d68d247](https://github.com/pysrxyz/boring-capital/commit/d68d2472243882e315cbeea183fb895b6082a1c7))

# [0.14.0](https://github.com/pysrxyz/boring-capital/compare/v0.13.0...v0.14.0) (2026-02-12)

### Bug Fixes

- **og:** align side labels outside donut chart ([79f232e](https://github.com/pysrxyz/boring-capital/commit/79f232e7f4eeb82fe8264d71dc7563cce4ac2e68))
- **solana:** polyfill buffer and harden rpc rate-limit handling ([d450234](https://github.com/pysrxyz/boring-capital/commit/d450234eac748fbedd4d3fde0458b3bc5e4ed3c0))

### Features

- **buckets:** restore create dialog flow on buckets page ([18863be](https://github.com/pysrxyz/boring-capital/commit/18863bec58fd40abad816e573e07d851a5b0a2dd))
- **og:** improve style of og image ([a5c3b24](https://github.com/pysrxyz/boring-capital/commit/a5c3b24f4492b155ca8587d742a32ab7b764cc84))

# [0.13.0](https://github.com/pysrxyz/boring-capital/compare/v0.12.0...v0.13.0) (2026-02-11)

### Bug Fixes

- **portfolio:** avoid blocking exits on token catalog errors ([bf0a7a1](https://github.com/pysrxyz/boring-capital/commit/bf0a7a10ffb25b4e77d7628b7bb8cd856f2701f3))

### Features

- **orders:** include selected wallet balance in bucket amount preset ([7645a10](https://github.com/pysrxyz/boring-capital/commit/7645a102cfcf46a3a9462bedc6910d1794348b51))

# [0.12.0](https://github.com/pysrxyz/boring-capital/compare/v0.11.1...v0.12.0) (2026-02-11)

### Bug Fixes

- **orders:** gate success redirect to bucket buy flow ([e826d79](https://github.com/pysrxyz/boring-capital/commit/e826d79999d0e10b1b5e6ddc810ce1a587907c7e))
- **solana:** route browser rpc through server proxy and use server-side endpoint env ([f245279](https://github.com/pysrxyz/boring-capital/commit/f2452793a643cb5faafe2717ed59f4faa1924eb9))

### Features

- **branding:** add OG token icons and rename app to The Boring Capital ([4eff515](https://github.com/pysrxyz/boring-capital/commit/4eff5157d212fd0512cdd0cf97d4a21805623519))
- **feed:** add global/my tabs with wallet-aware filtering ([d5ffdfa](https://github.com/pysrxyz/boring-capital/commit/d5ffdfae00aa9edbf5f7e45137eb8a80ea7c5912))
- **portfolio:** group intents balances by token ([952478e](https://github.com/pysrxyz/boring-capital/commit/952478e7cd3f27e074c7014beb1c1a34c0323ec6))
- **skill:** add production server debugging playbook ([8d723ed](https://github.com/pysrxyz/boring-capital/commit/8d723ed1206efa9f1ac09b57283f036d469ef526))

## [0.11.1](https://github.com/pysrxyz/boring-capital/compare/v0.11.0...v0.11.1) (2026-02-11)

### Bug Fixes

- **og:** bundle font and inline logo for server render ([d66e163](https://github.com/pysrxyz/boring-capital/commit/d66e1636fee54beb4f90616100ac1277537f72b1))

# [0.11.0](https://github.com/pysrxyz/boring-capital/compare/v0.10.0...v0.11.0) (2026-02-11)

### Bug Fixes

- **icons:** standardize token icon resolution across app feeds ([06ded74](https://github.com/pysrxyz/boring-capital/commit/06ded742b87a1505a36e0a2fc39a2b656082cc97))
- **icons:** use static token icon fallback for intents and deposit ([53acf47](https://github.com/pysrxyz/boring-capital/commit/53acf472e2edbc9a552714f1f5828a524f89908c))
- **og:** bundle resvg runtime in server output ([635ef27](https://github.com/pysrxyz/boring-capital/commit/635ef2721a312b3c18584faf1d0b3493416c8b83))
- **portfolio:** prevent snapshot sync cursor loop from timestamp precision loss ([4b885a4](https://github.com/pysrxyz/boring-capital/commit/4b885a4224d4d2115fc55ed673135a5dfd2a6966))

### Features

- **feed:** add pitch-style rows and curated sparse state ([efd37ce](https://github.com/pysrxyz/boring-capital/commit/efd37ced3f7d8eb12bfd68edebed3ca692d32e11))
- **order:** add success countdown redirect to investment detail ([2102366](https://github.com/pysrxyz/boring-capital/commit/21023665363226b6e8ee3fb59a99365dade53394))
- **portfolio:** add USD totals and sorting to intents balances ([1724f38](https://github.com/pysrxyz/boring-capital/commit/1724f38cefc521f7ffeb9b7c30356aabcc8a1f67))

# [0.10.0](https://github.com/pysrxyz/boring-capital/compare/v0.9.1...v0.10.0) (2026-02-11)

### Bug Fixes

- **deposit:** stabilize relative deadline hook updates ([9bfb355](https://github.com/pysrxyz/boring-capital/commit/9bfb355711819d562d8e827073b958a137eaa7ec))
- **og:** make bucket og endpoint fail-open with png fallback ([705d403](https://github.com/pysrxyz/boring-capital/commit/705d40317e774021d71535d6e8e5b7db24f284d7))

### Features

- **deposit:** default to connected chain and wallet-send tab ([a860cdb](https://github.com/pysrxyz/boring-capital/commit/a860cdbf9c6d040a745990c2bdce7b7d63e60413))
- **deposit:** show live relative expiry countdown ([5ee92fe](https://github.com/pysrxyz/boring-capital/commit/5ee92fe6be8c3ac4f00e9806a835a352f6ba205c))
- **ui:** add copyable Address component and unify clipboard copy ([8ee5a38](https://github.com/pysrxyz/boring-capital/commit/8ee5a38339b40a73982b87742643f31a867ee226))
- updated is dynamic ([1666eca](https://github.com/pysrxyz/boring-capital/commit/1666ecac88cf5e9af1ca5b57cdfe062c12c46ae1))

## [0.9.1](https://github.com/pysrxyz/boring-capital/compare/v0.9.0...v0.9.1) (2026-02-11)

### Bug Fixes

- **db:** backfill legacy orders during schema cleanup ([b4fec73](https://github.com/pysrxyz/boring-capital/commit/b4fec735bb38be3c2deb31a0a9536727492341d9))
- **deposit:** show all chains and support chain-specific manual/wallet send ([78df40e](https://github.com/pysrxyz/boring-capital/commit/78df40e4b47cc362de9c1897216b28fd0959206c))
- **portfolio:** decouple exit balance checks from shared intents query ([26cbb78](https://github.com/pysrxyz/boring-capital/commit/26cbb786d01aac2dd7cedf6958c880fe410a77ee))
- satisfy tsc in cleanup migration ([819077f](https://github.com/pysrxyz/boring-capital/commit/819077fedc09bb24224e59154f7c24d5106e94a8))

# [0.9.0](https://github.com/pysrxyz/boring-capital/compare/v0.8.0...v0.9.0) (2026-02-10)

### Bug Fixes

- **buckets:** use static token icons for bucket components ([4200964](https://github.com/pysrxyz/boring-capital/commit/4200964834f21647ccadf2e53ad7843dfa398272))
- ci cd with test db ([37cc230](https://github.com/pysrxyz/boring-capital/commit/37cc230b31a0c60cc54128afa513aa342f20081c))
- **deposit:** accept variable deposits via flex quotes ([5b95db4](https://github.com/pysrxyz/boring-capital/commit/5b95db424cf2494c997fd4f4586c8d25f21989ed))
- **exit:** handle 1Click bridge minimum ([f20bf3c](https://github.com/pysrxyz/boring-capital/commit/f20bf3c4e3affde64f51018af83a626836a8c944))
- investment ([d3c7af6](https://github.com/pysrxyz/boring-capital/commit/d3c7af603e03ad7208189d460fb8a5c35c273b9e))
- **market-data:** fall back to 1Click spot prices ([dc93e59](https://github.com/pysrxyz/boring-capital/commit/dc93e5967b06936dd09418c8e58ec212b83188be))
- **market:** enable live prices when not explicitly disabled ([3a25286](https://github.com/pysrxyz/boring-capital/commit/3a25286b6c93b06860c751c072a3d13371580d75))
- **oneclick:** accept null swapDetails fields in status ([5a9e9c9](https://github.com/pysrxyz/boring-capital/commit/5a9e9c9d175674242059897298758599ba82f844))
- **oneclick:** tolerate null refundReason and empty explorerUrl ([ea0c42d](https://github.com/pysrxyz/boring-capital/commit/ea0c42d8ff3f3b956b1f811ef76e9876c21107ff))
- **orders:** show owned intents balances in order panel ([cc9b4fd](https://github.com/pysrxyz/boring-capital/commit/cc9b4fd0d8528c876a5d2d7599a554cb4633e958))
- **portfolio:** clamp investment performance chart to start date ([1add16e](https://github.com/pysrxyz/boring-capital/commit/1add16e37d3e1dd011ab60939598cf7d31de634e))
- **portfolio:** correct benchmark comparison and same-day returns ([7367a4f](https://github.com/pysrxyz/boring-capital/commit/7367a4f07bd2d42a872b66caa6984c8eeec34030))
- **portfolio:** show benchmarks with partial coverage ([ff5899c](https://github.com/pysrxyz/boring-capital/commit/ff5899c8a21809656b175909a56211b4b51801e8))
- **portfolio:** show totals when snapshot is empty ([37daa24](https://github.com/pysrxyz/boring-capital/commit/37daa24d8a87e98a63a2b2b1d877fa9b491a1464))
- satisfy tsc for deposit quote and db inserts ([1785159](https://github.com/pysrxyz/boring-capital/commit/1785159efa96f35838b5398c0e7d5e577a1d8fe0))
- **server:** pikespeak env + ledger cursor ([308a684](https://github.com/pysrxyz/boring-capital/commit/308a684387c025fe2d67aa212fa7c91cafde7e91))
- **token-display:** fallback to 1Click symbols for asset display ([5abdb0a](https://github.com/pysrxyz/boring-capital/commit/5abdb0a89f64edec47ba4d2cf8068e9d6bc7ba59))

### Features

- **buckets:** add token search + auto-add in create dialog ([32695f9](https://github.com/pysrxyz/boring-capital/commit/32695f93173353c4dcdf20024f8426cbce198629))
- **oneclick:** add configurable app fees ([9bc3015](https://github.com/pysrxyz/boring-capital/commit/9bc30152e2cc55ae06bedcbf355aa03a96b7405d))
- **orders:** streamline BucketOrderPanel funding UI ([be60a3b](https://github.com/pysrxyz/boring-capital/commit/be60a3bc094ebb23e91757e088e2db4943a4174c))
- **portfolio:** add ledger entries + accounting snapshot ([e8cde2d](https://github.com/pysrxyz/boring-capital/commit/e8cde2da9d6ed3a6ff528e67a0a3bcf09d563af9))
- **portfolio:** add snapshot + CSV export API ([9a12b5d](https://github.com/pysrxyz/boring-capital/commit/9a12b5d44b1dae805a2e8ddff8895345e17f522f))
- **portfolio:** add verifier ledger sync harness ([fd75c06](https://github.com/pysrxyz/boring-capital/commit/fd75c0625008c57d790fbf4b4b0ac0ae7da5427b))
- **portfolio:** hide investment performance time range selector ([2e24c45](https://github.com/pysrxyz/boring-capital/commit/2e24c45598f3620c2e649f3879fa94a2afaf167d))
- **portfolio:** show all Intents tokens in balances ([1cc7500](https://github.com/pysrxyz/boring-capital/commit/1cc7500894645fb871a9cf9e4d751e306457d3f6))
- **portfolio:** show holdings + CSV export in UI ([5c54449](https://github.com/pysrxyz/boring-capital/commit/5c54449e5f8b7f4a0454a3abfd945feb0291240a))
- **prd:** order details, fee estimate, benchmark storage ([ea9807d](https://github.com/pysrxyz/boring-capital/commit/ea9807dc8811023f73e2b776d9f8bace0ad9aecc))
- redesign BucketOrderPanel UX ([f1843de](https://github.com/pysrxyz/boring-capital/commit/f1843dece215c0093ad5c86532226cb5d60cb4bf))

# [0.8.0](https://github.com/pysrxyz/boring-capital/compare/v0.7.0...v0.8.0) (2026-02-09)

### Bug Fixes

- **auth:** persist session; rename cookie + login type ([99dda08](https://github.com/pysrxyz/boring-capital/commit/99dda08d50ca917d51b4979b3833851098ac8629))
- **buckets:** remove description from create ([c9deecf](https://github.com/pysrxyz/boring-capital/commit/c9deecf33a57e2d6143330e49101ac28c30e9e0a))
- **portfolio:** mark exit orders and hide exited investments ([413bf63](https://github.com/pysrxyz/boring-capital/commit/413bf631c2baa6815ed4fc2cc9990314f018e28e))

### Features

- dynamic og image for bucket page ([95b96b0](https://github.com/pysrxyz/boring-capital/commit/95b96b0470937b47e621b8f5d1b518f32ab168da))
- new pnl dashboard merged wit benchmark ([084fbfb](https://github.com/pysrxyz/boring-capital/commit/084fbfb1aaed148a49057692461787a98cafdcd7))
- optimistic cache updates for auth and orders ([ca3414e](https://github.com/pysrxyz/boring-capital/commit/ca3414e1ade094ebd768cd649900eccb1fc5b9a1))
- **portfolio:** add investment exit flow ([876e68f](https://github.com/pysrxyz/boring-capital/commit/876e68f41f6b5085c2db53e376fdad47f6c9ffb6))
- **ui:** standardize address display ([b6d8858](https://github.com/pysrxyz/boring-capital/commit/b6d885851fac2fe93b6750c3c98bd2d688c4647f))

# [0.7.0](https://github.com/pysrxyz/boring-capital/compare/v0.6.0...v0.7.0) (2026-02-05)

### Bug Fixes

- **auth:** handle verify login failures ([43afcac](https://github.com/pysrxyz/boring-capital/commit/43afcacd647b99ad3c9c0da576a8a9d69adc0429))
- **deposit:** keep address visible in wallet-send ([6690082](https://github.com/pysrxyz/boring-capital/commit/6690082c3fe240de69dc8ef427ee116f36f75fad))
- ton provider error ([0a90877](https://github.com/pysrxyz/boring-capital/commit/0a90877e35d213462776deb736f443b021aa9ad1))

### Features

- **deposit:** add same-chain send flow ([be697c3](https://github.com/pysrxyz/boring-capital/commit/be697c3df447843835bfc63ebfe198f3653afb78))
- prompt backend verification ([d8ced51](https://github.com/pysrxyz/boring-capital/commit/d8ced5181997f06c7672f6c962c477f825bbbac7))
- rename bucket to bucket ([fde977d](https://github.com/pysrxyz/boring-capital/commit/fde977dfe85c90decf524c175a451acc3d06d101))

# [0.6.0](https://github.com/pysrxyz/boring-capital/compare/v0.5.0...v0.6.0) (2026-02-04)

### Features

- add disclaimer ([d1c990c](https://github.com/pysrxyz/boring-capital/commit/d1c990c43d544dc14237e41b3268808ca2ba959b))
- deposit from near ([07e438e](https://github.com/pysrxyz/boring-capital/commit/07e438ed0d663ee21ff544f1b39bd02bab907482))
- **icons:** add 1click token and chain icons ([f4b2159](https://github.com/pysrxyz/boring-capital/commit/f4b21596b353bfe3c1abba280101bc7ad20f4d8f))
- new create button ([53f35b2](https://github.com/pysrxyz/boring-capital/commit/53f35b260df96530472b02c333514d3e4481fbd9))
- redesign bucket creation ([59fc6d6](https://github.com/pysrxyz/boring-capital/commit/59fc6d69cfed1c2cf61324f5d93eb536ac393488))

# [0.5.0](https://github.com/pysrxyz/boring-capital/compare/v0.4.0...v0.5.0) (2026-02-04)

### Bug Fixes

- **auth:** avoid streaming for cookie auth ([c02bdf8](https://github.com/pysrxyz/boring-capital/commit/c02bdf8e68ab2e5009d9f1194019a399c945e01d))
- **auth:** bind NEP-413 login to account key ([20cf5a7](https://github.com/pysrxyz/boring-capital/commit/20cf5a7b51b34a70230b777e7f759623b868b08e))
- **auth:** handle NEAR view_access_key result.error ([63be68a](https://github.com/pysrxyz/boring-capital/commit/63be68ab4baeee92fab20ebdd7df3e15fd62ef94))
- **auth:** make NEP-413 callbackUrl optional ([6408e45](https://github.com/pysrxyz/boring-capital/commit/6408e45f610545fc7d4a6358b74f950d56b80ecd))

### Features

- **auth:** add jwt login and protect bucket creation ([b115336](https://github.com/pysrxyz/boring-capital/commit/b115336aacc7ef95cd01411d89b636c1714fab51))
- **buckets:** create buckets with owner and components ([5c6ddd5](https://github.com/pysrxyz/boring-capital/commit/5c6ddd5ae966e0a1f3e8fdbedd8032d1dc39745c))

# [0.4.0](https://github.com/pysrxyz/boring-capital/compare/v0.3.0...v0.4.0) (2026-02-03)

### Features

- breakdown usdc and usdt ([36909a9](https://github.com/pysrxyz/boring-capital/commit/36909a92e2ac5abf0b57b0b2d334544969635bfb))
- **deposit:** auto-refresh status with countdown ([d198030](https://github.com/pysrxyz/boring-capital/commit/d198030cc312d7ed3b6d5f40221a41f6f8e9bcbd))
- **wallet:** support passkey intents signing ([221645a](https://github.com/pysrxyz/boring-capital/commit/221645a1a632805849ab72a82f846f21fb936738))

# [0.3.0](https://github.com/pysrxyz/boring-capital/compare/v0.2.0...v0.3.0) (2026-02-03)

### Bug Fixes

- **deposit:** remove chain icon badge background ([b1f4d7e](https://github.com/pysrxyz/boring-capital/commit/b1f4d7ed2f423a66345fea38f5543a6c7f9ee516))

### Features

- connect wallet before order ([80bfe43](https://github.com/pysrxyz/boring-capital/commit/80bfe434a32b2bcb4fa7c4f842407f53c462657e))
- **deposit:** use headlessui dialog + selectors ([2565bb5](https://github.com/pysrxyz/boring-capital/commit/2565bb570ac9994803b9e4914c64372dece25650))
- improve deposit flow from any chain ([dcec0a1](https://github.com/pysrxyz/boring-capital/commit/dcec0a1e2e497bffe7290ba5a05648a5d004a946))
- support near wallet ([b5c069f](https://github.com/pysrxyz/boring-capital/commit/b5c069f1edd4ba06d9b491957ba695228b8c220b))

# Changelog

This file is generated by semantic-release.

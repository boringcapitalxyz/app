# [0.8.0](https://github.com/pysrxyz/boring-capital/compare/v0.7.0...v0.8.0) (2026-02-09)

### Bug Fixes

- **auth:** persist session; rename cookie + login type ([99dda08](https://github.com/pysrxyz/boring-capital/commit/99dda08d50ca917d51b4979b3833851098ac8629))
- **baskets:** remove description from create ([c9deecf](https://github.com/pysrxyz/boring-capital/commit/c9deecf33a57e2d6143330e49101ac28c30e9e0a))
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
- rename basket to bucket ([fde977d](https://github.com/pysrxyz/boring-capital/commit/fde977dfe85c90decf524c175a451acc3d06d101))

# [0.6.0](https://github.com/pysrxyz/boring-capital/compare/v0.5.0...v0.6.0) (2026-02-04)

### Features

- add disclaimer ([d1c990c](https://github.com/pysrxyz/boring-capital/commit/d1c990c43d544dc14237e41b3268808ca2ba959b))
- deposit from near ([07e438e](https://github.com/pysrxyz/boring-capital/commit/07e438ed0d663ee21ff544f1b39bd02bab907482))
- **icons:** add 1click token and chain icons ([f4b2159](https://github.com/pysrxyz/boring-capital/commit/f4b21596b353bfe3c1abba280101bc7ad20f4d8f))
- new create button ([53f35b2](https://github.com/pysrxyz/boring-capital/commit/53f35b260df96530472b02c333514d3e4481fbd9))
- redesign basket creation ([59fc6d6](https://github.com/pysrxyz/boring-capital/commit/59fc6d69cfed1c2cf61324f5d93eb536ac393488))

# [0.5.0](https://github.com/pysrxyz/boring-capital/compare/v0.4.0...v0.5.0) (2026-02-04)

### Bug Fixes

- **auth:** avoid streaming for cookie auth ([c02bdf8](https://github.com/pysrxyz/boring-capital/commit/c02bdf8e68ab2e5009d9f1194019a399c945e01d))
- **auth:** bind NEP-413 login to account key ([20cf5a7](https://github.com/pysrxyz/boring-capital/commit/20cf5a7b51b34a70230b777e7f759623b868b08e))
- **auth:** handle NEAR view_access_key result.error ([63be68a](https://github.com/pysrxyz/boring-capital/commit/63be68ab4baeee92fab20ebdd7df3e15fd62ef94))
- **auth:** make NEP-413 callbackUrl optional ([6408e45](https://github.com/pysrxyz/boring-capital/commit/6408e45f610545fc7d4a6358b74f950d56b80ecd))

### Features

- **auth:** add jwt login and protect basket creation ([b115336](https://github.com/pysrxyz/boring-capital/commit/b115336aacc7ef95cd01411d89b636c1714fab51))
- **baskets:** create baskets with owner and components ([5c6ddd5](https://github.com/pysrxyz/boring-capital/commit/5c6ddd5ae966e0a1f3e8fdbedd8032d1dc39745c))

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

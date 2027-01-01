# [9.2.0](https://github.com/ivancarlosti/safestorage/compare/v9.1.1...v9.2.0) (2027-01-01)


### Features

* **backend:** apply pending Prisma migrations automatically on startup ([0cc85e1](https://github.com/ivancarlosti/safestorage/commit/0cc85e1ca271498e325909dc778128e73e1571b3))

## [9.1.1](https://github.com/ivancarlosti/safestorage/compare/v9.1.0...v9.1.1) (2026-12-29)


### Bug Fixes

* **security:** sandbox local uploads served by the raw file route ([ea5c4ff](https://github.com/ivancarlosti/safestorage/commit/ea5c4fff95ba25889ff3b86428eec67629408f6c))

# [9.1.0](https://github.com/ivancarlosti/safestorage/compare/v9.0.0...v9.1.0) (2026-12-27)


### Features

* add resumable uploads, source metadata, tag hierarchy and duplicates ([cf09509](https://github.com/ivancarlosti/safestorage/commit/cf095098e9a39d3e3d7d7ae3486b282956112b1c))

# [9.0.0](https://github.com/ivancarlosti/safestorage/compare/v8.2.7...v9.0.0) (2026-12-25)


* feat(auth)!: implement P0 security hardening ([c7c0139](https://github.com/ivancarlosti/safestorage/commit/c7c013998c81ec69cc28c4efd04908b4c0303c29))


### BREAKING CHANGES

* JWT-based authentication is replaced by opaque server-side sessions, legacy user API keys are migrated to hashed scoped keys and removed from the users table, reCAPTCHA settings and payload fields are replaced by ALTCHA, and passwords now require at least 12 characters and at most 72 UTF-8 bytes.

## [8.2.7](https://github.com/ivancarlosti/safestorage/compare/v8.2.6...v8.2.7) (2026-12-23)

## [8.2.6](https://github.com/ivancarlosti/safestorage/compare/v8.2.5...v8.2.6) (2026-12-21)

## [8.2.5](https://github.com/ivancarlosti/safestorage/compare/v8.2.4...v8.2.5) (2026-12-17)

## [8.2.4](https://github.com/ivancarlosti/safestorage/compare/v8.2.3...v8.2.4) (2026-12-09)


### Bug Fixes

* **deps:** move cross-spawn to 7.1.2 for the Windows injection advisories ([fb784f4](https://github.com/ivancarlosti/safestorage/commit/fb784f44ba8382125612d8b27b1113e5da94232d)), closes [#261](https://github.com/ivancarlosti/safestorage/issues/261) [#262](https://github.com/ivancarlosti/safestorage/issues/262) [#263](https://github.com/ivancarlosti/safestorage/issues/263) [#6](https://github.com/ivancarlosti/safestorage/issues/6)

## [8.2.3](https://github.com/ivancarlosti/safestorage/compare/v8.2.2...v8.2.3) (2026-12-09)


### Bug Fixes

* **deps:** close the ten tar advisories with node-gyp 13 ([430bb1b](https://github.com/ivancarlosti/safestorage/commit/430bb1be5f55cda53d2d405342932984ae1cc386))
* **deps:** fold the minimatch v11 copies onto 11.0.12 ([e7e44de](https://github.com/ivancarlosti/safestorage/commit/e7e44de0c952ba5bf8a580b5f3e7f69840f20e28))
* **deps:** move glob to 14.0.9 to close the ignore brace DoS ([a9c1584](https://github.com/ivancarlosti/safestorage/commit/a9c158482c8542e410009446aee26d168f71701a))

## [8.2.2](https://github.com/ivancarlosti/safestorage/compare/v8.2.1...v8.2.2) (2026-11-30)

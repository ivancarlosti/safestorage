# Plan - Close the tar, glob and minimatch advisories (2026-12-09 dependabot round)

## 1. Context

Three open Dependabot alerts on `yarn.lock`, all `transitive` and none of them
imported by first-party code:

| Alert | Package | Severity | Advisory | Vulnerable range | First patched |
|---|---|---|---|---|---|
| #259 (+ #250-#258) | `tar` | high | GHSA-p96f-8xj2-g85p / CVE-2026-140237 and 9 more | `>= 7.0.0, < 8.0.0` (`#258`: `< 7.5.24`) | 8.0.0 |
| #249 | `glob` | medium | GHSA-qxr8-q827-836c / CVE-2026-137196 | `>= 13.0.5, <= 14.0.5` | 14.0.6 |
| #260 | `minimatch` | low | GHSA-3924-r96c-gp9w / CVE-2026-141514 | `>= 11.0.6, <= 11.0.9` | 11.0.10 |

The graph before this round:

| Package | Version | Required by | Declared range |
|---|---|---|---|
| `tar` | 7.5.22 (forced by `resolutions`) | `node-gyp@11.5.0`, `cacache@19.0.1` | `^7.4.3` |
| `glob` | 14.0.3 (forced by `resolutions`) | `@fastify/static@10.1.6`, `rimraf@6.1.3`, `cacache@19.0.1` | `^13.0.0`, `^13.0.3`, `^10.2.2` |
| `minimatch` | 11.0.9 | `@typescript-eslint/typescript-estree@8.73.0`, `eslint-plugin-import-x@4.18.1`, `glob@14.x` | `^11.0.1`, `^9.0.3 \|\| ^10.1.2 \|\| ^11.0.1`, `^11.0.2` |

`node-gyp`/`tar`/`cacache` are install-time only (they reach the graph through
the optional `fsevents` dependency); `glob` is used at runtime by
`@fastify/static` (wildcard route resolution) and at build time by `rimraf`;
`minimatch` is lint/glob tooling. Nothing else in the repository imports them,
but they cannot be dropped: they are transitive dependencies of packages the
project does use, so each one is bumped instead of removed.

## 2. Goal

- No `tar@7.x`, `glob@13.x`/`glob@14.0.0-14.0.5` or `minimatch@11.0.6-11.0.9`
  left in `yarn.lock`.
- `tar` reaches 8.x through a consumer that declares it (`node-gyp@13`), not
  through an override that would feed v8 to a v7-API consumer.
- `yarn install --immutable`, `yarn lint`, `yarn build` and `yarn test` stay
  green after every batch.

## 3. Steps

### Group 1 - `tar` (high, alerts #250-#259)

1. `resolutions`: `node-gyp` `^11.4.2` -> `^13.2.0`. `node-gyp@13.2.0` is the
   first line that declares `tar: ^8.0.2`; it also drops `make-fetch-happen`
   (and therefore `cacache@19`, `@npmcli/agent`, `@npmcli/fs`), which removes
   the second `tar@^7.4.3` consumer from the graph.
2. Drop the `"tar": "7.5.22"` override. With every consumer declaring
   `^8.0.2`, the patched line is reached honestly and the lockfile resolves
   `tar@8.1.5` - no forced resolution is needed any more.
3. `yarn install`, then verify with `yarn why tar` (single consumer,
   `node-gyp`, `via npm:^8.0.2`).

### Group 2 - `glob` (medium, alert #249)

1. `resolutions`: `glob` `14.0.3` -> `14.0.9` (latest `v14-legacy` release).
2. Keep the override model already established in `e04bac8`, where
   `@fastify/static`, `rimraf` and `cacache` were consolidated onto one modern
   glob: all of them call `glob()`/`globSync()`, which both v14 minors export
   identically. `glob@15` is deliberately not used in this round: it is a brand
   new major (2026-11-30) that replaces the stream internals with hand-rolled
   iterators and moves to `path-scurry@4`, while every in-use consumer declares
   `^13.x`.
3. `yarn install`, then exercise the exact `@fastify/static` call against a
   real tree (`glob('**/**', { cwd, absolute: false, follow: true, nodir: true,
   dot: false })`) to confirm the v14 minor keeps the same option semantics
   (201 files in `docs/`, no directories, no dotfiles).

### Group 3 - `minimatch` (low, alert #260)

1. `yarn dedupe minimatch`: the three v11 descriptors (`^11.0.1` from
   `@typescript-eslint/typescript-estree`, `^9.0.3 || ^10.1.2 || ^11.0.1` from
   `eslint-plugin-import-x`, `^11.0.8` from `glob@14.0.9`) collapse onto one
   `minimatch@11.0.12` entry (latest v11). `glob@14.0.9` had already pulled a
   fresh 11.0.12 copy next to the 11.0.9 one in the previous batch, so the
   lockfile ends this batch with a single patched v11 copy and no override.
2. Leave `minimatch@3.1.5` (`@eslint/*`, `eslint-plugin-react`) and
   `minimatch@5.1.9` (`fs-jetpack`) untouched: both are outside the vulnerable
   range and depend on the v3/v5 CommonJS API.

## 4. Risks

- **`node-gyp` 11 -> 13** is a major bump of an install-time tool. It only runs
  through the optional `fsevents` shim (macOS), and the project ships prebuilt
  binaries for every native dependency (`sharp`, `@napi-rs/blake-hash`,
  `@swc/core`, Prisma engines). Its engine range `^22.22.2 || ^24.15.0 || >=26`
  is slightly higher than the declared `>=22.19.0`; on Node 22.19-22.21 that
  only produces an `EBADENGINE` warning for an optional package, never a
  failure. The repository `.nvmrc` (22.23.3) and the `node:22-alpine` builder
  satisfy it.
- **`tar` override removal**: with no override, a future dependency that pulls
  `tar@^7` would re-introduce a vulnerable copy silently. The mitigation is
  that the lockfile is immutable in CI (`yarn install --immutable`) and any new
  `tar@7` entry shows up in review.
- **`glob` 14.0.3 -> 14.0.9** stays inside the minor already in production, so
  the `glob('**/**', { cwd, absolute, follow, nodir, dot, ignore })` call in
  `@fastify/static@10` keeps the same behaviour; the only changes in that range
  are the `braceExpandMax` fix for `ignore` patterns and path-handling fixes.
- **`minimatch` 11.0.9 -> 11.0.12** stays inside every declared range
  (`^11.0.1`, `^11.0.8`); v11 already removed `makeRe`/the default export, which
  the v11 consumers do not use (see `plans/2026-11-16-minimatch-advisory.md`),
  and 11.0.10-11.0.12 only touch the shared matcher cache.
- **Leftover consumers**: `minimatch@3.1.5` and `minimatch@5.1.9` keep the
  vulnerable-range-free v3/v5 API. Forcing them onto v11 is not possible
  without patching `@eslint/config-array`, `@eslint/eslintrc`,
  `eslint-plugin-react` and `fs-jetpack`, and neither version is affected.

## 5. Verification

Executed per batch (Yarn 4.1.1, Node 24.21.0):

```bash
node .yarn/releases/yarn-4.1.1.cjs install --immutable   # EXIT=0 (all batches)
node .yarn/releases/yarn-4.1.1.cjs lint                  # EXIT=0, 2 packages
node .yarn/releases/yarn-4.1.1.cjs build                 # EXIT=0, 4/4 tasks
node .yarn/releases/yarn-4.1.1.cjs test                  # EXIT=0, 6 passing
grep -n '^"tar@\|^"glob@\|^"minimatch@' yarn.lock
```

Final lockfile state:

| Entry | Resolved version | Reached via |
|---|---|---|
| `tar@npm:^8.0.2` | 8.1.5 | `node-gyp@13.2.0` (single consumer) |
| `glob@npm:14.0.9` | 14.0.9 | `@fastify/static@10.1.6`, `rimraf@6.1.3` (override) |
| `minimatch@npm:^11.0.1, ^11.0.8, ^9.0.3 \|\| ^10.1.2 \|\| ^11.0.1` | 11.0.12 | toolchain + glob |
| `minimatch@npm:^3.1.2, ^3.1.5` | 3.1.5 | `@eslint/*`, `eslint-plugin-react` (out of range, v3 API) |
| `minimatch@npm:^5.1.0` | 5.1.9 | `fs-jetpack` (out of range, v5 API) |

After the push, `gh api repos/ivancarlosti/safestorage/dependabot/alerts`
should report alerts #249, #250-#259 and #260 as `fixed` on the next Dependabot
run.

## 6. Addendum - `cross-spawn` (alerts #261-#263)

The re-scan triggered by the push picked up three advisories published the same
minute (2026-12-09T14:09:34Z), unrelated to the three batches above but left
open on the default branch, one of them `critical`:

| Alert | Severity | Advisory | Vulnerable range | First patched |
|---|---|---|---|---|
| #261 | critical | command injection when spawning batch files | `>= 7.0.0, < 7.1.0`; `< 6.0.7` | 7.1.0 / 6.0.7 |
| #262 | high | argument injection via backslashes before a quote | `>= 7.0.4, < 7.1.0`; `= 6.0.6` | 7.1.0 / 6.0.7 |
| #263 | high | command injection when the command is not a plain name | `>= 7.0.0, < 7.1.1`; `< 6.0.8` | 7.1.1 / 6.0.8 |

The tree carried `cross-spawn@7.0.6` only (`cross-env@10.1.0`, `eslint@9.39.5`
and `foreground-child@3.3.1`, all declaring `^7.0.6`). Three resolutions from
earlier rounds (`cross-spawn@^6.0.0` -> 6.0.6, `cross-spawn@^7.0.1` and
`cross-spawn@^7.0.2` -> 7.0.6) no longer matched any descriptor, but they would
have re-pinned the vulnerable versions if a dependency ever requested those
ranges again, so they are deleted. A single `"cross-spawn": "^7.1.2"`
resolution replaces them and the lockfile resolves `cross-spawn@7.1.2`, the
latest 7.x (patched for all three advisories). `cross-spawn@8` is not used: it
is a new major outside every consumer's `^7.0.6` range.

Validated the same way as the other batches (`yarn install --immutable`,
`yarn lint`, `yarn build`, `yarn test`).

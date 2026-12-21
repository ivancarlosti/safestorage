# Temporary arm64 Prisma workaround (Node 26 + QEMU)

**Status:** implemented (temporary)
**Date:** 2026-12-21

## Context

The weekly `🐳 Build Artifacts` rebuild of `v8.2.5` failed on `linux/arm64`
while `linux/amd64` succeeded. The arm64 builder failed in Dockerfile step
`yarn workspace @safestorage/backend generate` with:

```text
Error: Unable to parse JSON
Details: Expected double-quoted property name in JSON at position 84293
[Context: getDmmf]
Prisma CLI Version : 7.10.1
```

The same failure happened in the Dec 17 manual build with a different JSON
position (`102368`), indicating corrupted/truncated output rather than an
invalid schema.

## Root cause

This is a known upstream issue: [prisma/prisma#29464](https://github.com/prisma/orm/issues/29464).
When an x86 runner emulates `linux/arm64` through QEMU, Node 26's optimizing
WASM compiler (TurboFan) can produce corrupted output for Prisma's WASM-based
`getDmmf` call. Node 22 and native arm64 builds are unaffected, and the amd64
image builds normally.

## Temporary change

`Dockerfile` invokes Prisma directly with V8's Liftoff-only baseline WASM
compiler for both client generations in the builder stage:

```sh
yarn workspace @safestorage/backend exec \
  node --liftoff-only ../../node_modules/prisma/build/index.js generate
```

`--liftoff-only` cannot be supplied through `NODE_OPTIONS` (`node:
--liftoff-only is not allowed in NODE_OPTIONS`), which is why the command
spells out the Prisma CLI entry point instead of calling `yarn generate`.

Both the base image (`node:26-alpine`) and the existing QEMU multi-arch
workflow are kept unchanged. The flag only affects WASM compilation during
build-time client generation and is safe on amd64/native arm64.

## Removal condition

This is a **temporary workaround**. Revert the two Dockerfile invocations back
to `yarn workspace @safestorage/backend generate` once one of these is true:

- Prisma/Node fixes the V8 WASM compilation issue under QEMU arm64 (follow
  prisma/prisma#29464), or
- the arm64 image is built on a native arm64 runner instead of QEMU.

## Verification

- `DATABASE_URL="mysql://placeholder:placeholder@localhost:3306/placeholder"
yarn workspace @safestorage/backend exec node --liftoff-only
../../node_modules/prisma/build/index.js generate` succeeds locally with
  Prisma 7.10.1.
- Confirmed the flag is rejected in `NODE_OPTIONS`, so it must stay on the
  direct `node` invocation.
- Upstream issue confirms `--liftoff-only` fixes arm64-QEMU builds on Node 26;
  the next scheduled/multi-arch workflow run validates the actual arm64 image.

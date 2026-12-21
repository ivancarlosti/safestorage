# SafeStorage - single, combined production image
#
# Builds the whole project from source and ships it as ONE container:
#   nginx (:80) -> static uploads + reverse proxy
#               -> Fastify backend   (127.0.0.1:8000)
#               -> Next.js frontend  (127.0.0.1:8001)
#
# The database is NOT part of this image: it connects to an external
# MariaDB/MySQL server through the DATABASE_URL environment variable. The
# Prisma driver adapter uses the pure-JS `mariadb` driver, so no native build
# toolchain is needed here.
#
# The .github/workflows/build.yml workflow builds exactly this file with
# `context: .` and stamps the release through the VERSION / COMMIT build args.

# ---------------------------------------------------------------------------
# Stage 1: build everything (backend dist, prisma client, Next.js standalone)
# ---------------------------------------------------------------------------
FROM node:26-alpine AS builder

ARG VERSION=dev
ARG COMMIT=unknown

# `git` is used by some install scripts, `libc6-compat` is required by the
# native tooling (sharp/swc), `openssl` by the Prisma engines. Every native
# dependency of this project (napi-rs blake-hash, sharp, @swc/core, the Prisma
# engines) ships a prebuilt linux-musl binary, so no compiler is required; add
# `python3 make g++` back if a future dependency has to be built from source.
# CI=true keeps `yarn install` fully non-interactive inside the build context
# (which has no .git directory) and disables telemetry/prompt interruptions.
ENV CI=true \
    NEXT_TELEMETRY_DISABLED=1

RUN apk add --no-cache git libc6-compat openssl

WORKDIR /app

# `prisma generate` needs `DATABASE_URL` to be *resolvable* (the config fails
# fast when it is missing), but it never opens a connection: it only uses the
# URL to pick the target provider. A syntactically valid placeholder therefore
# covers the codegen steps below; the real connection string is injected into
# the running container instead.
ENV DATABASE_URL="mysql://placeholder:placeholder@localhost:3306/placeholder"

# Yarn 4 is vendored in the repository (.yarn/releases) and pinned through
# package.json#packageManager, so no extra download step is required.
COPY . .

# Node 26 images no longer bundle Corepack. The repository vendors Yarn 4 in
# `.yarn/releases` (and pins it via `.yarnrc.yml`), so expose that release as
# the `yarn` command without any extra download.
RUN printf '#!/bin/sh\nexec node /app/.yarn/releases/yarn-4.1.1.cjs "$@"\n' > /usr/local/bin/yarn \
 && chmod +x /usr/local/bin/yarn

RUN yarn install --immutable

# Stamp the release before building: the backend reads the version from the
# root package.json at runtime (/api/version, admin panel, startup log) and the
# frontend bakes it in as NEXT_PUBLIC_VERSION during `next build`.
RUN node -e "const fs=require('fs');const p='package.json';const j=JSON.parse(fs.readFileSync(p,'utf8'));j.version=process.argv[1];fs.writeFileSync(p,JSON.stringify(j,null,'\t')+'\n');" "${VERSION}" \
 && node -e "const fs=require('fs');fs.writeFileSync('/app/.version',process.argv[1]+'\n');" "${VERSION}" \
 && node -e "const fs=require('fs');fs.writeFileSync('/app/.commit',process.argv[1]+'\n');" "${COMMIT}"

# The vendored uploader packages are yarn workspaces too, so their `lib/` output
# has to exist before the backend `tsc` and the Next.js build consume them.
RUN yarn workspace @safestorage/uploader-module build \
 && yarn workspace @safestorage/uploader-client build

# The backend is a yarn workspace: the generated Prisma client must exist before
# `tsc` runs because the source imports the client and its types.
#
# TEMPORARY WORKAROUND (prisma/prisma#29464): when building linux/arm64 under
# QEMU on an x86 runner, Node 26's optimizing WASM compiler corrupts the JSON
# returned by Prisma's `getDmmf` step ("Unable to parse JSON"). Forcing the
# Liftoff-only baseline compiler avoids it. The flag is not allowed in
# NODE_OPTIONS, so it has to be passed to `node` directly. Revert both Prisma
# invocations to `yarn workspace @safestorage/backend generate` once the
# Prisma / Node WASM compiler issue is fixed (or builds run on native arm64).
RUN yarn workspace @safestorage/backend exec \
      node --liftoff-only ../../node_modules/prisma/build/index.js generate \
 && yarn workspace @safestorage/backend build

# Next.js standalone output (server.js + the traced node_modules subtree).
RUN yarn workspace @safestorage/next build

# Drop every dependency the frontend brought in: the standalone bundle already
# carries its own node_modules, while the backend keeps everything it needs at
# runtime (including the Prisma CLI that applies the migrations on start).
RUN yarn workspaces focus @safestorage/backend \
 && yarn workspace @safestorage/backend exec \
      node --liftoff-only ../../node_modules/prisma/build/index.js generate \
 && mkdir -p /app/packages/backend/node_modules

# ---------------------------------------------------------------------------
# Stage 2: runtime
# ---------------------------------------------------------------------------
FROM node:26-alpine AS runner

ARG VERSION=dev
ARG COMMIT=unknown

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    HOSTNAME=0.0.0.0 \
    PORT=8000 \
    BASE_API_URL=http://127.0.0.1:8000 \
    NEXT_TELEMETRY_DISABLED=1 \
    SAFESTORAGE_VERSION=${VERSION} \
    SAFESTORAGE_COMMIT=${COMMIT}

# nginx       - reverse proxy and static upload server (replaces Caddy)
# supervisor  - process manager for the three services in this container
# ffmpeg      - thumbnail generation for video uploads (checked by the backend)
# tzdata      - /usr/share/zoneinfo, used by the libc based tools in the image
#               (nginx, supervisor, `date`) when TZ is set in the environment.
#               Node ships its own ICU data, so the instance timezone from
#               Admin → Settings works without it.
RUN apk add --no-cache nginx supervisor ffmpeg openssl libc6-compat tzdata

WORKDIR /app

# ---- backend -------------------------------------------------------------
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/backend/package.json ./packages/backend/package.json
COPY --from=builder /app/packages/backend/node_modules ./packages/backend/node_modules
COPY --from=builder /app/packages/backend/dist ./packages/backend/dist
COPY --from=builder /app/packages/backend/src/prisma ./packages/backend/src/prisma
# Prisma 7 reads both the schema location and the migration connection URL from
# the config file, so it has to ship with the runtime image.
COPY --from=builder /app/packages/backend/prisma.config.ts ./packages/backend/prisma.config.ts

# The vendored uploader module is a yarn workspace, so the backend resolves it
# through a symlink from `node_modules`; the runtime image needs the real folder
# (with its built `lib/`) or the import breaks when the backend boots.
COPY --from=builder /app/packages/uploader-module ./packages/uploader-module

# ---- frontend (Next.js standalone) ---------------------------------------
# The standalone tree is self contained (server.js + node_modules + .next), so
# it is kept out of the backend's way in its own folder.
COPY --from=builder /app/packages/next/.next/standalone ./frontend
COPY --from=builder /app/packages/next/.next/static ./frontend/packages/next/.next/static
COPY --from=builder /app/packages/next/public ./frontend/packages/next/public

# ---- container plumbing --------------------------------------------------
COPY container/nginx.conf /etc/nginx/nginx.conf
COPY container/supervisord.conf /etc/supervisor/safestorage.conf
COPY container/entrypoint.sh /usr/local/bin/entrypoint.sh
# Wrapper that waits for the backend and the frontend before nginx binds :80,
# so booting does not log "connect() failed" upstream errors.
COPY container/start-nginx.sh /usr/local/bin/start-nginx.sh
COPY --from=builder /app/.version /app/.commit ./version/

RUN chmod +x /usr/local/bin/entrypoint.sh /usr/local/bin/start-nginx.sh \
 && rm -f /etc/nginx/http.d/default.conf \
 && mkdir -p \
	/app/uploads/live \
	/app/uploads/tmp \
	/app/uploads/zips \
	/app/uploads/thumbs/preview \
	/app/logs \
 && nginx -t

EXPOSE 80

# One probe covers all three processes: /api/health is answered by Fastify
# through nginx, / is rendered by Next.js through nginx.
HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 \
	CMD wget -qO- http://127.0.0.1/api/health > /dev/null \
	 && wget -qO- http://127.0.0.1/ > /dev/null || exit 1

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["supervisord", "-c", "/etc/supervisor/safestorage.conf"]

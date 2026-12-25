# 2026-12-23 - Chibisafe v7 analysis and SafeStorage roadmap

## Why

SafeStorage started as a fork of Chibisafe v6. Chibisafe has since shipped v7
(v7.0.0 on 2026-12-06, v7.0.5 on 2026-12-18), which is a ground-up rewrite rather
than a normal minor release. We are at v8.2.7 with a different stack (MariaDB,
single container, Keycloak, SMTP invites, YOURLS), so the goal is **not** to copy
the rewrite but to cherry-pick the security, upload, library and integration
improvements that fit our architecture.

Sources:

- https://github.com/chibisafe/chibisafe (README, v7.0.0/v7.0.5 release notes)
- https://chibisafe.app/docs/installation/upgrade-from-v6
- https://chibisafe.app/docs/contributing/architecture
- https://chibisafe.app/docs/library/folders-and-tags, /sharing, /account, /integrations/mcp
- Repository schema/routes: `apps/api/src/db/schema/*`, `apps/api/src/routes/v1/*`

## What actually changed in Chibisafe v7

### 1. Stack and architecture

| Area            | Chibisafe v6                   | Chibisafe v7                                                                    |
| --------------- | ------------------------------ | ------------------------------------------------------------------------------- |
| Monorepo        | backend/frontend packages      | pnpm workspace: `apps/api` + `apps/frontend`                                     |
| Database        | SQLite + Prisma                | SQLite (`database/local.db`) + Drizzle ORM + versioned SQL migrations           |
| Backend         | Fastify 5, Zod                  | Fastify 5, `fastify-zod-openapi`, Zod, Vitest (~300 tests), SSE                 |
| Frontend        | Next.js                        | TanStack Start/Router + React 19 + Vite/Nitro + React Aria + Tailwind 4         |
| API contract    | hand-written clients           | published `openapi.json`, generated TypeScript client (`openapi/typescript`)     |
| Auth sessions   | JWT-ish                        | opaque hashed session tokens in `sessions` (7d, rotation at 3.5d)                |
| Docker          | separate frontend/backend      | one application image, `PUBLIC_ORIGIN`/`JWT_SECRET`, custom UID/GID              |
| Migration       | automatic Prisma migrations    | Drizzle migrations + read-only v6 SQLite/uploads exporter with JSON report      |

Takeaway: the rewrite bought them a typed, testable API and a unified frontend
build, but SafeStorage does **not** need to replace Next.js, Prisma or MariaDB to
get the user-facing wins. Migrating DB engines/frameworks now would burn a lot of
time for little functional gain.

### 2. Security, accounts and access control

- **Hashed, revocable sessions** (`sessions` table): random 32-byte token, SHA-256
  stored, IP/UA recorded, expiry, token rotation after half-life, list/revoke
  sessions, revoke all on password/2FA changes, separate admin cookie,
  admin impersonation with parent-session tracking.
- **2FA (TOTP)** with QR setup, anti-replay step tracking, encrypted secret keyed
  from the signing secret, one-time recovery code hashes; login returns
  `TWO_FACTOR_REQUIRED` and accepts `code`.
- **Passkeys** (WebAuthn) via `@simplewebauthn/server` + browser package, bound to
  the public hostname, re-auth required for changes.
- **Scoped, hashed, multi-key API keys** (`api_keys` table): named keys,
  `files_` prefix, only hash stored, start/prefix for display, enable/disable,
  expiry, per-key permission scopes, multiple concurrent keys.
- **Roles are permission sets** (`role_permissions`, `canUploadFiles`,
  `canCreateFolderLinks`, etc.) instead of hardcoded `user`/`admin` checks.
- **Audit log** (`audit_logs` table): actor, auth method, API key, target,
  redacted metadata, IP/UA for admin/security actions.
- **Hardening**: trusted-origin CORS (reject cookie-authenticated cross-origin
  requests), auth throttling, password policy 12–72 bytes, IP bans, upload
  reservation/quotas per role, private media serving with content warnings.
- Fixed CVE-2026-147820 (missing authorization in bulk file delete) in 7.0.0.

### 3. Uploads, storage and media

- **Rebuilt upload manager**: clipboard paste, drag-to-select files, queue with
  progress + thumbnail status, pause/resume, SSE status updates.
- **Server-side upload sessions**: resumable authenticated and anonymous/guest
  uploads, `X-Upload-Session-Token`, chunk dedupe/verification, 24h TTL, cleanup,
  final result returned by status endpoint; guest sessions without cookies/API key.
- **Direct-to-S3 upload sessions**: presigned multipart parts, server-recorded
  upload IDs/parts, verification before publish, abort/cleanup of incomplete
  uploads, downloads served from a private bucket through the API, optional S3
  storage for WebP thumbnails and WebM previews.
- **Upload from URL** (`uploadFromUrl.ts`), task limiter/backpressure, processing
  status (`pending/completed/failed/skipped`), cleanup queue (`media_cleanup` +
  DB triggers), background thumbnail regeneration (admin bulk + single file).
- **Metadata**: EXIF + GPS tables, original/thumbnail dimensions, source fields
  (`source`, `source_creator`, `source_creator_url`, `source_title`, `source_notes`,
  `source_published_date`), source-domain detection, hash index for duplicates.
- **Preview**: PDF, DOCX (`docx-preview`), text/code (`shiki`), audio, video with
  range handling, GIF in masonry, QR share in preview.

### 4. Library, folders, tags and sharing

- **Folders** replace/augment albums: files can live in multiple folders; folder
  collaborators (`users_to_folders`); public folder shares with expiry,
  `allow_zip_download`, revocation, metadata endpoint; NSFW reveal gate; social
  preview cards (Satori/Sharp) and crawler rules; purge preserves files in other
  folders / owned by others.
- **Tag hierarchy** (`tags_to_tags`) with parent/child filters including
  descendants; tag filters across folders.
- **Unified search/filters** (`POST /api/v1/search`): `withoutFolders`, type,
  date, tag, folder, source/creator, quarantine scope; command palette for
  search/navigation; configurable masonry columns; URL-driven gallery state.
- **Statistics**: personal storage/activity/duplicates and instance-wide admin
  stats; duplicate detection via file hash.
- **Migration exporter**: read-only export of v6 `database.sqlite` + local
  uploads into v7 `local.db` with backup `legacy-v6.sqlite`,
  `migration-report.json` (renamed files/users, missing media, thumbnail
  regeneration list). Refuses S3/watched-folder v6 instances.

### 5. Integrations and operations

- **MCP server** at `/api/mcp` (Streamable HTTP) with OAuth authorization code +
  S256 PKCE, dynamic client registration, consent screen showing scopes
  (`files:read/write/upload`, `folders:*`, `tags:*`, `users:*`, `roles:*`,
  `invites:*`, `moderation:*`, `audit:read`), connected apps list, tool
  catalogue discovery.
- Published OpenAPI schema per release, `/api/docs` reference, CI with ~300 API
  tests, multi-arch native builds, Docker UID/GID support.

## Where SafeStorage stands today

Already present and worth keeping:

- Single-container nginx + Fastify + Next.js 16, MariaDB/MySQL, bundled Compose,
  auto migrations, `SKIP_MIGRATIONS`, health checks.
- Keycloak OIDC with PKCE/JWKS/logout, reCAPTCHA, email/password accounts with
  env-declared recovery accounts, quotas, public/anonymous upload limits.
- Albums with collaborators, email invites + SMTP notifications, public links
  with `expiresAt`, `enableDownload`, `allowUploads`, `hideFiles`, view modes,
  views counter, album purge, ZIP export.
- Direct-to-S3 single-PUT/multipart uploads (≤100 MiB single, >100 MiB
  multipart, 2 parallel parts), local thumbnails/video previews, quarantine,
  IP bans, watch folder, statistics, diagnostics, update check, YOURLS shortener,
  branding/legal pages, Scalar OpenAPI at `/docs`.
- `sourceUrl` already captured on upload; `files.hash` already stored.
- Existing frontend deps already include `cmdk`, `react-aria-components`,
  `@zoom-image/react`, `shiki`, `sharp`, `sonner`.

Not present / weaker than v7:

| Area                 | SafeStorage now                                                    | Gap                                                              |
| -------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------- |
| Sessions             | 30d stateless JWT, no logout-everywhere/device list                | No revocation, no rotation, no session inventory; `iat` is ms (non-standard) |
| CORS/CSRF            | `cors({ origin: true, credentials: true })`                       | Any origin is reflected with cookies; no Origin check on mutations |
| API keys             | One plaintext key per user in `users.apiKey`, no expiry/scopes     | Stored in clear, no rotation history, all-or-nothing              |
| 2FA / passkeys       | none                                                               | Account takeover protection missing                              |
| Roles                | `user`/`admin`/`owner` role names                                  | No granular permissions; no impersonation                         |
| Audit                | JSON log lines only                                                | No queryable audit trail/UI for who changed what                 |
| Upload sessions      | Client retries chunks in memory; no server-side session/status     | Reload/reconnect loses progress; no guest token/status/TTL        |
| S3                   | Public bucket assumed; HeadObject/ETag in `/upload/process`        | No server-recorded multipart session, no abort/cleanup, no private-bucket serving, thumbnails always local |
| Tags                 | Flat tags per user                                                 | No hierarchy/descendant filtering                                 |
| File metadata        | `sourceUrl` only                                                   | No creator/title/notes/published date, dimensions, processing status, EXIF |
| Search/filter        | Per-page `search` query on files/albums/tags/admin                 | No global search, no "files without albums", no filter combinations |
| Sharing UX           | Expiry/zip mostly there; OG route exists for files                 | No public metadata endpoint, NSFW gate/social card logic, QR, expiry policy tests |
| UX                   | Dropzone, drawer, paste? check uploader; `cmdk` installed but unused? | Clipboard paste, pause/resume, drag-select, command palette, masonry columns |
| Duplicates/stats     | Hash stored; admin stats page exists                               | No duplicate reporting/dedupe workflow, no user storage/activity stats |
| Tests                | 2 backend test files                                               | Almost no authz/upload/link regression coverage                  |
| API client           | Hand-written frontend calls                                        | No generated client from OpenAPI / schema artifact in releases    |
| MCP/OAuth            | none                                                               | No machine integration beyond API keys/ShareX                    |

Bug spotted while reviewing:

- `packages/backend/src/routes/admin/files/BulkDeleteFiles.ts` checks
  `if (!files.length)` after querying `dbFiles`; should be `if (!dbFiles.length)`.

## Recommended roadmap

### P0 — security and auth foundation (do first)

1. **Session table + opaque tokens**
   - Prisma model `sessions` (`id`, `uuid`, `userId`, `tokenHash` unique, `expiresAt`,
     `ip`, `userAgent`, `impersonatedBy?`, `parentSessionId?`, `lastRotatedAt`,
     `createdAt`) with indexes.
   - Replace JWT issuance with random token (`crypto.randomBytes(32).toString('hex')`),
     store SHA-256, set `token` cookie (`httpOnly`, `sameSite: 'lax'`,
     `secure` when public origin is HTTPS). Keep bearer header during transition.
   - Auth middleware hashes token, loads session + user, rejects expired/disabled,
     rotates when past half-life, updates `lastRotatedAt`.
   - Add `GET/DELETE /api/auth/sessions` (list/revoke), revoke all on password
     change, optional "logout other devices". Delete expired sessions on a cron.
   - Keep Keycloak callback path on the same `createSession` helper.
2. **CORS / CSRF / cookie hardening**
   - Replace `origin: true` with an allowlist derived from `PUBLIC_ORIGIN` /
     `instanceUrl` / configured origins; reject session-cookie requests with
     untrusted `Origin` on state-changing methods.
   - Add `sameSite: 'lax'`, `secure`, explicit cookie path/maxAge; add tests for
     cross-origin POST with cookie.
3. **Scoped, hashed, multi-key API keys**
   - New `apiKeys` table (`userId`, `uuid`, `name`, `keyHash`, `prefix`, `start`,
     `enabled`, `expiresAt`, `permissions`/scopes JSON, `lastUsedAt`, `createdAt`).
   - Hash with SHA-256, show plaintext only once, generate `ss_` prefix; migrate
     existing `users.apiKey` rows by hashing them (optionally keep old column
     read-only until users rotate).
   - `/api/auth/apikeys` CRUD; extend middleware to attach key + scopes. Start with
     default "all user scopes" so existing scripts keep working, then enforce
     scopes per route (read/write/upload/admin).
4. **2FA (TOTP) + recovery codes, template for passkeys**
   - `twoFactor` table (`encryptedSecret`, `recoveryHashes`, `lastUsedStep`,
     `setupExpiresAt`), encrypt secret with key derived from `SETTINGS.secret`
     (AES-256-GCM), endpoints setup/confirm/disable/status; login flow returns
     `TWO_FACTOR_REQUIRED` and accepts `code`; sign out other sessions on enable.
   - Passkeys can be a follow-up using `@simplewebauthn/server` if we want full
     parity; TOTP gives most of the risk reduction with no browser dependency.
5. **Audit log**
   - `auditLogs` table (actor user, auth method, apiKeyId, action, targetType,
     targetUuid, redacted metadata JSON, request IP/UA, createdAt) + helper
     `recordAuditLog(req, action, target, metadata)`.
   - Instrument logins, 2FA/passkey changes, API key changes, settings saves,
     quarantine/allow, delete/purge, invites, role changes, sessions revokes.
     Admin UI page with filters/pagination.
6. **Password policy**: raise to 12 chars / max 72 UTF-8 bytes on change/register,
   keep bcrypt; warn existing users rather than forcing reset. Auth throttling
   per IP/account beyond Fastify rate limit.

### P1 — upload/storage parity and data model

7. **Server-side resumable upload sessions**
   - Tables `uploadSessions` (`uuid`, `uuidTokenHash` for guests, `userId?`,
     `name`, `size`, `type`, `chunkSize`, `totalChunks`, `status`,
     `albumId?`, `result`, `expiresAt`, timestamps) and `uploadChunks`
     (`sessionId`, `index`, `size`, `hash`, unique(session,index)).
   - `POST /api/upload/sessions` (auth optional, guest token when anonymous),
     `GET /api/upload/sessions/:uuid` (missing chunks/status/result),
     `PUT /chunk/:index` (idempotent, size+hash verify), `POST /complete`
     (assemble/reuse existing local chunk flow), `DELETE` cancel. TTL cron cleans
     tmp files and expired rows; return `X-Upload-Session-Token` for guests.
   - Update `uploader-client` to persist session UUID/token in IndexedDB/
     localStorage (or memory during page lifetime), query missing chunks on
     resume, and expose pause/resume/progress hooks; keep existing `/upload`
     endpoints for backward compatibility.
8. **Harden and extend S3**
   - Create upload session row before presigning; store `s3UploadId`, part
     records/ETags verified via ListParts/CompleteMultipartUpload ourselves;
     verify object size + hash at finalize; call `AbortMultipartUpload` on
     cancel/expiry; cleanup on failed validation.
   - Support **private bucket** mode: serve downloads via authenticated/presigned
     route instead of requiring public bucket policy; keep current public-bucket
     mode as default for existing deployments.
   - Optional `S3_STORE_THUMBNAILS` / settings flag for WebP/WebM in bucket,
     with cleanup on replace/delete/quarantine; S3 download path for thumbnail
     regeneration.
   - Avoid trusting client `ContentLength`/ETag alone; enforce quota on finalize.
9. **Metadata and organization**
   - Extend `files` (or add `fileMetadata`): `sourceCreator`,
     `sourceCreatorUrl`, `sourceTitle`, `sourceNotes`, `sourcePublishedDate`,
     `width`, `height`, `processingStatus`, `updatedAt`; backfill nulls.
   - Add tag hierarchy (`tagRelations`/`tagsToTags` join table or `parentId` if
     single-parent is acceptable), prevent cycles, include descendants in
     `GetTags`/`GetTag` filters, expose parent selection in tag dialog.
   - Add `withoutAlbums=true` to `GET /api/files`; add unified
     `POST /api/search` (or extend files query) with text, type, date, album,
     tag, source/creator, quarantine filters and pagination.
   - Duplicates: index `files.hash` (already indexed? verify), add duplicate
     count/list/merge-or-delete API + admin UI; storage per user computed from
     files.size. Keep `saveDuplicatesToAlbum` behavior.
10. **Tests**: Fastify `app.inject` integration tests for bulk delete authz
    (regression for CVE-class bug), album collaborator matrix, upload session
    resume/idempotency/TTL, private S3 finalize/abort, link expiry/zip/views,
    session revocation, API key scope enforcement. Use a disposable MariaDB
    schema or repository mocks; run in CI.

### P2 — UX, sharing and integrations

11. **Upload/library UX**
    - Clipboard paste in dropzone, drag-select in masonry/list, upload manager
      drawer with per-file status/thumbnail state/pause/resume (reuse
      `UploadProgress`, `Drawer`, `sonner`).
    - Command palette with existing `cmdk`: debounced global search, go to
      file/album/tag/admin pages, quick actions.
    - Masonry columns setting, GIF preview, file previews (PDF/text already;
      add DOCX via `docx-preview` if bundle impact is acceptable), QR share in
      file dialog/preview (`qrcode`/`qrcode.react`), NSFW reveal gate on public
      albums, social/OG cards for public albums (reuse `/og` route + Sharp) and
      noindex/AI-crawler headers on direct media.
    - Expose public album metadata endpoint
      `GET /api/album/:identifier/meta` for share pages/social cards; make
      link ZIP permission separate from `enableDownload` if desired.
12. **API contract + DX**
    - Add `export:openapi` script and attach `openapi.json` to releases; generate
      typed client for Next.js (or at least a CI drift check) from Fastify Zod
      schemas. Keep Scalar `/docs`.
    - Consider vitest migration or keep node:test but add coverage script.
13. **Optional differentiators**
    - **Chibisafe v6 → SafeStorage importer**: CLI container command reading a
      read-only copy of v6 `database.sqlite` + local uploads, mapping users/albums/
      links/tags/invites/quarantine/sourceUrl into MySQL, reporting renamed files/
      missing media. This lowers switching cost for v6 users who don't want v7's
      rewrite; refuse S3/watched-folder sources with clear guidance.
    - **MCP server** (`/api/mcp` + OAuth PKCE/scopes) once scoped API keys and
      sessions exist; start read-only (`files:read`, `folders:read`) then writes.
    - Docker custom UID/GID (`USER_UID`/`USER_GID`) and healthcheck polish.

## Explicitly do NOT copy

- Do not migrate to Drizzle/SQLite or TanStack Start just for parity: our
  MariaDB + Prisma + Next.js stack is deployed and supports multi-instance DB,
  Keycloak and existing docs/UI.
- Do not rename albums to folders without a compatibility layer; add the
  behaviors (multi-membership, filters, share links) on top of albums first.
- Do not replace Keycloak or drop SMTP/YOURLS/legal/branding features — v7 does
  not have them and they are SafeStorage advantages.
- Do not make buckets public-only for S3; add private mode alongside current
  behavior to avoid breaking existing deployments.

## Suggested sequence

1. Sessions + CORS/CSRF + hashed scoped API keys + audit log + TOTP (P0).
2. Upload sessions + S3 hardening/private mode + tests (P1.7–8).
3. Metadata/tags/search/duplicates + frontend UX pass (P1.9, P2.11).
4. OpenAPI artifact/client, then optional v6 importer and MCP (P2.12–13).

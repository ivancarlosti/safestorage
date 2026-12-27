# API reference

SafeStorage exposes a JSON REST API under the `/api` prefix. Every instance also serves an **interactive, generated reference** (Scalar + OpenAPI) at:

```
https://<your-domain>/docs
```

which is always in sync with the running backend. This page is the static, human-readable companion to it.

-   **Base URL:** `https://<your-domain>/api`
-   **Content type:** JSON (`application/json`), except the streaming upload/download endpoints.
-   **Collection:** an Insomnia collection lives at [`packages/backend/insomnia.json`](../packages/backend/insomnia.json). It uses the Insomnia v4 export format, so it can also be imported into Thunder Client, Postman and other clients that read that format.

## Authentication

Every route declares which middlewares it runs. The three relevant ones are:

| Requirement | What it means                                                                                   |
| ----------- | ----------------------------------------------------------------------------------------------- |
| **Public**  | No credentials needed.                                                                          |
| **API key** | Supply your key in the `X-API-KEY` request header.                                              |
| **Auth**    | Supply an opaque session token — via the `token` cookie or an `Authorization: Bearer <token>` header. |
| **Admin**   | Authenticated user must hold the `admin` role.                                                  |
| **Owner**   | Authenticated user must hold the `owner` role (a sub-set of admin routes, e.g. promote/demote). |

### Session (browser / API)

`POST /api/auth/login` verifies the self-hosted ALTCHA payload (`altcha` field), the email and password, and — when enabled — an authenticator or recovery code (`code` field after a `twoFactorRequired` response with a short-lived `twoFactorToken`). It sets an opaque session token in an `httpOnly`, `SameSite=Lax` cookie named `token` (`Secure` on HTTPS deployments) and returns it in the body too.

Sessions are stored **hashed** in the database, last **7 days**, rotate automatically after half their lifetime, and can be listed and revoked with `/api/auth/sessions`; changing the password revokes the other sessions. The credentials are the user's **email** and password; the older `username` body field is still accepted as an alias. When the instance runs with `AUTH_METHOD=keycloak` this endpoint is disabled: it answers `403` and the browser uses the single sign-on routes below instead. Keycloak/OIDC sign-in bypasses local TOTP two-factor authentication because the identity provider authenticates the user.

For programmatic use, send it either way:

```bash
# Cookie
curl -b "token=$TOKEN" https://example.com/api/user/me

# Authorization header
curl -H "Authorization: Bearer $TOKEN" https://example.com/api/user/me
```

### API key (scripts / integrations)

Each user can create multiple named, **scoped**, expiring API keys at **Credentials → API keys** (`GET/POST /api/auth/apikeys`, `POST /api/auth/apikeys/:uuid/edit`, `DELETE /api/auth/apikeys/:uuid`). Only the SHA-256 hash is stored; the plaintext `ss_…` key is shown once when created. Existing legacy keys are migrated hashed and keep working. Send a key as:

```bash
curl -H "X-API-KEY: $API_KEY" https://example.com/api/user/me
```

Scopes are enforced per route (`files:read`, `files:write`, `files:upload`, `albums:read/write`, `tags:read/write`, `admin:read/write`, or `*`). `POST /api/auth/apikey/change` is kept as a deprecated single-key regeneration endpoint.

## Rate limiting

A **global** limit applies to the whole API, configurable in the admin panel:

-   default: **100 requests per 1000 ms** per client (`rateLimitMax` / `rateLimitWindow`).
-   `POST /api/auth/login` and `POST /api/auth/register` override this with a stricter **10 requests per minute**.

In addition, every request passes through an IP-ban check first, so banned addresses are rejected before any handler runs.

## Errors

Errors use the standard HTTP status codes with a JSON body:

```jsonc
{ "message": "Wrong Username or Password", "statusCode": 401 }
```

`401` = missing/invalid credentials, `403` = authenticated but forbidden (e.g. disabled account, non-admin, untrusted Origin with a session cookie), `404` = not found, `429` = rate limited or too many failed login/2FA attempts. `POST /auth/login` additionally answers `400` when the ALTCHA payload is missing, invalid or already used.

The **Keycloak callback is the exception**: it is reached by the browser, so it never returns JSON. Every failure redirects to `/login?error=<code>`, where the code is one of `access_denied`, `email_not_verified`, `invalid_request`, `invalid_state`, `invalid_token`, `not_allowed`, `server_error` or `user_disabled` (or whatever the provider itself appended, which the page shows as a generic message).

---

## Endpoints

Paths below are relative to `/api`.

### Server

| Method | Path             | Access | Description                                                         |
| ------ | ---------------- | ------ | ------------------------------------------------------------------- |
| GET    | `/health`        | Public | Application health status (used by the container healthcheck).      |
| GET    | `/version`       | Public | Backend version.                                                    |
| GET    | `/settings`      | Public | Public instance settings (branding, feature flags, …).              |
| GET    | `/settings/:key` | Public | A single setting. Authenticated users also see non-public settings. |
| GET    | `/captcha/challenge` | Public | Returns a fresh self-hosted ALTCHA proof-of-work challenge. |

`/settings` is also where a client discovers the authentication setup: `authMethod` is `account` or `keycloak`, and `altchaEnabled` tells the login/registration forms whether to render the self-hosted ALTCHA widget.

### Auth

| Method | Path                       | Access          | Description                                          |
| ------ | -------------------------- | --------------- | ---------------------------------------------------- |
| POST   | `/auth/register`           | Public (10/min) | Register a new account (may require an invite code). Only with `AUTH_METHOD=account`: with `keycloak` it answers `403` before the invite is even looked at. |
| POST   | `/auth/login`              | Public (10/min) | Log in with email + password (+ ALTCHA and optional 2FA code); creates a server-side session and sets the `token` cookie. Only with `AUTH_METHOD=account`. |
| GET    | `/auth/keycloak/login`     | Public          | Start the single sign-on flow: redirects the browser to the configured provider. |
| GET    | `/auth/keycloak/callback`  | Public          | The provider's redirect target: verifies the response, provisions the account if needed, sets the `token` cookie and redirects to the dashboard. Failures redirect to `/login?error=<code>`. |
| GET    | `/auth/keycloak/logout`    | Public          | Clears the `token` cookie and redirects to the provider's end-session endpoint, which sends the browser back to `/login`. Without `AUTH_METHOD=keycloak` it only clears the cookie and redirects to `/login`. |
| POST   | `/auth/password/change`    | Auth            | Change the authenticated user's password. Only with `AUTH_METHOD=account`; with `keycloak` it answers `403`, as the password belongs to the provider. |
| POST   | `/auth/logout`             | Public          | Revokes the current session and clears the cookie. |
| GET    | `/auth/sessions`           | Auth (session)  | List active sessions with IP, user agent and current marker. |
| DELETE | `/auth/sessions/:id`       | Auth (session)  | Revoke one of your sessions. |
| POST   | `/auth/sessions/revoke-others` | Auth (session) | Revoke every other session of your account. |
| GET    | `/auth/apikeys`            | Auth (session)  | List your scoped API keys (hashes only). |
| POST   | `/auth/apikeys`            | Auth (session)  | Create a scoped API key (plaintext returned once). |
| POST   | `/auth/apikeys/:uuid/edit` | Auth (session)  | Rename, enable/disable, change scopes/expiry of an API key. |
| DELETE | `/auth/apikeys/:uuid`      | Auth (session)  | Delete an API key. |
| GET    | `/auth/two-factor`         | Auth (session)  | Whether local TOTP 2FA is enabled. |
| POST   | `/auth/two-factor/setup`   | Auth (session)  | Start TOTP setup and return QR/otpauth data. |
| POST   | `/auth/two-factor/confirm` | Auth (session)  | Confirm setup and return one-time recovery codes. |
| POST   | `/auth/two-factor/disable` | Auth (session)  | Disable local 2FA after verifying a code. |
| POST   | `/auth/apikey/change`      | Auth (session)  | Deprecated: regenerate a single default API key. |

### User

| Method | Path       | Access | Description                                                    |
| ------ | ---------- | ------ | -------------------------------------------------------------- |
| GET    | `/user/me` | Auth   | The authenticated user: roles, files, albums, stats and quota. |

### Albums

| Method | Path                               | Access | Description                            |
| ------ | ---------------------------------- | ------ | -------------------------------------- |
| GET    | `/albums`                          | Auth   | List the user's albums.                |
| POST   | `/album/create`                    | Auth   | Create an album.                       |
| GET    | `/album/:uuid`                     | Auth   | Get an album.                          |
| POST   | `/album/:uuid/edit`                | Auth   | Edit an album (name, description, …).  |
| DELETE | `/album/:uuid`                     | Auth   | Delete an album, keeping its files.    |
| DELETE | `/album/:uuid/purge`               | Auth   | Delete an album **and** its files.     |
| POST   | `/files/album/add`                 | Auth   | Add several files to an album.         |
| POST   | `/files/album/remove`              | Auth   | Remove several files from an album.    |
| POST   | `/files/albums`                    | Auth   | Which albums a set of files belong to. |
| POST   | `/album/:uuid/link`                | Auth   | Create a public link for an album.     |
| GET    | `/album/:uuid/links`               | Auth   | List an album's links.                 |
| POST   | `/album/:uuid/link/:linkUuid/edit` | Auth   | Edit an album link.                    |
| DELETE | `/album/:uuid/link/:linkUuid`      | Auth   | Delete an album link.                  |
| GET    | `/album/:identifier/view`          | Public | Get a public album by its identifier.  |
| GET    | `/album/:identifier/view/count`    | Public | Increment a public album's views.      |
| POST   | `/album/:uuid/share`               | Auth   | Share an album with an email (album owner).    |
| GET    | `/album/:uuid/members`             | Auth   | List members and pending invites (album owner).|
| DELETE | `/album/:uuid/member/:userUuid`    | Auth   | Remove a member (album owner).                 |
| DELETE | `/album/:uuid/invite/:code`        | Auth   | Revoke a pending invite (album owner).         |

#### Album sharing

Albums belong to the user that created them and can be shared with other people by email:

- `POST /album/:uuid/share` takes `{ "email": "person@example.com" }` and only the album owner can call it.
  - If an account already exists for that email it is added to the album as a member (`type: "member"`).
  - With `AUTH_METHOD=account`, an unknown email gets an invite (`type: "invite"`, plus `code` and the relative `inviteUrl`, `/invite/<code>`). Redeeming it creates the account, joins the album and marks the invite as used. Such invites are bound to that email address.
  - With `AUTH_METHOD=keycloak` the account is provisioned on the spot: the email is the identity, so the next single sign-on login picks the row up. The email has to pass `KEYCLOAK_RESTRICT`, otherwise the call answers `400`.
  - The response always carries `emailSent`. Emails are only sent when the SMTP settings are configured; the invite link is returned either way so it can be copied by hand.
- Members can read the album, upload files into it and add or remove **their own** files. Only the album owner can rename, delete or purge the album and manage its public links. Purging an album deletes only the files the owner uploaded.
- Deleting the album ends every membership; removing a member leaves the files they uploaded in the album.

### Files

| Method | Path                               | Access        | Description                                                   |
| ------ | ---------------------------------- | ------------- | ------------------------------------------------------------- |
| GET    | `/files`                           | Auth          | List the user's files (paginated; supports `search`, `withoutAlbums`, `type`, `tagUuid`, `albumUuid`, `source`, `creator`). |
| GET    | `/file/:uuid`                      | Auth          | Get a single file.                                            |
| DELETE | `/file/:uuid`                      | Auth          | Delete a file.                                                |
| POST   | `/files/delete`                    | Auth          | Bulk-delete files.                                            |
| GET    | `/file/:uuid/download`             | Public        | Download a file with its original file name.                  |
| GET    | `/file/:uuid/highlight`            | Public / Auth | Highlight data used by embeds (the owner sees extra fields).  |
| POST   | `/file/:uuid/thumbnail/regenerate` | Auth          | Regenerate one file's thumbnail.                              |
| POST   | `/files/thumbnail/regenerate`      | Auth          | Regenerate thumbnails in bulk.                                |
| POST   | `/file/:uuid/album/:albumUuid`     | Auth          | Add a file to an album.                                       |
| DELETE | `/file/:uuid/album/:albumUuid`     | Auth          | Remove a file from an album.                                  |
| POST   | `/file/:uuid/tag/:tagUuid`         | Auth          | Add a tag to a file.                                          |
| DELETE | `/file/:uuid/tag/:tagUuid`         | Auth          | Remove a tag from a file.                                     |
| POST   | `/upload`                          | Public / Auth | Chunked upload endpoint (starts, receives chunks, completes). |
| POST   | `/upload/process`                  | Public / Auth | Finalize/process an uploaded file (accepts `sessionUuid` and source metadata). |
| POST   | `/upload/multipart/complete`       | Public / Auth | Complete an S3 multipart upload (accepts `sessionUuid`).       |
| POST   | `/upload/sessions`                 | Public / Auth | Create a resumable local upload session.                       |
| GET    | `/upload/sessions/:uuid`           | Public / Auth | Get session status, uploaded chunk indexes and result.         |
| PUT    | `/upload/sessions/:uuid/chunks/:index` | Public / Auth | Upload one raw `application/octet-stream` chunk (idempotent). |
| POST   | `/upload/sessions/:uuid/complete`  | Public / Auth | Assemble chunks and finalize the file.                         |
| DELETE | `/upload/sessions/:uuid`           | Public / Auth | Cancel a local session or abort an S3 multipart upload.        |
| POST   | `/file/:uuid/edit`                 | Auth           | Update source/creator/title/notes/published date metadata.     |
| GET    | `/file/:uuid/raw`                  | Public         | Inline media redirect (presigned for private S3).              |
| GET    | `/file/:uuid/thumb`                | Public         | Thumbnail redirect (local or S3).                              |
| GET    | `/file/:uuid/preview`              | Public         | Video preview redirect (local or S3).                          |
| GET    | `/files/duplicates`                | Auth           | Duplicate groups by hash+size with reclaimable bytes.          |
| POST   | `/files/search`                    | Auth           | Unified search (`text`/`search`, `type`, `tagUuid`, `albumUuid`, `withoutAlbums`, `source`, `creator`). |

> "Public / Auth" routes are reachable anonymously when **public mode** is enabled; when authenticated they attach the file to your account.

### Tags

| Method | Path          | Access | Description           |
| ------ | ------------- | ------ | --------------------- |
| GET    | `/tags`       | Auth   | List the user's tags. |
| POST   | `/tag/create` | Auth   | Create a tag, optionally with `parentUuids` for hierarchy. |
| GET    | `/tag/:uuid`  | Auth   | Get a tag (including descendant tags' files). |
| DELETE | `/tag/:uuid`  | Auth   | Delete a tag.         |

### Links (URL shortener)

Short URLs are created on the YOURLS instance configured in **Admin → Settings → Shortener**. SafeStorage does not store them, so there is no listing, resolution or deletion endpoint: those are handled in the YOURLS admin area.

| Method | Path           | Access | Description                                            |
| ------ | -------------- | ------ | ------------------------------------------------------ |
| POST   | `/link/create` | Auth   | Create a short link on the configured YOURLS instance. |

The body is `{ "url": "https://example.com", "vanity": "optional-keyword" }` and the answer carries `link.link` (the short URL), `link.identifier` (the YOURLS keyword) and `link.destination`. Failures: `400` when the destination is not an http(s) URL or YOURLS rejects it, `409` when the destination has already been shortened or the custom URL is taken (the message says which one), `501` while the shortener is disabled or unconfigured, `502`/`504` when YOURLS refuses the link for any other reason or does not answer.

### Admin

All routes below require the **admin** role, except the two marked **Owner**. Paths are under `/api/admin`.

Administrative mutations are recorded in the audit trail, available at `GET /api/audit-logs` (admin, paginated/filterable by `action` and `search`).

**Files**

| Method | Path                     | Description                         |
| ------ | ------------------------ | ----------------------------------- |
| GET    | `/files`                 | List every file on the instance.    |
| GET    | `/file/:uuid`            | Get any file.                       |
| DELETE | `/file/:uuid`            | Delete any file.                    |
| POST   | `/files/delete`          | Bulk-delete files.                  |
| POST   | `/file/:uuid/allow`      | Un-quarantine / allow a file.       |
| POST   | `/files/allow`           | Bulk-allow files.                   |
| POST   | `/file/:uuid/quarantine` | Quarantine a file.                  |
| POST   | `/files/quarantine`      | Bulk-quarantine files.              |
| POST   | `/files/purge/public`    | Purge all public/anonymous uploads. |

**Users**

| Method | Path                  | Description                           |
| ------ | --------------------- | ------------------------------------- |
| GET    | `/users`              | List all users.                       |
| GET    | `/user/:uuid`         | Get a user.                           |
| GET    | `/user/:uuid/files`   | Get a user together with their files. |
| POST   | `/user/:uuid/quota`   | Set a user's storage quota.           |
| POST   | `/user/:uuid/disable` | Disable a user.                       |
| POST   | `/user/:uuid/enable`  | Enable a user.                        |
| POST   | `/user/:uuid/purge`   | Purge a user and their files.         |
| POST   | `/user/:uuid/promote` | Promote a user to admin. **(Owner)**  |
| POST   | `/user/:uuid/demote`  | Demote an admin. **(Owner)**          |

**Invites**

| Method | Path             | Description       |
| ------ | ---------------- | ----------------- |
| GET    | `/invites`       | List invites.     |
| POST   | `/invite/create` | Create an invite. |
| POST   | `/invite/delete` | Delete an invite. |

**IP management**

| Method | Path              | Description                    |
| ------ | ----------------- | ------------------------------ |
| GET    | `/ip/list`        | List banned IPs.               |
| POST   | `/ip/ban`         | Ban an IP.                     |
| POST   | `/ip/unban`       | Unban an IP.                   |
| POST   | `/ip/files`       | List files coming from an IP.  |
| POST   | `/ip/files/purge` | Purge files coming from an IP. |

**Service**

| Method | Path                   | Description                                 |
| ------ | ---------------------- | ------------------------------------------- |
| GET    | `/service/settings`    | Get all settings (including non-public).    |
| POST   | `/service/settings`    | Save settings.                              |
| POST   | `/service/settings/test-email` | Send a test email to the logged in admin (checks the SMTP settings). |
| GET    | `/service/statistics`  | Get server statistics.                      |
| GET    | `/service/diagnostic`  | Get a diagnostic report about the instance. |
| GET    | `/service/updateCheck` | Check whether a newer release exists.       |

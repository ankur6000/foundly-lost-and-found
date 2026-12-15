# Deployment and operations

This guide covers a repeatable local setup and the major requirements for operating Foundly in production. Provider features are optional, but the database, encryption key, correct application origin, and server-side configuration are foundational. The production operator is responsible for secrets, provider agreements, backups, uptime monitoring, and scheduled execution.

## 1. Runtime requirements

- Node.js **20.9.0 or newer** (the installed Next.js package declares this minimum).
- npm, using the checked-in `package-lock.json`.
- MongoDB Atlas or another MongoDB replica set that supports transactions.
- A base64-encoded 32-byte `AI_ENCRYPTION_KEY` for protected data.

MongoDB transactions are required in registration/report, claim, agreement, and other multi-record flows. A standalone local MongoDB server does not satisfy this requirement unless configured as a replica set. MongoDB Prisma setup uses `db push`; it is not a relational SQL migration workflow.

## 2. Local installation

From a clean checkout:

```bash
git clone https://github.com/ankur6000/foundly-lost-and-found.git
cd foundly-lost-and-found
npm ci
```

Create `.env.local` from `.env.example`. In PowerShell:

```powershell
Copy-Item .env.example .env.local
```

Set at least:

```dotenv
MONGODB_URI="mongodb+srv://<user>:<password>@<cluster>/<database>?retryWrites=true&w=majority"
AI_ENCRYPTION_KEY="<base64-encoded-32-byte-key>"
NEXT_PUBLIC_APP_URL="http://localhost:3000"
FACE_MODEL_BASE_URL="http://localhost:3000"
```

Generate a random key in a trusted local shell:

```bash
openssl rand -base64 32
```

For production, do not reuse a local key. For local development, create a dedicated database or isolated test database; do not casually point local development commands at a production database. After populating `.env.local`, generate Prisma Client and synchronize the schema:

```bash
npm run db:generate
npm run db:push
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). A normal account needs a reachable database. Photo analysis additionally needs `GROQ_API_KEY`, and registration email verification requires a working email provider.

The available package scripts are listed in the [project README](../README.md#-available-commands). There is no separate `test` or `lint` script declared in the manifest at the time this guide was written. Do not infer that a build succeeded just because the development server started.

## 3. Environment configuration reference

`.env.example` is the canonical variable template. This table describes the major groups and their operational impact.

### Database, application origin, and encryption

| Variable | Required / optional | Guidance |
| --- | --- | --- |
| `MONGODB_URI` | Required | Connection string for the intended MongoDB replica set and database. Restrict its database user and network access. |
| `AI_ENCRYPTION_KEY` | Required for protected data | Base64 encoding of exactly 32 random bytes. Losing or rotating it without migration can make stored ciphertext unreadable. |
| `NEXT_PUBLIC_APP_URL` | Required in production | Canonical HTTPS site origin without a trailing slash. Used for OAuth, email actions, and application links. It is intentionally public, not a secret. |
| `FACE_MODEL_BASE_URL` | Required in production | Canonical HTTPS origin from which server-side face code loads `/human-models/`. Localhost is allowed only for development. |
| `NEXT_PUBLIC_FOUNDLY_RETURN_ADDRESS` | Optional | Public-facing administration return address used in member-card output. Confirm that it is intended for public display. |
| `TECTONIC_CACHE_DIR` | Optional | Persistent cache location for audit-PDF LaTeX support. Empty uses a temporary default location. |

### AI providers

| Variable | Guidance |
| --- | --- |
| `GROQ_API_KEY` | Enables Zerg text interactions, item-photo analysis, and selected assisted OCR/drafting paths. Store only on the server. |
| `GROQ_MODEL` | Optional text model override; the code default is `openai/gpt-oss-20b`. Confirm provider availability before overriding. |
| `GROQ_VISION_MODEL` | Optional vision model override; the documented code default is `qwen/qwen3.8-27b`. |
| `GEMINI_API_KEY` | Enables explicit Zerg image generation. Check provider access, quotas, billing, and data-processing terms. |
| `OPENAI_API_KEY` | Optional identity-name OCR provider and fallback in supported flows. |
| `OPENAI_VISION_MODEL` | Optional identity OCR model override; code default is `gpt-4o`. |
| `OPENAI_CHAT_MODEL` | Present in the configuration template for OpenAI chat use; check active call sites before assuming a feature consumes it. |
| `MATCH_RADIUS_KM` | Matching radius; defaults to 50 km and is clamped by the matcher to 1–500 km for finite values. |

AI requests may involve member text or photos being sent to a third-party provider. Configure only needed services and disclose the processing accurately. The match algorithm itself does not require Groq, Gemini, or OpenAI; photo-based report publication currently requires the scan route and Groq vision configuration.

### Email and authentication

| Variable | Guidance |
| --- | --- |
| `EMAIL_PROVIDER` | Select `brevo`, `resend`, or `gmail`; Resend is the default fallback. |
| `BREVO_API_KEY` | Brevo server API key for HTTPS transactional email. |
| `BREVO_FROM_EMAIL` | Verified Brevo sender in `Foundly <sender@example.com>` format. |
| `RESEND_API_KEY` | Resend server API key. Use a sending-only key where available. |
| `RESEND_FROM_EMAIL` | Sender identity on a domain verified with the provider. |
| `GMAIL_USER` | Gmail account used for SMTP. |
| `GMAIL_APP_PASSWORD` | Gmail App Password; remove spaces in configuration if the provider displays them. |
| `GMAIL_SMTP_PORT` | SMTP port; code defaults to 587 and has transient TLS fallback behavior. |
| `GMAIL_SMTP_TIMEOUT_MS` | SMTP timeout; code defaults to 15 seconds. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | OAuth credentials for Google sign-in. Keep the secret server-side. |
| `OTP_PEPPER` | Optional dedicated secret for OTP HMAC. In production, set this explicitly rather than relying on a development fallback. |
| `ADMIN_EMAIL` | Configured administrator/support email used by selected support flows. |
| `ADMIN_BOOTSTRAP_PASSWORD` | Temporary bootstrap variable documented in the template. Do not leave it set in production. |

Before enabling signup or password recovery, verify the email provider can send to controlled test accounts. The registration and claim verification flows attach protected PDFs; test PDF compatibility and the phone-number password instructions on supported devices.

### Location, courier, and scheduled jobs

| Variable | Guidance |
| --- | --- |
| `GOOGLE_MAPS_API_KEY` | Optional server-side Google Geocoding credential. Restrict it to the required API and configure billing as required. |
| `GEOCODER_BASE_URL` | Optional compatible geocoder endpoint. Use HTTPS in production and a provider whose terms allow personal-location processing. |
| `GEOCODER_API_KEY` | Optional bearer credential for the configured compatible geocoder. |
| `COURIER_API_URL` | Optional HTTPS endpoint implementing the carrier request/response contract. |
| `COURIER_API_TOKEN` | Bearer token for the configured carrier endpoint. |
| `CRON_SECRET` | High-entropy secret shared with the host scheduler for maintenance/newsletter routes. |

`NEXT_PUBLIC_*` values are included in browser-visible build output by convention. Never prefix a secret with `NEXT_PUBLIC_`. Configuration values should be validated at deploy time, not copied blindly from a local machine.

## 4. Database setup and changes

For a new database or an intended schema update:

```bash
npm run db:generate
npm run db:push
```

These commands use `.env.local` through the package scripts. Check the connection string carefully before running `db:push`; it changes the target database schema. The command does not migrate or copy data between clusters. Export and import records separately if a migration between environments is intended.

For production schema changes:

1. Review the Prisma model and all code paths that read or write changed fields.
2. Take and verify a database backup.
3. Apply the schema update against a staging replica set with representative data.
4. Deploy application code and schema in a compatible order.
5. Test registration, sign-in, report creation, claim, handoff, and critical admin operations.
6. Observe logs for Prisma errors before considering the rollout complete.

Do not treat a successful `db push` as evidence that old data has the expected meaning or that every business workflow still works. Existing documents may lack fields that newer code expects; routes sometimes initialize old fields lazily, but that is not a substitute for reviewing each migration.

## 5. Production web deployment

The application should be served behind HTTPS with `NEXT_PUBLIC_APP_URL` set to the canonical origin. Configure the reverse proxy to provide expected forwarded headers; the handoff-signing code validates IP syntax, but proxy trust still affects which address is recorded. Do not treat arbitrary client-supplied forwarding headers as a reliable identity signal.

Build the production app with the target Node runtime and required build-time environment. The build directory may be customized through the application's Next.js configuration; use the package's `build` and `start` scripts rather than starting an arbitrary compiled server entrypoint. Keep runtime and build dependencies consistent with the lockfile.

For a deployment platform:

- Set environment variables in its secret/configuration settings.
- Ensure the host can reach MongoDB and any required providers.
- Allow enough runtime for image analysis, PDF rendering, and server-side WASM initialization; verify platform route-duration limits.
- Deploy static files under `public/`, including `/human-models/` assets.
- Set up application health monitoring, error alerts, and provider status monitoring.
- Configure persistent storage only where a feature explicitly needs a cache; application state belongs in MongoDB.
- Verify email action URLs, OAuth redirect URLs, and face model URLs after deployment, not just locally.

Do not expose a production server to the Internet with local demo secrets, a development MongoDB instance, or public debug output enabled.

## 6. Google sign-in

When enabled, create a Google OAuth Web client. Configure the production JavaScript origin to the exact HTTPS site and register the callback route `/api/auth/google/callback` as an authorized redirect URI. Local development uses `http://localhost:3000` and the matching local callback; staging should have its own client or a tightly managed redirect registration.

The app's Google flow uses short-lived state/flow cookies with `HttpOnly`, `SameSite=Lax`, path `/`, and production Secure behavior. Keep the OAuth client secret on the server and rotate it if exposed. Test account linking and first-time registration separately from returning-user sign-in. A successful Google login does not grant administrator permissions.

## 7. Email provider setup

### Brevo

Verify a sender address or domain in Brevo, create an API key, and set:

```dotenv
EMAIL_PROVIDER="brevo"
BREVO_API_KEY="<api-key>"
BREVO_FROM_EMAIL="Foundly <notifications@your-verified-domain.example>"
```

Brevo is contacted through its HTTPS API, so SMTP ports do not need to be reachable from Render.

### Resend

Verify a sender domain, configure SPF/DKIM as directed by the provider, generate a restricted API key, set `RESEND_API_KEY` and `RESEND_FROM_EMAIL`, and send test verification, reset, claim OTP, and notification messages. Configure DMARC for the domain's policy. A provider accepting an email request does not guarantee inbox placement.

### Gmail SMTP

Enable the necessary account security and create an App Password; use the dedicated Gmail account and App Password in `GMAIL_USER` and `GMAIL_APP_PASSWORD`. Do not use the account's normal interactive password. Confirm the SMTP port and timeout are reachable from the deployment host.

### Delivery observability

Every email attempt should be interpreted alongside its Foundly notification status and service reference. A message may be in-app delivered while email is queued, failed, or waiting on a retry. The maintenance job retries only supported queued notification types; it is not a universal retry queue for arbitrary email side effects. Keep provider dashboards available to the operators who investigate delivery failures.

## 8. Geocoding and location operations

Reverse geocoding can use Google Maps or a compatible configured geocoder. Postal and reverse lookup routes can send coordinate or address query values to that provider. Configure a service whose usage terms explicitly allow the intended processing and retention. The environment template warns against using the public OSMF Nominatim service for personal-location lookups; production should use a permitted provider or a self-hosted service.

Google Maps keys should be restricted to the Geocoding API and server use. The route rate-limits and caches some lookups, but caching does not remove privacy obligations. Members should review the returned label before saving it. When GPS accuracy is coarse, the app may withhold a postal code rather than treating an approximate location as a verified address.

Device location is optional. The site should explain the purpose before asking for browser permission. Do not request precise coordinates for features that only need a broad neighborhood. The matcher uses coordinates if present; a member can still create an item report with no coordinates.

## 9. Courier integration contract

Set `COURIER_API_URL` and `COURIER_API_TOKEN` only for an endpoint controlled by the operator or a trusted carrier service. The helper sends a bearer-authenticated POST request with a dispatch reference, item title, courier metadata, pickup and delivery contacts/addresses, and available coordinates. The endpoint must use HTTPS except in local development.

The carrier response must include a non-empty `awb` string to count as a confirmed booking. A `trackingUrl` is optional and is retained only if it parses as HTTPS. An HTTP error, timeout, malformed JSON, missing AWB, or missing credentials returns a not-booked result, leaving the dispatch queued and explaining why. Do not make the endpoint return a placeholder AWB before the actual carrier confirms booking.

Before production, test:

- Successful booking and persistence of AWB/tracking URL.
- Timeout and non-2xx response.
- A successful HTTP response with missing or invalid AWB.
- Invalid/non-HTTPS tracking URL.
- Missing courier partner configuration.
- Member consent and addresses required before dispatch.
- Idempotency behavior if a member retries the approval request.

The route also considers route distance and weather before selecting an in-person/courier mode. Weather uses current Open-Meteo data with a short in-memory cache; unavailable weather should be monitored and not portrayed as a confirmed safe condition.

## 10. Scheduled jobs

Foundly does not launch a scheduler automatically. A hosting scheduler must call:

- `/api/cron/maintenance` for queued email retries, support deadlines, risk evaluation, inactive-account cleanup, temporary-token cleanup, optional unclaimed reminders, and due newsletter processing.
- `/api/cron/newsletter` for the newsletter scheduler when operating it independently.

Requests use:

```http
Authorization: Bearer <CRON_SECRET>
```

Both routes reject missing/invalid secrets and compare equal-length secrets using a timing-safe check. Set `CRON_SECRET` to a long random value in both the application and scheduler; use TLS, keep scheduler logs from printing the Authorization header, and rotate the secret if it appears in logs or a ticket.

The maintenance endpoint has a bounded server duration and may process multiple features in one run. Choose cadence based on configured deadlines and provider limits. Do not call it on every page request or schedule overlapping invocations without checking that the underlying routines safely reserve state. Review its JSON summary fields and alert on persistent queued email, failed reminders, unexpectedly high account deletion, or repeated schedule errors.

## 11. Backups and recovery

MongoDB backup and restore are the operator's responsibility. Backups should be encrypted, access controlled, geographically appropriate, and subject to a retention schedule. The matching encryption key must be recoverable along with the database backup; a database restore without its corresponding key may restore ciphertext that the application cannot decrypt.

A recovery exercise should include:

1. Restore a database snapshot to an isolated cluster.
2. Restore the matching `AI_ENCRYPTION_KEY` from its secret backup.
3. Verify Prisma can connect and complete a transaction.
4. Verify a known protected test record can be decrypted in a controlled environment.
5. Check login/session behavior, report reading, claim review, and PDF generation.
6. Confirm the restored environment cannot send email, book couriers, or call cron unintentionally until those integrations are deliberately enabled.

Do not export a production dump to a developer laptop merely to test recovery. Use access-controlled infrastructure and remove temporary copies according to the retention policy.

## 12. Release checklist

### Before release

- [ ] Review the code diff and confirm no `.env.local`, backup, log, or credential file is staged.
- [ ] Confirm the target database is a replica set and a recent restore-tested backup exists.
- [ ] Run `npm ci`, `npm run db:generate`, `npm run db:push` only against the intended environment, and `npm run build`.
- [ ] Check the actual environment values and the absence of known development defaults.
- [ ] Verify `NEXT_PUBLIC_APP_URL`, `FACE_MODEL_BASE_URL`, Google redirect URI, and email action links.
- [ ] Verify provider quota, sender domain, carrier endpoint, geocoder terms, and scheduled job secret.
- [ ] Test report photo scan failure and success; verify the public derivative is masked where expected.
- [ ] Test matching, one-time claim verification, approval/rejection, and both in-person/courier handoff states in staging.

### After release

- [ ] Inspect application logs for database, encryption, provider, and WASM initialization failures.
- [ ] Confirm signup and reset emails arrive with usable attachments and URLs.
- [ ] Confirm the first scheduled job succeeds and stores a maintenance timestamp.
- [ ] Review notification queue and carrier dispatch state; do not assume provider success from a UI toast.
- [ ] Verify a non-admin cannot access admin endpoints or another member's private claim.
- [ ] Confirm the production `.env` values are not exposed in client assets.

## 13. Environment rotation and emergency response

If a credential is suspected to be exposed:

1. Revoke or rotate it at the issuing provider immediately.
2. Replace it in the runtime and scheduler secret stores, then redeploy/restart the relevant process.
3. Search access-controlled logs for suspicious usage without printing the secret itself.
4. Check provider usage and disable the affected integration if abuse continues.
5. Rotate related credentials if they were stored or transmitted together.
6. Document impact and inform affected users or authorities if required by the deployment's incident policy.

For `AI_ENCRYPTION_KEY`, do not rotate casually. If compromise is suspected, preserve the old key in an incident-controlled vault long enough to re-encrypt or assess data exposure. Plan key rotation as a data migration with backup, staging rehearsal, verification, rollback, and a defined old-key retirement point.

## 14. Production operator principle

The application can create a sensible workflow, but it does not operate the infrastructure by itself. A trustworthy deployment requires a reachable replica-set database, recovered encryption keys, limited provider credentials, supported model assets, a working mail sender, intentionally scheduled jobs, and a support path for failures. Every optional integration should degrade visibly and honestly; queued, unavailable, or unverified should never be presented as complete.

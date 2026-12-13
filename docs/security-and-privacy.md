# Security and privacy

This guide documents security controls visible in Foundly's application code and gives operators and contributors a practical privacy baseline. It is not a security certification or legal privacy notice. A production operator must review the service providers, jurisdiction, community policy, data-retention requirements, and public-facing consent text for the specific deployment.

## 1. Security objectives

Foundly handles more than ordinary public listing data. The application can process account credentials, profile photos, signatures, postal addresses, item photos, OCR, private ownership details, live face captures, email addresses, and courier pickup/delivery information. The security objective is to use each category only for its intended workflow, restrict reads to authorized users, protect secrets on the server, and avoid treating model output as an authorization decision.

The main boundaries are:

- **Authentication boundary:** identify the account from a valid server-side session.
- **Authorization boundary:** verify role, account status, ownership, participant membership, and workflow state per route.
- **Public/private boundary:** expose report summaries and masked images without private hints, OCR, profile addresses, claim answers, signatures, or raw verification data.
- **Provider boundary:** disclose and constrain data sent to Groq, Gemini, OpenAI, Google, email providers, geocoders, weather services, and carrier gateways.
- **Workflow boundary:** keep candidate scoring, claimant verification, finder approval, agreement signatures, and confirmed delivery separate.
- **Operational boundary:** restrict database access, keys, cron endpoints, backups, logs, and administrator export files.

## 2. Authentication and session controls

### Password storage and verification

Password-based accounts use Node's `scrypt` password derivation with a per-password random salt. The stored value encodes the algorithm label, salt, and derived hash. Verification checks the algorithm and input structure, derives the candidate key again, checks length, and compares with a timing-safe equality function. The application does not need to store the original password.

The registration route enforces a minimum of ten characters, at least one letter, and at least one digit for password signup. Other authentication paths, such as a future password policy update, must preserve a corresponding server-side check. A client-side strength meter is useful feedback but is not a security boundary.

### Session token handling

At sign-in, the server creates a random token and stores only its SHA-256 hash in the Session record. The raw token is placed in an HTTP-only cookie named `foundly_session`; it is not exposed to browser JavaScript. The cookie uses `SameSite=Lax`, path `/`, a seven-day expiry, and the Secure attribute when `NODE_ENV` is production.

For each authenticated request, the server hashes the cookie value and resolves the matching session record, expiration, and user information from MongoDB. Missing, invalid, or expired sessions are not treated as authenticated. Database availability matters: if the server cannot validate the session, the current helper returns no authenticated user rather than trusting stale cookie contents.

Logout deletes the corresponding session record and cookie. Password resets create a random one-hour token, store the token hash, invalidate previous unused tokens, and mark the reset link used after successful use. The forgot-password response uses a generic message so an unknown email address is not distinguishable from a known one.

### Authorization

API routes should enforce authorization using the authenticated user returned by the shared helper. Typical checks include:

- Member actions require an active account.
- Admin actions require `role === "ADMIN"`; using an admin URL is not sufficient.
- A claim reviewer must be the reporter of the found item.
- A claimant must own the lost report selected for the claim.
- Only the recorded giver and receiver may sign a handoff agreement.
- Search results are limited to public item data.

The application has account states such as active, hold, frozen, and blocked. Each feature route should apply the policy appropriate to the action. Do not copy an authorization check from a different endpoint without confirming that its role/state semantics fit the new operation.

## 3. Password reset and OTP protection

Password reset tokens and verification tokens are random, hashed before persistence, and time limited. Claim verification uses a six-digit email code hashed with HMAC-SHA-256 and a secret pepper selected from `OTP_PEPPER` or `AI_ENCRYPTION_KEY`. Production must configure a proper secret; local preview fallback values are development conveniences and must not be used as production secrets.

Signup and claim OTP PDFs are protected using the member's mobile number according to the purpose-specific flow. The code is valid for five minutes and uses one-time attempt state. Claim OTP sending is rate limited to an initial message plus three resends, with a cooldown. Incorrect codes are counted, attempts are bounded, tokens are marked used, and the verification endpoint requires same-origin requests. Signup verification also has a short resend cooldown and attempts expire.

The PDF password is not an identity proof; it only protects delivery of a code through the email channel. Members should not share either the PDF or the code with support staff. The app text explicitly tells the member that staff will not request codes.

## 4. Encryption at rest

`lib/encryption.ts` uses AES-256-GCM. It requires `AI_ENCRYPTION_KEY` to base64-decode to exactly 32 bytes, creates a fresh 12-byte random IV for each value, and stores the authentication tag with the ciphertext. Decryption verifies the authentication tag before returning plaintext. The helper is used for selected sensitive values such as private OCR, profile media, signatures, claim details, and selected IP addresses.

### Key management

`AI_ENCRYPTION_KEY` is a data-recovery key, not an ordinary feature flag:

- Generate a cryptographically random 32-byte value and encode it as base64.
- Store it in the production secret manager and limit access to the application runtime and designated operators.
- Keep an encrypted, access-controlled backup according to the organization’s recovery policy.
- Do not put it in `NEXT_PUBLIC_*`, commit it, paste it into tickets, or log it.
- Test key recovery and database restore using an isolated environment.
- Do not rotate the key by simply replacing the environment value. Existing ciphertext requires the original key; rotation needs a deliberate re-encryption migration that can read old values and write new ones safely.

The repository does not provide a transparent multi-key rotation protocol. Losing the key can make encrypted values permanently unreadable. Exposing it can compromise every encrypted field protected by that key.

### Hashes versus encryption

Several values are intentionally hashed rather than encrypted:

- The session token is hashed so the raw bearer token is not stored in the database.
- Reset tokens and one-time verification tokens are stored as hashes.
- OTP codes use a keyed HMAC for verification.
- Claim proof can be stored encrypted for human review and also represented by an HMAC for a protected equality check.

Hashing and encryption solve different needs. Encrypted values can be decrypted by the application; hashes are used to compare a presented token/value without recovering the original. Do not change one to the other without considering recovery, comparison, and threat-model requirements.

## 5. Data classification and handling

| Data class | Examples | Intended handling |
| --- | --- | --- |
| Public report fields | Item title, category, sanitized description, broad location label, masked photo | May be shown to other members when the item is public and active |
| Account contact data | Email, phone, postal address | Restrict to authenticated account flows, support, or explicitly consented handoff operations |
| Private ownership evidence | Serial number, private hints, claim proof | Encrypt at rest; expose only in the claim workflow to authorized participants |
| AI scan data | Extracted OCR text, scan payload, hidden tokens | Encrypt at rest, scope to member, expire temporary scan, omit raw OCR from public response and match scoring |
| Biometric/verification data | Profile photo, challenge capture, face similarity, liveness metadata | Require consent and route checks; encrypt retained images; bind verification to token, member, and photo hash |
| Signature and handoff evidence | Signature images, participant photos, optional signing location, IP | Encrypt protected media and network identifiers; limit access to agreement parties and authorized administrative workflows |
| Operational records | Session metadata, notification statuses, risk events, audit events | Restrict to admin/operations surfaces; keep summaries bounded and avoid raw secrets |
| External provider payloads | Photo or ID image sent for model inference, address sent to geocoder, addresses sent to carrier | Minimize payload, select providers deliberately, check terms, disclose external processing, and use server-side credentials |

This table describes intended scope, not a guarantee that every provider or deployment is configured appropriately. Review response projections and export routes whenever a sensitive field is added to a model.

## 6. Image and OCR privacy

The public report photo is a derivative normalized by Sharp. The vision model may propose bounding boxes for visible sensitive text; the server clamps those boxes to image bounds, blurs regions, sanitizes public text, and rejects scans where sensitive regions cannot be safely handled. The user should inspect the photo before publication and avoid including documents, faces of unrelated people, or unnecessary personal information.

Raw OCR is stored encrypted and is not included in the item-pair scoring function. Structured tags may be used for scoring, but model-generated tag accuracy is not guaranteed. The temporary scan token is hashed, user-scoped, expires after 30 minutes, and is consumed on report creation. Expired scans can be removed by the maintenance route.

Identity-document name reading is another provider path. It may send a PDF or normalized page images to a hosted model. The intended output is a holder name and confidence for review, not a full identity profile. Operators must consider that the provider receives the source document content even when the application only persists or returns a limited result. Do not describe this as “no identity data leaves the server.”

## 7. Face and biometric workflow

Claim face verification is consent-gated, same-origin, authenticated, and server-side. The client submits five bounded frames; the Node WASM implementation loads a known set of face/mesh/iris/antispoof/liveness models. The verification token expires and can only be used once. Similarity and liveness records are checked again by the claim route before the claim is persisted.

The claimant's live capture is encrypted when attached to a pending claim, and the face-related fields are cleared by relevant reject, approve, and expiry paths. The verifier records hashes and metadata needed to ensure that the claim uses the same captured image and the same profile image. Hashes reduce the need to retain repeated copies for integrity checking, but they are still sensitive verification metadata and should remain access restricted.

Operators should:

- Provide a clear explanation of why the face check is requested and what is retained.
- Obtain explicit consent before starting email OTP and live capture.
- Avoid using face similarity as a sole identity or ownership decision.
- Keep model assets available only from the expected trusted application origin.
- Set `FACE_MODEL_BASE_URL` to the canonical public HTTPS origin in production.
- Provide support/manual escalation for accessibility, camera, or model failure.
- Avoid exporting challenge frames or model metadata unnecessarily.

The algorithm is not a certified biometric identity system and should not be marketed as one. Face and liveness outputs can have false accepts and false rejects.

## 8. Logs, audit records, and exports

Session telemetry can record user agent/device label, session association, time, optional location, and an encrypted request IP when key configuration permits. Handoff signing captures a valid IP value from recognized proxy headers and encrypts it. Reverse-proxy configuration must be understood so the application does not trust spoofable client headers as authoritative network identity.

The administrative PDF audit report intentionally omits passwords, private OCR, claim answers, exact private addresses, signatures, and raw IP addresses. Its row counts and loaded ledger rows are bounded; the report explains its snapshot scope. It still includes sensitive administrative information such as member names/emails and must be kept in authorized admin channels.

Avoid writing request bodies, secrets, OTPs, raw provider payloads, private claim answers, identity documents, or decrypted values to application logs. If error logging is needed, prefer error names, status codes, and non-sensitive correlation IDs. Logs can have longer retention and broader access than the database.

## 9. Geolocation and third-party data

Geocoding accepts member-supplied query text or coordinates and may send them to Google Maps or a configured compatible service. The route has request validation and throttling/cache behavior, but a user’s address/coordinates remain personal data. `.env.example` explicitly advises using a provider or self-hosted geocoder whose terms allow processing and retaining the returned address, and warns against using the public OSMF Nominatim service for personal lookups.

If configuring Google Maps, use a restricted server key, enable only the required API, keep the key off the client, and review billing and data terms. Do not store geocoder output automatically as a precise member address without the member reviewing it. Coarse GPS accuracy can result in postal-code suppression rather than asserting an inaccurate postal code.

Courier booking sends necessary pickup and delivery information to the configured endpoint with a bearer token. Ensure the endpoint is trusted, HTTPS-only outside local development, and governed by a data-processing agreement appropriate to the deployment. Do not configure an untrusted public URL or a URL that forwards personal data to an unknown receiver.

## 10. Email and action-link safety

Email messages are built through a shared adapter. Dynamic HTML values are escaped, action URLs are constrained to the configured app origin (or a corresponding local origin in development), and credentials remain server-side. Provider credentials should be sending-only and restricted where possible. Email is not a secure channel for sending passwords, full identity numbers, or private claim answers.

Use a sender domain controlled by the operator. SPF, DKIM, and DMARC help protect sender authenticity and deliverability. Validate reset and verification links at the production origin; a wrong `NEXT_PUBLIC_APP_URL` can create invalid or unsafe links. Provider logs and notification records must be reviewed together.

## 11. Cron and administrative boundaries

The maintenance and newsletter endpoints compare bearer secrets using equal-length buffers and a timing-safe equality check. `CRON_SECRET` must be a high-entropy secret, configured in both the hosting scheduler and server environment, and rotated if exposed. Do not expose the cron endpoints in an unauthenticated public dashboard or send the secret through ordinary email.

Admin sessions and role checks are enforced at route boundaries. The audit report checks an authenticated admin before querying data. Treat administrative PDF exports as confidential; do not attach them to public issues, commit them to the repository, or leave them in a shared downloads directory.

## 12. Account deletion, inactivity, and retention

The maintenance route checks accounts with a last login older than 90 days and can remove them through a transaction, while preserving at least one administrator account. The deletion helper explicitly removes associated handoff agreements, claimant-owned claims, and items reported by the user before deleting the user record; other related records depend on the data model's relationships and database behavior.

This automated cleanup is not a complete legal retention policy. Operators should decide how to handle backups, email archives, carrier records, audit requirements, user deletion requests, and third-party retention. Deleting a database record does not immediately delete copies from previously created backups, log systems, email inboxes, or provider systems. Publish a retention schedule consistent with actual operations and test deletion against all connected services.

## 13. Threat-informed code review checklist

Before approving a change that touches member or item data, ask:

1. Is the route authenticated, and is the specific record owned by or visible to the requester?
2. Are role and account-status checks performed on the server?
3. Are fields length-limited, enumerated, normalized, and validated before use?
4. Can a public response accidentally contain encrypted values, decrypted values, raw OCR, addresses, contact data, or claim proof?
5. Does a model response control a state transition without a second server validation?
6. Can a replayed token, duplicate request, concurrent claim, or repeat signature create inconsistent state?
7. Are image bytes and decoded dimensions bounded, and are provider timeouts handled?
8. Does the change send new private data to a provider?
9. Are secrets restricted to server environment variables and excluded from logs?
10. Is there a safe error response and a useful operator diagnostic that does not expose private data?
11. Does account deletion, audit export, email retry, or scheduled cleanup need an update?
12. Does the member-facing text accurately distinguish suggestion, verification, approval, and delivery?

## 14. Production minimums

For any live deployment:

- Use HTTPS for the application and all non-local integration endpoints.
- Use a private MongoDB replica set, restrictive network rules, and backups.
- Configure strong `AI_ENCRYPTION_KEY`, `CRON_SECRET`, `OTP_PEPPER`, and integration credentials in a secret manager.
- Keep provider secrets out of browser bundles and public source.
- Verify email sender domains and action-link origins.
- Set and validate `FACE_MODEL_BASE_URL` against the real production origin.
- Review AI, geocoder, weather, and courier provider terms and data transfer disclosures.
- Restrict administrator roles, admin export access, and operational dashboards.
- Ensure cron jobs are intentional, authenticated, monitored, and not duplicated unexpectedly.
- Test key restoration, database restoration, account deletion, and queued email recovery.

Security is a property of the whole deployment. Correct route checks cannot compensate for leaked keys, overbroad database access, untrusted proxy configuration, insecure backups, or an operator who sends private exports to the wrong audience.

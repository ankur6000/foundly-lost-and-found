# Architecture and data flow

This guide describes the main application boundaries, the path a request takes through Foundly, and the way persistence and background work are organized. It is intentionally focused on stable behavior visible in the code rather than on a frozen database schema. MongoDB records evolve with the Prisma model and application features.

## 1. System overview

Foundly is a server-rendered web application built on the Next.js App Router. The same application serves pages and authenticated API routes. React and TypeScript implement the interface and route contracts; Prisma is the persistence client; MongoDB stores account, report, match, claim, handoff, notification, and operational records. Provider integrations are accessed from server-side code, not directly from browser components when they require credentials.

At a high level, the product has five cooperating domains:

1. **Identity and member accounts** establish who is making a request and whether that account can use member actions.
2. **Reports and matching** store lost/found information and create ranked candidate pairs.
3. **Claims and handoffs** turn a candidate into a member-reviewed ownership decision and a documented return.
4. **Communication and support** notify members, deliver email, track service conversations, and provide operator workflows.
5. **AI and external integrations** assist with image understanding, natural-language help, OCR, geocoding, email, weather checks, and optional courier booking.

These domains are related but deliberately do not share authority. A language model can draft a report; it cannot bypass report validation. A match score can make a pair visible; it cannot approve a claim. A courier endpoint can confirm a shipment booking; it cannot establish that the claimant owns the property.

## 2. Codebase map

| Location | Responsibility |
| --- | --- |
| `app/` | App Router pages, layouts, and server API routes |
| `app/api/` | Authentication, reports, claims, matching-related actions, profiles, admin, notifications, and integration endpoints |
| `components/` | Reusable client and server interface components |
| `lib/` | Shared server helpers for auth, encryption, matching, notifications, AI, location, verification, PDF generation, and integrations |
| `public/human-models/` | Model assets loaded by the server-side face-verification implementation |
| `.env.example` | Configuration template and descriptions for integration variables |
| `package.json` | Runtime commands and dependency versions |
| `README.md` | GitHub overview and quick setup |
| `docs/` | Detailed architecture, workflow, security, and operations guides |

The API route is generally the trust boundary for a feature. It should authenticate the requester, validate input, verify that the requester is entitled to act on the target record, and then invoke server-side helpers. A component should not be treated as an authorization control: a hidden button does not replace checking permission in the route.

## 3. Request lifecycle

A typical authenticated request follows this sequence:

1. The browser sends a same-origin request with the member's session cookie.
2. A route calls the shared auth helper to resolve the cookie to a database session and user.
3. The route checks role, account status, ownership, and workflow state as appropriate.
4. Input is parsed and constrained, often with Zod schemas. File payloads are checked for MIME type, encoded size, decoded dimensions, and allowed fields.
5. The route reads or writes records through Prisma. Multi-record changes that must agree are grouped inside a Prisma transaction.
6. The route returns a response whose shape contains only information that the caller is allowed to see.
7. Where appropriate, notification, email, matching, or maintenance work follows separately and records delivery outcomes.

The details vary by route. For example, image scanning returns a short-lived token that is later consumed by report creation. A claim request is validated against a previously completed face challenge. A claim approval transaction updates the claim, match, report statuses, agreement, dispatch, and audit-related records consistently.

Database availability is therefore not an optional feature for the normal signed-in application. The cookie by itself is not proof of a valid session: its token is hashed and checked against a stored session, and the account and expiration are read from MongoDB. If the database cannot validate the session, the server treats the request as unauthenticated until it can check again.

## 4. Data ownership and persistence concepts

The code uses Prisma records to represent related but distinct information. The following descriptions are conceptual, based on the routes that read and write the records:

- **User** records represent member identity, contact and profile fields, account status, role, encrypted profile media, and security-related counters.
- **Session** records associate a hashed session token with a user, an expiration time, and selected device metadata.
- **Item** records represent a lost or found report. They include public description fields and a privacy-masked image derivative, while selected ownership hints, serial values, and OCR are stored separately as encrypted values.
- **Pending image analysis** records temporarily hold encrypted analysis and image data for a user. A token hash and expiration let report creation prove that the scan is still valid and has not already been consumed.
- **Match** records connect one lost item and one found item, store scoring components and distance where available, and track suggestion or notification lifecycle.
- **Claim** records connect a claimant, a found item, and a match. Private proof, face verification material, consent timestamps, and expiry support the review process.
- **Handoff agreement** records preserve the parties and item details relevant to a return, plus signatures, consent, and participant snapshots.
- **Delivery dispatch** records track whether a return is in person or courier-based and record queue, tracking, and delivery status.
- **Notification** records track in-app and email delivery status, destination, template, references, and associated report/match when relevant.
- **Support, audit, risk, and settings** records support admin communication, event trails, account risk evaluation, and global feature settings.

This list is not a complete schema definition. The source of truth for fields and indexes is the Prisma data model used by the installed project. Keep migration or schema work coordinated with the generated client and the MongoDB setup workflow.

## 5. Public and private data paths

Foundly does not treat every value on a report as public. A typical report has a displayable title, description, category, location label, and masked photo. Other information can support future verification without becoming a public listing field:

- A model or serial number is encrypted before persistence.
- Private ownership hints are encrypted before persistence.
- OCR text from item images is encrypted and not included in the public report response.
- Exact profile contact information and street address are not the public report location label.
- Temporary face verification images and signatures have separate private flows.

When a public report is created, contact-like values in the description are redacted. This is a defensive cleanup, not a substitute for members avoiding sensitive disclosures. A public location label remains a member-chosen string; coordinates, if supplied, are used by server-side distance logic and should not be confused with the visible label.

The visual-data path also has two separate image concepts. The submitted source image is analyzed and then a normalized, privacy-masked derivative is used for the public item photo. The scan's OCR and structured tags are handled as protected analysis data. A generated conversational illustration is a different product action: it is not an item report photo and is not run through the lost/found candidate matcher.

## 6. Report creation and deferred work

Report publication is coordinated across the image-analysis and item routes:

1. The authenticated member uploads an image to the analysis route.
2. The route normalizes the image, calls the configured vision model, validates its JSON result, masks sensitive regions, encrypts the temporary scan, and returns a one-time analysis token.
3. The member reviews the tags and adds or changes report details.
4. The item route checks the token hash against an unexpired pending scan for the same user.
5. A transaction consumes the scan record and creates the item. The encrypted OCR and private item fields are written separately from the public derivative.
6. After the HTTP response, the app schedules match processing and related notifications.

The item route uses Next's post-response mechanism to start follow-up work. The response is not delayed until every match and email provider call is complete. This improves responsiveness, but operators should inspect notification records and server logs when a member reports missing follow-up. Delivery is not implied by an accepted report.

The transaction boundary matters. A pending scan should not be reusable after publication. If the scan was consumed concurrently or expired, the item route must not create a second report using it. If later asynchronous matching fails, the already-created report remains saved; matching is a follow-up capability rather than a condition for the report record to exist.

## 7. Matching and persistence lifecycle

Matching compares a report with a bounded set of recent, public, active reports of the opposite type. It calculates a deterministic score, removes candidates that fail the minimum score or configured radius, sorts by score, and keeps a bounded number for persistence. The matcher updates or creates a unique lost/found pair record and skips terminal statuses such as rejected, confirmed, expired, or claimed.

Strong candidates can change item statuses to `AI_MATCHED` and trigger member notifications. Lower-scoring candidates can be saved as suggestions and routed to administrator review. When a found item is new, the code also has a broader photo-alert path for members with open lost reports; this alert is separate from the score threshold and uses the privacy-masked public photo. Notification logic checks prior queued/sent alerts to avoid repeatedly emailing the same report to the same member.

Because reports may be entered in either order, the matcher handles both directions. A found report can be compared to existing lost reports; a lost report can be compared with already-found items. Pair identity is stable across direction because the persisted match is keyed by lost item and found item. The notification and photo-selection logic chooses the relevant side based on which type was just added.

## 8. Transaction boundaries and race conditions

Several user actions can overlap in real use: two claimants can submit for one found item, the claimant can attempt to reuse a face token, or two participants can sign an agreement at nearly the same time. The server routes therefore re-read and conditionally update workflow state inside transactions rather than relying only on a state read made before the transaction.

Examples of invariants enforced in the code include:

- A pending face-verification attempt cannot be attached to more than one claim.
- The saved profile photo hash used for verification must still match when the claim is created.
- A found item cannot accept another active claim after a pending or approved claim exists.
- The finder may review a claim only for their own found item, and the claimant must own the paired lost report.
- An approved claim cannot proceed without completed face similarity/liveness evidence and required consent records.
- Only the giver and receiver can sign their handoff agreement, and each signature slot can be filled once.
- Completion of the second signature updates an in-person dispatch and item statuses in the same transaction.

Transactions require MongoDB replica-set capabilities. A standalone local MongoDB server is insufficient for the flows that use transactions. This is a deployment prerequisite rather than a performance optimization.

## 9. Notifications and email separation

The notification helper resolves the intended users, personalizes approved template fields, prepares email inputs, submits provider batches, and stores delivery records. In-app notifications and email delivery are separate channels. A message can have a successful in-app record while its email is queued or failed.

An email result is not assumed to be delivered just because a provider is configured. The helper records whether it was sent, queued for retry, or failed. Retry behavior is intentionally limited to notification types for which the source material can be reconstructed safely, such as a persisted masked found-item image or a persisted newsletter snapshot. Attachments promised to a recipient are not silently omitted when the source image is unavailable.

The email adapter selects Resend unless the environment explicitly chooses Gmail. It validates action links against the configured app origin and produces reference numbers for supportability. For production, the site origin, sender verification, provider delivery logs, and DNS authentication need to agree.

## 10. Scheduled operations

The maintenance and newsletter endpoints are protected by a bearer secret checked with a timing-safe comparison. A host scheduler must call these endpoints; Next.js does not run them periodically by itself.

The maintenance route can retry queued email, close support conversations whose response windows have elapsed, evaluate member risk, delete qualifying inactive accounts, remove expired temporary image analyses and password reset tokens, send configured unclaimed-item reminders, run a due newsletter, and record a maintenance timestamp. It returns summary counts for operator visibility.

The newsletter endpoint can run the due-newsletter logic separately. Avoid scheduling both routes at a frequency that produces unnecessary duplicate work; rely on the scheduler configuration and the newsletter scheduler's due-state checks. A secure, monitored scheduler is part of production operations.

## 11. Integration boundaries

External services are accessed through focused helpers or routes:

- Groq handles image understanding and optional assistant actions.
- Gemini is used only for explicit image generation requests.
- OpenAI can participate in supported identity-name OCR flows.
- Resend or Gmail SMTP send email.
- Google OAuth handles sign-in when enabled.
- Geocoding resolves member-selected coordinates or postal codes through configured providers.
- Open-Meteo supplies current weather codes used in a courier decision check.
- A configured carrier gateway books shipments and must return an airway bill number before the app marks a carrier booking as confirmed.

The application should treat provider responses as input that still requires validation. Provider credentials remain server-side. When an integration is not configured, its dependent path may be unavailable or queued; the app should not invent a successful result.

## 12. Change-impact map

When making a change, identify every boundary it crosses:

| Change area | Read and validate |
| --- | --- |
| Report fields | Report input schema, report persistence route, public response shape, matcher input, and any admin/export view |
| Photo processing | Upload constraints, provider prompt, response schema, sensitive-region handling, encryption, token expiry, and publication route |
| Scoring | Matching helper, stored score components, candidate thresholds, pair uniqueness, notifications, and user-facing explanation |
| Claim workflow | Claim creation route, face OTP, server face verifier, finder decision route, status transitions, and notifications |
| Agreement/signature | Agreement creation, both signing participants, encrypted signature/photo handling, PDF archive, dispatch and item status updates |
| Email | Email provider selection, templates, queue/retry eligibility, action URL validation, and notification status |
| Scheduled behavior | Cron authorization, scheduler route, idempotency, due-state checks, and summary response |
| Private data | Encryption helper, all reads/decryptions, response projections, audit/export behavior, and account deletion |

The safest implementation approach is to follow one complete request path from page to route to helper and persistence, then inspect the reverse path that exposes the resulting state. Updating only a UI label or a database write can leave a stale or unsafe read path behind.

## 13. Further reading

- [AI, photos, and matching](ai-and-matching.md) for formulas, provider boundaries, and modality-specific pipelines.
- [Member workflows](member-workflows.md) for registration, claims, OTP, liveness, and handoffs.
- [Security and privacy](security-and-privacy.md) for authentication and sensitive-data handling.
- [Deployment and operations](deployment-and-operations.md) for replica-set and integration requirements.
- [Troubleshooting and contribution guide](troubleshooting-and-contributing.md) for diagnosis and maintenance practices.

# Troubleshooting and contributing

This guide helps developers and operators diagnose common failures without weakening the controls that protect private member data. It also provides a review sequence for changes that touch a feature with multiple dependent routes. When an error points to infrastructure, fix the configuration or provider path; do not make a failed integration look successful by suppressing the error.

## 1. Diagnostic principles

Begin with the narrowest observable failure:

1. What action did the member take?
2. Which route handled the action?
3. Was the request authenticated and authorized?
4. Did the route validate the payload and return a specific status?
5. Did a database transaction begin or commit?
6. Did the application create a notification record?
7. Did an external provider accept the request?
8. Did the member's browser receive and render the returned state?

These are separate checkpoints. For example, an item report may be saved while email delivery is queued; an email provider may accept a message that later goes to spam; a face model may initialize while a particular challenge frame fails liveness. Find the failed checkpoint before changing code.

Collect the request time, route, HTTP status, safe service reference, and provider status code where available. Do not copy passwords, OTP codes, claim proof, identity-document content, private addresses, decrypted OCR, or API keys into a bug report.

## 2. Local setup problems

### Node or package-manager version

The project uses the current Next.js package, which requires Node.js 20.9.0 or newer. Check `node --version` and `npm --version` before investigating a build error. Install dependencies with `npm ci` to reproduce the lockfile rather than changing package versions accidentally with an unconstrained install.

### Environment file missing

Database scripts read `.env.local` through Node's `--env-file` option. Copy `.env.example` to `.env.local` and set at least a valid `MONGODB_URI` and `AI_ENCRYPTION_KEY`. Restart the dev server after changing environment variables. Do not commit the local environment file.

### Prisma client or schema mismatch

Run:

```bash
npm run db:generate
npm run db:push
```

Confirm the target URI points to the intended development database before schema synchronization. The MongoDB database must support transactions. A local standalone `mongod` commonly fails transaction-dependent operations until configured as a replica set.

An error such as a missing collection/field may indicate that the database schema is behind the application code. Run `db push` against the correct database after checking backups and change scope. Do not run it blindly on production from an arbitrary developer machine.

### Database connectivity

Check the full connection path: URI syntax, URL-escaped credentials, network allowlist, DNS, TLS, database user roles, cluster health, and replica-set configuration. Check errors by classification and code, not by printing the connection string. A database outage can make login, session checks, dashboards, reports, and account creation unavailable.

## 3. Report and image-analysis problems

### Scan request rejected

Verify the member is signed in, the account is active, and the uploaded file is JPG, PNG, or WebP under 8 MB and within the decoded pixel limit. A file extension does not prove its actual format. Try a newly captured image and avoid unusually large panoramas.

### Groq key or model error

Photo analysis requires `GROQ_API_KEY`. Confirm the secret is present in the server runtime, contains no accidental spaces, and belongs to a provider project with vision access. `GROQ_VISION_MODEL` defaults in code, but provider model availability can change; verify the model's current availability and account limits. Restart the process after changing configuration.

### JSON or structured result error

The route expects a bounded JSON object. If a provider response is missing fields, contains invalid types, or cannot be parsed, the scan should be rejected and the member asked to retake the photo. Check the provider's raw response only in a controlled environment and redact sensitive image/OCR data before storing diagnostics.

Do not work around a schema failure by coercing arbitrary text into public item fields. Update the schema and prompt together and cover malformed, partial, and overlong provider results.

### Sensitive text rejected

The scanner may reject when a sensitive-text indicator is present but safe rectangles are missing or too broad. Ask the member to cover the text, move closer to the item, or retake a brighter and sharper image. Do not advise placing the unmasked source image into a public report or bypassing the mask gate.

### Scan token expired or already used

The scan token is short lived and consumed by report creation. If publication is delayed past 30 minutes or a previous submit consumed it, analyze the image again and resubmit. The token must belong to the same signed-in member; switching accounts should require a new scan.

### Report created, but no match/email appears

First confirm the item record is saved and inspect the match records. Matching follows report creation and can run after the response. Confirm an opposite-type public report is eligible, a candidate falls within the configured radius when coordinates exist, and the score is at least 30%. Strong member notifications require at least 60%. Email delivery is a separate channel; inspect the notification status and provider logs.

## 4. Matching and search diagnosis

### No candidate found

The matcher compares only eligible opposite-type reports from other reporters, considers at most 160 recent candidates, filters known distances outside the radius, discards scores below 30%, and keeps the best 12. It uses lexical Jaccard overlap and structured field agreements. Different terminology, sparse descriptions, different category values, missing distinguishing marks, and absent coordinates can lower the score.

Do not use the reported public location label as a proxy for coordinates; the algorithm uses latitude/longitude when present. A missing location does not automatically discard a candidate, but it contributes no proximity score.

### Candidate appears too high or too low

Check each component for the pair rather than reading only `confidence`. The current weights are documented in [AI, photos, and matching](ai-and-matching.md). Remember that category agreement contributes substantially and brand/color matches require both values. Marks use a set overlap, so repeated mention does not increase weight.

Before changing weights or thresholds, define a representative, consented validation dataset and measure false positives and false negatives. A handful of anecdotes are not sufficient to calibrate a percentage as a probability. Do not use claim approval outcomes to leak private evidence back into public descriptions.

### Zerg search did not return a result

Zerg search is bounded and limited to public report fields. It is not a full-text search across private claims, serial numbers, or OCR. Try a distinctive public term, category, or title fragment. If the member needs to provide hidden proof, direct them to the private claim form rather than expanding public search scope.

## 5. Claims and face-verification failures

### Email OTP was not received

Check the selected email provider, sender verification, delivery logs, spam folders, and the protected PDF attachment. The OTP is valid for five minutes. Claim OTP sending has an initial send plus three resends, and a cooldown applies. Avoid sending repeated codes until the member's current attempt expires or the cooldown allows it.

### PDF cannot be opened

The protected OTP PDF uses the member's registered mobile number as its password. The email explains which digits to use. Confirm the number on file without requesting that the member send it through support chat. If the profile number is invalid, the member should update it through the account workflow.

### Challenge cannot start

Confirm the account is active, the member has a supported profile photo showing one clear face, the email OTP was verified, and consent was accepted. In production, `FACE_MODEL_BASE_URL` must point to the public HTTPS origin and the `/human-models/` assets must be served from that origin.

### Challenge fails liveness or similarity

Ask the member to use a clear front-facing profile image, good lighting, one face in frame, and the requested movement sequence. The server checks a centered frame, both requested turns, a blink/eye-open sequence, embedding similarity, liveness signals, and frame confidence. A capture failure is not an administrator-approved bypass. Provide a manual support process for accessibility and camera limitations.

### Verification token expired or no longer matches

The token is short lived and single-use. The claim route binds it to the capture hash and saved profile-photo hash. If the profile photo changed, the challenge expired, or another request consumed the attempt, restart OTP and face verification.

## 6. Claims, agreements, and courier states

### Claim cannot be submitted

Check that the found report is public and still open, belongs to another member, and has no active claim. Confirm the selected lost report belongs to the claimant and is open. The request must contain valid private proof, courier consent, a current verification token, and the verified capture. Check encryption-key configuration and MongoDB connectivity if a generic persistence error appears.

### Finder cannot approve

The finder must own the found report. The linked lost report must belong to the claimant. The claim must still be pending and unexpired. Approval requires the face evidence, liveness timestamp, consent, and similarity threshold that were validated during claim creation. The route rechecks all of this inside a transaction; refresh and inspect current state before retrying.

### Agreement signature rejected

Only the designated giver or receiver can sign, and each signature slot is one-time. The agreement must remain pending, consent must be present, a valid signature image must be supplied, and participant imagery must be available according to the signing path. If optional location is provided, both latitude and longitude must be valid.

### Courier record remains queued

Queued means the application has not recorded a confirmed carrier booking. Check whether there is an active courier partner, whether address sharing was consented to, whether complete addresses are available, and whether both courier environment variables are set. The endpoint must return a real AWB. A network timeout, invalid response, range restriction, or missing provider must not be interpreted as a booked shipment.

Courier mode can be selected when coordinates are unavailable or a thunderstorm is reported. The weather lookup may itself be unavailable; inspect the decision record and provider logs before assuming the cause. Never manually mark an unconfirmed carrier booking as dispatched merely to clear the queue.

## 7. Email and scheduled-job problems

### Email provider says configured but delivery is missing

Check the adapter result, notification row, sender verification, DNS authentication, recipient spam filtering, and provider event log. “Configured” means credentials exist, not that an email was delivered. Some errors are retryable and queued; others are recorded as failed. Use the service reference to correlate without exposing the message contents.

### Queued notification remains queued

Confirm the maintenance scheduler is calling `/api/cron/maintenance` with the correct bearer header and secret. Check the route response and provider state. Only supported notification types can be rebuilt and retried from persisted data. If a promised photo attachment is unavailable, the retry path may keep the alert queued rather than send a misleading message without the image.

### Cron returns unauthorized

Compare the configured secret in the app and scheduler without printing it. Ensure the header is exactly `Authorization: Bearer <secret>`, that no proxy strips or modifies it, and that both use the same secret value. Rotate the secret if it has been pasted into a public support channel.

### Maintenance is not running

The app does not schedule its own maintenance route. Verify the hosting platform's schedule, timezone, URL, TLS, execution history, and timeout. Check `lastMaintenanceRunAt`, email queue size, support deadlines, and newsletter next-run settings after a successful run.

## 8. Geocoder and address issues

Check query length, provider key, API enablement, billing, rate limit, request timeout, and configured HTTPS URL. Google Maps results may be preferred when a key is available; otherwise the configured compatible geocoder path may be used. Do not use the public OSMF Nominatim endpoint for personal-location lookups; use a service whose terms permit the processing or a self-hosted alternative.

A coarse GPS fix can cause the app to withhold postal code rather than return an uncertain value. This is intentional. Ask the member to review address fields rather than treating a reverse-geocoded label as a verified legal address.

## 9. Safe incident handling

When a user reports account compromise, exposed claim evidence, leaked key, or unauthorized admin action:

1. Preserve access-controlled logs and record the time window and affected route.
2. Revoke active sessions or provider credentials as appropriate.
3. Rotate exposed secrets at their issuing provider and redeploy.
4. Determine whether private information was actually returned, emailed, logged, or retained by a provider.
5. Avoid copying affected raw data into the investigation ticket.
6. Escalate according to the operator's incident and legal-notification policy.
7. Verify remediation with a test account and a fresh session.

Do not delete logs or modify the database to make an incident disappear. Preserve evidence under restricted access and record any containment action.

## 10. Contributor workflow

### Scope the change

Before editing, identify the route or component that owns the behavior, the shared helpers it calls, and all routes that expose or mutate the same record. For a privacy-sensitive field, trace both write and read paths. For an enum/status transition, inspect every route that consumes that status.

### Keep changes focused

- Reuse existing validation, auth, encryption, notification, and location helpers where applicable.
- Avoid broad catches that hide failures or return success-shaped data.
- Preserve existing user-visible behavior unless the task explicitly changes it.
- Keep secrets out of code, tests, snapshots, logs, screenshots, and generated documentation.
- Avoid adding a new dependency for a one-off helper when the current stack already supports it.
- Make interface copy and API behavior agree about expiry, confirmation, and provider requirements.

### Validate

Use the smallest relevant command:

```bash
npm run build
```

For code where a focused existing test or type check is available, run that targeted check as well. The package manifest currently does not declare dedicated test or lint scripts, so do not report those as run unless a test runner has actually been configured and invoked. For documentation-only changes, check links, headings, Mermaid fences, word counts when requested, and whitespace; a production build is usually unnecessary unless documentation is checked during build.

Manual integration checks should use a staging database and test accounts. Do not run claims, courier booking, bulk email, deletion, or scheduled maintenance against production as a casual validation step.

### Documentation updates

Update the relevant guide whenever a change alters a public workflow, environment variable, provider responsibility, status threshold, retention behavior, or failure mode. Keep algorithm details synchronized with source constants and functions. If a behavior is a recommendation rather than code-enforced behavior, label it as operational guidance instead of stating it as an implementation guarantee.

### Pull request checklist

- [ ] Describe the issue and the expected member impact.
- [ ] Identify routes, helpers, data fields, and external services affected.
- [ ] Include validation performed and any provider dependencies.
- [ ] Explain privacy implications and data sent externally.
- [ ] Cover expired, replayed, duplicate, malformed, and unauthorized inputs where relevant.
- [ ] Confirm no secrets or private member records are included.
- [ ] Update relevant docs and screenshots only with safe test data.
- [ ] Confirm the change does not convert an AI suggestion into an ownership or delivery decision.

## 11. Documentation maintenance

Technical documentation is useful only when it tracks the implementation. When changing one of the following, update the corresponding reference:

| Code change | Documentation to revisit |
| --- | --- |
| Match weights, candidate limit, or radius | [AI and matching](ai-and-matching.md), project README algorithm section |
| Photo formats, image limits, or mask policy | [AI and matching](ai-and-matching.md), [security and privacy](security-and-privacy.md) |
| New LLM/provider or prompt input | [AI and matching](ai-and-matching.md), [deployment and operations](deployment-and-operations.md), security disclosure |
| OTP validity, retry limit, or PDF password rule | [Member workflows](member-workflows.md), [security and privacy](security-and-privacy.md) |
| Claim status or approval requirements | [Member workflows](member-workflows.md), [architecture](architecture.md) |
| Carrier contract or route policy | [Member workflows](member-workflows.md), [deployment and operations](deployment-and-operations.md) |
| Secret or environment variable | `.env.example`, [deployment and operations](deployment-and-operations.md) |
| Scheduled cleanup or retention | [Security and privacy](security-and-privacy.md), [deployment and operations](deployment-and-operations.md) |

When uncertain, inspect the implementation and report uncertainty rather than inventing a guarantee. A clear statement that a feature is optional, external, or not implemented is better than a confident but incorrect promise.

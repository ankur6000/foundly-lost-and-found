# Member workflows

This guide walks through the main member-facing lifecycle in Foundly: creating an account, publishing an item report, discovering a possible match, making a claim, and arranging a return. It also describes communication and administrative paths that influence these workflows. Exact page labels may change, but authorization, privacy, and state checks belong in the server routes and should remain consistent with the journey described here.

## 1. Account registration

Foundly is a database-backed application. A person needs a real account to create reports, claim items, or use account-specific services. The registration route validates the submitted values, requires member consent, stores a securely derived password for password-based sign-in, and creates a database session after account creation. Google sign-up can be used when the OAuth provider is configured; it does not turn a Google identity into an administrator role.

The registration form currently asks for name, email, phone, postal address fields, a profile photo, and a profile signature. Password-based registration requires at least ten characters with a letter and a number. The submitted email must already have a valid signup verification attempt. The one-time registration code is delivered in a protected PDF, with the mobile number used as the PDF password according to the registration flow. Google sign-up follows its own verified OAuth path.

The submitted profile photo is checked for an allowed image type and bounded size/dimensions, normalized, and encrypted before persistence. The signature is extracted and encrypted. The registration path records data consent and creates a session. It also attempts to send a private registration confirmation PDF; if email delivery is unavailable, the account response reports the delivery state rather than treating an email failure as a different member identity.

Do not treat signup-required profile fields as public profile information. For example, an address collected for account and handoff functions is not the location label automatically shown on a public item report.

## 2. Sign-in, sessions, and password recovery

Password hashes use Node's `scrypt` function with a random salt. A password is never stored in plaintext by the sign-in helpers. Login compares the derived value with the saved hash using a timing-safe comparison after checking that the encodings have expected structure.

Successful sign-in creates a random 32-byte session token. The database stores a SHA-256 hash of that token, not the bearer token itself. The browser cookie is HTTP-only, uses `SameSite=Lax`, is marked Secure in production, and expires after seven days. The session record retains its expiration and selected user-agent/device metadata. Server-rendered pages and API routes resolve the token by hash and check that the database record is still active.

Failed password attempts increment a counter. The login flow records a risk event after three unsuccessful attempts and can notify the account owner. A successful login evaluates current account risk before creating the session; blocked accounts are not allowed to continue through the ordinary member sign-in path.

Password recovery uses a one-time random token whose hash is stored in MongoDB. Existing unused reset tokens for the account are invalidated before a new one is created. The reset URL expires after one hour. The response text is intentionally the same whether an account is found or not, reducing email enumeration. If sending the link fails, the token is invalidated rather than leaving an unseen valid reset link in the database.

## 3. Creating a lost or found report

An active member creates a report as either `LOST` or `FOUND`, provides a concise title and description, chooses a category, and can add brand, color, condition, model information, distinguishing marks, location details, and event date. The form supports explicit claim-evidence requirements such as purchase proof, serial number, private description, original packaging, or a photo proof. These selections help frame later human review; they are not automatically evaluated as proof by the matching algorithm.

The report route requires an authenticated active account. It validates both coordinates together (latitude and longitude must either both be present or both be absent), validates all enumerated requirements, and constrains text lengths. Contact-like values are redacted from the public description before the report is persisted. Private serial numbers and hints use encrypted columns. Members should still avoid putting private contact details or unique identifiers in the public title, description, or location label.

### Photo scan is part of report publication

The current report route expects a valid scan token from the image-analysis route. A member first chooses and scans a JPG, PNG, or WebP item photo. The scan is tied to the signed-in member, expires, and may only be consumed once. The report route checks the analysis record and token hash, decrypts the temporary normalized masked image and tags, then saves the item in a transaction while consuming the scan. A member who waits past the token expiry or has already used it must scan again.

The member can edit AI-suggested fields before publishing. The scan does not decide the report type, create a public report automatically, or prove that the member owns a lost item. See [AI, photos, and matching](ai-and-matching.md) for the upload limits, sensitive-region masking and provider behavior.

Once saved, the item route returns the new item. Matching and related notices are started after the HTTP response, so the member can see the saved report before all downstream notification work finishes. A successfully saved report may therefore be visible even when optional email, AI matching, or provider delivery is delayed.

## 4. Finding and reviewing reports

Members can view report summaries and search public reports. Public queries are deliberately scoped to report fields intended for display; a public search should not return private hints, OCR text, claim evidence, exact profile addresses, or encrypted profile material. The Zerg search path uses a bounded number of user-provided terms and returns a bounded recent result set. It is not a private search across another member's identity or claims.

The dashboard may show a suggestion or a likely match. A match pairs a lost report with a found report and records the score components, but it does not change the report into proof of ownership. Members should compare the visible characteristics, date and broad location, then use claim-specific details in the secure claim flow. A score of 60% or higher is a likely-match threshold in the current matcher, not a calibrated probability. A score below that can still represent the same item, and a high score can still be wrong.

When a found report is created, Foundly may also notify members with open lost reports through a general found-item alert. This broader alert can exist even if no individual report pair reaches the strong-match threshold. In email, a photo attachment should come from the privacy-masked public derivative, not from an unmasked source image.

## 5. Claim submission

A claim starts from a public found report and a lost report owned by the claimant. The claimant must be signed in with an active account. The found item must still be public, available for claims, and reported by another member. The selected lost item must be a lost report owned by the claimant and not already closed or claimed. A member may not claim their own found item.

The secure claim form asks for private ownership proof, with bounded length, and requires the face-verification token and verified capture. This proof is kept for the finder to review and is not part of the public report. A claimant should provide a distinctive, non-public fact that can be compared with the item and avoid placing that information in Zerg messages or a public description. The claim route rejects a duplicate active pending claim by the same person for the same found item.

The claim is also constrained against races. Inside a transaction, the route re-checks that the found item has not been claimed, the lost report still belongs to the requester, and no active claim has appeared for the found item. It then verifies that the face challenge is current, unused, attached to the same captured image, and bound to the profile photo that was used during verification. The one-time verification record is consumed as part of claim creation.

The private proof is encrypted for later review and also receives an HMAC used for a protected equality check if required. The claim is set to pending and expires after 30 days. The found item moves to a claim-pending state, and both the finder and claimant are notified. Creating a claim does not approve it.

## 6. Email OTP and face challenge

### 6.1 Email verification

Before the live face check, the claimant requests and verifies a six-digit email code. The code is valid for five minutes. It is delivered in a PDF protected by the member's registered mobile number; the PDF tells the member how to enter the phone digits. OTP hashes are HMAC-based and compared with timing-safe equality. The send path allows an initial message plus three resends, with cooldown protection.

A verification attempt is bound to the member and expires. Start and verify actions require same-origin requests, active database-backed member status, and explicit consent. The client cannot skip the OTP step by submitting a chosen verification token: the server checks the token against a verified, unexpired attempt in MongoDB.

### 6.2 Live verification

After email verification, Foundly begins a five-frame camera challenge. The expected frames are a centered face, a turn toward one side, a turn to the opposite side, eyes closed/blink, and eyes open again. The challenge direction is supplied by the server attempt. Frames must be valid JPEGs and remain within route and per-frame size limits.

Server-side WASM inference checks that the saved profile photo and each challenge frame contain one clear face. It checks the prompted center and turns, confirms a blink or eye-open/closed transition, compares face embeddings, checks real/live model outputs, and checks confidence. At least two scored live frames must satisfy the configured face similarity threshold and two must pass the liveness threshold. A weak frame can lead to a retry; an invalid challenge or infrastructure failure must not be interpreted by the client as a pass.

The result stores challenge metadata and a capture hash. The claim creation route recomputes the capture and profile-photo hashes before it accepts the verification. This prevents attaching a previously valid challenge to another photo, account, or changed profile image.

The face check is a product workflow control, not a guarantee of legal identity or immunity from all presentation attacks. Operators should present the process clearly, obtain meaningful consent, avoid collecting extra biometric data, and provide a human support route for members who cannot complete the challenge.

## 7. Finder decision

The finder, not the claimant and not an AI model, makes the claim approval decision. The review route checks that the requester is the reporter of the found item, that the claimant is the owner of the linked lost report, and that the claim is still pending and within its expiry. It refuses approval if the required face/liveness record or consent is absent.

The finder should compare the submitted private details against the item and any evidence requested when the report was created. Foundly's user interface and notifications should not imply that a match score is the evidence. A valid live face confirms similarity to a saved profile image and liveness signals; it does not show that the claimant purchased, previously owned, or can legally claim the physical object.

If a finder rejects a claim, the route records the decision, clears retained face capture fields, updates relevant match/report status when there are no other pending claimants, and notifies the claimant. If the finder approves, the server rechecks state inside a transaction, ensures another claim was not already approved, and records the verified decision. Other pending claims for that found item are rejected when one is approved.

If a pending claim expires, the maintenance or decision workflow can mark it expired and clear retained face material. Expiry is a workflow deadline; it should not be described as a negative finding about the claimant.

## 8. Choosing a return mode

On approval, the route computes distance between found and lost report coordinates where available and checks current weather near the item locations. The code selects courier mode when the distance is unavailable, the distance is at least 100 metres, or thunderstorm weather is detected near a checked point. A thunderstorm can override the ordinary distance rule. Otherwise the route creates an in-person handoff.

Courier mode requires the claimant's courier-address-sharing consent and the reviewer's explicit consent to share pickup and delivery addresses. Complete profile addresses are needed for a courier route. A dispatch can be created as queued even when the carrier gateway is not configured; that queued state is not a booked shipment.

When a carrier is configured, the gateway sends a bearer-authenticated HTTPS request with the necessary pickup/delivery details. It marks booking successful only when the carrier returns a non-empty airway-bill number. A tracking URL is retained only if it is valid HTTPS. Requests outside the supported automatic booking range, a missing active courier, a provider timeout, an invalid response, or no carrier configuration leave the record queued or require administrator review rather than fabricating a carrier status.

The weather service is an external input. It checks a short-lived cache and requests the current Open-Meteo weather code for available coordinates. A weather outage yields an unavailable check, not a fabricated storm or a promise of safe travel. The configured courier rules and actual in-person meeting decisions remain subject to the members' consent and operating policy.

## 9. Handoff agreement and signatures

An approved claim creates a handoff agreement and a dispatch or collection record. The agreement snapshots the identities, item titles, and relevant photos at the time of agreement creation. Both participants have a separate signature slot. Only the recorded giver and receiver can sign, and each can sign once while the agreement remains pending.

A participant can draw a new signature or select their saved signature. Signature ink is normalized and encrypted. The signing request requires explicit acceptance of the handoff record and its IP/location capture terms. Optional coordinates must be supplied as a valid latitude/longitude pair. The signing path obtains the requester IP from recognized proxy headers only when it parses as an IP address, encrypts the stored value, and stores the consenting participant's optional location.

The agreement includes participant contact snapshots needed for the return record. The caller must be one of the two participants. A signature is rejected if the agreement is closed, the signer already filled their slot, the signature is malformed, or any required participant photo is unavailable. The signing route can use a profile photo or an uploaded participant photo; these media have size/type checks and are stored encrypted.

When both participants have signed, the agreement becomes complete and Foundly can generate a private PDF archive and send it as a required attachment. For in-person handoffs, the second signature updates the dispatch to delivered, marks the two reports returned, and confirms the match in the same transaction. Courier progress has its own status path and should follow actual carrier confirmation and delivery records.

## 10. Notifications and member communication

Notification actions can create an in-app record, an email record, or both. The email delivery status is tracked separately from the in-app notice. Member-facing messages use templates, generated service references, and action URLs based on `NEXT_PUBLIC_APP_URL`. Email URLs are validated against the configured application origin; invalid external destinations are not used as action buttons.

Transient provider failures may create queued notifications for supported retry scenarios. A maintenance run processes the email queue in bounded batches. The notification record includes user, channel, status, destination, template, title, message, related item/match IDs, and delivery time where available. Operators should use these records together with provider logs when investigating delivery.

Email is not the only communication path. Members can use in-app messages and support conversations. The support deadline helper can send reminders and close conversations if a member fails to reply by a configured deadline or if an administrative reply deadline passes with grace. Those policies can affect account risk state, so operators must configure them transparently and offer a support escalation path.

## 11. Complaints and support requests

The application accepts member complaints through supported UI routes and Zerg drafts. A complaint should be categorized and described with enough detail for review, but it should not contain a password, one-time code, full payment-card number, or unredacted identity-document number. Zerg must present a draft for explicit confirmation before filing.

Support threads have statuses that distinguish a member response being awaited from an administrator response being awaited. A system maintenance pass can send up to the configured reminder count, close an unanswered member thread when its deadline passes, mark it high priority, and apply an account-risk event. An overdue administrative response can also be auto-closed after the configured cutoff and grace period. These are operationally meaningful changes; the scheduler must run and the support settings must be understood before enabling the policy.

The administrator inbox is the human review surface for support and lower-scoring match suggestions. A model-generated admin email draft can help compose wording, but the administrator remains responsible for confirming the factual details and sending it.

## 12. Administrator responsibilities

Administrative routes should verify both role and target ownership. A member who is not an administrator should not gain access by changing a client-side route or ID. Conversely, an administrator console should not silently expose private member evidence to all account roles.

An administrator may review suggested matches, support messages, dispatches, complaints, risk events, and audit records. Exact powers depend on the route and current account status. The code's admin workflows should record consequential actions in the audit system and provide a service response that does not reveal unnecessary private details.

There is no safe default administrator password documented in this guide. Create a real account and grant administrative access only from a trusted operational process. Do not create a hard-coded account or leave bootstrap credentials enabled in a public deployment.

## 13. Workflow state boundaries

The following table summarizes meaningful distinctions without claiming to list every Prisma enum:

| State or record | Meaning |
| --- | --- |
| `SEARCHING` report | Open report eligible for candidate matching |
| `AI_MATCHED` report | At least one strong candidate has affected status; it is not an approved claim |
| `SUGGESTED` match | Retained lower-scoring candidate awaiting review |
| `NOTIFIED` match | Strong candidate notification was recorded |
| `PENDING` claim | Claim awaiting finder review within its expiry period |
| `APPROVED` claim | Finder approved after verification checks; a separate handoff remains |
| `PENDING` agreement | One or both participant signatures remain |
| `COMPLETED` agreement | Both participants signed the agreement |
| `QUEUED` dispatch | A collection/courier record exists but a carrier booking or next operational step is not yet confirmed |
| `DELIVERED` dispatch / `RETURNED` items | Handoff completion has been recorded through the appropriate in-person or courier path |

Never use one status as shorthand for a later event. A notified match is not a claim; an approved claim is not a delivered item; a queued dispatch is not a carrier booking.

## 14. Member workflow checklist

Before publishing a report:

- Confirm the report type and basic item details.
- Review the masked photo and remove any sensitive content the system could not confidently isolate.
- Keep unique identifiers and private claim details out of the public description.
- Choose a useful broad location label and verify any optional coordinates.
- Review the requirements that may help the finder assess a future claim.

Before submitting a claim:

- Choose the found item and one of your own active lost reports.
- Complete the email code and live face challenge in the Foundly flow.
- Enter a truthful, specific ownership detail in the secure claim form.
- Give courier-address-sharing consent only if willing to share the required profile address with an authorized carrier.
- Wait for the finder to make the decision; do not treat a score or assistant response as approval.

Before signing a handoff:

- Verify the item, participant, and return arrangement shown in the agreement.
- Read the consent for signature, IP, and optional location capture.
- Use a private, suitable meeting arrangement for in-person return.
- Confirm courier booking status with the actual tracking number when the return is shipped.
- Keep the completed agreement and service reference for future support.

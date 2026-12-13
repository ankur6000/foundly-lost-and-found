# AI, photos, and matching

This guide explains what Foundly's current AI and computer-vision features do, what data they receive, what they return, and how the deterministic report matcher uses structured fields. The word “AI” covers several distinct mechanisms here. A hosted generative model, a pretrained face detector, ordinary text normalization, and geographic distance calculations are not interchangeable. Treating them as one opaque “AI match” would misrepresent the product.

## 1. Design principles

Foundly uses models to assist with descriptions, visible item attributes, language interpretation, and selected verification steps. It keeps authority over data writes and workflow transitions in the server application.

The implementation follows these principles:

- **A model output is untrusted input.** Responses are parsed, bounded, and selectively scrubbed before being shown or stored.
- **A photo-analysis result does not publish by itself.** A member reviews the draft and submits it through an authenticated report route.
- **A model score is not a probability of ownership.** The lost/found matcher is a weighted heuristic, not a trained classifier.
- **A possible match is not a claim decision.** Only the item holder can approve the claim after the claimant completes the configured verification flow.
- **Private OCR is not a public description.** The scoring logic does not use raw extracted text; private hints and identifiers are not returned as public report fields.
- **Provider configuration has real consequences.** Sending a photo, PDF, or prompt to a hosted provider is an external data transfer and should be covered by the operator's disclosure and provider assessment.
- **Fallbacks are visible product boundaries.** The assistant has a non-model response path, but that does not make all LLM-backed actions available offline.

There is no training pipeline or custom learned lost/found classifier in the repository. The models are consumed through their documented request interfaces; the app does not fine-tune them on member reports.

## 2. Capability and provider map

| Feature | Configuration | Current role | Important boundary |
| --- | --- | --- | --- |
| Item-photo analysis | `GROQ_API_KEY`, optional `GROQ_VISION_MODEL` | Produces structured item tags, a public description, OCR text, and proposed sensitive-text boxes | Does not decide report ownership or publish the report |
| Zerg assistant | `GROQ_API_KEY`, optional `GROQ_MODEL` | Interprets conversation intent and writes a multilingual response or structured draft | Server routes validate actions; draft/report actions require confirmation |
| Image generation in Zerg | `GEMINI_API_KEY` | Generates an image when the member explicitly requests one | Receives the image prompt, not the item report image; separate from matching |
| Identity-document name scan | `GROQ_API_KEY` and/or `OPENAI_API_KEY` | Reads the holder's name from supported ID images/PDF pages for member review | Intentionally does not return the full document text or other ID fields |
| Face and liveness verification | `FACE_MODEL_BASE_URL` in production and bundled model assets | Checks a live challenge against the member's saved profile photo | Server-side check for a claim; not face search across item photos or accounts |
| Lost/found matching | `MATCH_RADIUS_KM` | Ranks opposite-type report pairs from structured report fields and text tokens | Deterministic scoring; no image embeddings or LLM-generated match score |

The defaults in the code and `.env.example` can change with model releases and provider availability. Operators should check provider account access and applicable usage limits rather than assuming a model name guarantees availability.

## 3. Item-photo analysis pipeline

### 3.1 Upload gate

The analysis route requires an authenticated member account that is allowed to create reports and a configured Groq key. The server accepts JPG, PNG, or WebP input, rejects empty files and files over 8 MB, and rejects images whose pixel dimensions exceed the route's limit. The image is rotated according to its metadata, resized within a 1600-by-1600 box without enlarging smaller images, and encoded as normalized JPEG before the model request.

These are server-side limits. Client-side file picker constraints can improve usability, but they must not replace the route checks. If adding a new image format or changing the byte/pixel thresholds, update the user-facing errors, privacy-mask path, storage path, and any route that serves the public derivative together.

### 3.2 Structured vision request

The vision prompt asks the model to describe only visible item information and return a JSON object with fields for category, brand, color, distinguishing marks, condition, public description, extracted text, a sensitive-text flag, and sensitive-region coordinates. It explicitly tells the model not to infer identity or ownership, not to copy personal text into public copy, and not to invent unreadable content.

The expected response is checked with a Zod schema. The schema limits string lengths, the number of distinguishing marks, and the number of proposed regions. Coordinates are normalized to a 0–1000 image-relative scale, clamped to that range, and rejected if their dimensions are too small to be meaningful. The input image is not used as a trusted metadata source for the final public listing; the member can provide corrections and the application continues to validate the report fields separately.

### 3.3 Public/private split and masking

When sensitive text is detected either by the model or by the server's fallback text checks, the route requires plausible mask regions. If the model flagged sensitive text but supplied no usable region, or the accumulated mask coverage exceeds the safety limit in the route, the scan is rejected. It does not publish an unmasked image on the assumption that the model probably meant something harmless.

For accepted regions, Sharp extracts the bounded rectangles, blurs them, and composites the blurred regions into a normalized JPEG derivative. Public text fields are sanitized to remove email addresses, phone-like numbers, long digit sequences, and sensitive OCR tokens when applicable. Raw OCR and structured scan metadata are encrypted and saved to a temporary pending-analysis record. The public image derivative is returned for the report flow; private extracted text is not included in the public report response.

The temporary analysis token is random, is stored as a hash, is scoped to the requesting user, and expires after 30 minutes. Item creation checks that the scan is unexpired and belongs to the member, consumes it transactionally, and encrypts OCR text into the item record for protected server-side use. An expired or already-consumed scan must be repeated. The temporary record is also eligible for cleanup by the maintenance route.

### 3.4 Photo-analysis flowchart

```mermaid
flowchart TD
    A["Member selects an item photo"] --> B["Authenticate and validate format, size, and dimensions"]
    B --> C["Rotate, resize, and normalize with Sharp"]
    C --> D["Call Groq vision model for structured JSON"]
    D --> E["Validate fields and bound proposed text regions"]
    E --> F{"Potential sensitive text?"}
    F -->|"No"| G["Prepare normalized public derivative"]
    F -->|"Yes and mask is usable"| H["Blur sensitive rectangles and sanitize public copy"]
    F -->|"Yes but mask is missing or unsafe"| I["Reject scan; ask member to retake or cover text"]
    G --> J["Encrypt temporary OCR and analysis; issue expiring token"]
    H --> J
    J --> K["Member reviews tags and report draft"]
    K --> L["Authenticated route consumes token and saves report"]
```

### 3.5 Error paths

The route distinguishes several recoverable failures:

- Missing Groq configuration returns a service-unavailable response.
- Unsupported or unreadable image data is rejected before use.
- Oversized files or pixel dimensions are rejected to constrain resource use.
- Invalid JSON or a response that fails schema validation requires a clearer or brighter photo.
- Ambiguous sensitive-text masking requires retaking the photo or covering the sensitive area.
- A provider authorization, missing-model, or rate-limit error produces a specific response rather than pretending analysis succeeded.

Do not weaken the sensitive-region failure path merely to increase successful upload rates. If a provider's box format changes, update and test the parser, coordinate transforms, and pixel extraction as a single change.

## 4. Zerg: language model and application actions

### 4.1 Conversational input

Zerg is an authenticated assistant route. It may read a bounded recent conversation history belonging to the current account and accepts a member message plus an optional response-language preference. Before the model receives the conversation, phone-like values are redacted; a number captured for an explicitly requested phone update is not supposed to be repeated into the model prompt. If an image-analysis token is attached, the route can retrieve structured visible tags for context but deliberately does not append private OCR text.

When Groq is configured, the route asks the text model for a JSON response with an intent and reply. The prompt describes supported actions and safety rules, including report drafting, public-report search, claim help/status, complaints, and limited profile updates. The response is still a model-generated proposal. The route parses it and performs per-action validation before it can create a database record or update a profile.

When the provider is unavailable or the response cannot be parsed, a local offline assistant response may be returned. That fallback does not provide equivalent natural-language intent extraction and should not be described as a fully offline AI system.

### 4.2 Intent and confirmation boundaries

The server validates report drafts using a dedicated schema and complaint drafts using their own input contract. A report draft is shown to the member and must be explicitly confirmed; it also needs an attached, valid photo scan token before the report can be saved. A complaint draft must be confirmed before it is filed. Profile edits are limited to allowed fields and require review for the applicable fields; the code has a narrow exception for an explicitly requested phone-number change after the member supplies the number.

Search requests are turned into a small set of terms and run against public reports only. The results are bounded and omit private hints, OCR, street addresses, and claim proof. Claim help directs the member to the secure flow; the model must not collect passwords, one-time codes, identity documents, or private proof in chat.

This split is important for reliability. Model prompts can change or the model may return malformed output. Server-side schemas, authorization, state transitions, and confirmation checks remain the actual gate for actions. A prompt instruction by itself is not access control.

### 4.3 Zerg message flowchart

```mermaid
flowchart TD
    A["Signed-in member sends message"] --> B["Redact phone-like values and load scoped history"]
    B --> C{"Groq text model available?"}
    C -->|"Yes"| D["Request JSON intent and localized response"]
    C -->|"No or error"| E["Return offline assistant response"]
    D --> F["Parse intent and validate action data on server"]
    F --> G{"Requested action"}
    G -->|"Public search"| H["Query bounded public report fields"]
    G -->|"Report or complaint"| I["Save a reviewable draft"]
    I --> J["Require explicit confirmation"]
    J --> K["Persist via authorized server workflow"]
    G -->|"Profile update"| L["Validate allowed fields and confirmation policy"]
    G -->|"Help or ordinary chat"| M["Return assistant response"]
```

### 4.4 Generated images are a separate feature

Image generation is activated only for an explicit image request. The chat interpretation step identifies that intent and provides an image prompt. The Gemini helper sends the prompt as text to the provider, sets provider-side storage to false in its request, and checks that the response contains valid base64 PNG data with an acceptable size and PNG signature. It returns a data URL for the chat response.

This flow does not send an uploaded item photo as an image-generation reference in the helper. It does not produce a verified item photo, proof of possession, or a match candidate. Generated images are conversational output and are not stored as report images by the item-report route.

## 5. Name OCR for identity-document review

The name-document scanner is purpose-limited: it asks for the holder's own printed name and a confidence value, and instructs the model not to return ID numbers, addresses, birth dates, or other personal data. The scan helper's result type contains the name, confidence, a document-type signal, and provider identity; it is not intended to expose the full source document.

For PDFs, the route can render up to the first three pages into images using local PDF.js and canvas processing, then normalize images for OCR. If Groq is configured, the OCR flow makes a primary and an independent verification pass with a high-contrast variant. If the two returned names disagree, or only one pass provides a name, the returned confidence is capped. When configured, OpenAI can be used as a fallback if the Groq image scan fails. OpenAI may also process supported PDFs directly in specific paths. A PDF password is used to decode the request in memory and is not intended to be persisted or logged.

The output is for member review and a separate confirmation or administrator process. A text-recognition result should not be interpreted as legal identity verification. Document image quality, layout, script, provider performance, and data-processing terms all affect the result.

## 6. Face matching and liveness are not report matching

The claim face verifier loads the Human package and TensorFlow.js WASM backend in Node. It loads the configured face detector, mesh, face descriptor, iris, antispoof, and liveness model assets from the same application's `/human-models/` origin. The route checks request origin, consent, active member status, token expiry, exact frame count, payload limits, and model origin; production model URLs must use HTTPS.

The challenge uses five JPEG frames: one centered face, turns in both directions in the requested order, a closed-eye/blink frame, and a final open-eye frame. Each frame must show one clear face. The implementation then compares descriptor embeddings from the centered, turn, and open-eye frames against the saved profile-photo embedding. At least two scored frames must meet the configured similarity threshold; the average of the two strongest scores must also meet the threshold. It separately requires at least two frames to pass the real/live signal threshold and checks that overall frame confidence is adequate.

The computed face similarity, timestamps, consent, challenge token hash, and image hashes are used to bind the verification attempt to a claim. The claim route compares the actual captured frame hash and profile photo hash, consumes the attempt once, and encrypts the retained capture image for the pending claim. The finder approval route checks the verification record again. The temporary claim capture is cleared on approval, rejection, or expiry paths in the claim workflow.

Face verification can fail for reasons such as poor lighting, multiple faces, a changed profile photo, a failed turn or blink, or unavailable model assets. It is not a guarantee against every spoofing technique, and it is not a general biometric search. Operators should treat model scores as one workflow condition alongside member consent, private ownership evidence, and human review.

## 7. Deterministic report matching

### 7.1 Candidate construction

When a report is saved, the matcher queries public reports of the opposite type with statuses that are still open for search (`SEARCHING` or `AI_MATCHED`). The query considers the newest 160 records and excludes reports from the same reporter when the current report has a reporter ID. The matcher does not load image pixels for a vision model; it reads structured fields and optional coordinates.

The text used for descriptive overlap includes title, description, category, brand, and color. The text tokenizer lowercases content, replaces punctuation that is not a Unicode letter, digit, or whitespace with spaces, splits on whitespace, and drops terms of two characters or fewer. It treats the remaining values as sets, so repeated occurrences of a word do not add repeated weight.

For two token sets `A` and `B`, descriptive overlap is Jaccard similarity:

`J(A, B) = |A ∩ B| / |A ∪ B|`

If either set is empty, the score is zero. This is lexical overlap, not semantic embedding similarity; synonyms, misspellings, multilingual descriptions, and different names for the same object can result in low overlap.

### 7.2 Structured attribute score

The matcher calculates:

- `categoryScore = 1` when trimmed, lowercased category values are equal, otherwise `0`.
- `brandScore = 1` when both brands exist and their trimmed, lowercased values are equal, otherwise `0`.
- `colorScore = 1` when both colors exist and their trimmed, lowercased values are equal, otherwise `0`.
- `markScore` as Jaccard overlap across user-provided distinguishing marks plus structured vision-tag marks.

The weighted attribute component is:

`visualScore = min(1, 0.34 × categoryScore + 0.24 × brandScore + 0.18 × colorScore + 0.24 × markScore)`

Although the persisted field and local variable use the name `visualScore`, the component is based on structured values. It is not computed from visual embeddings, pixel similarity, or a multimodal pairwise comparison. Raw OCR text is not included in the pair score.

### 7.3 Geographic score and overall formula

When both records include latitude and longitude, `distanceMeters` calculates a great-circle distance using the Haversine formula and an Earth radius of 6,371 km. The `MATCH_RADIUS_KM` environment value defaults to 50. Runtime handling clamps a finite configured radius to the range 1–500 km and falls back to 50 km if the value cannot be parsed as a finite number.

The location component is:

`locationScore = max(0, 1 - distanceMeters / radiusMeters)`

If coordinates are missing, the matcher assigns a null distance and a location score of zero. A missing location does not by itself reject a candidate; the radius filter rejects only when a distance is known and exceeds the radius.

The combined score is:

`confidence = min(0.99, 0.67 × visualScore + 0.28 × semanticScore + 0.05 × locationScore)`

The stored `semanticScore` is the lexical Jaccard score described above. It is not a vector-database result or an LLM judgment. The final value is capped at 0.99 so the interface should avoid showing it as absolute certainty.

### 7.4 Thresholds, sorting, and side effects

Candidates must be at least `0.30` (30%) and pass the radius check when distance is known. The remaining pairs are sorted in descending score and limited to the best 12. A score of `0.60` (60%) or above is considered a strong automatic match for status and notification purposes. Below that threshold, a new candidate remains a suggestion and may be sent to active administrators for review.

The matcher upserts a pair keyed by lost-item ID and found-item ID. It updates score components and distance when the pair is recalculated, but does not reopen terminal pair statuses such as `REJECTED`, `CONFIRMED`, `EXPIRED`, or `CLAIMED`. When a strong pair is found, the involved reports can move from `SEARCHING` to `AI_MATCHED`; the matcher records when member notification occurs so the same candidate is not notified on every run.

A separate found-report alert path informs members with active lost reports about a new found item. When a strong match is available, the report can receive a match-specific photo alert; other eligible lost-report owners may receive a general found-item notice. Emails with promised image attachments are queued or retried through persisted notification records rather than silently sent without the image.

### 7.5 Illustrative scoring example

Suppose two reports use the same normalized category, agree on brand, have different colors, and have distinguishing-mark overlap of `0.5`. Their attribute score is:

`visual = 0.34 × 1 + 0.24 × 1 + 0.18 × 0 + 0.24 × 0.5 = 0.70`

Assume the title/description/category/brand/color token sets have a Jaccard overlap of `0.40`, and the reports are one fifth of the configured radius apart. Their location score is `1 - 0.2 = 0.8`. The combined score before the cap is:

`0.67 × 0.70 + 0.28 × 0.40 + 0.05 × 0.80 = 0.622`

The retained score is therefore 62.2%, which reaches the current strong-match threshold. This arithmetic explains how the implemented weights combine; it does not imply that the pair has a 62.2% real-world chance of being the same object.

If either location is unknown, the location component becomes zero and the same pair would score 58.2%, which would remain a candidate suggestion rather than a strong match. This example also illustrates why a score can change when a member adds structured details or coordinates.

### 7.6 Limitations and responsible interpretation

The current matcher is intentionally simple and inspectable. It can miss real pairs when descriptions use different words, contains no learned synonyms, does not compare the image itself, and treats many attribute matches as exact equality. It can rank unrelated reports together when their common words are generic. The component weights are hand-set constants, not learned from labelled outcomes.

The location factor should not be interpreted as proof that an item was lost or found at a precise coordinate. The presence of coordinates changes ranking and radius filtering, while the public display uses a chosen location label. Missing coordinates reduce the score but still permit non-geographic candidate matching.

Do not change the threshold by looking only at a few attractive examples. Before adjusting weights, collect an appropriately consented, privacy-safe validation set, define relevant metrics, measure false positives and false negatives, and document the intended product tradeoff. An evaluation must not expose raw private hints or OCR. If new model-based pair scoring is introduced, it should be clearly separated from this existing heuristic, carefully validated, and presented as uncertain assistance rather than an ownership decision.

## 8. Provider and feature failure matrix

| Failure | Result in the application | Safe operator response |
| --- | --- | --- |
| Groq key missing for report analysis | Photo scan returns a configuration error; the report requires a valid analysis token | Configure the server key or keep photo-dependent report publication disabled |
| Groq returns invalid image JSON | Scan is rejected and the member is asked for a clearer photo | Inspect the configured vision model and its current response behavior; do not skip schema validation |
| Sensitive-region result is unreliable | Scan is rejected instead of publishing an unmasked image | Ask for a retake or manual covering of the sensitive area |
| Groq chat call fails | The assistant can provide a local fallback response, but model-backed intent actions are unavailable | Check provider status and key; do not claim a draft action was completed |
| Gemini image service rejects a request | Chat returns a generation error | Check model availability, quota, billing, and prompt constraints |
| OCR provider does not return a readable name | Name scan returns no usable result or a lower confidence | Route to the existing manual review process; do not guess the name |
| Face models fail to initialize | Claim face verification returns service unavailable | Verify the HTTPS model origin and model files; do not bypass face verification |
| Face challenge fails | The attempt is rejected or can be retried based on failure type | Improve framing/lighting and follow the requested movement; do not accept a client-only result |

## 9. Extending an AI path safely

Before adding another model or changing an existing prompt:

1. Identify the minimum data the provider needs. Avoid sending entire records when a small prompt or image is sufficient.
2. Document whether the input can contain personal data, location, OCR, claim evidence, or biometrics.
3. Keep secrets server-only and use request timeouts and provider error handling.
4. Constrain output with a schema, validate lengths and enumerations, and reject malformed output.
5. Keep private model output out of public response objects and model context unless the feature needs it.
6. Require member confirmation for material actions and enforce permissions in server code.
7. Test missing keys, provider timeouts, rate limits, invalid JSON, oversized payloads, and sensitive-content cases.
8. Record the model name and intended behavior in this guide and `.env.example`.

The application should remain usable where possible without optional AI. If a feature truly requires an AI provider—as report-photo analysis currently does—state that requirement clearly and return a useful error rather than synthesizing a success-shaped response.

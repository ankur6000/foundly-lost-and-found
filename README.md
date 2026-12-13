# Foundly

**A community lost-and-found platform for reporting items, discovering likely matches, and coordinating secure returns.**

Foundly is a full-stack web application built with Next.js, React, TypeScript, Prisma, and MongoDB. Members can publish lost and found reports, get explainable candidate matches, submit ownership claims, and arrange verified handoffs.

> Matching scores are suggestions to help people find one another. A score does **not** establish ownership: claims still require verification and the item holder's approval.

## ✨ Features

- **Lost and found reports** with item descriptions, categories, locations, and photos.
- **Explainable match suggestions** based on shared report details, distinguishing marks, and approximate location.
- **AI-assisted photo analysis** for visible item attributes and OCR, with sensitive text regions masked in public images.
- **Claims and secure handoffs**, including face/liveness checks, one-time codes, signed agreements, and dispatch records where configured.
- **Member accounts and administration** with notifications, support conversations, audit records, and account-risk controls.
- **Optional integrations** for email delivery, Google sign-in, geocoding, AI assistance, and carrier booking.

## 🧮 How matching works

Foundly compares a new public report with recent public reports of the opposite type (lost ↔ found). It first scores item details and descriptive terms, then applies a small proximity contribution. The result is a ranked candidate score—not a machine-learning probability.

### Score components

The implementation in `lib/matching.ts` computes:

1. **Descriptive overlap** — tokenizes titles, descriptions, categories, brands, and colors, then calculates Jaccard similarity:

   `J(A, B) = |A ∩ B| / |A ∪ B|`

   Tokens are lowercased, punctuation is removed, and terms of two characters or fewer are ignored.

2. **Attribute score** — combines exact normalized category, brand, and color agreement with Jaccard overlap across user-provided and AI-extracted distinguishing marks:

   `visual = 0.34 × category + 0.24 × brand + 0.18 × color + 0.24 × marks`

   Here, “visual” refers to structured attributes and marks; it is **not** a direct comparison of image pixels or image embeddings.

3. **Location score** — when both reports have coordinates, the score decreases linearly from `1` at the same point to `0` at the configured matching radius. Missing coordinates contribute `0`.

4. **Combined candidate score**:

   `confidence = min(0.99, 0.67 × visual + 0.28 × descriptive + 0.05 × location)`

### Candidate and notification thresholds

- The default radius is **50 km**, configurable with `MATCH_RADIUS_KM` and capped at **500 km**.
- Up to the **160 most recent** opposite-type public reports are considered; candidates outside the radius (when coordinates are available) are excluded.
- Scores below **30%** are discarded. The best **12** remaining candidates are retained.
- Scores of **60% or higher** are marked as likely matches and can notify the relevant members. Lower retained scores are suggestions routed for administrator review.
- A match notification is not claim approval. Ownership remains subject to the application's claim-verification and item-holder approval flow.

## 🛠️ Tech stack

| Area | Technology |
| --- | --- |
| Web application | Next.js App Router, React, TypeScript |
| Data and persistence | MongoDB, Prisma |
| Photo processing | Sharp; optional Groq vision analysis |
| Face verification | Human face models with server-side WASM verification |
| Email | Resend or Gmail SMTP |
| UI | Tailwind CSS, Framer Motion, Lucide |

## 🚀 Getting started

### Requirements

- Node.js **20.9.0 or newer**
- npm
- MongoDB Atlas or another MongoDB deployment configured as a replica set (transactions are required)

### Install and configure

1. Clone the repository and install dependencies:

   ```bash
   git clone https://github.com/ankur6000/foundly-lost-and-found.git
   cd foundly-lost-and-found
   npm ci
   ```

2. Copy `.env.example` to `.env.local`. In PowerShell:

   ```powershell
   Copy-Item .env.example .env.local
   ```

   Set `MONGODB_URI` to your database connection string and create a base64-encoded 32-byte `AI_ENCRYPTION_KEY`:

   ```bash
   openssl rand -base64 32
   ```

   Keep `.env.local` private; never commit secrets or expose server keys through `NEXT_PUBLIC_*` variables.

3. Generate Prisma Client and synchronize the MongoDB schema:

   ```bash
   npm run db:generate
   npm run db:push
   ```

4. Start the development server:

   ```bash
   npm run dev
   ```

5. Visit [http://localhost:3000](http://localhost:3000) and create an account.

> **MongoDB note:** MongoDB Atlas supports transactions. For local MongoDB, configure a replica set. Prisma's MongoDB workflow uses `db push`, not SQL migrations. Existing database records are not copied automatically.

## ⚙️ Configuration

`.env.example` documents the complete configuration. Core settings:

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | MongoDB replica-set connection string |
| `AI_ENCRYPTION_KEY` | Base64-encoded 32-byte key for encrypted private data |
| `NEXT_PUBLIC_APP_URL` | Public application origin used in links and OAuth setup |
| `FACE_MODEL_BASE_URL` | HTTPS application origin used to load face models in production |
| `MATCH_RADIUS_KM` | Candidate search radius in kilometres (default `50`, maximum `500`) |

Optional integrations:

- **Groq:** `GROQ_API_KEY` enables Zerg chat, item photo analysis/OCR, and assisted writing.
- **Gemini:** `GEMINI_API_KEY` enables Zerg image generation; provider availability and billing requirements apply.
- **OpenAI:** `OPENAI_API_KEY` enables supported PDF identity-document OCR.
- **Email:** configure Resend (`RESEND_API_KEY`, `RESEND_FROM_EMAIL`) or Gmail SMTP (`GMAIL_USER`, `GMAIL_APP_PASSWORD`).
- **Google sign-in:** configure `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
- **Geocoding:** configure `GOOGLE_MAPS_API_KEY` or a compatible `GEOCODER_BASE_URL` (and provider key if required).
- **Courier booking:** configure `COURIER_API_URL` and `COURIER_API_TOKEN` for a carrier integration. Without it, dispatches remain queued and are not described as carrier-confirmed.
- **Scheduled jobs:** configure `CRON_SECRET` and a host scheduler to call the cron routes with `Authorization: Bearer <CRON_SECRET>`.

Only configure integrations you intend to use. Check provider terms, privacy requirements, and potential usage charges before enabling them.

## 📜 Available commands

| Command | Description |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Create a production build |
| `npm run start` | Start the production server |
| `npm run db:generate` | Generate Prisma Client |
| `npm run db:push` | Synchronize the Prisma schema with MongoDB |

## 🔐 Privacy and safety

- Exact profile locations and contact details are private; public reports use a member-provided location label.
- Public report photos use privacy-masked derivatives. Image analysis attempts to detect and blur sensitive text regions before publication.
- Private OCR, profile media, claim evidence, signatures, and other sensitive values are encrypted using `AI_ENCRYPTION_KEY`.
- Device location is optional and requires browser permission. Review geocoder results before saving.
- AI-generated tags and match scores can be wrong. Review report details and use the claim process; do not treat AI output as identity or ownership verification.
- Never commit `.env.local`, provider credentials, database connection strings, or encryption keys.

## 🤝 Contributing

Contributions and bug reports are welcome. For changes, please keep privacy and claim-verification safeguards intact, describe the user-facing impact, and include relevant validation steps.

## 📄 License

No license file is currently included. Unless a license is added, the project is not granted an open-source license for reuse.

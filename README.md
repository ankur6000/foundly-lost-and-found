# Foundly

Foundly is a lost-and-found web application built with Next.js App Router, React, TypeScript, Prisma, MongoDB, Groq vision/chat, and transactional email providers.

## Database-backed operation

User profiles, sessions, items, image analyses, matches, claims, handoff agreements, complaints, notifications, support conversations, audit events, and automation settings are read from and written to MongoDB through Prisma. The application does not create sample users, sample reports, local demo accounts, or browser-persisted report drafts. Retired Foundly browser demo records are cleared from Foundly-prefixed browser storage when a page next loads.

Registration, sign-in, and both dashboards require a reachable MongoDB database. Administrator access requires a real account with the `ADMIN` role; there is no default administrator password. Register an account and promote it from a trusted machine as described below.

MongoDB must support transactions. MongoDB Atlas does; a local MongoDB deployment must run as a replica set. Prisma MongoDB setup uses `prisma db push`, not SQL migrations. Existing database records are not copied automatically; export and import them separately if they must be retained.

## Run with MongoDB

1. Create a MongoDB Atlas cluster or another MongoDB replica set. Create a database user and permit the application host to connect.
2. Copy `.env.example` to `.env.local` and set `MONGODB_URI` to the connection string for the `foundly` database. Keep credentials server-side and do not commit `.env.local`.
3. Set `AI_ENCRYPTION_KEY` to a base64-encoded 32-byte key. Generate one with:

   ```bash
   openssl rand -base64 32
   ```

4. Install dependencies, generate Prisma Client, and create or update the MongoDB collections and indexes:

   ```bash
   npm install
   npm run db:generate
   npm run db:push
   ```

5. Start the application:

   ```bash
   npm run dev
   ```

6. Open `http://localhost:3000`, register a member account, then promote the intended administrator account from a trusted terminal:

   ```bash
   npm run admin:promote -- admin@example.com
   ```

   Sign out and back in after promotion. The administrator sign-in page is `/admin/login`.

## Optional integrations

- `GROQ_API_KEY` enables Zerg chat, item image analysis, OCR, and assisted writing.
- With `GROQ_API_KEY` configured, Zerg defaults to matching replies to the latest message's language and writing style, including transliterated text; the language selector can override this.
- Chinese, Japanese, and Spanish are available for voice input and spoken replies. Speech playback and recognition depend on the browser and installed system voices.
- For a clearly requested phone-number change, Zerg asks only for a missing number and saves it immediately once supplied. Other profile changes still require review and confirmation.
- `GEMINI_API_KEY` enables Zerg image generation when the linked Google AI Studio project has image-generation quota. Nano Banana image models are not available on the Free Tier, so billing must be enabled; usage may incur charges. Zerg sends only the image prompt to Google, and generated images are temporary in chat and can be downloaded.
- `OPENAI_API_KEY` enables PDF identity-document OCR where supported.
- Email requires a configured Resend or Gmail SMTP provider.
- Google OAuth, a reverse geocoder or Google Maps Geocoding, face-model hosting, courier booking, and scheduled jobs each require provider credentials and URLs. Without a carrier booking integration, courier records remain queued and are not represented as carrier-confirmed shipments.
- `AI_ENCRYPTION_KEY` is required for encrypted private profile media, OCR text, claim evidence, signatures, and audit-sensitive data.

See `.env.example` for the full environment-variable list. Never expose server keys through `NEXT_PUBLIC_*` variables.

## Scheduled jobs

Configure the host scheduler to call the cron routes with `Authorization: Bearer <CRON_SECRET>`. Recurring reminders, queued email retries, account maintenance, and newsletter delivery run only when a scheduler is configured and MongoDB is available.

## Privacy and location

Exact profile locations and contact details are private. Public item reports use the submitted public location label and a privacy-masked image. Device location is optional and requires browser permission; review geocoder output before saving.

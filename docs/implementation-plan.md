# FrameFlow Implementation Plan & Architecture Record

## 1. Environment & Stack Alignment

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4 (CSS-first `@theme` design tokens, dark-first + optional light theme).
- **Backend:** Express (`server.ts`) running Vite middleware in development and serving compiled `dist/` assets in production.
- **Database:** PostgreSQL via Google Cloud SQL with Drizzle ORM (`src/db/schema.ts`, `src/db/index.ts`, `src/db/drizzle.config.ts`).
- **Authentication:** Firebase Authentication (Google Sign-In out of the box via OAuth + optional Email/Password when enabled in Firebase Console) with server-side ID token verification (`firebase-admin`).
- **Image Processing:** Browser Web Worker (`src/workers/imageProcessor.worker.ts`) using `OffscreenCanvas` with automatic main-thread Canvas fallback (`src/lib/imageEngine.ts`).
- **Object Storage:** Modular S3-compatible presigned URL adapter (`src/server/storage.ts`) supporting Cloudflare R2 / S3 when credentials are provided, with graceful client-only export fallback.
- **Billing:** Modular Stripe & Paystack checkout/portal/webhook verification (`src/server/billing.ts`) with raw-body HMAC/Stripe signature verification and `processed_webhook_events` idempotency.

## 2. Database Schema

- `users`: Firebase UID, email, display name, locale, currency, theme preference, default output format/quality, `planTier`, `premiumUntil`.
- `image_batches`: Batch ID, owner FK, status, preset ID, settings snapshot JSON, counts, total input/output bytes.
- `image_assets`: Asset ID, batch FK, owner FK, original/output filenames, dimensions, formats, byte sizes, private `storageKey`, retention `expiresAt`.
- `usage_events`: Idempotent monthly metered records (`idempotencyKey`, `periodKey`, `imageCount`).
- `subscriptions`: Provider (`stripe` | `paystack`), customer ref, subscription ref, status, period bounds, `cancelAtPeriodEnd`.
- `processed_webhook_events`: Unique `externalEventId` to guarantee idempotent webhook handling.
- `audit_logs` & `contact_messages`: Security audit trail and contact form persistence.

## 3. Core User Journeys & Acceptance Criteria

1. **Image Preparation Workflow:** Magic-byte validation -> batch queue -> preset/custom dimensions -> Crop/Fit + padding + background -> Web Worker processing -> split-view visual comparison with verified byte savings -> individual & ZIP export.
2. **Account & Usage Sync:** Authenticated users sync preferences, record batch metadata and metered usage atomically in PostgreSQL, retrieve or delete saved assets, and export/delete account data.
3. **Billing & Entitlements:** Server-side `User.premiumUntil` entitlement updated only after verified webhook or provider session retrieval.

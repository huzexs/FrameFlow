# FrameFlow — Permanent Engineering Context

This document is the authoritative engineering handover for **FrameFlow**. It records the verified architecture, technical decisions, milestone status, and open dependencies directly observed in the repository so any future engineering session can continue without prior conversation history.

---

## A. Product Vision

FrameFlow is a globally accessible, privacy-first batch image preparation and optimization platform designed for creators, social media managers, editorial teams, and e-commerce merchants. Rather than acting as a single-image toy resizer, FrameFlow provides a repeatable production workflow: binary magic-byte upload validation, channel-oriented publishing presets with transparent aspect-ratio specifications, proportion-safe Cover cropping and Fit padding with custom backgrounds, off-thread Web Worker encoding with default EXIF/GPS metadata removal, interactive before-and-after inspection with byte-delta reporting, and batch ZIP archiving with a JSON manifest.

Long-term, FrameFlow targets parity across desktop browsers, mobile browsers, installable Progressive Web Apps (PWAs), and native Android (Google Play) and iOS (App Store) distributions—all powered by one shared React/TypeScript frontend and browser-speed image-processing core.

---

## B. Actual Technical Architecture

Verified directly from `package.json`, `server.ts`, `vite.config.ts`, `src/`, and `public/`:

- **Frontend:** React `19.0.1`, TypeScript `^7.0.2`, Vite `8.3.0`, Tailwind CSS `^4.3.3` (`@tailwindcss/vite`), `lucide-react` `^0.546.0`, and `motion` `^12.23.24`. Client-side routing is managed in `src/context/AppContext.tsx` across 13 routes (`/`, `/features`, `/pricing`, `/help`, `/privacy`, `/terms`, `/contact`, `/auth`, `/workspace`, `/dashboard`, `/history`, `/billing`, `/settings`).
- **Backend:** Express `^4.21.2` (`server.ts`) running via `tsx` (`^4.21.0`) on port `3000` with `trust proxy` enabled, security headers (`X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`), `zod` (`^4.6.7`) payload validation, an in-memory per-IP/path rate limiter (`src/server/rateLimit.ts`), raw-body webhook endpoints, and a fail-closed retention cleanup endpoint (`POST /api/cron/cleanup`). In development, `server.ts` mounts Vite middleware with `hmr: false, ws: false` and stubs `/@vite/client`'s WebSocket transport so proxied cloud preview environments do not raise WebSocket errors.
- **Database:** Google Cloud SQL PostgreSQL (`us-west1`, `pg` `^8.23.1`) accessed via Drizzle ORM `^0.45.4` and `drizzle-kit` `^0.31.11` (`src/db/index.ts`, `src/db/schema.ts`, `src/db/drizzle.config.ts`). Eight tables are defined: `users`, `image_batches`, `image_assets`, `usage_events`, `subscriptions`, `processed_webhook_events`, `audit_logs`, and `contact_messages`.
- **Authentication:** Firebase Authentication (`firebase` `^13.4.0`) on the client (`src/lib/firebase.ts`, configured via `firebase-applet-config.json`) paired with `firebase-admin` (`^14.5.1`) on the server (`src/lib/firebase-admin.ts`, `src/server/authMiddleware.ts`). Protected `/api/*` routes require `Authorization: Bearer <idToken>`, verified server-side via `adminAuth.verifyIdToken()`, which also resolves or provisions the corresponding PostgreSQL user row.
- **Image Processing:** Off-thread Web Worker (`src/workers/imageProcessor.worker.ts`) using `createImageBitmap` and `OffscreenCanvas`, orchestrated by `ImageProcessingPool` in `src/lib/imageEngine.ts` with automatic main-thread HTML `<canvas>` fallback. Upload validation (`src/lib/imageValidation.ts`) checks binary magic bytes (`JPEG`, `PNG`, `WebP`) before decoding. Batch exports package outputs and `manifest.json` using `jszip` (`^3.10.2`) in `src/lib/zipExport.ts`.
- **PWA & Offline Architecture:** `vite-plugin-pwa` `^2.0.0` and `workbox-window` `^7.4.1` configured in `vite.config.ts` (`registerType: 'prompt'`, `manifest: false`) using `public/manifest.webmanifest` and a full brand icon set (`public/icon.svg`, `public/pwa-192x192.png`, `public/pwa-512x512.png`, `public/pwa-maskable-512x512.png`, `public/apple-touch-icon.png`, `public/favicon.ico`). Workbox precaches app-shell assets and local sample pack images while enforcing `NetworkOnly` for `/api/*`, `/__*`, Firebase Auth/Firestore hosts, Stripe, Paystack, and S3/R2 URLs. `src/lib/offlinePolicy.ts` enforces safe offline degradation without elevating unverified paid entitlements.
- **Storage:** S3-compatible / Cloudflare R2 presigned URL adapter (`@aws-sdk/client-s3` `^3.1182.0`, `@aws-sdk/s3-request-presigner` `^3.1182.0` in `src/server/storage.ts`). Objects are strictly scoped to `users/<uid>/batches/<batchId>/<assetId>.<ext>`. When `S3_*` environment variables are unset, batches gracefully record `storageProvider: 'client_only'` and `storageKey: null`.
- **Billing:** Dual modular checkout/portal/webhook integration in `src/server/billing.ts` and `src/lib/billingDomain.ts` supporting Stripe (`stripe` `^23.2.0`) and Paystack. Entitlements (`User.planTier`, `User.premiumUntil`) are updated exclusively after server-side webhook signature verification (`processed_webhook_events` idempotency) or verified checkout session lookup.
- **Deployment Infrastructure:** Single Node/Express server listening on `0.0.0.0:3000`, designed for Google Cloud Run with `npm run build` producing `dist/` and `npm start` serving static assets and API routes.

---

## C. Architectural Decisions

The following choices are established and must not be altered without strong technical justification:

1. **Single Shared Core & Image Engine:** Desktop web, mobile web, PWA, and future native wrappers share one React codebase and one Web Worker/`OffscreenCanvas` image engine. Do not fork separate mobile/desktop image pipelines.
2. **Server-Authoritative Security & Quotas:** Firebase ID tokens must always be verified server-side via `firebase-admin`. Database queries for batches, assets, and exports must remain scoped by authenticated `userId` / `uid`. Plan entitlements and quotas are enforced server-side.
3. **Zero-Cache Boundary on Sensitive Traffic:** Service worker caching must never store `/api/*`, authentication traffic, billing endpoints, or presigned private storage URLs (`src/lib/pwaPolicy.ts`, `vite.config.ts`).
4. **Magic-Byte Validation:** Input files are validated by binary header signature rather than trusting filename extensions or browser MIME labels.
5. **Graceful Optional Integration Degradation:** Missing S3/R2, Stripe, Paystack, or `CRON_SECRET` credentials disable only those server features cleanly without blocking local image processing, guest usage, or offline PWA functionality.

---

## D. Completed Milestones

### Foundation & Core Web Application
- **Implemented and tested:** Full-stack React + Express + Drizzle PostgreSQL application; 13 routes; magic-byte validation, Web Worker processing, Canvas fallback, Cover/Fit geometry, comparison inspector, individual & ZIP+manifest export; unit tests (`npm test`, 23 passing tests across `billingDomain`, `imageValidation`, `offlinePolicy`, `pwaPolicy`, `storageAndBilling`).
- **Implemented but not fully verified live:** Cloud SQL persistence and `/api/*` auth flows are wired and audited in code, while Email/Password sign-in requires enabling the provider in Firebase Console, and Stripe/Paystack/S3-R2 flows await external account credentials.

### Milestone 1 — Mobile UX & Offline Processing Hardening
- **Implemented and tested:** Mobile-first Workspace ordering (dropzone -> queue -> essential settings + collapsible advanced controls -> comparison/results), sticky mobile batch/ZIP action bar, 44px touch targets, stacked mobile cards on `/features` and `/history`, safe-area inset handling, `OfflineIndicator`, and `offlinePolicy.ts` preflight/cap logic.

### Milestone 2 — Installable Progressive Web App (PWA)
- **Implemented and tested:** Valid `public/manifest.webmanifest`, full icon suite, Workbox precache + strict `NetworkOnly` rules, `usePWAInstall` hook + iOS Safari manual install dialog (`PWAInstallButton`), batch-aware `ServiceWorkerManager` update banner, verified service worker activation, and clean dev-mode proxy compatibility (`/@vite/client` WebSocket stub in `server.ts`).

### Not Implemented / Deferred (Outside Milestones 1–2)
- Native Capacitor project generation (`android/`, `ios/`).
- Native mobile authentication flows (avoiding WebView popup OAuth).
- Native filesystem/share sheet plugins and native mobile in-app billing (Google Play Billing / Apple StoreKit).
- Active S3/R2 object storage bucket credentials in runtime secrets.

---

## E. Outstanding Issues and Dependencies

1. **Persistent Cloud Image Storage:** S3/R2 adapter is implemented in `src/server/storage.ts`, but runtime `S3_*` credentials are not configured; exports currently default to `client_only` browser downloads.
2. **Live Authentication Verification:** Google Sign-In works via `firebase-applet-config.json`; Email/Password sign-in requires enabling that provider in Firebase Console, and live production domain allowlisting must be maintained.
3. **Live Billing Verification:** Stripe and Paystack checkout, portal, and webhook handlers require sandbox/live keys (`STRIPE_*`, `PAYSTACK_*`) before live end-to-end transaction verification can occur.
4. **Production Environment Configuration:** `APP_URL`, `CRON_SECRET`, `CORS_ALLOWED_ORIGINS` (introduced in Milestone 3), storage keys, and billing secrets must be populated in production secrets.
5. **Physical Android & iOS Testing:** Behavior on physical Android devices (Chrome/WebView) and iOS devices (Safari/WKWebView) has not been tested yet.
6. **Native Authentication & Filesystem Integration:** Firebase `signInWithPopup` is incompatible with native WebViews; native builds will require dedicated native auth and filesystem adapters in a later milestone.
7. **Native Store Billing:** Google Play Billing and Apple StoreKit are outside web Stripe/Paystack flows and remain future work.

---

## F. Current Milestone and Future Roadmap

- **Current Milestone (Milestone 3 — Platform Abstraction & Engineering Continuity):**
  Establish this permanent project context, implement a lightweight runtime platform abstraction layer (`web`, `pwa`, future `capacitor-android`, `capacitor-ios`), centralize API base URL resolution (`VITE_API_BASE_URL`), add explicit Express CORS origin enforcement (`CORS_ALLOWED_ORIGINS`), introduce clean frontend adapters for authentication, file export/sharing, and external navigation/checkout redirects, document contracts in `docs/PLATFORM_ADAPTERS.md`, and run full build/type/unit/browser regression checks.
- **Future Roadmap (Milestone 4+):**
  Capacitor shell integration, native authentication adapter (avoiding popup auth in WebView), native filesystem/share plugin adapter, physical Android/iOS QA, and mobile store billing integration.

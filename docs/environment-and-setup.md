# FrameFlow Infrastructure & Environment Configuration

This document separates **provisioned infrastructure** from **integrations that require external account credentials**, and lists exact setup steps for each optional credential.

---

## 1. Infrastructure Already Provisioned & Active

| Component | Status | Implementation | Notes |
| --- | --- | --- | --- |
| **PostgreSQL Database** | Provisioned | Cloud SQL (`ai-studio-d7c6bb39`, `us-west1`) + Drizzle ORM (`src/db/schema.ts`) | Runtime uses platform-injected `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`. All 8 tables are migrated and verified. |
| **Authentication** | Provisioned (Google) | Firebase Auth (`firebase-applet-config.json`) + `firebase-admin` middleware (`src/server/authMiddleware.ts`) | Google Sign-In works immediately. Enable Email/Password in Firebase Console if email registration is also desired. |
| **Web & API Server** | Provisioned | Express + Vite (`server.ts`) | Serves React SPA, REST endpoints, raw-body webhook handlers, and fail-closed cron endpoint on port `3000`. |
| **Image Engine & ZIP** | Provisioned | Web Worker (`src/workers/imageProcessor.worker.ts`) + Canvas fallback + `jszip` | Magic-byte validation, resize, crop/fit, padding, compression, metadata removal, and ZIP bundling run directly in browser. |

---

## 2. Integrations Implemented & Waiting on External Credentials

These integrations are fully wired in code and cleanly stay disabled until you supply credentials in your server environment (or AI Studio Secrets panel).

### A. S3-Compatible Object Storage (Cloudflare R2 or AWS S3)
Used for persisting processed exports under user-scoped private keys (`users/<uid>/batches/<batchId>/<assetId>.<ext>`) with time-limited presigned URLs (`src/server/storage.ts`).

**Required variables:**
- `S3_ENDPOINT` — For Cloudflare R2: `https://<YOUR_CLOUDFLARE_ACCOUNT_ID>.r2.cloudflarestorage.com` (leave blank for standard AWS S3)
- `S3_REGION` — `auto` for Cloudflare R2, or AWS region such as `us-west-2`
- `S3_BUCKET` — Private bucket name (e.g., `frameflow-exports`)
- `S3_ACCESS_KEY_ID` — API Token / IAM Access Key with object read/write/delete permissions on that bucket
- `S3_SECRET_ACCESS_KEY` — Corresponding secret key
- `STORAGE_RETENTION_DAYS` — Optional retention window in days (defaults to `30`)

**Provisioning steps (Cloudflare R2 example):**
1. Create a **private** R2 bucket in Cloudflare Dashboard (do not enable public bucket URL access).
2. Under **Bucket Settings → CORS Policy**, allow `PUT` and `GET` from your `APP_URL` origin with `Content-Type` header allowed.
3. Generate an **R2 API Token** scoped to **Object Read & Write** for that specific bucket.
4. Set the 5 `S3_*` variables in server secrets and restart the server.

### B. Stripe Billing (Test/Sandbox First)
Used for Pro monthly subscriptions (`src/server/billing.ts`, `POST /api/billing/checkout`, `POST /api/billing/portal`, `POST /api/webhooks/stripe`).

**Required variables:**
- `STRIPE_SECRET_KEY` — From Stripe Dashboard → Developers → API Keys (use `sk_test_...` first)
- `STRIPE_PRO_PRICE_ID` — Recurring monthly Price ID (`price_...`) for the Pro plan
- `STRIPE_WEBHOOK_SECRET` — Signing secret (`whsec_...`) for webhook endpoint `https://<APP_URL>/api/webhooks/stripe` listening to:
  - `checkout.session.completed`
  - `customer.subscription.updated`
  - `customer.subscription.deleted`
  - `invoice.payment_failed`

### C. Paystack Billing (Sandbox First)
Alternative/regional payment provider (`src/server/billing.ts`, `POST /api/webhooks/paystack`).

**Required variables:**
- `PAYSTACK_SECRET_KEY` — From Paystack Dashboard → Settings → API Keys & Webhooks (use `sk_test_...` first)
- `PAYSTACK_PRO_PLAN_CODE` — Plan code (`PLN_...`) for monthly Pro billing
- Set Paystack Webhook URL to `https://<APP_URL>/api/webhooks/paystack`

### D. Scheduled Retention Cleanup (`CRON_SECRET`)
Used by `POST /api/cron/cleanup` (fail-closed if unset or under 16 characters).
- `CRON_SECRET` — Generate a random 32+ character token (e.g. `openssl rand -hex 32`) and send as `Authorization: Bearer <CRON_SECRET>` from Cloud Scheduler.

### E. Optional Email/Password Sign-In
Google Sign-In is active now. To enable email/password sign-in, registration, and password resets:
1. Open **Firebase Console → Project `responsive-slate-kghtt` → Authentication → Sign-in method**.
2. Enable the **Email/Password** provider.

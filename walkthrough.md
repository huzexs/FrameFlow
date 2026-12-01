# Security Summary

**Reviewed Files**: 22
**Issues Resolved**: 0

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `src/lib/env.ts`, `server.ts`, `.env.example` | Database, object storage, Stripe, Paystack, and cron credentials are read strictly from server-side `process.env` without `VITE_` prefixes and are never bundled into `dist/`. `/api/public/config` returns only boolean capability flags. |
| Firebase Authentication | `src/server/authMiddleware.ts`, `src/lib/firebase-admin.ts` | Every protected `/api/*` route validates the `Authorization: Bearer` ID token server-side with `firebase-admin` before resolving or provisioning the user row in PostgreSQL. |
| User Scoping & Access Control | `src/db/batches.ts`, `server.ts` | Batch listings, asset downloads, asset deletions, batch deletions, and account exports filter queries by both resource ID and the authenticated `req.dbUser.id`. Storage keys submitted to `/api/batches` must match the caller's `users/<uid>/` prefix. |
| Database Queries | `src/db/users.ts`, `src/db/batches.ts`, `src/db/subscriptions.ts` | All PostgreSQL queries use Drizzle ORM parameterized bindings (`eq`, `and`, `inArray`, `lt`) with transactions for metered quota deduction and subscription updates. |
| Upload Validation | `src/lib/imageValidation.ts`, `src/lib/imageEngine.ts` | Uploaded files are checked against JPEG (`FF D8 FF`), PNG (`89 50 4E 47`), and WebP (`RIFF....WEBP`) binary magic bytes and decoded for valid dimensions before entering the queue, plus plan file-size and batch-count limits. |
| Webhook Verification & Idempotency | `server.ts`, `src/server/billing.ts`, `src/lib/billingDomain.ts` | Stripe (`/api/webhooks/stripe`) and Paystack (`/api/webhooks/paystack`) endpoints parse raw JSON bodies, verify cryptographic signatures (`constructEvent` and constant-time HMAC-SHA512), and record `externalEventId` in `processed_webhook_events` to prevent duplicate processing. |
| Scheduled Cleanup & Rate Limiting | `server.ts`, `src/server/rateLimit.ts` | `POST /api/cron/cleanup` fails closed (`503`) unless `CRON_SECRET` (>=16 chars) matches via `crypto.timingSafeEqual`. Public/sensitive routes apply per-IP sliding rate limits. |

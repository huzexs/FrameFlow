# FrameFlow Deployment & External Services Guide

## 1. Required Platform Services

### PostgreSQL (Cloud SQL)
Runtime database connection variables (injected automatically by Cloud SQL runtime):
- `SQL_HOST`
- `SQL_USER`
- `SQL_PASSWORD`
- `SQL_DB_NAME`

Schema migration variables:
- `SQL_ADMIN_USER`
- `SQL_ADMIN_PASSWORD`

Apply schema changes via:
```bash
npx drizzle-kit push --config=src/db/drizzle.config.ts
```

### Firebase Authentication
Client and Admin SDK read `firebase-applet-config.json`.
- **Google Sign-In:** Configured via OAuth client in `firebase-applet-config.json`.
- **Email/Password Sign-In:** If you wish to allow email/password registration and password reset alongside Google Sign-In, enable the **Email/Password** provider inside **Firebase Console -> Authentication -> Sign-in method**.

## 2. Optional Production Integrations

### Object Storage (Cloudflare R2 or AWS S3)
To persist processed exports beyond the user's browser session:
- `S3_ENDPOINT` (e.g., `https://<account_id>.r2.cloudflarestorage.com`)
- `S3_REGION` (`auto` for R2)
- `S3_BUCKET`
- `S3_ACCESS_KEY_ID`
- `S3_SECRET_ACCESS_KEY`
- `STORAGE_RETENTION_DAYS` (default `30`)

Configure CORS on your R2/S3 bucket to allow `PUT` and `GET` requests from your `APP_URL` origin.

### Billing Providers (Test/Sandbox First)
Configure one or both providers via server environment variables:

**Stripe:**
- `STRIPE_SECRET_KEY` (`sk_test_...` for sandbox)
- `STRIPE_PRO_PRICE_ID` (`price_...`)
- `STRIPE_WEBHOOK_SECRET` (`whsec_...`) pointing to `POST /api/webhooks/stripe`

**Paystack:**
- `PAYSTACK_SECRET_KEY` (`sk_test_...` for sandbox)
- `PAYSTACK_PRO_PLAN_CODE` (`PLN_...`) pointing webhook to `POST /api/webhooks/paystack`

Set `APP_PRIMARY_BILLING_PROVIDER` to `stripe` or `paystack`.

### Scheduled Retention Cleanup
Set `CRON_SECRET` (minimum 16 random characters) and configure a Cloud Scheduler job calling:
```http
POST /api/cron/cleanup
Authorization: Bearer <CRON_SECRET>
```

## 3. Build & Run Commands

```bash
npm install
npm test
npm run lint
npm run build
npm start
```

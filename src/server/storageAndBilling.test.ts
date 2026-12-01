import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPrivateObjectKey } from './storage';
import { getCapabilityFlags } from '../lib/env';
import { createRateLimiter } from './rateLimit';

test('buildPrivateObjectKey scopes object keys strictly inside user prefix and strips traversal', () => {
  const key = buildPrivateObjectKey({
    userUid: 'uid/../admin',
    batchId: 'batch-01/../../etc',
    assetId: 'asset_99',
    extension: 'webp',
  });
  assert.equal(key.startsWith('users/'), true);
  assert.equal(key.includes('..'), false);
  assert.equal(key, 'users/uidadmin/batches/batch-01etc/asset_99.webp');
});

test('getCapabilityFlags cleanly disables unconfigured optional providers without crashing', () => {
  const originalS3Bucket = process.env.S3_BUCKET;
  const originalStripeKey = process.env.STRIPE_SECRET_KEY;
  const originalPaystackKey = process.env.PAYSTACK_SECRET_KEY;

  delete process.env.S3_BUCKET;
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.PAYSTACK_SECRET_KEY;

  const flags = getCapabilityFlags();
  assert.equal(flags.storageEnabled, false);
  assert.equal(flags.stripeEnabled, false);
  assert.equal(flags.paystackEnabled, false);

  if (originalS3Bucket !== undefined) process.env.S3_BUCKET = originalS3Bucket;
  if (originalStripeKey !== undefined) process.env.STRIPE_SECRET_KEY = originalStripeKey;
  if (originalPaystackKey !== undefined) process.env.PAYSTACK_SECRET_KEY = originalPaystackKey;
});

test('createRateLimiter blocks requests exceeding configured window threshold', () => {
  const limiter = createRateLimiter({ windowMs: 60_000, maxRequests: 2 });
  let nextCount = 0;
  let lastStatus = 200;

  const makeRes = () => ({
    status(code: number) {
      lastStatus = code;
      return {
        json: () => undefined,
      };
    },
  });

  const req = { ip: '127.0.0.99', path: '/api/contact' } as never;
  const next = () => {
    nextCount += 1;
  };

  limiter(req, makeRes() as never, next);
  limiter(req, makeRes() as never, next);
  assert.equal(nextCount, 2);

  limiter(req, makeRes() as never, next);
  assert.equal(nextCount, 2);
  assert.equal(lastStatus, 429);
});

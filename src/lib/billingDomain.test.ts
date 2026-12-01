import crypto from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkMonthlyUsageAllowance,
  computeProEntitlementExpiry,
  getUsagePeriodKey,
  shouldRetainPremiumAccess,
  verifyPaystackSignature,
} from './billingDomain';
import { formatMinorCurrency, getEffectivePlanTier } from '../config/plans';

test('checkMonthlyUsageAllowance enforces Free and Pro quotas accurately', () => {
  const freeOk = checkMonthlyUsageAllowance({
    planTier: 'free',
    usedThisMonth: 40,
    requestedCount: 10,
  });
  assert.equal(freeOk.allowed, true);
  assert.equal(freeOk.remaining, 0);

  const freeBlocked = checkMonthlyUsageAllowance({
    planTier: 'free',
    usedThisMonth: 45,
    requestedCount: 6,
  });
  assert.equal(freeBlocked.allowed, false);
  assert.match(freeBlocked.reason ?? '', /exceeded/);

  const proOk = checkMonthlyUsageAllowance({
    planTier: 'pro',
    usedThisMonth: 500,
    requestedCount: 100,
  });
  assert.equal(proOk.allowed, true);
  assert.equal(proOk.remaining, 1900);
});

test('getEffectivePlanTier respects server-side premiumUntil timestamp', () => {
  const now = new Date('2026-12-01T12:00:00Z');
  assert.equal(getEffectivePlanTier('pro', new Date('2026-12-15T00:00:00Z'), now), 'pro');
  assert.equal(getEffectivePlanTier('pro', new Date('2026-11-30T23:59:59Z'), now), 'free');
  assert.equal(getEffectivePlanTier('free', new Date('2026-12-15T00:00:00Z'), now), 'free');
});

test('shouldRetainPremiumAccess handles canceled and grace period transitions', () => {
  const now = new Date('2026-12-10T12:00:00Z');
  assert.equal(
    shouldRetainPremiumAccess({
      subscriptionStatus: 'canceled',
      currentPeriodEnd: new Date('2026-12-20T00:00:00Z'),
      now,
    }),
    true
  );

  // Within 3-day grace period for past_due
  assert.equal(
    shouldRetainPremiumAccess({
      subscriptionStatus: 'past_due',
      currentPeriodEnd: new Date('2026-12-09T00:00:00Z'),
      now,
    }),
    true
  );

  // Past 3-day grace period
  assert.equal(
    shouldRetainPremiumAccess({
      subscriptionStatus: 'past_due',
      currentPeriodEnd: new Date('2026-12-05T00:00:00Z'),
      now,
    }),
    false
  );
});

test('verifyPaystackSignature validates HMAC-SHA512 signatures and rejects tampering', () => {
  const secret = 'sk_test_paystack_secret_123';
  const payload = JSON.stringify({ event: 'charge.success', data: { id: 42 } });
  const signature = crypto.createHmac('sha512', secret).update(payload).digest('hex');

  assert.equal(verifyPaystackSignature(payload, signature, secret), true);
  assert.equal(verifyPaystackSignature(`${payload} `, signature, secret), false);
  assert.equal(verifyPaystackSignature(payload, 'deadbeef', secret), false);
});

test('getUsagePeriodKey and currency formatting follow international defaults', () => {
  assert.equal(getUsagePeriodKey(new Date('2026-03-15T08:00:00Z')), '2026-03');
  assert.equal(formatMinorCurrency(999, 'USD', 'en-US'), '$9.99');
  const expiry = computeProEntitlementExpiry({ now: new Date('2026-12-01T00:00:00Z'), addDays: 30 });
  assert.equal(expiry.toISOString(), '2026-12-31T00:00:00.000Z');
});

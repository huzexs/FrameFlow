import test from 'node:test';
import assert from 'node:assert/strict';
import { PRICING_CONFIG } from '../config/plans';
import {
  evaluateQuotaPreflight,
  resolveEffectiveBatchBounds,
} from './offlinePolicy';

test('evaluateQuotaPreflight allows guest local processing without network calls', async () => {
  let called = false;
  const result = await evaluateQuotaPreflight({
    isSignedIn: false,
    isOnline: false,
    getToken: async () => {
      called = true;
      return null;
    },
    fetchQuota: async () => {
      called = true;
      return { ok: true, status: 200, data: { allowed: true } };
    },
  });

  assert.equal(called, false);
  assert.equal(result.decision.mode, 'guest_local');
  assert.equal(result.decision.canProcess, true);
  assert.equal(result.decision.allowCloudUpload, false);
  assert.equal(result.decision.allowHistorySync, false);
});

test('evaluateQuotaPreflight degrades safely when signed-in user is offline', async () => {
  const result = await evaluateQuotaPreflight({
    isSignedIn: true,
    isOnline: false,
    getToken: async () => 'token-123',
    fetchQuota: async () => {
      throw new Error('Should not attempt network call when offline');
    },
  });

  assert.equal(result.decision.mode, 'offline_unverified');
  assert.equal(result.decision.canProcess, true);
  assert.equal(result.decision.allowCloudUpload, false);
  assert.equal(result.decision.allowHistorySync, false);
  assert.equal(result.decision.enforceFreeLocalCap, true);
  assert.match(result.decision.notice?.text ?? '', /unavailable/i);
});

test('evaluateQuotaPreflight degrades safely on network exception during quota fetch', async () => {
  const result = await evaluateQuotaPreflight({
    isSignedIn: true,
    isOnline: true,
    getToken: async () => 'token-123',
    fetchQuota: async () => {
      throw new TypeError('Failed to fetch');
    },
  });

  assert.equal(result.decision.mode, 'offline_unverified');
  assert.equal(result.decision.canProcess, true);
  assert.equal(result.decision.allowCloudUpload, false);
  assert.equal(result.decision.allowHistorySync, false);
  assert.equal(result.decision.enforceFreeLocalCap, true);
});

test('evaluateQuotaPreflight preserves strict online quota enforcement when server rejects', async () => {
  const result = await evaluateQuotaPreflight({
    isSignedIn: true,
    isOnline: true,
    getToken: async () => 'token-123',
    fetchQuota: async () => ({
      ok: true,
      status: 200,
      data: { allowed: false, reason: 'Monthly allowance exceeded (50/50).' },
    }),
  });

  assert.equal(result.decision.mode, 'online_rejected');
  assert.equal(result.decision.canProcess, false);
  assert.match(result.decision.notice?.text ?? '', /Monthly allowance exceeded/);
});

test('evaluateQuotaPreflight allows full cloud sync when online quota check succeeds', async () => {
  const result = await evaluateQuotaPreflight({
    isSignedIn: true,
    isOnline: true,
    getToken: async () => 'token-123',
    fetchQuota: async () => ({
      ok: true,
      status: 200,
      data: { allowed: true },
    }),
  });

  assert.equal(result.decision.mode, 'online_verified');
  assert.equal(result.decision.canProcess, true);
  assert.equal(result.decision.allowCloudUpload, true);
  assert.equal(result.decision.allowHistorySync, true);
  assert.equal(result.decision.enforceFreeLocalCap, false);
});

test('resolveEffectiveBatchBounds prevents granting unverified paid entitlements offline', () => {
  const bounds = resolveEffectiveBatchBounds({
    activePlan: PRICING_CONFIG.plans.pro,
    enforceFreeLocalCap: true,
    requestedWidth: 8192,
    requestedHeight: 6000,
    targetCount: 25,
  });

  assert.equal(bounds.effectiveWidth, PRICING_CONFIG.plans.free.maxOutputDimension);
  assert.equal(bounds.effectiveHeight, PRICING_CONFIG.plans.free.maxOutputDimension);
  assert.equal(bounds.maxFilesToProcess, PRICING_CONFIG.plans.free.maxBatchSize);
  assert.equal(bounds.truncatedByOfflineCap, true);
  assert.equal(bounds.clampedDimensionsByOfflineCap, true);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPostBatchNotice } from './workspaceSaveStatus';

test('buildPostBatchNotice accurately reports full cloud save, partial upload failure, total upload failure, and local-only mode', () => {
  const fullCloudSave = buildPostBatchNotice({
    storageEnabled: true,
    allowHistorySync: true,
    offlineMode: false,
    isSignedIn: true,
    isOnline: true,
    cancelled: false,
    completedCount: 3,
    uploadedCount: 3,
    cloudUploadAttempted: true,
    saveSucceeded: true,
  });
  assert.equal(fullCloudSave?.type, 'info');
  assert.match(fullCloudSave?.text ?? '', /saved 3 file\(s\) to your cloud history/i);

  const partialFailure = buildPostBatchNotice({
    storageEnabled: true,
    allowHistorySync: true,
    offlineMode: false,
    isSignedIn: true,
    isOnline: true,
    cancelled: false,
    completedCount: 3,
    uploadedCount: 1,
    cloudUploadAttempted: true,
    saveSucceeded: true,
  });
  assert.equal(partialFailure?.type, 'error');
  assert.match(partialFailure?.text ?? '', /1 of 3 file\(s\) to cloud history; 2 cloud upload\(s\) failed/i);

  const allCloudUploadsFailed = buildPostBatchNotice({
    storageEnabled: true,
    allowHistorySync: true,
    offlineMode: false,
    isSignedIn: true,
    isOnline: true,
    cancelled: false,
    completedCount: 2,
    uploadedCount: 0,
    cloudUploadAttempted: true,
    saveSucceeded: true,
  });
  assert.equal(allCloudUploadsFailed?.type, 'error');
  assert.match(allCloudUploadsFailed?.text ?? '', /cloud file uploads failed/i);
  assert.doesNotMatch(allCloudUploadsFailed?.text ?? '', /saved to your cloud history/i);

  const localStorageDisabled = buildPostBatchNotice({
    storageEnabled: false,
    allowHistorySync: true,
    offlineMode: false,
    isSignedIn: true,
    isOnline: true,
    cancelled: false,
    completedCount: 2,
    uploadedCount: 0,
    cloudUploadAttempted: false,
    saveSucceeded: true,
  });
  assert.equal(localStorageDisabled?.type, 'info');
  assert.match(localStorageDisabled?.text ?? '', /usage logged to your account/i);

  const batchCommitFailed = buildPostBatchNotice({
    storageEnabled: true,
    allowHistorySync: true,
    offlineMode: false,
    isSignedIn: true,
    isOnline: true,
    cancelled: false,
    completedCount: 2,
    uploadedCount: 2,
    cloudUploadAttempted: true,
    saveSucceeded: false,
    saveErrorMessage: 'Unable to record batch results.',
  });
  assert.equal(batchCommitFailed?.type, 'error');
  assert.equal(batchCommitFailed?.text, 'Unable to record batch results.');

  const cancelledMidUpload = buildPostBatchNotice({
    storageEnabled: true,
    allowHistorySync: true,
    offlineMode: false,
    isSignedIn: true,
    isOnline: true,
    cancelled: true,
    completedCount: 1,
    uploadedCount: 1,
    cloudUploadAttempted: true,
    saveSucceeded: false,
  });
  assert.equal(cancelledMidUpload?.type, 'info');
  assert.match(cancelledMidUpload?.text ?? '', /cancelled/i);
});

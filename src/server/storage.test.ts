import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getCapabilityFlags,
  getServerEnv,
  resetServerEnvForTests,
  validateAndNormalizeS3Endpoint,
} from '../lib/env';
import {
  createPresignedDownloadUrl,
  createPresignedUploadUrl,
  deleteStoredObject,
  getS3Client,
  resetStorageClientForTests,
  resolveStorageProvider,
} from './storage';

const ENV_KEYS = [
  'S3_ENDPOINT',
  'S3_REGION',
  'S3_BUCKET',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
] as const;

function withStorageEnv(
  overrides: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>>,
  fn: () => Promise<void> | void
): Promise<void> {
  const snapshot = new Map<string, string | undefined>();
  for (const key of ENV_KEYS) {
    snapshot.set(key, process.env[key]);
    const next = overrides[key];
    if (next === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = next;
    }
  }
  resetServerEnvForTests();
  resetStorageClientForTests();

  return Promise.resolve()
    .then(fn)
    .finally(() => {
      for (const key of ENV_KEYS) {
        const prev = snapshot.get(key);
        if (prev === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = prev;
        }
      }
      resetServerEnvForTests();
      resetStorageClientForTests();
    });
}

test('S3Client configures WHEN_REQUIRED checksums and preserves R2, AWS S3, and local dev endpoint settings', async () => {
  await withStorageEnv(
    {
      S3_ENDPOINT: 'https://acct123.r2.cloudflarestorage.com',
      S3_REGION: 'auto',
      S3_BUCKET: 'frameflow-media',
      S3_ACCESS_KEY_ID: 'test-r2-access-key',
      S3_SECRET_ACCESS_KEY: 'test-r2-secret-key',
    },
    async () => {
      const client = getS3Client();
      assert.ok(client);
      assert.equal(await client.config.requestChecksumCalculation(), 'WHEN_REQUIRED');
      assert.equal(await client.config.responseChecksumValidation(), 'WHEN_REQUIRED');
      assert.equal(client.config.forcePathStyle, true);
      assert.equal(await client.config.region(), 'auto');
      const endpoint = await client.config.endpoint?.();
      assert.equal(endpoint?.hostname, 'acct123.r2.cloudflarestorage.com');
    }
  );

  await withStorageEnv(
    {
      S3_ENDPOINT: undefined,
      S3_REGION: 'us-east-1',
      S3_BUCKET: 'frameflow-aws-bucket',
      S3_ACCESS_KEY_ID: 'test-aws-access-key',
      S3_SECRET_ACCESS_KEY: 'test-aws-secret-key',
    },
    async () => {
      const client = getS3Client();
      assert.ok(client);
      assert.equal(await client.config.requestChecksumCalculation(), 'WHEN_REQUIRED');
      assert.equal(await client.config.responseChecksumValidation(), 'WHEN_REQUIRED');
      assert.equal(client.config.forcePathStyle, false);
      assert.equal(await client.config.region(), 'us-east-1');
    }
  );
});

test('createPresignedUploadUrl signs Content-Type without CRC32 checksum params or Content-Length', async () => {
  await withStorageEnv(
    {
      S3_ENDPOINT: 'https://acct123.r2.cloudflarestorage.com',
      S3_REGION: 'auto',
      S3_BUCKET: 'frameflow-r2',
      S3_ACCESS_KEY_ID: 'test-r2-access-key',
      S3_SECRET_ACCESS_KEY: 'test-r2-secret-key',
    },
    async () => {
      const result = await createPresignedUploadUrl({
        key: 'users/uid123/batches/batch-1/asset-1.webp',
        contentType: 'image/webp',
        contentLength: 42_000,
      });

      assert.equal(result.enabled, true);
      if (!result.enabled) return;

      assert.equal(result.storageProvider, 'r2');
      assert.equal(result.contentType, 'image/webp');
      assert.equal(result.expiresInSeconds, 300);

      const parsed = new URL(result.url);
      assert.equal(parsed.origin, 'https://acct123.r2.cloudflarestorage.com');
      assert.equal(parsed.pathname, '/frameflow-r2/users/uid123/batches/batch-1/asset-1.webp');
      assert.equal(parsed.searchParams.get('X-Amz-Expires'), '300');

      const signedHeaders = (parsed.searchParams.get('X-Amz-SignedHeaders') ?? '')
        .split(';')
        .filter(Boolean);
      assert.equal(signedHeaders.includes('content-type'), true);
      assert.equal(signedHeaders.includes('host'), true);
      assert.equal(signedHeaders.includes('content-length'), false);

      assert.equal(parsed.searchParams.has('x-amz-checksum-crc32'), false);
      assert.equal(parsed.searchParams.has('x-amz-sdk-checksum-algorithm'), false);
      assert.equal(parsed.searchParams.has('x-amz-checksum-algorithm'), false);

      const pngResult = await createPresignedUploadUrl({
        key: 'users/uid123/batches/batch-1/asset-1.png',
        contentType: 'image/png',
      });
      assert.equal(pngResult.enabled, true);
      if (pngResult.enabled) {
        assert.notEqual(
          new URL(pngResult.url).searchParams.get('X-Amz-Signature'),
          parsed.searchParams.get('X-Amz-Signature')
        );
      }
    }
  );
});

test('validateAndNormalizeS3Endpoint enforces safe endpoint URLs and preserves valid R2, S3, and local dev endpoints', async () => {
  assert.equal(validateAndNormalizeS3Endpoint(undefined), undefined);
  assert.equal(validateAndNormalizeS3Endpoint(''), undefined);
  assert.equal(validateAndNormalizeS3Endpoint('   '), undefined);

  assert.equal(
    validateAndNormalizeS3Endpoint('https://acct123.r2.cloudflarestorage.com'),
    'https://acct123.r2.cloudflarestorage.com'
  );
  assert.equal(
    validateAndNormalizeS3Endpoint('https://acct123.eu.r2.cloudflarestorage.com/'),
    'https://acct123.eu.r2.cloudflarestorage.com'
  );
  assert.equal(
    validateAndNormalizeS3Endpoint('https://s3.us-east-1.amazonaws.com'),
    'https://s3.us-east-1.amazonaws.com'
  );
  assert.equal(
    validateAndNormalizeS3Endpoint('http://localhost:9000'),
    'http://localhost:9000'
  );
  assert.equal(
    validateAndNormalizeS3Endpoint('http://127.0.0.1:4566'),
    'http://127.0.0.1:4566'
  );

  assert.throws(() => validateAndNormalizeS3Endpoint('not-a-url'), /Invalid S3_ENDPOINT/i);
  assert.throws(
    () => validateAndNormalizeS3Endpoint('ftp://acct123.r2.cloudflarestorage.com'),
    /Unsupported protocol/i
  );
  assert.throws(
    () => validateAndNormalizeS3Endpoint('https://user:pass@acct123.r2.cloudflarestorage.com'),
    /embedded credentials/i
  );
  assert.throws(
    () => validateAndNormalizeS3Endpoint('https://acct123.r2.cloudflarestorage.com?foo=bar'),
    /query strings or URL fragments/i
  );
  assert.throws(
    () => validateAndNormalizeS3Endpoint('https://acct123.r2.cloudflarestorage.com#section'),
    /query strings or URL fragments/i
  );
  assert.throws(
    () => validateAndNormalizeS3Endpoint('https://acct123.r2.cloudflarestorage.com/my-bucket'),
    /bucket path or trailing path/i
  );
  assert.throws(
    () => validateAndNormalizeS3Endpoint('https://acct123.r2.cloudflarestorage.com/s3/'),
    /bucket path or trailing path/i
  );
  assert.throws(
    () => validateAndNormalizeS3Endpoint('http://s3.example.com'),
    /Insecure HTTP S3_ENDPOINT/i
  );

  await withStorageEnv(
    {
      S3_ENDPOINT: 'https://acct123.r2.cloudflarestorage.com/unexpected-bucket',
    },
    () => {
      assert.throws(() => getServerEnv(), /Server environment configuration validation failed/i);
    }
  );
});

test('resolveStorageProvider and presign output identify r2 vs s3 providers accurately', async () => {
  assert.equal(resolveStorageProvider('https://acct123.r2.cloudflarestorage.com'), 'r2');
  assert.equal(resolveStorageProvider('https://acct123.eu.r2.cloudflarestorage.com'), 'r2');
  assert.equal(resolveStorageProvider(undefined), 's3');
  assert.equal(resolveStorageProvider('https://s3.us-east-1.amazonaws.com'), 's3');
  assert.equal(resolveStorageProvider('http://localhost:9000'), 's3');
  assert.equal(resolveStorageProvider('https://nyc3.digitaloceanspaces.com'), 's3');

  await withStorageEnv(
    {
      S3_ENDPOINT: 'http://localhost:9000',
      S3_REGION: 'us-east-1',
      S3_BUCKET: 'local-minio',
      S3_ACCESS_KEY_ID: 'minioadmin',
      S3_SECRET_ACCESS_KEY: 'minioadmin',
    },
    async () => {
      const result = await createPresignedUploadUrl({
        key: 'users/uid1/batches/b1/a1.jpg',
        contentType: 'image/jpeg',
      });
      assert.equal(result.enabled, true);
      if (!result.enabled) return;
      assert.equal(result.storageProvider, 's3');
      assert.equal(result.contentType, 'image/jpeg');
      const parsed = new URL(result.url);
      assert.equal(parsed.origin, 'http://localhost:9000');
      assert.equal(parsed.pathname, '/local-minio/users/uid1/batches/b1/a1.jpg');
    }
  );
});

test('storage helpers return disabled results cleanly when storage credentials are not configured', async () => {
  await withStorageEnv(
    {
      S3_ENDPOINT: undefined,
      S3_REGION: undefined,
      S3_BUCKET: undefined,
      S3_ACCESS_KEY_ID: undefined,
      S3_SECRET_ACCESS_KEY: undefined,
    },
    async () => {
      assert.equal(getCapabilityFlags().storageEnabled, false);
      assert.equal(getS3Client(), null);
      assert.deepEqual(
        await createPresignedUploadUrl({
          key: 'users/uid1/batches/b1/a1.webp',
          contentType: 'image/webp',
          contentLength: 1024,
        }),
        { enabled: false }
      );
      assert.deepEqual(
        await createPresignedDownloadUrl({
          key: 'users/uid1/batches/b1/a1.webp',
          downloadFilename: 'a1.webp',
        }),
        { enabled: false }
      );
      assert.equal(await deleteStoredObject('users/uid1/batches/b1/a1.webp'), false);
    }
  );
});

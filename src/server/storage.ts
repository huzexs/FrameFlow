import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  getCapabilityFlags,
  getServerEnv,
  validateAndNormalizeS3Endpoint,
} from '../lib/env.ts';

export type ConfiguredStorageProvider = 'r2' | 's3';
export type SupportedStorageFormat = 'jpeg' | 'png' | 'webp';

export const SAFE_STORAGE_IDENTIFIER_REGEX = /^[a-zA-Z0-9_-]{4,100}$/;
const STRICT_OWNED_KEY_REGEX =
  /^users\/([a-zA-Z0-9_-]{1,128})\/batches\/([a-zA-Z0-9_-]{4,100})\/([a-zA-Z0-9_-]{4,100})\.(jpg|png|webp)$/;

let cachedS3Client: S3Client | null = null;

export function resolveStorageProvider(endpoint?: string | null): ConfiguredStorageProvider {
  const normalized = validateAndNormalizeS3Endpoint(endpoint);
  if (normalized) {
    const hostname = new URL(normalized).hostname.toLowerCase();
    if (hostname === 'r2.cloudflarestorage.com' || hostname.endsWith('.r2.cloudflarestorage.com')) {
      return 'r2';
    }
  }
  return 's3';
}

export function getS3Client(): S3Client | null {
  const flags = getCapabilityFlags();
  if (!flags.storageEnabled) {
    return null;
  }
  if (!cachedS3Client) {
    const env = getServerEnv();
    const endpoint = validateAndNormalizeS3Endpoint(env.S3_ENDPOINT);
    cachedS3Client = new S3Client({
      region: env.S3_REGION || 'auto',
      endpoint,
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY_ID!,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY!,
      },
      forcePathStyle: Boolean(endpoint),
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }
  return cachedS3Client;
}

export function resetStorageClientForTests(): void {
  cachedS3Client = null;
}

export function isValidStorageIdentifier(id: string): boolean {
  return SAFE_STORAGE_IDENTIFIER_REGEX.test(id);
}

export function getStorageExtensionForFormat(
  format: SupportedStorageFormat
): 'jpg' | 'png' | 'webp' {
  return format === 'jpeg' ? 'jpg' : format;
}

export function getExpectedMimeForFormat(
  format: SupportedStorageFormat
): 'image/jpeg' | 'image/png' | 'image/webp' {
  return `image/${format}`;
}

export function normalizeStoredContentType(contentType?: string | null): string | null {
  if (!contentType) return null;
  const mediaType = contentType.split(';', 1)[0]?.trim().toLowerCase();
  return mediaType || null;
}

export function buildPrivateObjectKey(params: {
  userUid: string;
  batchId: string;
  assetId: string;
  extension: string;
}): string {
  const safeUid = params.userUid.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeBatch = params.batchId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeAsset = params.assetId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeExt = params.extension.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'webp';
  return `users/${safeUid}/batches/${safeBatch}/${safeAsset}.${safeExt}`;
}

export function validateAndParseOwnedObjectKey(params: {
  storageKey: string;
  userUid: string;
  assetId: string;
  expectedFormat: SupportedStorageFormat;
  expectedBatchId?: string | null;
}):
  | { ok: true; batchId: string; extension: 'jpg' | 'png' | 'webp' }
  | { ok: false; status: 400 | 403; reason: string } {
  const safeUid = params.userUid.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeUid || safeUid !== params.userUid) {
    return { ok: false, status: 403, reason: 'Invalid user storage namespace.' };
  }

  if (
    !params.storageKey ||
    params.storageKey.includes('..') ||
    params.storageKey.includes('\\') ||
    params.storageKey.includes('?') ||
    params.storageKey.includes('#')
  ) {
    return { ok: false, status: 403, reason: 'Invalid or unsafe storage key.' };
  }

  if (!params.storageKey.startsWith(`users/${safeUid}/`)) {
    return { ok: false, status: 403, reason: 'Unauthorized storage key prefix.' };
  }

  const match = STRICT_OWNED_KEY_REGEX.exec(params.storageKey);
  if (!match) {
    return {
      ok: false,
      status: 400,
      reason: 'Storage key does not match required ownership and format structure.',
    };
  }

  const [, uidSegment, batchSegment, assetSegment, extSegment] = match;
  if (uidSegment !== safeUid) {
    return { ok: false, status: 403, reason: 'Unauthorized storage key prefix.' };
  }

  if (!isValidStorageIdentifier(params.assetId) || assetSegment !== params.assetId) {
    return {
      ok: false,
      status: 400,
      reason: 'Storage key asset ID does not match submitted asset ID.',
    };
  }

  if (params.expectedBatchId) {
    if (!isValidStorageIdentifier(params.expectedBatchId) || batchSegment !== params.expectedBatchId) {
      return {
        ok: false,
        status: 400,
        reason: 'Storage key batch ID does not match submitted batch ID.',
      };
    }
  }

  const expectedExt = getStorageExtensionForFormat(params.expectedFormat);
  if (extSegment !== expectedExt) {
    return {
      ok: false,
      status: 400,
      reason: 'Storage key extension does not match submitted output format.',
    };
  }

  return {
    ok: true,
    batchId: batchSegment,
    extension: extSegment as 'jpg' | 'png' | 'webp',
  };
}

export async function createPresignedUploadUrl(params: {
  key: string;
  contentType: string;
  contentLength?: number;
}): Promise<
  | {
      enabled: true;
      url: string;
      expiresInSeconds: number;
      storageProvider: ConfiguredStorageProvider;
      contentType: string;
    }
  | { enabled: false }
> {
  const client = getS3Client();
  const env = getServerEnv();
  if (!client || !env.S3_BUCKET) {
    return { enabled: false };
  }

  const expiresInSeconds = 300;
  const command = new PutObjectCommand({
    Bucket: env.S3_BUCKET,
    Key: params.key,
    ContentType: params.contentType,
  });

  const url = await getSignedUrl(client, command, {
    expiresIn: expiresInSeconds,
    signableHeaders: new Set(['content-type']),
  });
  return {
    enabled: true,
    url,
    expiresInSeconds,
    storageProvider: resolveStorageProvider(env.S3_ENDPOINT),
    contentType: params.contentType,
  };
}

export async function createPresignedDownloadUrl(params: {
  key: string;
  downloadFilename: string;
}): Promise<{ enabled: true; url: string; expiresInSeconds: number } | { enabled: false }> {
  const client = getS3Client();
  const env = getServerEnv();
  if (!client || !env.S3_BUCKET) {
    return { enabled: false };
  }

  const expiresInSeconds = 180;
  const safeFilename = params.downloadFilename.replace(/["\r\n]/g, '_');
  const command = new GetObjectCommand({
    Bucket: env.S3_BUCKET,
    Key: params.key,
    ResponseContentDisposition: `attachment; filename="${safeFilename}"`,
  });

  const url = await getSignedUrl(client, command, { expiresIn: expiresInSeconds });
  return { enabled: true, url, expiresInSeconds };
}

export type HeadStoredObjectResult =
  | { enabled: false }
  | { enabled: true; exists: false }
  | { enabled: true; exists: true; contentLength: number | null; contentType: string | null };

export async function headStoredObject(key: string): Promise<HeadStoredObjectResult> {
  const client = getS3Client();
  const env = getServerEnv();
  if (!client || !env.S3_BUCKET) {
    return { enabled: false };
  }

  try {
    const response = await client.send(
      new HeadObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: key,
      })
    );
    return {
      enabled: true,
      exists: true,
      contentLength: typeof response.ContentLength === 'number' ? response.ContentLength : null,
      contentType: response.ContentType ?? null,
    };
  } catch (error) {
    const statusCode =
      (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
    const errorName = (error as { name?: string })?.name;
    if (statusCode === 404 || errorName === 'NotFound' || errorName === 'NoSuchKey') {
      return { enabled: true, exists: false };
    }
    throw error;
  }
}

export type DeleteObjectOutcome =
  | { ok: true; status: 'deleted' | 'not_found' }
  | { ok: false; code: 'disabled' | 'failed'; reason: string };

export async function removeStoredObjectSafely(key: string): Promise<DeleteObjectOutcome> {
  const client = getS3Client();
  const env = getServerEnv();
  if (!key) {
    return { ok: true, status: 'not_found' };
  }
  if (!client || !env.S3_BUCKET) {
    return {
      ok: false,
      code: 'disabled',
      reason: 'Cloud object storage is not configured on this server.',
    };
  }

  try {
    const response = await client.send(
      new DeleteObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: key,
      })
    );
    const statusCode = response.$metadata?.httpStatusCode;
    if (typeof statusCode === 'number' && statusCode >= 400) {
      if (statusCode === 404) {
        return { ok: true, status: 'not_found' };
      }
      return {
        ok: false,
        code: 'failed',
        reason: `Storage provider returned HTTP ${statusCode}.`,
      };
    }
    return { ok: true, status: 'deleted' };
  } catch (error) {
    const statusCode =
      (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
    const errorName = (error as { name?: string })?.name;
    if (statusCode === 404 || errorName === 'NotFound' || errorName === 'NoSuchKey') {
      return { ok: true, status: 'not_found' };
    }
    return {
      ok: false,
      code: 'failed',
      reason: error instanceof Error ? error.message : 'Object deletion failed.',
    };
  }
}

export async function deleteStoredObject(key: string): Promise<boolean> {
  const client = getS3Client();
  const env = getServerEnv();
  if (!client || !env.S3_BUCKET || !key) {
    return false;
  }

  const outcome = await removeStoredObjectSafely(key);
  if (!outcome.ok) {
    throw new Error(outcome.reason);
  }
  return true;
}

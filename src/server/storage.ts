import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { getCapabilityFlags, getServerEnv } from '../lib/env.ts';

let cachedS3Client: S3Client | null = null;

function getS3Client(): S3Client | null {
  const flags = getCapabilityFlags();
  if (!flags.storageEnabled) {
    return null;
  }
  if (!cachedS3Client) {
    const env = getServerEnv();
    cachedS3Client = new S3Client({
      region: env.S3_REGION || 'auto',
      endpoint: env.S3_ENDPOINT || undefined,
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY_ID!,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY!,
      },
      forcePathStyle: Boolean(env.S3_ENDPOINT),
    });
  }
  return cachedS3Client;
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

export async function createPresignedUploadUrl(params: {
  key: string;
  contentType: string;
  contentLength: number;
}): Promise<{ enabled: true; url: string; expiresInSeconds: number } | { enabled: false }> {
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
    ContentLength: params.contentLength,
  });

  const url = await getSignedUrl(client, command, { expiresIn: expiresInSeconds });
  return { enabled: true, url, expiresInSeconds };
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

export async function deleteStoredObject(key: string): Promise<boolean> {
  const client = getS3Client();
  const env = getServerEnv();
  if (!client || !env.S3_BUCKET || !key) {
    return false;
  }

  await client.send(
    new DeleteObjectCommand({
      Bucket: env.S3_BUCKET,
      Key: key,
    })
  );
  return true;
}

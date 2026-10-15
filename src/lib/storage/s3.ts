/**
 * S3-compatible object storage. Locally this is MinIO from docker compose; on
 * Railway it is a Railway Bucket. Only the endpoint, credentials and
 * addressing style (S3_FORCE_PATH_STYLE) differ.
 */
import { DeleteObjectsCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "@/lib/env";

let client: S3Client | undefined;

export function s3(): S3Client {
  if (!client) {
    const cfg = env.s3();
    client = new S3Client({
      endpoint: cfg.endpoint,
      region: cfg.region,
      forcePathStyle: cfg.forcePathStyle,
      credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
    });
  }
  return client;
}

export async function putObject(key: string, body: Buffer | Uint8Array, contentType: string) {
  await s3().send(new PutObjectCommand({ Bucket: env.s3().bucket, Key: key, Body: body, ContentType: contentType }));
  return key;
}

export async function getObjectBytes(key: string): Promise<Buffer> {
  const out = await s3().send(new GetObjectCommand({ Bucket: env.s3().bucket, Key: key }));
  const bytes = await out.Body!.transformToByteArray();
  return Buffer.from(bytes);
}

/** DeleteObjects takes at most this many keys per call. */
const DELETE_BATCH = 1000;

/**
 * Deletes every object under `prefix` (a whole tenant's folder, `<tenantId>/`, when an account is deleted) and
 * returns how many were removed. Lists page by page (ListObjectsV2 continuation tokens) and deletes in batches of at
 * most 1000. The prefix must be non-empty and end in "/", so it can never match the whole bucket or a sibling
 * tenant whose id merely starts the same. Throws on any failed listing or deletion, so the caller can stop.
 */
export async function deleteObjectsByPrefix(prefix: string): Promise<number> {
  if (!prefix || !prefix.endsWith("/") || prefix === "/") throw new Error(`deleteObjectsByPrefix: refusing prefix ${JSON.stringify(prefix)}`);
  const bucket = env.s3().bucket;
  let removed = 0;
  let token: string | undefined;
  do {
    const page = await s3().send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }));
    const keys = (page.Contents ?? []).flatMap((o) => (o.Key ? [o.Key] : []));
    for (let i = 0; i < keys.length; i += DELETE_BATCH) {
      const batch = keys.slice(i, i + DELETE_BATCH);
      const out = await s3().send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true } }));
      if (out.Errors?.length) throw new Error(`deleteObjectsByPrefix: ${out.Errors.length} object(s) under ${prefix} not deleted (${out.Errors[0].Code ?? "error"})`);
      removed += batch.length;
    }
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  return removed;
}

/**
 * Presigned PUT for direct browser-to-bucket uploads. Not used by the web demo
 * (it uploads through the API to avoid CORS setup) but this is the path the
 * mobile app will take.
 */
export async function presignUpload(key: string, contentType: string, expiresInSeconds = 300) {
  const cfg = env.s3();
  const url = await getSignedUrl(
    new S3Client({
      endpoint: cfg.publicEndpoint || cfg.endpoint,
      region: cfg.region,
      forcePathStyle: cfg.forcePathStyle,
      credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
    }),
    new PutObjectCommand({ Bucket: cfg.bucket, Key: key, ContentType: contentType }),
    { expiresIn: expiresInSeconds },
  );
  return { url, key };
}

/** Object keys are tenant-prefixed so a bucket policy can isolate tenants later. */
export function captureKey(tenantId: string, extension: string) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  return `${tenantId}/captures/${stamp}-${crypto.randomUUID().slice(0, 8)}.${extension}`;
}

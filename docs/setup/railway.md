# Deploying on Railway

Three services in one Railway project (Singapore region):

1. **Postgres** (Railway plugin). Copy `DATABASE_URL`.
2. **MinIO** (Railway template). Set `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD`. Expose port 9000 with a public domain. Open the console (port 9001) and create the bucket `captures`, or run `mc mb` once.
3. **App** (this repo). Build `pnpm build`; start `pnpm db:migrate && pnpm db:seed && pnpm start`.

App variables:

```
DATABASE_URL=<from Postgres plugin>
S3_ENDPOINT=http://<minio-service>.railway.internal:9000
S3_PUBLIC_ENDPOINT=https://<minio public domain>
S3_ACCESS_KEY_ID=<MINIO_ROOT_USER>
S3_SECRET_ACCESS_KEY=<MINIO_ROOT_PASSWORD>
S3_BUCKET=captures
S3_FORCE_PATH_STYLE=true
S3_REGION=us-east-1
DASHSCOPE_API_KEY=...
DASHSCOPE_BASE_URL=https://dashscope-intl.aliyuncs.com
TYPESAFE_API_KEY=...
```

Notes: the app uploads audio through its own API, so MinIO CORS is not needed yet. When mobile uses presigned uploads, set MinIO's `MINIO_API_CORS_ALLOW_ORIGIN`. Railway's private network keeps app-to-MinIO traffic off the public internet.

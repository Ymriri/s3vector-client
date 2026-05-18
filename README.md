# S3 Vector Client

Local web client for S3 Vector-compatible services. By default it connects to the configured endpoint with the AWS S3 Vectors SDK, exposes a small HTTP API, and serves a static workbench UI for connection, bucket/index browsing, vector insert/detail/delete, and vector query flows.

## Requirements

- Node.js 20+
- npm

Runtime dependencies are installed with `npm install`.

## Run

```sh
npm start
```

The server listens on `http://127.0.0.1:3000` by default.

The default adapter mode is `s3vectors`, which uses `@aws-sdk/client-s3vectors`.
Submit the connection form with endpoint, region, access key, secret key, bucket, and index before running S3 Vector operations.

Optional environment variables:

```sh
HOST=127.0.0.1 PORT=3000 npm start
```

Use the deterministic in-memory adapter only for local tests or demos:

```sh
ADAPTER_MODE=mock npm start
```

## Test

```sh
npm test
```

## MVP Scope

- Configurable S3 Vector-compatible endpoint fields with explicit host/port validation.
- Real S3 Vectors adapter backed by `S3VectorsClient` and the SDK commands for bucket, index, vector, policy, tag, and query operations.
- In-memory mock adapter retained for deterministic tests and optional local demo mode.
- HTTP API for health, connection, overview totals, vector buckets, indexes, vectors, query, policy, and tags.
- Static Web UI for connection setup, overview totals, bucket search/create, index search/create with dimension, vector list, insert, detail/delete, query, and result/error display.
- Query supports strict metadata scalar equality filters. Metadata is included by default and is omitted only when `includeMetadata` is explicitly `false`.
- Secrets are accepted only as in-memory connection fields and are not echoed by API responses.

## Local UI Read Models

The overview endpoint is a server-composed helper for the static UI, not an adapter method:

- `GET /api/overview`

## Out Of Scope

- Credential persistence.
- Login/RBAC.
- Production deployment hardening.
- SDK or package publishing.
